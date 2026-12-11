/**
 * Stage 5 — suppliers, purchase orders, supplier bills + payments, expenses, profit and loss.
 *
 *   saveSupplier / savePurchaseOrder / setPurchaseOrderStatus     shop owner
 *   receivePurchaseOrder        owner or staff of the PO's store: FEFO batches + ledger + supplier bill, one transaction
 *   addSupplierBill / paySupplier / saveExpense / deleteExpense    shop owner
 *   profitAndLoss               shop owner: sales − credit notes − cost of goods − expenses for a period
 * Suppliers keep running billsTotal / paidTotal so the balance is one read. All of these collections are server-written.
 */
import { FieldValue, Timestamp, type DocumentReference, type DocumentSnapshot } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  COL,
  computePnl,
  financialYear,
  gstInside,
  planInward,
  planPoReceive,
  poNumber,
  PurchaseError,
  StockError,
  validateBill,
  validateExpense,
  validatePayment,
  validatePoLines,
  validateSupplier,
  type ExpenseCategory,
  type ExpenseInput,
  type PoLine,
  type PoStatus,
  type ReceiveLineInput,
  type SupplierPayMethod,
} from '@pansari/shared';
import { db, writeAudit } from '../lib/admin.js';
import { batchesCol, batchFromDoc, caller, id, invRef, msToTs, parseIstDate, requireOperator, toHttps, type Caller } from '../lib/model.js';

function bookErr(e: unknown): never {
  if (e instanceof PurchaseError || e instanceof StockError) throw new HttpsError('failed-precondition', e.message, { code: e.code });
  toHttps(e);
}

function owner(c: Caller): string {
  if (c.role !== 'seller' || !c.claims.vendorId) throw new HttpsError('permission-denied', 'Only the shop owner can do this');
  return c.claims.vendorId;
}

async function supplierOf(vendorId: string, supplierId: string): Promise<DocumentSnapshot> {
  const s = await db.collection(COL.suppliers).doc(id(supplierId, 'supplierId')).get();
  if (!s.exists || s.get('vendorId') !== vendorId) throw new HttpsError('not-found', 'Choose a supplier');
  return s;
}

/* ---------------- suppliers ---------------- */
export const saveSupplier = onCall(async (req) => {
  const c = caller(req);
  const vendorId = owner(c);
  const d = req.data ?? {};
  let v: ReturnType<typeof validateSupplier>;
  try {
    v = validateSupplier(d);
  } catch (e) {
    bookErr(e);
  }
  const ref = d.supplierId ? db.collection(COL.suppliers).doc(id(d.supplierId, 'supplierId')) : db.collection(COL.suppliers).doc();
  if (d.supplierId) await supplierOf(vendorId, d.supplierId);
  else {
    const dup = await db.collection(COL.suppliers).where('vendorId', '==', vendorId).where('nameLower', '==', v!.name.toLowerCase()).limit(1).get();
    if (!dup.empty) throw new HttpsError('already-exists', 'A supplier with this name already exists');
  }
  await ref.set({ ...v!, nameLower: v!.name.toLowerCase(), vendorId, updatedAt: FieldValue.serverTimestamp(), ...(d.supplierId ? {} : { billsTotal: 0, paidTotal: 0, createdAt: FieldValue.serverTimestamp() }) }, { merge: true });
  await writeAudit({ actorUid: c.uid, actorRole: 'seller', action: d.supplierId ? 'supplier.update' : 'supplier.create', target: { collection: COL.suppliers, id: ref.id }, after: { name: v!.name } });
  return { supplierId: ref.id };
});

/* ---------------- purchase orders ---------------- */
export const savePurchaseOrder = onCall(async (req) => {
  const c = caller(req);
  const vendorId = owner(c);
  const d = req.data ?? {};
  const storeId = id(d.storeId, 'storeId');
  const store = await db.collection(COL.stores).doc(storeId).get();
  if (!store.exists || store.get('vendorId') !== vendorId) throw new HttpsError('not-found', 'Store not found');
  requireOperator(c, storeId, vendorId, { sellerOnly: true });
  const sup = await supplierOf(vendorId, d.supplierId);
  const raw = (Array.isArray(d.lines) ? d.lines : []) as { productId: string; qty: number; rate: number; name?: string }[];
  const products = raw.length ? await db.getAll(...raw.map((l) => db.collection(COL.products).doc(id(l.productId, 'productId')))) : [];
  if (products.some((p) => !p.exists || p.get('vendorId') !== vendorId)) throw new HttpsError('not-found', 'Product not found');
  let lines: PoLine[];
  try {
    lines = validatePoLines(raw.map((l, i) => ({ productId: l.productId, name: String(products[i]!.get('name')), qty: Number(l.qty), rate: Number(l.rate) })));
  } catch (e) {
    bookErr(e);
  }
  const expectedMs = Number.isFinite(d.expectedMs) ? Number(d.expectedMs) : null;
  const note = typeof d.note === 'string' ? d.note.trim().slice(0, 200) || null : null;
  const out = await db.runTransaction(async (tx) => {
    let ref: DocumentReference;
    let poNo: string;
    if (d.poId) {
      ref = db.collection(COL.purchaseOrders).doc(id(d.poId, 'poId'));
      const ex = await tx.get(ref);
      if (!ex.exists || ex.get('vendorId') !== vendorId) throw new HttpsError('not-found', 'Purchase order not found');
      if (ex.get('status') !== 'DRAFT') throw new HttpsError('failed-precondition', 'Only a draft order can be changed');
      poNo = String(ex.get('poNo'));
    } else {
      const fy = financialYear(new Date());
      const counterRef = db.collection(COL.counters).doc(`${vendorId}_${fy}_PO`);
      const counter = await tx.get(counterRef);
      const seq = (counter.exists ? Number(counter.get('lastSeq')) : 0) + 1;
      poNo = poNumber(fy, seq);
      ref = db.collection(COL.purchaseOrders).doc();
      tx.set(counterRef, { vendorId, financialYear: fy, lastSeq: seq, kind: 'PO', updatedAt: FieldValue.serverTimestamp() });
    }
    tx.set(ref, { poNo, vendorId, storeId, supplierId: sup.id, supplierName: sup.get('name'), supplierPhone: sup.get('phone') ?? null, status: 'DRAFT', lines, expectedMs, note, updatedAt: FieldValue.serverTimestamp(), ...(d.poId ? {} : { createdAt: FieldValue.serverTimestamp(), createdBy: c.uid }) }, { merge: true });
    return { poId: ref.id, poNo };
  });
  await writeAudit({ actorUid: c.uid, actorRole: 'seller', action: 'po.save', target: { collection: COL.purchaseOrders, id: out.poId }, after: { poNo: out.poNo } });
  return { poId: out.poId };
});

export const setPurchaseOrderStatus = onCall(async (req) => {
  const c = caller(req);
  const vendorId = owner(c);
  const status = req.data?.status as 'SENT' | 'CANCELLED';
  if (status !== 'SENT' && status !== 'CANCELLED') throw new HttpsError('invalid-argument', 'Unknown status');
  const ref = db.collection(COL.purchaseOrders).doc(id(req.data?.poId, 'poId'));
  await db.runTransaction(async (tx) => {
    const p = await tx.get(ref);
    if (!p.exists || p.get('vendorId') !== vendorId) throw new HttpsError('not-found', 'Purchase order not found');
    const cur = p.get('status') as PoStatus;
    if (status === 'SENT' && cur !== 'DRAFT') throw new HttpsError('failed-precondition', 'Already sent');
    if (status === 'CANCELLED' && cur !== 'DRAFT' && cur !== 'SENT') throw new HttpsError('failed-precondition', 'Part of this order has arrived — it cannot be cancelled');
    tx.update(ref, { status, updatedAt: FieldValue.serverTimestamp() });
  });
  await writeAudit({ actorUid: c.uid, actorRole: 'seller', action: `po.${status.toLowerCase()}`, target: { collection: COL.purchaseOrders, id: ref.id }, after: { status } });
  return { ok: true };
});

export const receivePurchaseOrder = onCall({ timeoutSeconds: 60 }, async (req) => {
  const c = caller(req);
  const d = req.data ?? {};
  const poRef = db.collection(COL.purchaseOrders).doc(id(d.poId, 'poId'));
  const billNo = String(d.supplierBillNo ?? '').trim().slice(0, 30);
  const billDateMs = Number(d.billDateMs);
  const items = ((Array.isArray(d.items) ? d.items : []) as ReceiveLineInput[]).map((r) => ({ productId: id(r.productId, 'productId'), qty: Number(r.qty), batchNumber: String(r.batchNumber ?? '').slice(0, 20), mfgDate: r.mfgDate ?? null, expiryDate: r.expiryDate ?? null, mrp: Number(r.mrp), ...(r.rate !== undefined && r.rate !== null ? { rate: Number(r.rate) } : {}) }));
  try {
    const out = await db.runTransaction(async (tx) => {
      const po = await tx.get(poRef);
      if (!po.exists) throw new HttpsError('not-found', 'Purchase order not found');
      const vendorId = String(po.get('vendorId'));
      const storeId = String(po.get('storeId'));
      requireOperator(c, storeId, vendorId);
      const plan = planPoReceive({ status: po.get('status') as PoStatus, lines: po.get('lines') as PoLine[] }, items);
      validateBill({ billNo, amount: plan.billAmount || 1, billDateMs });
      // reads
      const ids = plan.receipts.map((r) => r.productId);
      const products = await tx.getAll(...ids.map((p) => db.collection(COL.products).doc(p)));
      const invs = await tx.getAll(...ids.map((p) => invRef(storeId, p)));
      const batchSets = await Promise.all(ids.map((p) => tx.get(batchesCol(storeId, p))));
      const supRef = db.collection(COL.suppliers).doc(String(po.get('supplierId')));
      const sup = await tx.get(supRef);
      // writes
      const nowMs = Date.now();
      let tax = 0;
      plan.receipts.forEach((r, i) => {
        const product = products[i]!;
        const inv = invs[i]!;
        const newRef = batchesCol(storeId, r.productId).doc();
        const p = planInward(
          { productId: r.productId, batchNumber: r.batchNumber, mfgMs: parseIstDate(r.mfgDate, false), expiryMs: parseIstDate(r.expiryDate, true), qty: r.qty, purchasePrice: r.rate, mrp: r.mrp, reference: String(po.get('poNo')) },
          { nowMs, unit: product.get('unit'), reorderThreshold: inv.exists ? Number(inv.get('reorderThreshold')) : 5, batches: batchSets[i]!.docs.map(batchFromDoc), newBatchId: newRef.id },
        );
        const bRef = p.isNewBatch ? newRef : batchesCol(storeId, r.productId).doc(p.batch.batchId);
        if (p.isNewBatch) tx.set(bRef, { batchId: bRef.id, storeId, vendorId, productId: r.productId, batchNumber: p.batch.batchNumber, mfgDate: msToTs(p.batch.mfgMs), expiryDate: msToTs(p.batch.expiryMs), purchasePrice: p.batch.purchasePrice, mrp: p.batch.mrp, qty: p.batch.qty, receivedAt: FieldValue.serverTimestamp(), receivedBy: c.uid, recalled: false, poId: poRef.id });
        else tx.update(bRef, { qty: p.batch.qty });
        const derived = { onHand: p.inventory.onHand, lowStock: p.inventory.lowStock, nearestExpiry: msToTs(p.inventory.nearestExpiryMs), nextBatchNumber: p.inventory.nextBatchNumber, updatedAt: FieldValue.serverTimestamp() };
        if (inv.exists) tx.update(inv.ref, derived);
        else tx.set(inv.ref, { storeId, vendorId, productId: r.productId, productName: product.get('name'), sellingPrice: 0, mrp: p.mrp, reorderThreshold: 5, aisleBinCode: '', isListed: false, ...derived });
        tx.create(db.collection(COL.stockLedger).doc(), { storeId, vendorId, productId: r.productId, batchId: bRef.id, movement: 'INWARD_PO', qtyDelta: p.ledger.qtyDelta, balanceAfter: p.ledger.balanceAfter, refType: 'PURCHASE', refId: String(po.get('poNo')), reason: null, byUid: c.uid, at: FieldValue.serverTimestamp() });
        tax += gstInside(r.qty * r.rate, Number(product.get('gstSlab') ?? 0));
      });
      tx.update(poRef, { lines: plan.lines, status: plan.status, updatedAt: FieldValue.serverTimestamp() });
      const billRef = db.collection(COL.supplierBills).doc();
      tx.create(billRef, { vendorId, supplierId: supRef.id, supplierName: sup.get('name') ?? '', billNo, billDateMs, amount: plan.billAmount, taxAmount: tax, poId: poRef.id, poNo: po.get('poNo'), storeId, note: null, createdBy: c.uid, createdAt: FieldValue.serverTimestamp() });
      tx.update(supRef, { billsTotal: FieldValue.increment(plan.billAmount) });
      return { status: plan.status, billId: billRef.id, billAmount: plan.billAmount, poNo: String(po.get('poNo')) };
    });
    await writeAudit({ actorUid: c.uid, actorRole: c.role === 'anonymous' ? 'system' : c.role, action: 'po.receive', target: { collection: COL.purchaseOrders, id: poRef.id }, after: { poNo: out.poNo, billNo, amount: out.billAmount, status: out.status } });
    return { status: out.status, billId: out.billId, billAmount: out.billAmount };
  } catch (e) {
    bookErr(e);
  }
});

/* ---------------- supplier bills + payments ---------------- */
export const addSupplierBill = onCall(async (req) => {
  const c = caller(req);
  const vendorId = owner(c);
  const d = req.data ?? {};
  const input = { billNo: String(d.billNo ?? '').trim().slice(0, 30), amount: Number(d.amount), taxAmount: d.taxAmount === undefined ? 0 : Number(d.taxAmount), billDateMs: Number(d.billDateMs) };
  try {
    validateBill(input);
  } catch (e) {
    bookErr(e);
  }
  const sup = await supplierOf(vendorId, d.supplierId);
  const dup = await db.collection(COL.supplierBills).where('vendorId', '==', vendorId).where('supplierId', '==', sup.id).where('billNo', '==', input.billNo).limit(1).get();
  if (!dup.empty) throw new HttpsError('already-exists', 'This bill number is already entered for this supplier');
  const ref = db.collection(COL.supplierBills).doc();
  const batch = db.batch();
  batch.create(ref, { vendorId, supplierId: sup.id, supplierName: sup.get('name'), ...input, poId: null, poNo: null, storeId: typeof d.storeId === 'string' ? d.storeId : null, note: typeof d.note === 'string' ? d.note.trim().slice(0, 200) || null : null, createdBy: c.uid, createdAt: FieldValue.serverTimestamp() });
  batch.update(sup.ref, { billsTotal: FieldValue.increment(input.amount) });
  await batch.commit();
  await writeAudit({ actorUid: c.uid, actorRole: 'seller', action: 'supplier.bill', target: { collection: COL.supplierBills, id: ref.id }, after: { amount: input.amount } });
  return { billId: ref.id };
});

export const paySupplier = onCall(async (req) => {
  const c = caller(req);
  const vendorId = owner(c);
  const d = req.data ?? {};
  const input = { amount: Number(d.amount), method: String(d.method) as SupplierPayMethod };
  try {
    validatePayment(input);
  } catch (e) {
    bookErr(e);
  }
  const sup = await supplierOf(vendorId, d.supplierId);
  const ref = db.collection(COL.supplierPayments).doc();
  const batch = db.batch();
  batch.create(ref, { vendorId, supplierId: sup.id, supplierName: sup.get('name'), ...input, reference: typeof d.reference === 'string' ? d.reference.trim().slice(0, 40) || null : null, paidMs: Number.isFinite(d.paidMs) ? Number(d.paidMs) : Date.now(), createdBy: c.uid, createdAt: FieldValue.serverTimestamp() });
  batch.update(sup.ref, { paidTotal: FieldValue.increment(input.amount) });
  await batch.commit();
  await writeAudit({ actorUid: c.uid, actorRole: 'seller', action: 'supplier.pay', target: { collection: COL.supplierPayments, id: ref.id }, after: input });
  return { paymentId: ref.id };
});

/* ---------------- expenses ---------------- */
export const saveExpense = onCall(async (req) => {
  const c = caller(req);
  const vendorId = owner(c);
  const d = (req.data ?? {}) as ExpenseInput;
  const input: ExpenseInput = { category: d.category, amount: Number(d.amount), gstAmount: Number(d.gstAmount ?? 0), dateMs: Number(d.dateMs), note: typeof d.note === 'string' ? d.note.trim().slice(0, 200) || null : null, paidBy: d.paidBy, storeId: typeof d.storeId === 'string' ? d.storeId : null };
  try {
    validateExpense(input);
  } catch (e) {
    bookErr(e);
  }
  const ref = d.expenseId ? db.collection(COL.expenses).doc(id(d.expenseId, 'expenseId')) : db.collection(COL.expenses).doc();
  if (d.expenseId) {
    const ex = await ref.get();
    if (!ex.exists || ex.get('vendorId') !== vendorId) throw new HttpsError('not-found', 'Expense not found');
  }
  await ref.set({ ...input, vendorId, updatedAt: FieldValue.serverTimestamp(), ...(d.expenseId ? {} : { createdBy: c.uid, createdAt: FieldValue.serverTimestamp() }) }, { merge: true });
  await writeAudit({ actorUid: c.uid, actorRole: 'seller', action: 'expense.save', target: { collection: COL.expenses, id: ref.id }, after: { category: input.category, amount: input.amount } });
  return { expenseId: ref.id };
});

export const deleteExpense = onCall(async (req) => {
  const c = caller(req);
  const vendorId = owner(c);
  const ref = db.collection(COL.expenses).doc(id(req.data?.expenseId, 'expenseId'));
  const ex = await ref.get();
  if (!ex.exists || ex.get('vendorId') !== vendorId) throw new HttpsError('not-found', 'Expense not found');
  await ref.delete();
  await writeAudit({ actorUid: c.uid, actorRole: 'seller', action: 'expense.delete', target: { collection: COL.expenses, id: ref.id }, before: ex.data() ?? null });
  return { ok: true };
});

/* ---------------- profit and loss ---------------- */
export const profitAndLoss = onCall({ timeoutSeconds: 120, memory: '512MiB' }, async (req) => {
  const c = caller(req);
  const vendorId = owner(c);
  const fromMs = Number(req.data?.fromMs);
  const toMs = Number(req.data?.toMs);
  const storeId = typeof req.data?.storeId === 'string' ? req.data.storeId : null;
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs || toMs - fromMs > 400 * 86_400_000) throw new HttpsError('invalid-argument', 'Choose a period up to 13 months');
  const from = Timestamp.fromMillis(fromMs);
  const to = Timestamp.fromMillis(toMs);
  const byStore = <T extends FirebaseFirestore.Query>(q: T) => (storeId ? (q.where('storeId', '==', storeId) as T) : q);
  const [invoices, notes, ledger, expenses] = await Promise.all([
    byStore(db.collection(COL.invoices).where('vendorId', '==', vendorId)).where('issuedAt', '>=', from).where('issuedAt', '<=', to).get(),
    byStore(db.collection(COL.creditNotes).where('vendorId', '==', vendorId)).where('issuedAt', '>=', from).where('issuedAt', '<=', to).get(),
    byStore(db.collection(COL.stockLedger).where('vendorId', '==', vendorId)).where('at', '>=', from).where('at', '<=', to).get(),
    db.collection(COL.expenses).where('vendorId', '==', vendorId).where('dateMs', '>=', fromMs).where('dateMs', '<=', toMs).get(),
  ]);
  const totalsOf = (d: DocumentSnapshot) => JSON.parse(String(d.get('computationJson'))).totals as { taxable: number; totalTax: number };
  const documents = [...invoices.docs.map((d) => ({ taxable: totalsOf(d).taxable, tax: totalsOf(d).totalTax })), ...notes.docs.map((d) => ({ taxable: totalsOf(d).taxable, tax: totalsOf(d).totalTax, creditNote: true }))];
  // Batch purchase price for every sale / return line (read once per batch), GST slab once per product.
  const rows = ledger.docs.map((d) => d.data()).filter((l) => l.batchId && ['ONLINE_SALE', 'OFFLINE_QR_SALE', 'POS_WALKIN_SALE', 'CUSTOMER_RETURN', 'ORDER_CANCEL_RESTOCK'].includes(l.movement));
  const batchKeys = [...new Set(rows.map((l) => `${l.storeId}|${l.productId}|${l.batchId}`))];
  const productIds = [...new Set(rows.map((l) => String(l.productId)))];
  const price = new Map<string, number>();
  for (let i = 0; i < batchKeys.length; i += 300) {
    const part = batchKeys.slice(i, i + 300);
    const snaps = await db.getAll(...part.map((k) => { const [s, p, b] = k.split('|'); return batchesCol(s!, p!).doc(b!); }));
    snaps.forEach((s, j) => price.set(part[j]!, Number(s.get('purchasePrice') ?? 0)));
  }
  const slab = new Map<string, number>();
  for (let i = 0; i < productIds.length; i += 300) {
    const part = productIds.slice(i, i + 300);
    const snaps = await db.getAll(...part.map((p) => db.collection(COL.products).doc(p)));
    snaps.forEach((s, j) => slab.set(part[j]!, Number(s.get('gstSlab') ?? 0)));
  }
  const movements = rows.map((l) => ({ movement: String(l.movement), qtyDelta: Number(l.qtyDelta), purchasePrice: price.get(`${l.storeId}|${l.productId}|${l.batchId}`) ?? 0, gstSlab: slab.get(String(l.productId)) ?? 0 }));
  const ex = expenses.docs.map((d) => d.data()).filter((e) => !storeId || !e.storeId || e.storeId === storeId).map((e) => ({ category: e.category as ExpenseCategory, amount: Number(e.amount), gstAmount: Number(e.gstAmount ?? 0) }));
  return computePnl({ documents, movements, expenses: ex });
});
