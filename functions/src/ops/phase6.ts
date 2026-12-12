/**
 * Phase 6 — festival offers, ratings, notifications + push, devices and sign-ins.
 *
 *   savePromo / setPromoActive / deletePromo   shop owner: banners (home + once-a-day popup), sale prices, coupons
 *   setStoreHours                              shop owner: delivery hours (closed store → scheduled slots only)
 *   rateOrder                                  customer: 1–5 stars for the order and the rider, after delivery
 *   registerDevice / signOutDevice             everyone: signed-in devices, push tokens, sign out elsewhere
 *   onOrderNotify (trigger)                    order created / moved / rider assigned → bell + push
 *   onKycNotify (trigger)                      new KYC upload → compliance bell + push
 *
 * Notifications are written by the server only. Push goes through Firebase Cloud Messaging to the
 * tokens in push_tokens (the phone app and, when a web push key is set, browsers).
 */
import { createHash } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import {
  COL,
  customerOrderNotif,
  DeliveryError,
  FeedbackError,
  kycUploadedNotif,
  normaliseCouponCode,
  NOTIF_KEEP_DAYS,
  offerNotif,
  PromoError,
  ratingNotif,
  riderAssignedNotif,
  slotText,
  storeCancelledNotif,
  storeNewOrderNotif,
  validateBanner,
  validateCoupon,
  validateHours,
  validateRating,
  validateSale,
  validDeviceId,
  type NotifMessage,
  type OrderStatus,
} from '@pansari/shared';
import { adminAuth, db, writeAudit } from '../lib/admin.js';
import { caller, id, requireOperator, str, type Caller } from '../lib/model.js';
import { revokePinDevice } from './pin.js';

export function phase6Err(e: unknown): never {
  if (e instanceof PromoError || e instanceof FeedbackError || e instanceof DeliveryError) throw new HttpsError('failed-precondition', e.message, { code: e.code });
  throw e;
}

/* ------------------------------------------------------------------ */
/* notifications + push                                                 */
/* ------------------------------------------------------------------ */

export type NotifTarget = { audience: 'USER'; uid: string } | { audience: 'STORE'; storeId: string; vendorId: string } | { audience: 'ROLE'; role: string } | { audience: 'VENDOR'; vendorId: string };

const tokenId = (t: string) => createHash('sha256').update(t).digest('hex').slice(0, 40);

async function pushTokensFor(t: NotifTarget): Promise<string[]> {
  const col = db.collection(COL.pushTokens);
  if (t.audience === 'USER') return (await col.where('uid', '==', t.uid).limit(20).get()).docs.map((d) => String(d.get('token')));
  if (t.audience === 'ROLE') return (await col.where('role', '==', t.role).limit(200).get()).docs.map((d) => String(d.get('token')));
  if (t.audience === 'STORE') {
    const snap = await col.where('vendorId', '==', t.vendorId).limit(500).get();
    return snap.docs
      .filter((d) => {
        const role = d.get('role');
        const ids = (d.get('storeIds') as string[] | undefined) ?? [];
        return (role === 'seller' && (ids.length === 0 || ids.includes(t.storeId))) || (role === 'staff' && ids.includes(t.storeId));
      })
      .map((d) => String(d.get('token')));
  }
  return [];
}

async function sendPush(t: NotifTarget, m: NotifMessage) {
  const messaging = getMessaging();
  const data = { link: m.link ?? '/', kind: m.kind };
  const common = {
    notification: { title: m.title, body: m.body },
    data,
    android: { priority: 'high' as const, notification: { channelId: m.kind === 'OFFER' ? 'offers' : 'orders', sound: 'default' } },
    apns: { payload: { aps: { sound: 'default' } } },
    webpush: { fcmOptions: { link: m.link ?? '/' } },
  };
  if (t.audience === 'VENDOR') {
    await messaging.send({ ...common, topic: 'offers' }).catch((e) => logger.warn('push.topic.failed', { e: String(e) }));
    return;
  }
  const tokens = [...new Set(await pushTokensFor(t))];
  if (!tokens.length) return;
  for (let i = 0; i < tokens.length; i += 500) {
    const batch = tokens.slice(i, i + 500);
    const res = await messaging.sendEachForMulticast({ ...common, tokens: batch });
    const dead = res.responses
      .map((r, k) => (!r.success && ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument'].includes(r.error?.code ?? '') ? batch[k]! : null))
      .filter((x): x is string => !!x);
    await Promise.all(dead.map((tok) => db.collection(COL.pushTokens).doc(tokenId(tok)).delete().catch(() => undefined)));
  }
}

/** Writes a bell notification and sends a push. Never throws (a failed notification must not break an order). */
export async function notify(t: NotifTarget, m: NotifMessage | null): Promise<void> {
  if (!m) return;
  try {
    const now = Date.now();
    await db.collection(COL.notifications).add({
      audience: t.audience,
      uid: t.audience === 'USER' ? t.uid : null,
      vendorId: t.audience === 'STORE' || t.audience === 'VENDOR' ? t.vendorId : null,
      storeId: t.audience === 'STORE' ? t.storeId : null,
      role: t.audience === 'ROLE' ? t.role : null,
      kind: m.kind,
      title: m.title,
      body: m.body,
      link: m.link,
      atMs: now,
      at: FieldValue.serverTimestamp(),
      // TTL policy on expireAt removes old notifications (gcloud firestore fields ttls update expireAt …)
      expireAt: Timestamp.fromMillis(now + NOTIF_KEEP_DAYS * 86_400_000),
    });
    await sendPush(t, m);
  } catch (e) {
    logger.error('notify.failed', { audience: t.audience, title: m.title, e: String(e) });
  }
}

/* ------------------------------------------------------------------ */
/* order + KYC triggers                                                 */
/* ------------------------------------------------------------------ */

const PAY_LABEL: Record<string, string> = { COD: 'Cash on delivery', WALLET: 'Wallet', UPI_INTENT: 'UPI', CARD: 'Card' };

export const onOrderNotify = onDocumentWritten(`${COL.orders}/{orderId}`, async (event) => {
  const before = event.data?.before.exists ? event.data.before.data()! : null;
  const after = event.data?.after.exists ? event.data.after.data()! : null;
  if (!after || after.channel !== 'ONLINE') return;
  const orderId = event.params.orderId;
  const storeId = String(after.storeId);
  const vendorId = String(after.vendorId);
  const storeName = String((await db.collection(COL.stores).doc(storeId).get()).get('name') ?? 'The shop');
  const tip = Number(after.tip ?? 0);
  const grand = Number(after.totals?.grandTotal ?? 0);
  const slot = after.slot as { startMs: number; endMs: number } | null | undefined;
  const slotLabel = slot ? slotText(slot, Date.now()) : null;
  const jobs: Promise<void>[] = [];

  if (!before) {
    jobs.push(notify({ audience: 'STORE', storeId, vendorId }, storeNewOrderNotif({ orderId, grandTotal: grand + tip, items: (after.lines ?? []).length, paymentLabel: PAY_LABEL[after.payment?.method] ?? 'Paid', slotLabel })));
  } else if (before.status !== after.status) {
    const to = after.status as OrderStatus;
    const history = (after.statusHistory as { status: string }[] | undefined) ?? [];
    const skip = to === 'OUT_FOR_DELIVERY' && history.some((h) => h.status === 'HANDED_TO_RIDER');
    if (!skip) {
      const refunded = after.payment?.status === 'REFUNDED' ? grand + tip : 0;
      jobs.push(notify({ audience: 'USER', uid: String(after.customerUid) }, customerOrderNotif(to, { orderId, storeName, refunded, slotLabel })));
    }
    const last = history.at(-1) as { by?: string } | undefined;
    if (to === 'CANCELLED' && last?.by === after.customerUid) jobs.push(notify({ audience: 'STORE', storeId, vendorId }, storeCancelledNotif(orderId)));
  }
  if (after.riderUid && after.riderUid !== before?.riderUid) {
    const cod = after.payment?.method === 'COD' && after.payment?.status !== 'PAID' ? grand + tip : 0;
    jobs.push(notify({ audience: 'USER', uid: String(after.riderUid) }, riderAssignedNotif({ orderId, storeName, cod })));
  }
  await Promise.all(jobs);
});

const DOC_LABEL: Record<string, string> = { DRIVING_LICENSE: 'a driving licence', VEHICLE_RC: 'a vehicle RC', AADHAAR_MASKED: 'a masked Aadhaar', GSTIN_CERT: 'the GST certificate', FSSAI_LICENSE: 'the FSSAI licence', PAN: 'a PAN card', CANCELLED_CHEQUE: 'a cancelled cheque' };

export const onKycNotify = onDocumentCreated(`${COL.kycDocuments}/{docId}`, async (event) => {
  const d = event.data;
  if (!d) return;
  await notify({ audience: 'ROLE', role: 'compliance' }, kycUploadedNotif({ ownerName: (d.get('ownerName') as string | null) ?? null, docLabel: DOC_LABEL[String(d.get('docType'))] ?? 'a document' }));
});

/* ------------------------------------------------------------------ */
/* promotions                                                           */
/* ------------------------------------------------------------------ */

function ownerVendor(c: Caller, raw: unknown): string {
  if (c.role === 'seller' && c.claims.vendorId && !(c.claims.storeIds?.length)) return c.claims.vendorId;
  if (c.role === 'super_admin') return id(raw ?? 'V1', 'vendorId');
  throw new HttpsError('permission-denied', 'Only the shop owner can change offers');
}

const PROMO_COL = { banner: COL.banners, sale: COL.sales, coupon: COL.coupons } as const;
type PromoKind = keyof typeof PROMO_COL;
const kindOf = (v: unknown): PromoKind => {
  if (v === 'banner' || v === 'sale' || v === 'coupon') return v;
  throw new HttpsError('invalid-argument', 'Bad offer type');
};

export const savePromo = onCall(async (req) => {
  const c = caller(req);
  const d = (req.data ?? {}) as { kind?: string; input?: Record<string, unknown>; vendorId?: string };
  const kind = kindOf(d.kind);
  const vendorId = ownerVendor(c, d.vendorId);
  const input = (d.input ?? {}) as Record<string, unknown> & { notify?: boolean };
  const now = Date.now();
  try {
    if (kind === 'banner') {
      const bid = input.bannerId ? id(input.bannerId, 'bannerId') : null;
      const ref = bid ? db.collection(COL.banners).doc(bid) : db.collection(COL.banners).doc();
      const prev = bid ? await ref.get() : null;
      if (bid && (!prev?.exists || prev.get('vendorId') !== vendorId)) throw new HttpsError('not-found', 'Banner not found');
      const v = validateBanner(input as never, prev?.exists ? Math.min(now, Number(prev.get('startsMs'))) : now);
      if (v.storeId) {
        const s = await db.collection(COL.stores).doc(v.storeId).get();
        if (!s.exists || s.get('vendorId') !== vendorId) throw new HttpsError('invalid-argument', 'Pick one of your stores');
      }
      const doc = { ...v, vendorId, createdMs: prev?.exists ? Number(prev.get('createdMs')) : now, updatedAt: FieldValue.serverTimestamp() };
      await ref.set(doc);
      await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: bid ? 'promo.banner.update' : 'promo.banner.create', target: { collection: COL.banners, id: ref.id }, after: { title: v.title, placement: v.placement, endsMs: v.endsMs } });
      if (input.notify === true) await notify({ audience: 'VENDOR', vendorId }, offerNotif({ title: v.title, subtitle: v.subtitle, code: v.target?.kind === 'coupon' ? v.target.code : null }));
      return { ...v, bannerId: ref.id, vendorId, createdMs: doc.createdMs };
    }
    if (kind === 'sale') {
      const sid = input.saleId ? id(input.saleId, 'saleId') : null;
      const ref = sid ? db.collection(COL.sales).doc(sid) : db.collection(COL.sales).doc();
      const prev = sid ? await ref.get() : null;
      if (sid && (!prev?.exists || prev.get('vendorId') !== vendorId)) throw new HttpsError('not-found', 'Sale not found');
      const v = validateSale(input as never, prev?.exists ? Math.min(now, Number(prev.get('startsMs'))) : now);
      if (v.productIds.length) {
        const prods = await db.getAll(...v.productIds.map((p) => db.collection(COL.products).doc(p)));
        if (prods.some((p) => !p.exists || p.get('vendorId') !== vendorId)) throw new HttpsError('invalid-argument', 'Pick products from your own catalogue');
      }
      const doc = { ...v, vendorId, createdMs: prev?.exists ? Number(prev.get('createdMs')) : now, updatedAt: FieldValue.serverTimestamp() };
      await ref.set(doc);
      await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: sid ? 'promo.sale.update' : 'promo.sale.create', target: { collection: COL.sales, id: ref.id }, after: { name: v.name, percentOff: v.percentOff, category: v.category, products: v.productIds.length } });
      return { ...v, saleId: ref.id, vendorId, createdMs: doc.createdMs };
    }
    const code = normaliseCouponCode(String(input.code ?? ''));
    const ref = db.collection(COL.coupons).doc(`${vendorId}_${code || '_'}`);
    const prev = await ref.get();
    const v = validateCoupon(input as never, prev.exists ? Math.min(now, Number(prev.get('startsMs'))) : now);
    const doc = { ...v, vendorId, usedCount: prev.exists ? Number(prev.get('usedCount') ?? 0) : 0, createdMs: prev.exists ? Number(prev.get('createdMs')) : now, updatedAt: FieldValue.serverTimestamp() };
    await ref.set(doc);
    await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: prev.exists ? 'promo.coupon.update' : 'promo.coupon.create', target: { collection: COL.coupons, id: ref.id }, after: { kind: v.kind, value: v.value, minOrder: v.minOrder } });
    if (input.notify === true && v.visible) await notify({ audience: 'VENDOR', vendorId }, offerNotif({ title: v.title, subtitle: null, code: v.code }));
    const { updatedAt: _u, ...out } = doc;
    return out;
  } catch (e) {
    phase6Err(e);
  }
});

async function promoRef(c: Caller, data: { kind?: unknown; id?: unknown; vendorId?: unknown }) {
  const kind = kindOf(data.kind);
  const vendorId = ownerVendor(c, data.vendorId);
  const raw = str(data.id, 80, 'id');
  const docId = kind === 'coupon' ? `${vendorId}_${normaliseCouponCode(raw)}` : id(raw, 'id');
  const ref = db.collection(PROMO_COL[kind]).doc(docId);
  const s = await ref.get();
  if (!s.exists || s.get('vendorId') !== vendorId) throw new HttpsError('not-found', 'Not found');
  return { kind, ref };
}

export const setPromoActive = onCall(async (req) => {
  const c = caller(req);
  const { kind, ref } = await promoRef(c, req.data ?? {});
  const active = req.data?.active === true;
  await ref.update({ active, updatedAt: FieldValue.serverTimestamp() });
  await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: `promo.${kind}.${active ? 'on' : 'off'}`, target: { collection: PROMO_COL[kind], id: ref.id }, after: { active } });
  return { ok: true };
});

export const deletePromo = onCall(async (req) => {
  const c = caller(req);
  const { kind, ref } = await promoRef(c, req.data ?? {});
  await ref.delete();
  await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: `promo.${kind}.delete`, target: { collection: PROMO_COL[kind], id: ref.id } });
  return { ok: true };
});

export const setStoreHours = onCall(async (req) => {
  const c = caller(req);
  const storeId = id(req.data?.storeId, 'storeId');
  const s = await db.collection(COL.stores).doc(storeId).get();
  if (!s.exists) throw new HttpsError('not-found', 'Store not found');
  requireOperator(c, storeId, String(s.get('vendorId')), { sellerOnly: true });
  let hours;
  try {
    const h = req.data?.hours ?? {};
    hours = validateHours({ openMin: Number(h.openMin), closeMin: Number(h.closeMin) });
  } catch (e) {
    phase6Err(e);
  }
  await s.ref.update({ hours, updatedAt: FieldValue.serverTimestamp() });
  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* ratings                                                              */
/* ------------------------------------------------------------------ */

export const rateOrder = onCall(async (req) => {
  const c = caller(req);
  if (c.role !== 'customer' || c.isAnonymous) throw new HttpsError('permission-denied', 'Sign in to rate your order');
  const orderId = id(req.data?.orderId, 'orderId');
  const orderRef = db.collection(COL.orders).doc(orderId);
  let out: { storeId: string; vendorId: string; stars: number; comment: string | null } | null = null;
  try {
    out = await db.runTransaction(async (tx) => {
      const o = await tx.get(orderRef);
      if (!o.exists || o.get('customerUid') !== c.uid) throw new HttpsError('not-found', 'Order not found');
      const riderUid = (o.get('riderUid') as string | null) ?? null;
      const riderSnap = riderUid ? await tx.get(db.collection(COL.riders).doc(riderUid)) : null;
      const r = validateRating({ orderId, stars: req.data?.stars, riderStars: req.data?.riderStars ?? null, tags: Array.isArray(req.data?.tags) ? req.data.tags : [], comment: typeof req.data?.comment === 'string' ? req.data.comment : null }, { status: String(o.get('status')), rated: !!o.get('rating'), hadRider: !!riderUid }, Date.now());
      const rating = { stars: r.stars, riderStars: r.riderStars, tags: r.tags, comment: r.comment, atMs: r.atMs };
      tx.update(orderRef, { rating, updatedAt: FieldValue.serverTimestamp() });
      tx.create(db.collection(COL.ratings).doc(orderId), {
        ...rating,
        vendorId: o.get('vendorId'),
        storeId: o.get('storeId'),
        riderUid,
        riderName: riderSnap?.get('name') ?? null,
        customerUid: c.uid,
        customerName: o.get('customerName') ?? null,
        at: FieldValue.serverTimestamp(),
      });
      if (riderUid && r.riderStars) tx.set(db.collection(COL.riders).doc(riderUid), { ratingSum: FieldValue.increment(r.riderStars), ratingCount: FieldValue.increment(1) }, { merge: true });
      return { storeId: String(o.get('storeId')), vendorId: String(o.get('vendorId')), stars: r.stars, comment: r.comment };
    });
  } catch (e) {
    phase6Err(e);
  }
  if (out) await notify({ audience: 'STORE', storeId: out.storeId, vendorId: out.vendorId }, ratingNotif({ orderId, stars: out.stars, comment: out.comment }));
  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* devices, push tokens, sign-ins                                       */
/* ------------------------------------------------------------------ */

export const registerDevice = onCall(async (req) => {
  const c = caller(req);
  if (c.isAnonymous) return { revoked: false };
  const d = req.data ?? {};
  if (!validDeviceId(d.deviceId)) throw new HttpsError('invalid-argument', 'Bad device id');
  const platform = d.platform === 'android' || d.platform === 'ios' ? d.platform : 'web';
  const label = str(d.label, 80, 'label').replace(/[^\p{L}\p{N} .,()'-]/gu, '').slice(0, 60) || 'Device';
  const pushToken = typeof d.pushToken === 'string' && d.pushToken.length > 20 && d.pushToken.length < 4096 ? d.pushToken : null;
  const now = Date.now();
  const ref = db.collection(COL.users).doc(c.uid).collection(COL.devices).doc(d.deviceId);
  const prev = await ref.get();
  // A login is only recorded for a fresh OTP sign-in (token issued in the last 10 minutes).
  const authTime = Number((req.auth?.token as { auth_time?: number } | undefined)?.auth_time ?? 0) * 1000;
  const isLogin = d.isLogin === true && now - authTime < 10 * 60_000;
  if (prev.exists && prev.get('revokedMs') && !isLogin) return { revoked: true };
  await ref.set({ label, platform, createdMs: prev.exists ? Number(prev.get('createdMs')) : now, lastActiveMs: now, revokedMs: null, hasPush: !!pushToken }, { merge: true });
  if (pushToken) {
    await db.collection(COL.pushTokens).doc(tokenId(pushToken)).set({ token: pushToken, uid: c.uid, deviceId: d.deviceId, role: c.role, vendorId: c.claims.vendorId ?? null, storeIds: c.claims.storeIds ?? [], platform, updatedAt: FieldValue.serverTimestamp() });
    if (c.role === 'customer') await getMessaging().subscribeToTopic([pushToken], 'offers').catch((e) => logger.warn('push.subscribe.failed', { e: String(e) }));
  }
  if (isLogin) {
    const u = await adminAuth.getUser(c.uid).catch(() => null);
    await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: 'auth.login', target: { collection: COL.users, id: c.uid }, after: { device: label, name: u?.displayName ?? null, platform }, vendorId: c.claims.vendorId ?? null, ip: req.rawRequest?.ip ?? null });
  }
  return { revoked: false };
});

async function dropDevice(uid: string, deviceId: string) {
  await revokePinDevice(uid, deviceId);
  await db.collection(COL.users).doc(uid).collection(COL.devices).doc(deviceId).set({ revokedMs: Date.now(), hasPush: false }, { merge: true });
  const toks = await db.collection(COL.pushTokens).where('uid', '==', uid).where('deviceId', '==', deviceId).get();
  await Promise.all(toks.docs.map((t) => t.ref.delete()));
}

export const signOutDevice = onCall(async (req) => {
  const c = caller(req);
  if (c.isAnonymous) throw new HttpsError('permission-denied', 'Sign in first');
  if (req.data?.all === true) {
    const devs = await db.collection(COL.users).doc(c.uid).collection(COL.devices).get();
    await Promise.all(devs.docs.map((d) => dropDevice(c.uid, d.id)));
    await revokePinDevice(c.uid, null);
    // Ends every session: refresh tokens stop working; ID tokens expire within the hour.
    await adminAuth.revokeRefreshTokens(c.uid);
    await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: 'auth.signed_out_everywhere', target: { collection: COL.users, id: c.uid }, vendorId: c.claims.vendorId ?? null });
    return { ok: true };
  }
  if (!validDeviceId(req.data?.deviceId)) throw new HttpsError('invalid-argument', 'Bad device id');
  const ref = db.collection(COL.users).doc(c.uid).collection(COL.devices).doc(req.data.deviceId);
  const s = await ref.get();
  if (!s.exists) throw new HttpsError('not-found', 'Device not found');
  await dropDevice(c.uid, s.id);
  await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: 'auth.device_signed_out', target: { collection: COL.users, id: c.uid }, after: { device: s.get('label') }, vendorId: c.claims.vendorId ?? null });
  return { ok: true };
});
