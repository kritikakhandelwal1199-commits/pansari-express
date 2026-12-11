import { describe, expect, it } from 'vitest';
import { buildXlsx } from '@pansari/shared';
import { DemoDataClient } from '@/lib/data/demo';

const fresh = () => new DemoDataClient({ storage: null, sessionStorage: null });
const login = async (c: DemoDataClient, phone: string) => c.verifyOtp((await c.sendOtp(phone)).verificationId, '123456');
const OWNER = '+919999999991';
const KALU = '+919999999993'; // storekeeper at the godown G1
const RAMESH = '+919999999992'; // sales boy at S1

describe('stage 5 — suppliers, purchase orders, payables, expenses, P&L', () => {
  it('owner orders from a supplier, the storekeeper receives in two parts, the owner pays', async () => {
    const c = fresh();
    await login(c, OWNER);
    const sup = await c.saveSupplier({ name: 'Rajasthan Masala Co', phone: '9829033333', openingBalance: 0 });
    expect(sup.balance).toBe(0);
    await expect(c.saveSupplier({ name: 'Rajasthan Masala Co' })).rejects.toThrow(/already exists/);
    const po = await c.savePurchaseOrder({ storeId: 'G1', supplierId: sup.supplierId, lines: [{ productId: 'kaju-500', name: '', qty: 20, rate: 40_000 }, { productId: 'kapur-50', name: '', qty: 50, rate: 5_000 }] });
    expect(po.poNo).toMatch(/^PO\/\d\d-\d\d\/0001$/);
    expect(po.total).toBe(20 * 40_000 + 50 * 5_000);
    await c.setPurchaseOrderStatus(po.poId, 'SENT');
    await c.signOut();

    await login(c, RAMESH);
    await expect(c.receivePurchaseOrder({ poId: po.poId, supplierBillNo: 'RM-1', billDateMs: Date.now(), items: [{ productId: 'kaju-500', qty: 1, batchNumber: 'X', mrp: 52_000 }] })).rejects.toThrow(/do not operate/);
    await c.signOut();

    await login(c, KALU);
    expect((await c.listPurchaseOrders({ status: 'OPEN' })).map((p) => p.poId)).toContain(po.poId);
    const before = (await c.listInventory('G1')).find((r) => r.productId === 'kaju-500')?.onHand ?? 0;
    const part = await c.receivePurchaseOrder({ poId: po.poId, supplierBillNo: 'RM-101', billDateMs: Date.now(), items: [{ productId: 'kaju-500', qty: 12, batchNumber: 'KJ-77', expiryDate: '2027-06-30', mrp: 52_000 }] });
    expect(part.status).toBe('PARTIAL');
    expect(part.billAmount).toBe(12 * 40_000);
    expect((await c.listInventory('G1')).find((r) => r.productId === 'kaju-500')!.onHand).toBe(before + 12);
    await expect(c.receivePurchaseOrder({ poId: po.poId, supplierBillNo: 'RM-102', billDateMs: Date.now(), items: [{ productId: 'kaju-500', qty: 9, batchNumber: 'KJ-78', mrp: 52_000 }] })).rejects.toThrow(/only 8 still due/);
    const rest = await c.receivePurchaseOrder({ poId: po.poId, supplierBillNo: 'RM-102', billDateMs: Date.now(), items: [{ productId: 'kaju-500', qty: 8, batchNumber: 'KJ-78', mrp: 52_000 }, { productId: 'kapur-50', qty: 50, batchNumber: 'KP-9', mrp: 9_000, rate: 4_800 }] });
    expect(rest.status).toBe('RECEIVED');
    await expect(c.listSuppliers()).rejects.toThrow(/shop owner/);
    await c.signOut();

    await login(c, OWNER);
    const owed = (await c.listSuppliers()).find((s) => s.supplierId === sup.supplierId)!;
    expect(owed.balance).toBe(20 * 40_000 + 50 * 4_800);
    const bills = await c.listSupplierBills({ supplierId: sup.supplierId });
    expect(bills.map((b) => b.billNo).sort()).toEqual(['RM-101', 'RM-102']);
    expect(bills.every((b) => b.taxAmount > 0 && b.poNo === po.poNo)).toBe(true);
    await c.paySupplier({ supplierId: sup.supplierId, amount: 500_000, method: 'UPI', reference: 'UTR123' });
    expect((await c.listSuppliers()).find((s) => s.supplierId === sup.supplierId)!.balance).toBe(owed.balance - 500_000);
    await expect(c.paySupplier({ supplierId: sup.supplierId, amount: 0, method: 'UPI' })).rejects.toThrow(/amount/);
  });

  it('expenses and profit and loss after a counter sale; Excel workbook builds', async () => {
    const c = fresh();
    await login(c, OWNER);
    const from = Date.now() - 60_000;
    await c.commitSale({ storeId: 'S1', channel: 'POS_WALKIN', items: [{ productId: 'kaju-500', qty: 2 }, { productId: 'kapur-50', qty: 3 }], payment: { method: 'CASH' } });
    await c.saveExpense({ category: 'PACKING', amount: 11_800, gstAmount: 1_800, dateMs: Date.now(), note: 'Bags', paidBy: 'CASH' });
    await expect(c.saveExpense({ category: 'PACKING', amount: 100, gstAmount: 200, dateMs: Date.now(), paidBy: 'CASH' })).rejects.toThrow(/GST/);
    const p = await c.profitAndLoss({ fromMs: from, toMs: Date.now() + 1000 });
    expect(p.invoices).toBe(1);
    expect(p.sales).toBeGreaterThan(0);
    expect(p.cogs).toBeGreaterThan(0);
    expect(p.cogs).toBeLessThan(p.sales);
    expect(p.expenses).toBe(10_000);
    expect(p.netProfit).toBe(p.sales - p.cogs - 10_000);
    const exps = await c.listExpenses({ fromMs: from, toMs: Date.now() + 1000 });
    expect(exps).toHaveLength(1);
    await c.deleteExpense(exps[0]!.expenseId);
    expect(await c.listExpenses({ fromMs: from, toMs: Date.now() + 1000 })).toHaveLength(0);
    const x = buildXlsx([{ name: 'P&L', rows: [['Net', p.netProfit / 100]] }]);
    expect(x.length).toBeGreaterThan(500);
  });
});
