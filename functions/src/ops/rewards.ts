/**
 * Stage 3 — loyalty points, referral, back-in-stock alerts, repeat orders.
 *
 *   myRewards / redeemPoints / applyReferral    customer: points balance + history, points → wallet, friend's code
 *   saveRepeatOrder / setRepeatActive           customer: the same basket every N days (COD or wallet)
 *   runRepeatNow                                customer: place a repeat order right away
 *   runRepeatOrders (every 15 min)              places due repeat orders through placeOrderFor (same checks)
 *   onOrderRewards (trigger)                    order DELIVERED → points; first delivered order → referral rewards
 *   onStockBack (trigger)                       shelf goes 0 → in stock → "back in stock" bell + push, alerts removed
 *
 * Wishlist (users/{uid}/wishlist) and stock_alerts are written by the customer directly; rules check the shape.
 * Points, wallet credits, referral state and repeat_orders are server-written only.
 */
import { FieldValue, type DocumentSnapshot } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as logger from 'firebase-functions/logger';
import {
  advanceRepeat,
  checkReferral,
  COL,
  deliverySlots,
  goodsValue,
  LOYALTY,
  nextRepeatRun,
  normaliseReferralCode,
  planRedeem,
  pointsFor,
  REFERRAL,
  referralCodeFor,
  RewardError,
  rewardTexts,
  storeOpenAt,
  validateRepeat,
  type RepeatEvery,
  type StoreHours,
} from '@pansari/shared';
import { db, writeAudit } from '../lib/admin.js';
import { caller, id, toHttps, type Caller } from '../lib/model.js';
import { notify } from './phase6.js';
import { placeOrderFor, walletWrite } from '../orders/onlineOrders.js';

function rewardErr(e: unknown): never {
  if (e instanceof RewardError) throw new HttpsError('failed-precondition', e.message, { code: e.code });
  toHttps(e);
}

function customer(req: Parameters<typeof caller>[0]): Caller {
  const c = caller(req);
  if (c.role !== 'customer' || c.isAnonymous) throw new HttpsError('permission-denied', 'Sign in with your mobile number');
  return c;
}

const activeOrders = (uid: string) => db.collection(COL.orders).where('customerUid', '==', uid).where('status', 'not-in', ['CANCELLED', 'REJECTED']).count().get();

/** Makes sure the customer's referral code is registered (referral_codes/{code} → uid). Tries a second salt on a clash. */
async function ensureCode(uid: string, user: DocumentSnapshot): Promise<string> {
  const have = user.get('referralCode') as string | undefined;
  if (have) return have;
  for (let salt = 0; salt < 4; salt++) {
    const code = referralCodeFor(uid, salt);
    const ok = await db.runTransaction(async (tx) => {
      const ref = db.collection(COL.referralCodes).doc(code);
      const s = await tx.get(ref);
      if (s.exists && s.get('uid') !== uid) return false;
      if (!s.exists) tx.create(ref, { uid, createdAt: FieldValue.serverTimestamp() });
      tx.set(user.ref, { referralCode: code }, { merge: true });
      return true;
    });
    if (ok) return code;
  }
  throw new HttpsError('internal', 'Could not make a referral code — try again');
}

async function summary(uid: string) {
  const userRef = db.collection(COL.users).doc(uid);
  const user = await userRef.get();
  const [code, orders, history] = await Promise.all([
    ensureCode(uid, user),
    activeOrders(uid),
    db.collection(COL.rewards).where('uid', '==', uid).orderBy('at', 'desc').limit(50).get(),
  ]);
  const referredBy = (user.get('referredBy') as string | null) ?? null;
  const referredByCode = referredBy ? (((await db.collection(COL.users).doc(referredBy).get()).get('referralCode') as string | undefined) ?? null) : null;
  return {
    points: Number(user.get('loyaltyPoints') ?? 0),
    pointValue: LOYALTY.pointValue,
    minRedeem: LOYALTY.minRedeem,
    referralCode: code,
    referredByCode,
    referralPending: user.get('referralStatus') === 'PENDING',
    referralsDone: Number(user.get('referralCount') ?? 0),
    referralBonus: REFERRAL.bonus,
    canApplyCode: !referredBy && orders.data().count === 0,
    history: history.docs.map((d) => ({ id: d.id, kind: d.get('kind'), points: Number(d.get('points') ?? 0), amount: Number(d.get('amount') ?? 0), refId: (d.get('refId') as string | null) ?? null, note: String(d.get('note') ?? ''), atMs: d.get('at')?.toMillis?.() ?? 0 })),
  };
}

export const myRewards = onCall(async (req) => summary(customer(req).uid));

export const redeemPoints = onCall(async (req) => {
  const c = customer(req);
  const points = Number(req.data?.points);
  const userRef = db.collection(COL.users).doc(c.uid);
  try {
    const out = await db.runTransaction(async (tx) => {
      const u = await tx.get(userRef);
      const r = planRedeem(points, Number(u.get('loyaltyPoints') ?? 0));
      const after = walletWrite(tx, c.uid, Number(u.get('walletBalance') ?? 0), r.amount, 'REWARD', null, `${r.points} points redeemed`);
      tx.set(userRef, { loyaltyPoints: FieldValue.increment(-r.points) }, { merge: true });
      tx.create(db.collection(COL.rewards).doc(), { uid: c.uid, kind: 'REDEEM', points: -r.points, amount: r.amount, refId: null, note: 'Added to wallet', at: FieldValue.serverTimestamp() });
      return { points: Number(u.get('loyaltyPoints') ?? 0) - r.points, walletBalance: after, redeemed: r.points };
    });
    await writeAudit({ actorUid: c.uid, actorRole: 'customer', action: 'rewards.redeem', target: { collection: COL.users, id: c.uid }, after: { points: out.redeemed } });
    return { points: out.points, walletBalance: out.walletBalance };
  } catch (e) {
    rewardErr(e);
  }
});

export const applyReferral = onCall(async (req) => {
  const c = customer(req);
  const code = normaliseReferralCode(String(req.data?.code ?? ''));
  const orders = await activeOrders(c.uid);
  try {
    await db.runTransaction(async (tx) => {
      const codeDoc = code ? await tx.get(db.collection(COL.referralCodes).doc(code)) : null;
      const ownerUid = codeDoc?.exists ? String(codeDoc.get('uid')) : null;
      const me = await tx.get(db.collection(COL.users).doc(c.uid));
      const owner = ownerUid ? await tx.get(db.collection(COL.users).doc(ownerUid)) : null;
      checkReferral({ code, ownerUid, uid: c.uid, referredBy: (me.get('referredBy') as string | null) ?? null, ordersBefore: orders.data().count, referrerCount: Number(owner?.get('referralCount') ?? 0) });
      tx.set(me.ref, { referredBy: ownerUid, referralStatus: 'PENDING', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    });
  } catch (e) {
    rewardErr(e);
  }
  await writeAudit({ actorUid: c.uid, actorRole: 'customer', action: 'rewards.referral', target: { collection: COL.users, id: c.uid }, after: { code } });
  return summary(c.uid);
});

/* ------------------------------------------------------------------ */
/* delivered → points + referral                                       */
/* ------------------------------------------------------------------ */
export const onOrderRewards = onDocumentUpdated(`${COL.orders}/{orderId}`, async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after || after.channel !== 'ONLINE' || before.status === 'DELIVERED' || after.status !== 'DELIVERED') return;
  const orderId = event.params.orderId;
  const uid = String(after.customerUid);
  const pts = pointsFor(goodsValue(Number(after.totals?.grandTotal ?? 0), (after.charges as { amount: number }[]) ?? []));
  const sent: { points: number; referral: { referrer: string } | null } = { points: 0, referral: null };
  await db.runTransaction(async (tx) => {
    sent.points = 0;
    sent.referral = null;
    const earnRef = db.collection(COL.rewards).doc(`earn_${orderId}`);
    const userRef = db.collection(COL.users).doc(uid);
    const [earn, user] = await Promise.all([tx.get(earnRef), tx.get(userRef)]);
    const referredBy = (user.get('referredBy') as string | null) ?? null;
    const referrer = referredBy && user.get('referralStatus') === 'PENDING' ? await tx.get(db.collection(COL.users).doc(referredBy)) : null;
    // writes
    let wallet = Number(user.get('walletBalance') ?? 0);
    if (!earn.exists && pts > 0) {
      tx.create(earnRef, { uid, kind: 'EARN', points: pts, amount: 0, refId: orderId, note: `Order #${orderId.slice(-6).toUpperCase()}`, at: FieldValue.serverTimestamp() });
      tx.set(userRef, { loyaltyPoints: FieldValue.increment(pts) }, { merge: true });
      sent.points = pts;
    }
    if (referrer?.exists && referredBy) {
      wallet = walletWrite(tx, uid, wallet, REFERRAL.refereeBonus, 'REWARD', orderId, 'Referral reward — welcome!');
      walletWrite(tx, referredBy, Number(referrer.get('walletBalance') ?? 0), REFERRAL.bonus, 'REWARD', orderId, 'Referral reward — your friend got their first order');
      tx.set(userRef, { referralStatus: 'DONE' }, { merge: true });
      tx.set(referrer.ref, { referralCount: FieldValue.increment(1) }, { merge: true });
      tx.create(db.collection(COL.rewards).doc(`ref_${uid}`), { uid, kind: 'REFERRAL', points: 0, amount: REFERRAL.refereeBonus, refId: orderId, note: "Joined with a friend's code", at: FieldValue.serverTimestamp() });
      tx.create(db.collection(COL.rewards).doc(`refby_${uid}`), { uid: referredBy, kind: 'REFERRAL', points: 0, amount: REFERRAL.bonus, refId: orderId, note: 'A friend joined with your code', at: FieldValue.serverTimestamp() });
      sent.referral = { referrer: referredBy };
    }
  });
  if (sent.points) await notify({ audience: 'USER', uid }, rewardTexts.points(sent.points, orderId));
  if (sent.referral) {
    await notify({ audience: 'USER', uid }, rewardTexts.referral(REFERRAL.refereeBonus));
    await notify({ audience: 'USER', uid: sent.referral.referrer }, rewardTexts.referral(REFERRAL.bonus));
  }
});

/* ------------------------------------------------------------------ */
/* back in stock                                                        */
/* ------------------------------------------------------------------ */
export const onStockBack = onDocumentUpdated(`${COL.storeInventory}/{invId}`, async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after || Number(before.onHand ?? 0) > 0 || Number(after.onHand ?? 0) <= 0) return;
  const storeId = String(after.storeId);
  const productId = String(after.productId);
  const alerts = await db.collection(COL.stockAlerts).where('storeId', '==', storeId).where('productId', '==', productId).limit(500).get();
  if (alerts.empty) return;
  const name = String((await db.collection(COL.products).doc(productId).get()).get('name') ?? 'An item you wanted');
  for (const a of alerts.docs) await notify({ audience: 'USER', uid: String(a.get('uid')) }, rewardTexts.backInStock(name, productId));
  const batch = db.batch();
  for (const a of alerts.docs) batch.delete(a.ref);
  await batch.commit();
});

/* ------------------------------------------------------------------ */
/* repeat orders                                                        */
/* ------------------------------------------------------------------ */
export const saveRepeatOrder = onCall(async (req) => {
  const c = customer(req);
  const d = req.data ?? {};
  const items = (Array.isArray(d.items) ? d.items : []).map((i: { productId?: unknown; qty?: unknown }) => ({ productId: id(i?.productId, 'productId'), qty: Number(i?.qty) }));
  const every = Number(d.every) as RepeatEvery;
  const hourIst = Number(d.hourIst);
  const payment = String(d.payment) as 'COD' | 'WALLET';
  const addressId = id(d.addressId, 'addressId');
  const storeId = id(d.storeId, 'storeId');
  try {
    validateRepeat({ items, every, hourIst, payment });
  } catch (e) {
    rewardErr(e);
  }
  const user = await db.collection(COL.users).doc(c.uid).get();
  const addr = ((user.get('addresses') as { id: string; label?: string }[] | undefined) ?? []).find((a) => a.id === addressId);
  if (!addr) throw new HttpsError('invalid-argument', 'Choose a delivery address');
  const products = await db.getAll(...items.map((i: { productId: string }) => db.collection(COL.products).doc(i.productId)));
  if (products.some((p) => !p.exists)) throw new HttpsError('not-found', 'Product not found');
  const ref = d.repeatId ? db.collection(COL.repeatOrders).doc(id(d.repeatId, 'repeatId')) : db.collection(COL.repeatOrders).doc();
  if (d.repeatId) {
    const ex = await ref.get();
    if (!ex.exists || ex.get('uid') !== c.uid) throw new HttpsError('not-found', 'Repeat order not found');
  } else {
    const count = await db.collection(COL.repeatOrders).where('uid', '==', c.uid).count().get();
    if (count.data().count >= 10) throw new HttpsError('resource-exhausted', 'You can have up to 10 repeat orders');
  }
  await ref.set(
    {
      uid: c.uid,
      storeId,
      addressId,
      addressLabel: addr.label ?? null,
      items: items.map((i: { productId: string; qty: number }, n: number) => ({ ...i, name: String(products[n]!.get('name') ?? i.productId) })),
      every,
      hourIst,
      payment,
      active: true,
      nextRunMs: nextRepeatRun(Date.now(), every, hourIst),
      lastError: null,
      updatedAt: FieldValue.serverTimestamp(),
      ...(d.repeatId ? {} : { lastRunMs: null, lastOrderId: null, createdAt: FieldValue.serverTimestamp() }),
    },
    { merge: true },
  );
  return { repeatId: ref.id };
});

async function myRepeat(c: Caller, raw: unknown) {
  const ref = db.collection(COL.repeatOrders).doc(id(raw, 'repeatId'));
  const s = await ref.get();
  if (!s.exists || s.get('uid') !== c.uid) throw new HttpsError('not-found', 'Repeat order not found');
  return s;
}

export const setRepeatActive = onCall(async (req) => {
  const c = customer(req);
  const s = await myRepeat(c, req.data?.repeatId);
  if (req.data?.remove === true) await s.ref.delete();
  else {
    const active = req.data?.active === true;
    await s.ref.update({ active, ...(active ? { nextRunMs: nextRepeatRun(Date.now(), Number(s.get('every')), Number(s.get('hourIst'))) } : {}), updatedAt: FieldValue.serverTimestamp() });
  }
  return { ok: true };
});

/** Places one repeat order. The schedule always moves on, so a failure is not retried every 15 minutes. */
async function runOne(s: DocumentSnapshot, nowMs: number): Promise<{ orderId: string | null; error: string | null }> {
  const uid = String(s.get('uid'));
  const storeId = String(s.get('storeId'));
  // Claim this run first so an overlapping scheduler run cannot place it twice.
  const claimed = await db.runTransaction(async (tx) => {
    const cur = await tx.get(s.ref);
    if (!cur.exists || Number(cur.get('nextRunMs')) !== Number(s.get('nextRunMs'))) return false;
    tx.update(s.ref, { nextRunMs: advanceRepeat(Math.min(Number(cur.get('nextRunMs')), nowMs), Number(cur.get('every')), nowMs), lastRunMs: nowMs });
    return true;
  });
  if (!claimed) return { orderId: null, error: 'Already placed' };
  const store = await db.collection(COL.stores).doc(storeId).get();
  const hours = (store.get('hours') as StoreHours | undefined) ?? null;
  const slot = hours && !storeOpenAt(hours, nowMs) ? deliverySlots(hours, nowMs)[0] ?? null : null;
  const c: Caller = { uid, role: 'customer', claims: {} as Caller['claims'], isAnonymous: false };
  const user = await db.collection(COL.users).doc(uid).get();
  try {
    const out = await placeOrderFor(c, { addressId: s.get('addressId'), storeId, items: (s.get('items') as { productId: string; qty: number }[]).map((i) => ({ productId: i.productId, qty: i.qty })), paymentMethod: s.get('payment'), slot: slot ? { startMs: slot.startMs, endMs: slot.endMs } : null }, (user.get('phone') as string | null) ?? null, 'repeat');
    await s.ref.update({ lastOrderId: out!.orderId, lastError: null });
    await notify({ audience: 'USER', uid }, rewardTexts.repeatPlaced(out!.orderId));
    return { orderId: out!.orderId, error: null };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await s.ref.update({ lastError: error.slice(0, 200) });
    await notify({ audience: 'USER', uid }, rewardTexts.repeatFailed(error.slice(0, 200)));
    return { orderId: null, error };
  }
}

export const runRepeatNow = onCall({ timeoutSeconds: 60, memory: '512MiB' }, async (req) => {
  const c = customer(req);
  const s = await myRepeat(c, req.data?.repeatId);
  const r = await runOne(s, Date.now());
  if (!r.orderId) throw new HttpsError('failed-precondition', r.error ?? 'Could not place the order');
  return { orderId: r.orderId };
});

export const runRepeatOrders = onSchedule({ schedule: 'every 15 minutes', timeZone: 'Asia/Kolkata', timeoutSeconds: 300, memory: '512MiB' }, async () => {
  const now = Date.now();
  const due = await db.collection(COL.repeatOrders).where('active', '==', true).where('nextRunMs', '<=', now).limit(100).get();
  let placed = 0;
  for (const s of due.docs) if ((await runOne(s, now)).orderId) placed++;
  if (due.size) logger.info('repeat.run', { due: due.size, placed });
});
