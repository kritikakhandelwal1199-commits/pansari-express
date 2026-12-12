#!/usr/bin/env node
/**
 * Clears the pitch demo off the LIVE project before real customers order. Run in Google Cloud Shell:
 *   cd ~/pansari-express && git pull && GOOGLE_CLOUD_QUOTA_PROJECT=pansari-express node scripts/clean-live-demo.mjs
 *
 * DRY RUN by default: prints what it would remove and changes nothing.
 *   --confirm                  really remove it (asks you to type the project name first)
 *   --catalogue                also remove the sample products, their stock and recalls
 *                              (leave this off if you are editing the sample products into real ones)
 *   --include-other-accounts   go ahead even if accounts other than the demo logins placed orders or used
 *                              the wallet (their test activity is removed too; their accounts and roles stay)
 *
 * Removes: the 8 demo logins (test numbers + their accounts, profiles, rider records, KYC files, PIN sign-in
 * records) and ALL shop
 * activity — orders, bills, invoice/credit-note/PO number series, stock ledger, wallet, khata, rider cash,
 * payouts, tickets, hygiene checks, ratings, returns, rewards, notifications, purchases, expenses, attendance.
 * Keeps: the business, stores, delivery zones, GST master, banners/sales/coupons, real people and their roles,
 * the audit log and the super-admin setup. Wallet, points, rider cash and supplier balances are set back to 0.
 *
 * Invoice numbers start again from 1 afterwards. That is right only if none of the demo bills were ever
 * reported to GST (they should not have been).
 */
import { createInterface } from 'node:readline/promises';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { COL, DEMO_PRODUCTS } from '@pansari/shared';
import { DEMO_TEAM, updateTestNumbers } from './demo-team.mjs';

const PROJECT = process.env.PANSARI_PROJECT || 'pansari-express';
const BUCKET = process.env.PANSARI_BUCKET || `${PROJECT}.firebasestorage.app`;
const EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const args = new Set(process.argv.slice(2));
const CONFIRM = args.has('--confirm');
const CATALOGUE = args.has('--catalogue');
const OTHERS_OK = args.has('--include-other-accounts');

initializeApp({ ...(EMULATOR ? {} : { credential: applicationDefault() }), projectId: PROJECT, storageBucket: BUCKET });
const auth = getAuth();
const db = getFirestore();
const bucket = getStorage().bucket();
const log = (...a) => console.log('•', ...a);

/** Everything a shop does day to day. Emptied completely: nothing here is real until customers order. */
const ACTIVITY = [
  COL.orders, COL.orderSecrets, COL.invoices, COL.counters, COL.stockLedger, COL.tempCarts, COL.walletTxns,
  COL.riderCash, COL.supportTickets, COL.complianceChecks, COL.payouts, COL.khataAccounts, COL.khataEntries,
  COL.couponUses, COL.ratings, COL.notifications, COL.returns, COL.creditNotes, COL.rewards, COL.stockAlerts,
  COL.repeatOrders, COL.purchaseOrders, COL.supplierBills, COL.supplierPayments, COL.expenses, COL.saleRefs,
  COL.attendance, COL.paymentSessions, COL.webhookEvents,
];
/** Files that belong to deleted activity (whole folders). kyc/ is handled per demo person. */
const ACTIVITY_FILES = ['pod/', 'invoices/', 'support/'];

/* ---------------- 1. who is demo ---------------- */
const demo = [];
for (const t of DEMO_TEAM) {
  const u = await auth.getUserByPhoneNumber(t.phone).catch(() => null);
  demo.push({ ...t, uid: u?.uid ?? null });
}
const demoUids = new Set(demo.map((d) => d.uid).filter(Boolean));
log(`demo logins with an account: ${demoUids.size} of ${DEMO_TEAM.length}`);

/* ---------------- 2. guard: activity by anyone else ---------------- */
const others = new Map(); // uid -> { orders, walletTxns }
const bump = (uid, k) => { if (!uid || demoUids.has(uid)) return; const o = others.get(uid) ?? { orders: 0, walletTxns: 0 }; o[k]++; others.set(uid, o); };
for (const d of (await db.collection(COL.orders).select('customerUid').get()).docs) bump(d.get('customerUid'), 'orders');
for (const d of (await db.collection(COL.walletTxns).select('uid').get()).docs) bump(d.get('uid'), 'walletTxns');
if (others.size) {
  console.log('\nAccounts that are NOT demo logins have activity (it will be removed with the rest):');
  for (const [uid, o] of others) {
    const u = await auth.getUser(uid).catch(() => null);
    const who = u?.phoneNumber ? `…${u.phoneNumber.slice(-4)}` : u ? 'walk-in guest' : 'deleted account';
    console.log(`  ${who.padEnd(16)} ${String(u?.customClaims?.role ?? 'customer').padEnd(12)} orders ${o.orders}, wallet entries ${o.walletTxns}`);
  }
}

/* ---------------- 3. what would go ---------------- */
const count = async (q) => (await q.count().get()).data().count;
const plan = [];
for (const c of ACTIVITY) plan.push({ what: c, n: await count(db.collection(c)) });
const demoProfiles = (await Promise.all([...demoUids].map((uid) => db.collection(COL.users).doc(uid).get()))).filter((s) => s.exists).length;
const demoRiders = (await Promise.all([...demoUids].map((uid) => db.collection(COL.riders).doc(uid).get()))).filter((s) => s.exists).length;
const byUid = async (col, field) => {
  const out = [];
  for (const uid of demoUids) out.push(...(await db.collection(col).where(field, '==', uid).get()).docs);
  return out;
};
const demoKyc = await byUid(COL.kycDocuments, 'ownerUid');
const demoPush = await byUid(COL.pushTokens, 'uid');
const demoReferral = await byUid(COL.referralCodes, 'uid');
// PIN sign-in secrets: a demo phone with a saved PIN could otherwise keep signing in after the test numbers go.
const demoPins = (await Promise.all([...demoUids].map((uid) => db.collection(COL.authPins).doc(uid).get()))).filter((s) => s.exists);
const demoDevices = await byUid(COL.authDevices, 'uid');
const demoCodes = await byUid(COL.authCodes, 'uid');
plan.push({ what: 'demo profiles (users)', n: demoProfiles }, { what: 'demo rider records', n: demoRiders }, { what: 'demo KYC documents', n: demoKyc.length }, { what: 'demo push tokens', n: demoPush.length }, { what: 'demo referral codes', n: demoReferral.length }, { what: 'demo PIN sign-in records', n: demoPins.length + demoDevices.length + demoCodes.length });

const files = async (prefix) => (EMULATOR && !process.env.FIREBASE_STORAGE_EMULATOR_HOST ? [] : (await bucket.getFiles({ prefix }).catch(() => [[]]))[0]);
const fileSets = [];
for (const p of ACTIVITY_FILES) fileSets.push({ what: `files ${p}`, list: await files(p) });
for (const uid of demoUids) fileSets.push({ what: `files kyc/<demo>/`, list: await files(`kyc/${uid}/`) });
const fileCount = (w) => fileSets.filter((f) => f.what === w).reduce((n, f) => n + f.list.length, 0);
for (const w of [...new Set(fileSets.map((f) => f.what))]) plan.push({ what: w, n: fileCount(w) });

const sampleIds = new Set(DEMO_PRODUCTS.map((p) => p.productId));
let sampleProducts = [], sampleInventory = [], recalls = [];
if (CATALOGUE) {
  sampleProducts = (await db.collection(COL.products).get()).docs.filter((d) => sampleIds.has(d.id));
  sampleInventory = (await db.collection(COL.storeInventory).get()).docs.filter((d) => sampleIds.has(d.get('productId')));
  recalls = (await db.collection(COL.recalls).get()).docs;
  plan.push({ what: 'sample products', n: sampleProducts.length }, { what: 'sample stock rows (+ batches)', n: sampleInventory.length }, { what: COL.recalls, n: recalls.length });
}
const demoSeedFlag = await db.collection(COL.platformConfig).doc('demo_seed').get();

console.log(`\n${CONFIRM ? 'Removing' : 'Would remove'} from ${PROJECT}${EMULATOR ? ' (emulator)' : ''}:`);
for (const p of plan) if (p.n) console.log(`  ${String(p.n).padStart(6)}  ${p.what}`);
console.log(`  ${String(demoUids.size).padStart(6)}  demo sign-in accounts + their test numbers`);
console.log('Then sets wallet, points, rider cash/earnings and supplier totals back to 0 for everyone kept.');
if (!CATALOGUE) console.log('Sample products and stock stay (add --catalogue to remove them too).');
if (!CONFIRM) { console.log('\nDry run: nothing changed. Add --confirm to do it.'); process.exit(0); }
if (others.size && !OTHERS_OK) { console.log('\nStopped: other accounts have activity (listed above). Add --include-other-accounts if that is test activity too.'); process.exit(1); }

if (!EMULATOR || process.stdin.isTTY) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const typed = (await rl.question(`\nThis cannot be undone. Type ${PROJECT} to continue: `)).trim();
  rl.close();
  if (typed !== PROJECT) { console.log('Not confirmed. Nothing changed.'); process.exit(1); }
}

/* ---------------- 4. remove ---------------- */
// Logins first, so nobody can sign in as a demo person while the rest is cleared.
if (!EMULATOR) {
  const left = await updateTestNumbers(PROJECT, (await applicationDefault().getAccessToken()).access_token, (n) => DEMO_TEAM.forEach((t) => delete n[t.phone]));
  log(`test numbers removed (${left} other test number(s) left)`);
}
for (const uid of demoUids) await auth.deleteUser(uid);
log(`demo accounts deleted: ${demoUids.size}`);

for (const c of ACTIVITY) await db.recursiveDelete(db.collection(c));
log(`activity cleared: ${ACTIVITY.length} collections`);

for (const uid of demoUids) {
  await db.recursiveDelete(db.collection(COL.users).doc(uid)); // + devices, wishlist
  await db.collection(COL.riders).doc(uid).delete();
}
const w = db.bulkWriter();
for (const d of [...demoKyc, ...demoPush, ...demoReferral, ...demoPins, ...demoDevices, ...demoCodes]) w.delete(d.ref);
if (demoSeedFlag.exists) w.delete(demoSeedFlag.ref);
await w.close();
log('demo profiles, riders, KYC records, push tokens, referral codes and PIN sign-in records removed');

for (const f of fileSets) await Promise.all(f.list.map((x) => x.delete().catch(() => undefined)));
log(`files removed: ${fileSets.reduce((n, f) => n + f.list.length, 0)}`);

if (CATALOGUE) {
  for (const d of sampleInventory) await db.recursiveDelete(d.ref); // + batches
  const cw = db.bulkWriter();
  for (const d of [...sampleProducts, ...recalls]) cw.delete(d.ref);
  await cw.close();
  log(`sample catalogue removed: ${sampleProducts.length} products, ${sampleInventory.length} stock rows`);
}

// Balances that pointed at the deleted ledgers.
const rw = db.bulkWriter();
for (const d of (await db.collection(COL.users).get()).docs) rw.set(d.ref, { walletBalance: 0, loyaltyPoints: 0 }, { merge: true });
for (const d of (await db.collection(COL.riders).get()).docs) rw.set(d.ref, { codCashInHand: 0, earningsBalance: 0, activeOrderIds: [] }, { merge: true });
for (const d of (await db.collection(COL.suppliers).get()).docs) rw.set(d.ref, { billsTotal: 0, paidTotal: 0 }, { merge: true });
await rw.close();
log('wallet, points, rider cash and supplier totals set to 0');

console.log('\nDone. Check with: node scripts/audit-live.mjs');
process.exit(0);
