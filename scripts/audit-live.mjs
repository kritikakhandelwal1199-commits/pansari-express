#!/usr/bin/env node
/**
 * READ-ONLY usage + security audit of the LIVE project. Changes nothing. Run in Google Cloud Shell:
 *   cd ~/pansari-express && GOOGLE_CLOUD_QUOTA_PROJECT=pansari-express node scripts/audit-live.mjs
 * Prints: sign-ins (who, how many, test numbers still active), data volumes, last 7 days of activity,
 * recent audit log, auth settings (test numbers, SMS region, anonymous), and API key restrictions.
 * Phone numbers are shown with only the last 4 digits.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const PROJECT = 'pansari-express';
initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const auth = getAuth();
const db = getFirestore();
const mask = (p) => (p ? `…${String(p).slice(-4)}` : '-');
const day = (ms) => (ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '-');
const h = async () => ({ Authorization: `Bearer ${(await applicationDefault().getAccessToken()).access_token}`, 'x-goog-user-project': PROJECT });
const out = (t) => console.log(`\n=== ${t} ===`);

/* ---- users ---- */
out('Sign-in accounts');
const users = [];
let page;
do {
  const r = await auth.listUsers(1000, page);
  users.push(...r.users);
  page = r.pageToken;
} while (page);
const cfg = await (await fetch(`https://identitytoolkit.googleapis.com/admin/v2/projects/${PROJECT}/config`, { headers: await h() })).json();
const testNums = Object.keys(cfg.signIn?.phoneNumber?.testPhoneNumbers ?? {});
const anon = users.filter((u) => u.providerData.length === 0);
const phone = users.filter((u) => u.phoneNumber);
console.log(`total ${users.length} · phone ${phone.length} · anonymous (walk-in guests) ${anon.length}`);
console.log(`test numbers with a fixed code still active: ${testNums.length}${testNums.length ? ' → ' + testNums.map(mask).join(', ') : ''}`);
const real = phone.filter((u) => !testNums.includes(u.phoneNumber));
console.log(`real phone accounts: ${real.length}`);
for (const u of [...phone].sort((a, b) => Date.parse(b.metadata.lastSignInTime || 0) - Date.parse(a.metadata.lastSignInTime || 0)))
  console.log(`  ${mask(u.phoneNumber).padEnd(6)} ${(u.customClaims?.role ?? 'customer').padEnd(12)} ${testNums.includes(u.phoneNumber) ? 'TEST' : 'real'}  created ${day(Date.parse(u.metadata.creationTime))}  last sign-in ${day(Date.parse(u.metadata.lastSignInTime))}  ${u.disabled ? 'DISABLED' : ''}`);
const admins = users.filter((u) => u.customClaims?.role === 'super_admin');
console.log(`super admins: ${admins.map((u) => mask(u.phoneNumber)).join(', ') || 'none'}`);

/* ---- data volumes ---- */
out('Data in the database');
const cols = ['stores', 'products', 'store_inventory', 'orders', 'invoices', 'users', 'riders', 'support_tickets', 'kyc_documents', 'compliance_checks', 'wallet_txns', 'payouts', 'recalls', 'temp_carts', 'audit_logs'];
for (const c of cols) {
  const n = (await db.collection(c).count().get()).data().count;
  console.log(`  ${c.padEnd(18)} ${n}`);
}

/* ---- last 7 days ---- */
out('Last 7 days');
const since = Timestamp.fromMillis(Date.now() - 7 * 864e5);
const orders = await db.collection('orders').where('createdAt', '>=', since).get().catch(() => null);
if (orders) {
  const by = {};
  let total = 0;
  for (const d of orders.docs) {
    const k = `${d.get('channel') ?? '?'} ${d.get('status') ?? '?'} ${d.get('payment.method') ?? ''}`;
    by[k] = (by[k] ?? 0) + 1;
    total += Number(d.get('totals.grandTotal') ?? 0);
  }
  console.log(`orders ${orders.size} · value ₹${(total / 100).toFixed(2)}`);
  for (const [k, n] of Object.entries(by)) console.log(`  ${k}: ${n}`);
}
const topups = await db.collection('wallet_txns').where('kind', '==', 'TOPUP').get().catch(() => null);
if (topups) console.log(`wallet top-ups in test mode (no real money): ${topups.size} · ₹${(topups.docs.reduce((s, d) => s + Number(d.get('amount') ?? 0), 0) / 100).toFixed(2)}`);

/* ---- audit log ---- */
out('Audit log (latest 20)');
const logs = await db.collection('audit_logs').orderBy('at', 'desc').limit(20).get().catch(async () => db.collection('audit_logs').limit(20).get());
const roleOf = new Map(users.map((u) => [u.uid, `${u.customClaims?.role ?? (u.phoneNumber ? 'customer' : 'guest')} ${mask(u.phoneNumber)}`]));
for (const d of logs.docs) {
  const x = d.data();
  const at = x.at?.toMillis?.();
  console.log(`  ${day(at)}  ${(x.action ?? '?').padEnd(26)} by ${x.actorUid === 'system' ? 'system' : roleOf.get(x.actorUid) ?? x.actorRole ?? '?'}`);
}

/* ---- auth settings ---- */
out('Auth settings');
console.log(`phone sign-in: ${cfg.signIn?.phoneNumber?.enabled} · anonymous: ${cfg.signIn?.anonymous?.enabled} · email: ${cfg.signIn?.email?.enabled ?? false}`);
console.log(`SMS region policy: ${JSON.stringify(cfg.smsRegionConfig ?? 'none (all countries)')}`);
console.log(`authorized domains: ${(cfg.authorizedDomains ?? []).join(', ')}`);

/* ---- API keys ---- */
out('API keys');
const keys = await (await fetch(`https://apikeys.googleapis.com/v2/projects/${PROJECT}/locations/global/keys`, { headers: await h() })).json();
for (const k of keys.keys ?? []) {
  const r = k.restrictions ?? {};
  const how = r.browserKeyRestrictions ? `websites: ${r.browserKeyRestrictions.allowedReferrers.join(', ')}` : r.androidKeyRestrictions ? 'android apps' : r.iosKeyRestrictions ? 'ios apps' : 'NO app restriction';
  console.log(`  ${k.displayName}: ${how}; APIs: ${(r.apiTargets ?? []).map((t) => t.service).join(', ') || 'ALL'}`);
}
if (keys.error) console.log(`  (could not read: ${keys.error.message})`);
console.log('\nAUDIT-DONE');
