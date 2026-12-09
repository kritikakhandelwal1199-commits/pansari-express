/**
 * Phase 5 · Khata (udhaar) — customer credit kept by the shop.
 *   saveKhataAccount   seller/staff: open a khata (name, mobile, limit, opening dues) or edit name/limit/note
 *   recordKhataPayment seller/staff: money received against the khata (cash / UPI at the counter)
 * Credit sales are written by commitSale (payment method KHATA) in the same transaction as the bill.
 * Both collections are server-written only; rules let the shop and the customer (same mobile) read.
 */
import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { COL, KHATA_MAX, khataAccountId, KhataError, planKhataCharge, planKhataPayment, validateKhataAccount } from '@pansari/shared';
import { db, writeAudit } from '../lib/admin.js';
import { caller, id, str, tsToMs, type Caller } from '../lib/model.js';

export function khataErr(e: unknown): never {
  if (e instanceof KhataError) throw new HttpsError(e.code === 'OVER_LIMIT' || e.code === 'OVERPAID' ? 'failed-precondition' : 'invalid-argument', e.message, { code: e.code });
  throw e;
}

function shopOf(c: Caller): string {
  if ((c.role !== 'seller' && c.role !== 'staff') || !c.claims.vendorId) throw new HttpsError('permission-denied', 'Only the shop owner and staff keep the khata');
  return c.claims.vendorId;
}

function row(accountId: string, d: Record<string, unknown>) {
  return {
    accountId,
    vendorId: String(d.vendorId),
    name: String(d.name),
    phone: String(d.phone),
    creditLimit: Number(d.creditLimit ?? 0),
    balance: Number(d.balance ?? 0),
    note: (d.note as string | null) ?? null,
    lastEntryMs: tsToMs(d.lastEntryAt),
    createdMs: tsToMs(d.createdAt) ?? Date.now(),
  };
}

export const saveKhataAccount = onCall(async (req) => {
  const c = caller(req);
  const vendorId = shopOf(c);
  const d = req.data ?? {};
  let v: ReturnType<typeof validateKhataAccount>;
  try {
    v = validateKhataAccount({ name: d.name, phone: d.phone, creditLimit: d.creditLimit, note: d.note });
  } catch (e) {
    khataErr(e);
  }
  const existingId = d.accountId ? id(d.accountId, 'accountId') : null;
  const accountId = existingId ?? khataAccountId(vendorId, v.phone);
  const ref = db.collection(COL.khataAccounts).doc(accountId);
  const opening = existingId ? 0 : Number(d.openingBalance ?? 0);
  if (!Number.isSafeInteger(opening) || opening < 0 || opening > KHATA_MAX) throw new HttpsError('invalid-argument', 'Opening balance must be between ₹0 and ₹5,00,000');

  const saved = await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (existingId) {
      if (!cur.exists || cur.get('vendorId') !== vendorId) throw new HttpsError('not-found', 'Khata not found');
      tx.update(ref, { name: v.name, creditLimit: v.creditLimit, note: v.note, updatedAt: FieldValue.serverTimestamp() });
      return { ...cur.data(), name: v.name, creditLimit: v.creditLimit, note: v.note };
    }
    if (cur.exists) throw new HttpsError('already-exists', 'This number already has a khata', { code: 'ALREADY_EXISTS' });
    const doc = { vendorId, name: v.name, phone: v.phone, creditLimit: v.creditLimit, balance: opening, note: v.note, lastEntryAt: opening ? FieldValue.serverTimestamp() : null, createdAt: FieldValue.serverTimestamp(), createdBy: c.uid, updatedAt: FieldValue.serverTimestamp() };
    tx.create(ref, doc);
    if (opening) tx.create(db.collection(COL.khataEntries).doc(), { accountId, vendorId, phone: v.phone, kind: 'OPENING', amount: opening, balanceAfter: opening, method: null, invoiceNo: null, orderId: null, note: 'Carried over from the paper khata', byUid: c.uid, at: FieldValue.serverTimestamp() });
    return { ...doc, lastEntryAt: null, createdAt: null };
  });
  await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: existingId ? 'khata.update' : 'khata.create', target: { collection: COL.khataAccounts, id: accountId }, after: { name: v.name, creditLimit: v.creditLimit, opening } });
  return row(accountId, saved as Record<string, unknown>);
});

export const recordKhataPayment = onCall(async (req) => {
  const c = caller(req);
  const vendorId = shopOf(c);
  const accountId = id(req.data?.accountId, 'accountId');
  const amount = Number(req.data?.amount);
  const method = String(req.data?.method ?? '');
  const note = str(req.data?.note ?? '', 120, 'note', false) || null;
  const ref = db.collection(COL.khataAccounts).doc(accountId);
  let balance = 0;
  try {
    balance = await db.runTransaction(async (tx) => {
      const a = await tx.get(ref);
      if (!a.exists || a.get('vendorId') !== vendorId) throw new HttpsError('not-found', 'Khata not found');
      const p = planKhataPayment({ balance: Number(a.get('balance') ?? 0) }, amount, method);
      tx.update(ref, { balance: p.balanceAfter, lastEntryAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      tx.create(db.collection(COL.khataEntries).doc(), { accountId, vendorId, phone: a.get('phone'), kind: 'PAYMENT', amount: p.amount, balanceAfter: p.balanceAfter, method: p.method, invoiceNo: null, orderId: null, note, byUid: c.uid, at: FieldValue.serverTimestamp() });
      return p.balanceAfter;
    });
  } catch (e) {
    khataErr(e);
  }
  await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: 'khata.payment', target: { collection: COL.khataAccounts, id: accountId }, after: { amount, method, balance } });
  return { balance };
});

/**
 * Used inside commitSale's transaction. Call readKhataForSale BEFORE any write in the transaction,
 * then writeKhataCharge after the bill is planned.
 */
export async function readKhataForSale(tx: Transaction, accountId: string) {
  const ref = db.collection(COL.khataAccounts).doc(id(accountId, 'khataAccountId'));
  const snap = await tx.get(ref);
  if (!snap.exists) throw new HttpsError('not-found', 'Choose the customer’s khata', { code: 'KHATA_NOT_FOUND' });
  return snap;
}

export function writeKhataCharge(tx: Transaction, snap: FirebaseFirestore.DocumentSnapshot, a: { amount: number; vendorId: string; invoiceNo: string; orderId: string; byUid: string }) {
  let p: { amount: number; balanceAfter: number };
  try {
    p = planKhataCharge({ balance: Number(snap.get('balance') ?? 0), creditLimit: Number(snap.get('creditLimit') ?? 0), name: String(snap.get('name')), vendorId: String(snap.get('vendorId')) }, a.amount, a.vendorId);
  } catch (e) {
    khataErr(e);
  }
  tx.update(snap.ref, { balance: p.balanceAfter, lastEntryAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  tx.create(db.collection(COL.khataEntries).doc(), { accountId: snap.id, vendorId: a.vendorId, phone: snap.get('phone'), kind: 'CREDIT_SALE', amount: p.amount, balanceAfter: p.balanceAfter, method: null, invoiceNo: a.invoiceNo, orderId: a.orderId, note: null, byUid: a.byUid, at: FieldValue.serverTimestamp() });
  return p;
}
