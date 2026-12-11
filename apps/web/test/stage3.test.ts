import { describe, expect, it } from 'vitest';
import { DemoDataClient } from '@/lib/data/demo';

const fresh = () => new DemoDataClient({ storage: null, sessionStorage: null });
const login = async (c: DemoDataClient, phone: string) => c.verifyOtp((await c.sendOtp(phone)).verificationId, '123456');
const PRIYA = '+919999999994';
const OWNER = '+919999999991';
const NEW = '+919812300001';

async function deliver(c: DemoDataClient, orderId: string, otp: string) {
  await c.signOut();
  await login(c, OWNER);
  for (const s of ['ACCEPTED', 'PICKING', 'PACKED', 'OUT_FOR_DELIVERY'] as const) await c.advanceOrder(orderId, s);
  await c.advanceOrder(orderId, 'DELIVERED', { otp });
}

describe('stage 3 — points, referral, wishlist, back in stock, repeat orders', () => {
  it('a new customer joins with a friend’s code; on the first delivery both get ₹50 and points', async () => {
    const c = fresh();
    await login(c, PRIYA);
    const priya = await c.myRewards();
    expect(priya.referralCode).toMatch(/^[A-Z]{3}[A-Z2-9]{5}$/);
    const priyaWallet = (await c.myProfile()).walletBalance;
    await expect(c.applyReferral(priya.referralCode)).rejects.toThrow(/own code/);
    await c.signOut();

    await login(c, NEW);
    await c.saveProfileName('Neha');
    const addr = await c.saveAddress({ label: 'Home', line1: '12 Raja Park', pincode: '302004' });
    await expect(c.applyReferral('NOPE1234')).rejects.toThrow(/does not exist/);
    const after = await c.applyReferral(priya.referralCode.toLowerCase());
    expect(after.referralPending).toBe(true);
    expect(after.canApplyCode).toBe(false);
    const store = (await c.checkDelivery({ pincode: addr.pincode, location: addr.location })).storeId!;
    const placed = await c.placeOrder({ addressId: addr.id, storeId: store, items: [{ productId: 'kaju-500', qty: 1 }], paymentMethod: 'COD' });
    const otp = (await c.getOrder(placed.orderId))!.deliveryOtp!;
    await deliver(c, placed.orderId, otp);

    await c.signOut();
    await login(c, NEW);
    const mine = await c.myRewards();
    expect(mine.points).toBeGreaterThan(0);
    expect(mine.referralPending).toBe(false);
    expect((await c.myProfile()).walletBalance).toBe(5_000);
    expect((await c.listNotifications()).some((n) => /Referral reward/.test(n.title))).toBe(true);
    await c.signOut();
    await login(c, PRIYA);
    expect((await c.myProfile()).walletBalance).toBe(priyaWallet + 5_000);
    expect((await c.myRewards()).referralsDone).toBe(1);
  });

  it('points turn into wallet money (min 50) and are taken back on a refund', async () => {
    const c = fresh();
    await login(c, PRIYA);
    const addr = (await c.myProfile()).addresses[0]!;
    const placed = await c.placeOrder({ addressId: addr.id, storeId: 'S1', items: [{ productId: 'kaju-500', qty: 11 }], paymentMethod: 'UPI_INTENT', simulateOutcome: 'success' });
    const otp = (await c.getOrder(placed.orderId))!.deliveryOtp!;
    await deliver(c, placed.orderId, otp);
    await c.signOut();
    await login(c, PRIYA);
    const r = await c.myRewards();
    expect(r.points).toBeGreaterThanOrEqual(r.minRedeem);
    await expect(c.redeemPoints(10)).rejects.toThrow(/at least 50/);
    const before = (await c.myProfile()).walletBalance;
    const out = await c.redeemPoints(r.minRedeem);
    expect(out.walletBalance).toBe(before + r.minRedeem * r.pointValue);
    expect((await c.walletTxns())[0]!.kind).toBe('REWARD');
    // return 1 packet → refund → points clawed back
    const left = (await c.myRewards()).points;
    const ret = await c.requestReturn({ orderId: placed.orderId, items: [{ productId: 'kaju-500', qty: 1, reason: 'DAMAGED' }] });
    await c.signOut();
    await login(c, OWNER);
    await c.decideReturn(ret.returnId, { decision: 'APPROVED', restock: [] });
    await c.signOut();
    await login(c, PRIYA);
    expect((await c.myRewards()).points).toBeLessThan(left);
  });

  it('wishlist and “notify me” → back-in-stock bell when the shop receives stock', async () => {
    const c = fresh();
    await login(c, PRIYA);
    await c.setWishlist('kaju-500', true);
    await c.setWishlist('kapur-50', true);
    await c.setWishlist('kaju-500', false);
    expect(await c.listWishlist()).toEqual(['kapur-50']);
    await c.signOut();

    await login(c, OWNER);
    for (const b of await c.listBatches('S1', 'kapur-50')) if (b.qty > 0) await c.adjustStock({ storeId: 'S1', productId: 'kapur-50', batchId: b.batchId, movement: 'CYCLE_COUNT_ADJUSTMENT', countedQty: 0, reason: 'Shelf count' });
    expect((await c.shopCatalog('S1')).find((r) => r.productId === 'kapur-50')!.onHand).toBe(0);
    await c.signOut();

    await login(c, PRIYA);
    await c.setStockAlert('S1', 'kapur-50', true);
    expect(await c.listStockAlerts('S1')).toEqual(['kapur-50']);
    await c.signOut();
    await login(c, OWNER);
    await c.inwardStock({ storeId: 'S1', productId: 'kapur-50', batchNumber: 'KP-NEW', mfgDate: null, expiryDate: null, qty: 20, purchasePrice: 5000, mrp: 9000, reference: 'BILL-9' });
    await c.signOut();
    await login(c, PRIYA);
    expect((await c.listNotifications()).some((n) => n.kind === 'STOCK' && /back in stock/.test(n.title))).toBe(true);
    expect(await c.listStockAlerts('S1')).toEqual([]);
  });

  it('repeat order: saved from an order, placed on “Order now”, paused and removed', async () => {
    const c = fresh();
    await login(c, PRIYA);
    const addr = (await c.myProfile()).addresses[0]!;
    await expect(c.saveRepeatOrder({ addressId: addr.id, storeId: 'S1', items: [{ productId: 'kapur-50', qty: 1 }], every: 7, hourIst: 8, payment: 'UPI_INTENT' as never })).rejects.toThrow(/cash on delivery or wallet/);
    const r = await c.saveRepeatOrder({ addressId: addr.id, storeId: 'S1', items: [{ productId: 'kapur-50', qty: 2 }], every: 7, hourIst: 8, payment: 'COD' });
    expect(r.nextRunMs).toBeGreaterThan(Date.now());
    expect(r.items[0]!.name).toMatch(/Kapur|kapur|Camphor/i);
    const n0 = (await c.myOrders()).length;
    const { orderId } = await c.runRepeatNow(r.repeatId);
    expect((await c.myOrders()).length).toBe(n0 + 1);
    const list = await c.listRepeatOrders();
    expect(list[0]!.lastOrderId).toBe(orderId);
    expect(list[0]!.nextRunMs).toBeGreaterThan(Date.now());
    await c.setRepeatActive(r.repeatId, false);
    expect((await c.listRepeatOrders())[0]!.active).toBe(false);
    await c.deleteRepeatOrder(r.repeatId);
    expect(await c.listRepeatOrders()).toEqual([]);
  });
});
