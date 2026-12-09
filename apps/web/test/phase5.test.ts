import { describe, expect, it } from 'vitest';
import { DemoDataClient } from '../lib/data/demo';

const fresh = () => new DemoDataClient({ storage: null, sessionStorage: null, noWindowSync: true });

describe('khata (udhaar) flow', () => {
  it('owner opens a khata, bills on it, takes a payment; the customer sees it', async () => {
    const c = fresh();
    await c.verifyOtp('demo:+919999999991', '123456'); // shop owner
    const before = await c.listKhata();
    expect(before.length).toBeGreaterThanOrEqual(3);

    const a = await c.saveKhataAccount({ name: 'Ramesh Kumar', phone: '98290 11111', creditLimit: 100_000, openingBalance: 20_000 });
    expect(a).toMatchObject({ phone: '+919829011111', balance: 20_000, creditLimit: 100_000 });
    await expect(c.saveKhataAccount({ name: 'Again', phone: '9829011111', creditLimit: 0 })).rejects.toThrow(/already has a khata/);

    const bill = await c.commitSale({ storeId: 'S1', channel: 'POS_WALKIN', items: [{ productId: 'chai-250', qty: 2 }], payment: { method: 'KHATA' }, khataAccountId: a.accountId });
    const afterBill = (await c.listKhata()).find((x) => x.accountId === a.accountId)!;
    expect(afterBill.balance).toBe(20_000 + bill.grandTotal);
    const inv = (await c.listInvoices({ fromMs: Date.now() - 60_000, toMs: Date.now() + 60_000 })).find((i) => i.invoiceId === bill.invoiceId)!;
    expect(inv.paymentMethod).toBe('KHATA');

    // Over the limit: refused, and no stock or invoice is used up.
    const stockBefore = (await c.listInventory('S1')).find((r) => r.productId === 'kaju-500')!.onHand;
    await expect(c.commitSale({ storeId: 'S1', channel: 'POS_WALKIN', items: [{ productId: 'kaju-500', qty: 2 }], payment: { method: 'KHATA' }, khataAccountId: a.accountId })).rejects.toThrow(/limit/);
    expect((await c.listInventory('S1')).find((r) => r.productId === 'kaju-500')!.onHand).toBe(stockBefore);

    await expect(c.recordKhataPayment({ accountId: a.accountId, amount: afterBill.balance + 1, method: 'CASH' })).rejects.toThrow(/is due/);
    const paid = await c.recordKhataPayment({ accountId: a.accountId, amount: 20_000, method: 'UPI', note: 'UPI ref 4411' });
    expect(paid.balance).toBe(bill.grandTotal);
    const entries = await c.listKhataEntries(a.accountId);
    expect(entries.map((e) => e.kind)).toEqual(['PAYMENT', 'CREDIT_SALE', 'OPENING']);
    expect(entries[1]!.invoiceNo).toBe(bill.invoiceNo);

    // The demo customer Priya has a khata on her number and can see it.
    await c.verifyOtp('demo:+919999999994', '123456');
    const mine = await c.myKhata();
    expect(mine.accounts).toHaveLength(1);
    expect(mine.accounts[0]!.balance).toBeGreaterThan(0);
    await expect(c.listKhata()).rejects.toThrow(/shop owner and staff/);
  });
});

describe('cart total matches the bill', () => {
  it('a GST-exclusive product costs the customer exactly what the shop showed', async () => {
    const c = fresh();
    await c.verifyOtp('demo:+919999999994', '123456'); // Priya
    const cat = await c.shopCatalog('S1');
    const atta = cat.find((r) => r.productId === 'atta-5kg')!;
    const namak = cat.find((r) => r.productId === 'namak-1kg')!;
    expect(atta.product.taxType).toBe('EXCLUSIVE');
    expect(atta.shelfPrice).toBeGreaterThan(atta.sellingPrice);
    const shown = atta.shelfPrice + namak.shelfPrice;
    const r = await c.placeOrder({ addressId: 'a-home', storeId: 'S1', items: [{ productId: 'atta-5kg', qty: 1 }, { productId: 'namak-1kg', qty: 1 }], paymentMethod: 'COD' });
    const o = (await c.getOrder(r.orderId))!;
    expect(o.itemsTotal).toBe(shown);
    const fee = o.charges.reduce((a, x) => a + x.amount, 0);
    expect(o.grandTotal).toBe(Math.round((shown + fee) / 100) * 100); // the cart shows this rounded figure
  });
});
