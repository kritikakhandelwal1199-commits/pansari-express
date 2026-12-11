/**
 * Returns and partial refunds (delivered online orders).
 *
 *   requestReturn  customer, within 48 h of delivery → returns/{id} REQUESTED (store notified)
 *   decideReturn   store owner / staff → APPROVED: GST credit note (credit_notes), wallet refund,
 *                  optional restock into the original batches; REJECTED: reason to the customer.
 * Everything that moves money or stock happens in one transaction, with the shared planners the demo uses.
 */
import { FieldValue, Timestamp, type Transaction } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  COL,
  creditNoteComputation,
  creditNotePrefix,
  customerReturnNotif,
  financialYear,
  formatInvoiceNo,
  planReturnRequest,
  pointsClawback,
  planReturnRestock,
  ReturnError,
  storeReturnNotif,
  type InvoiceComputation,
  type PlannedLine,
  type ReturnItemInput,
  type ReturnLine,
  type ReturnStatus,
} from '@pansari/shared';
import { db, writeAudit } from '../lib/admin.js';
import { caller, id, invRef, msToTs, readBatches, requireOperator, str, toHttps } from '../lib/model.js';
import { notify } from './phase6.js';

function retErr(e: unknown): never {
  if (e instanceof ReturnError) throw new HttpsError('failed-precondition', e.message, { code: e.code });
  toHttps(e);
}

export const requestReturn = onCall(async (req) => {
  const c = caller(req);
  if (c.role !== 'customer' || c.isAnonymous) throw new HttpsError('permission-denied', 'Sign in with your mobile number');
  const orderId = id(req.data?.orderId, 'orderId');
  const items = (Array.isArray(req.data?.items) ? req.data.items : []).slice(0, 50).map((i: ReturnItemInput) => ({ productId: String(i?.productId ?? ''), qty: Number(i?.qty), reason: String(i?.reason ?? '') })) as ReturnItemInput[];
  const note = str(req.data?.note ?? '', 300, 'note') || null;
  const orderRef = db.collection(COL.orders).doc(orderId);
  const retRef = db.collection(COL.returns).doc();
  let out: { storeId: string; vendorId: string; lines: ReturnLine[]; refund: number } | null = null;
  try {
    out = await db.runTransaction(async (tx) => {
      const o = await tx.get(orderRef);
      if (!o.exists || o.get('customerUid') !== c.uid) throw new HttpsError('not-found', 'Order not found');
      const prev = await tx.get(db.collection(COL.returns).where('orderId', '==', orderId).where('customerUid', '==', c.uid));
      const plan = planReturnRequest({
        status: String(o.get('status')),
        history: (o.get('statusHistory') as { status: string; at: number }[]) ?? [],
        computation: JSON.parse(String(o.get('computationJson'))) as InvoiceComputation,
        previous: prev.docs.map((d) => ({ status: d.get('status') as ReturnStatus, items: (d.get('items') as ReturnLine[]) ?? [] })),
        items,
        nowMs: Date.now(),
      });
      const storeId = String(o.get('storeId')), vendorId = String(o.get('vendorId'));
      tx.create(retRef, {
        orderId, storeId, vendorId, customerUid: c.uid, customerName: o.get('customerName') ?? null, status: 'REQUESTED',
        items: plan.lines, refund: plan.refund, note, requestedMs: Date.now(), decidedMs: null, decidedBy: null, decisionNote: null,
        restocked: [], creditNoteNo: null, createdAt: FieldValue.serverTimestamp(),
      });
      tx.update(orderRef, { returnStatus: 'REQUESTED', updatedAt: FieldValue.serverTimestamp() });
      return { storeId, vendorId, lines: plan.lines, refund: plan.refund };
    });
  } catch (e) {
    retErr(e);
  }
  await notify({ audience: 'STORE', storeId: out!.storeId, vendorId: out!.vendorId }, storeReturnNotif({ orderId, items: out!.lines.length, refund: out!.refund }));
  await writeAudit({ actorUid: c.uid, actorRole: 'customer', action: 'return.request', target: { collection: COL.returns, id: retRef.id }, after: { orderId, refund: out!.refund } });
  return { returnId: retRef.id };
});

async function batchesForRestock(tx: Transaction, storeId: string, lines: PlannedLine[], productIds: string[]) {
  const batches: Record<string, Awaited<ReturnType<typeof readBatches>>> = {};
  for (const p of productIds) {
    const allocs = lines.filter((l) => l.productId === p).flatMap((l) => l.batchAllocations);
    const refs = allocs.map((a) => invRef(storeId, p).collection(COL.batches).doc(a.batchId));
    const all = refs.length ? await tx.getAll(...refs) : [];
    const existing = await readBatches(tx, storeId, p);
    const map = new Map(existing.map((b) => [b.batchId, b]));
    for (const s of all)
      if (s.exists && !map.has(s.id))
        map.set(s.id, { batchId: s.id, batchNumber: String(s.get('batchNumber')), mfgMs: null, expiryMs: (s.get('expiryDate') as Timestamp | null)?.toMillis() ?? null, receivedMs: 0, qty: Number(s.get('qty') ?? 0), recalled: s.get('recalled') === true, purchasePrice: 0, mrp: Number(s.get('mrp') ?? 0) });
    batches[p] = [...map.values()];
  }
  return batches;
}

export const decideReturn = onCall(async (req) => {
  const c = caller(req);
  const returnId = id(req.data?.returnId, 'returnId');
  const decision = req.data?.decision === 'APPROVED' ? 'APPROVED' : req.data?.decision === 'REJECTED' ? 'REJECTED' : null;
  if (!decision) throw new HttpsError('invalid-argument', 'Approve or reject');
  const note = str(req.data?.note ?? '', 200, 'note') || null;
  const restockIds = new Set<string>((Array.isArray(req.data?.restock) ? req.data.restock : []).map(String));
  const retRef = db.collection(COL.returns).doc(returnId);
  let out: { customerUid: string; orderId: string; refund: number; creditNoteNo: string | null; restocked: string[] } | null = null;
  try {
    out = await db.runTransaction(async (tx) => {
      const r = await tx.get(retRef);
      if (!r.exists) throw new HttpsError('not-found', 'Return not found');
      const storeId = String(r.get('storeId')), vendorId = String(r.get('vendorId'));
      requireOperator(c, storeId, vendorId);
      if (r.get('status') !== 'REQUESTED') throw new HttpsError('failed-precondition', 'This return was already decided');
      const orderRef = db.collection(COL.orders).doc(String(r.get('orderId')));
      const o = await tx.get(orderRef);
      const customerUid = String(r.get('customerUid'));
      const nowMs = Date.now();
      if (decision === 'REJECTED') {
        if (!note || note.length < 3) throw new HttpsError('invalid-argument', 'Write a short reason for the customer');
        tx.update(retRef, { status: 'REJECTED', decidedMs: nowMs, decidedBy: c.uid, decisionNote: note });
        tx.update(orderRef, { returnStatus: 'REJECTED', updatedAt: FieldValue.serverTimestamp() });
        return { customerUid, orderId: orderRef.id, refund: 0, creditNoteNo: null, restocked: [] };
      }
      const items = (r.get('items') as ReturnLine[]) ?? [];
      const lines = (o.get('lines') as PlannedLine[]) ?? [];
      const restock = items.filter((i) => restockIds.has(i.productId) && i.reason !== 'MISSING');
      const fy = financialYear(new Date(nowMs));
      const counterRef = db.collection(COL.counters).doc(`${vendorId}_${fy}_CN`);
      const userRef = db.collection(COL.users).doc(customerUid);
      const [counter, vendor, user] = await Promise.all([tx.get(counterRef), tx.get(db.collection(COL.vendors).doc(vendorId)), tx.get(userRef)]);
      const thresholds: Record<string, number> = {};
      const ids = restock.map((i) => i.productId);
      const invSnaps = ids.length ? await tx.getAll(...ids.map((p) => invRef(storeId, p))) : [];
      for (const s of invSnaps) thresholds[String(s.get('productId'))] = Number(s.get('reorderThreshold') ?? 0);
      const batches = ids.length ? await batchesForRestock(tx, storeId, lines, ids) : {};
      // ---- writes
      const seq = (counter.exists ? Number(counter.get('lastSeq')) : 0) + 1;
      const creditNoteNo = formatInvoiceNo(creditNotePrefix(String(vendor.get('invoicePrefix') ?? 'INV')), fy, seq);
      const comp = creditNoteComputation(JSON.parse(String(o.get('computationJson'))) as InvoiceComputation, items);
      const refund = comp.totals.grandTotal;
      const cnRef = db.collection(COL.creditNotes).doc();
      tx.create(cnRef, {
        creditNoteNo, financialYear: fy, seq, vendorId, storeId, orderId: orderRef.id, returnId, customerUid,
        invoiceId: o.get('invoiceId') ?? null, invoiceNo: o.get('invoiceNo') ?? null, buyer: o.get('buyer'), sellerSnapshot: o.get('sellerSnapshot'),
        computationJson: JSON.stringify(comp), grandTotal: refund, issuedAt: Timestamp.fromMillis(nowMs), issuedBy: c.uid,
      });
      tx.set(counterRef, { vendorId, financialYear: fy, kind: 'CREDIT_NOTE', lastSeq: seq, updatedAt: FieldValue.serverTimestamp() });
      if (restock.length) {
        const plan = planReturnRestock(lines, restock, { nowMs, batches, reorderThreshold: thresholds });
        for (const b of plan.batchWrites) tx.update(invRef(storeId, b.productId).collection(COL.batches).doc(b.batchId), { qty: b.qty });
        for (const w of plan.inventoryWrites) tx.update(invRef(storeId, w.productId), { onHand: w.onHand, lowStock: w.lowStock, nearestExpiry: msToTs(w.nearestExpiryMs), nextBatchNumber: w.nextBatchNumber, updatedAt: FieldValue.serverTimestamp() });
        for (const l of plan.ledger) tx.create(db.collection(COL.stockLedger).doc(), { storeId, vendorId, productId: l.productId, batchId: l.batchId, movement: l.movement, qtyDelta: l.qtyDelta, balanceAfter: l.balanceAfter, refType: 'RETURN', refId: returnId, reason: 'Customer return', byUid: c.uid, at: FieldValue.serverTimestamp() });
      }
      const balance = Number(user.get('walletBalance') ?? 0) + refund;
      const back = pointsClawback(refund, Number(user.get('loyaltyPoints') ?? 0));
      tx.set(userRef, { walletBalance: balance, ...(back > 0 ? { loyaltyPoints: FieldValue.increment(-back) } : {}), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      if (back > 0) tx.create(db.collection(COL.rewards).doc(), { uid: customerUid, kind: 'CLAWBACK', points: -back, amount: 0, refId: orderRef.id, note: `Points taken back for returned items (${creditNoteNo})`, at: FieldValue.serverTimestamp() });
      tx.create(db.collection(COL.walletTxns).doc(), { uid: customerUid, kind: 'REFUND', amount: refund, balanceAfter: balance, refId: orderRef.id, note: `Refund for returned items (${creditNoteNo})`, at: FieldValue.serverTimestamp() });
      tx.update(retRef, { status: 'APPROVED', refund, decidedMs: nowMs, decidedBy: c.uid, decisionNote: note, restocked: ids, creditNoteNo });
      tx.update(orderRef, { returnStatus: 'APPROVED', refundedAmount: FieldValue.increment(refund), updatedAt: FieldValue.serverTimestamp() });
      return { customerUid, orderId: orderRef.id, refund, creditNoteNo, restocked: ids };
    });
  } catch (e) {
    retErr(e);
  }
  await notify({ audience: 'USER', uid: out!.customerUid }, customerReturnNotif({ orderId: out!.orderId, approved: decision === 'APPROVED', refund: out!.refund, note }));
  await writeAudit({ actorUid: c.uid, actorRole: c.role === 'anonymous' ? 'system' : c.role, action: `return.${decision.toLowerCase()}`, target: { collection: COL.returns, id: returnId }, after: { refund: out!.refund, creditNoteNo: out!.creditNoteNo, restocked: out!.restocked } });
  return { ok: true };
});
