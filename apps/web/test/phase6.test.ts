import { describe, expect, it } from 'vitest';
import { istDayKey, istDayStartMs } from '@pansari/shared';
import { DemoDataClient } from '@/lib/data/demo';

const fresh = () => new DemoDataClient({ storage: null, sessionStorage: null });
const login = async (c: DemoDataClient, phone: string) => c.verifyOtp((await c.sendOtp(phone)).verificationId, '123456');
const PRIYA = '+919999999994';
const OWNER = '+919999999991';
const SUNITA = '+919999999998';
const VIKRAM = '+919999999995';
const MEERA = '+919999999997';
const ARJUN = '+919999999996';
const DAY = 86_400_000;

describe('phase 6 — festival offers', () => {
  it('shows the sample festival banners, popup, sale prices and offer codes to shoppers', async () => {
    const c = fresh();
    const p = await c.shopPromos('S1');
    expect(p.banners.map((b) => b.title)).toContain('Winter dry fruit week');
    expect(p.popups).toHaveLength(1);
    expect(p.coupons.map((x) => x.code)).toEqual(expect.arrayContaining(['WELCOME50', 'FREEDEL', 'DRYFRUIT15']));
    const kaju = (await c.shopCatalog('S1')).find((r) => r.productId === 'kaju-500')!;
    expect(kaju.salePercent).toBe(10);
    expect(kaju.salePrice).toBeLessThan(kaju.shelfPrice);
    const kapur = (await c.shopCatalog('S1')).find((r) => r.productId === 'kapur-50')!;
    expect(kapur.salePrice ?? null).toBeNull();
  });

  it('owner adds a Diwali banner and switches it off in one tap; customers get the offer in the bell', async () => {
    const c = fresh();
    await login(c, PRIYA);
    await expect(c.listPromos()).rejects.toThrow(/shop owner/);
    await c.signOut();
    await login(c, OWNER);
    const start = istDayStartMs(istDayKey(Date.now()));
    const b = await c.saveBanner({ placement: 'HOME', theme: 'diwali', title: 'Diwali dhamaka', subtitle: 'Gift packs', startsMs: start, endsMs: start + 5 * DAY, sort: 0, notify: true });
    expect((await c.shopPromos('S1')).banners[0]!.bannerId).toBe(b.bannerId);
    await c.setPromoActive('banner', b.bannerId, false);
    expect((await c.shopPromos('S1')).banners.some((x) => x.bannerId === b.bannerId)).toBe(false);
    await c.setPromoActive('banner', b.bannerId, true);
    await c.deletePromo('banner', b.bannerId);
    expect((await c.listPromos()).banners.some((x) => x.bannerId === b.bannerId)).toBe(false);
    await expect(c.saveBanner({ placement: 'HOME', theme: 'diwali', title: 'Old', startsMs: start - 5 * DAY, endsMs: start - DAY })).rejects.toThrow(/already passed/);
    await c.signOut();
    await login(c, PRIYA);
    expect((await c.listNotifications()).some((n) => n.kind === 'OFFER' && n.title === 'Diwali dhamaka')).toBe(true);
  });

  it('festival sale + coupon + tip: the cart quote matches the order, the invoice shows the discount', async () => {
    const c = fresh();
    await login(c, PRIYA);
    const addr = (await c.myProfile()).addresses[0]!;
    const items = [{ productId: 'kaju-500', qty: 1 }, { productId: 'kapur-50', qty: 2 }];
    const plain = await c.quoteOrder({ addressId: addr.id, storeId: 'S1', items, paymentMethod: 'COD' });
    expect(plain.saleSavings).toBeGreaterThan(0);
    expect(plain.sale['kaju-500']?.percentOff).toBe(10);
    const bad = await c.quoteOrder({ addressId: addr.id, storeId: 'S1', items, paymentMethod: 'COD', couponCode: 'NOPE' });
    expect(bad.couponError).toMatch(/not valid/);
    expect(bad.payable).toBe(plain.payable);
    const q = await c.quoteOrder({ addressId: addr.id, storeId: 'S1', items, paymentMethod: 'COD', couponCode: 'welcome50', tip: 2000 });
    expect(q.couponDiscount).toBe(5000);
    expect(q.tip).toBe(2000);
    expect(q.payable).toBe(q.grandTotal + 2000);
    const placed = await c.placeOrder({ addressId: addr.id, storeId: 'S1', items, paymentMethod: 'COD', couponCode: 'WELCOME50', tip: 2000 });
    expect(placed.grandTotal).toBe(q.grandTotal);
    const o = (await c.getOrder(placed.orderId))!;
    expect(o.couponCode).toBe('WELCOME50');
    expect(o.payable).toBe(q.payable);
    expect(o.listPrices?.['kaju-500']).toBeGreaterThan(o.lines.find((l) => l.productId === 'kaju-500')!.unitPrice);
    // first-order code can't be used twice
    await expect(c.placeOrder({ addressId: addr.id, storeId: 'S1', items, paymentMethod: 'COD', couponCode: 'WELCOME50' })).rejects.toThrow(/already used|first order/);
    // store gets a new-order notification
    await c.signOut();
    await login(c, SUNITA);
    expect((await c.listNotifications())[0]!.title).toMatch(/New order/);
  });

  it('tip goes to the rider with the cash; customer is told at each step and rates the order', async () => {
    const c = fresh();
    await login(c, VIKRAM);
    await c.setRiderShift(true, { lat: 26.92, lng: 75.82 });
    await c.signOut();
    await login(c, PRIYA);
    const addr = (await c.myProfile()).addresses[0]!;
    const placed = await c.placeOrder({ addressId: addr.id, storeId: 'S1', items: [{ productId: 'kapur-50', qty: 2 }], paymentMethod: 'COD', tip: 3000 });
    const otp = (await c.getOrder(placed.orderId))!.deliveryOtp!;
    await expect(c.rateOrder({ orderId: placed.orderId, stars: 5 })).rejects.toThrow(/after it is delivered/);
    await c.signOut();
    await login(c, SUNITA);
    await c.advanceOrder(placed.orderId, 'ACCEPTED');
    await c.assignRider(placed.orderId, 'u-9995');
    await c.advanceOrder(placed.orderId, 'PICKING');
    await c.advanceOrder(placed.orderId, 'PACKED');
    await c.signOut();
    await login(c, VIKRAM);
    expect((await c.listNotifications())[0]!.title).toBe('New delivery for you');
    const before = await c.myRider();
    await c.advanceOrder(placed.orderId, 'HANDED_TO_RIDER');
    await c.advanceOrder(placed.orderId, 'OUT_FOR_DELIVERY');
    await c.advanceOrder(placed.orderId, 'DELIVERED', { otp });
    const after = await c.myRider();
    expect(after.codCashInHand - before.codCashInHand).toBe(placed.grandTotal + 3000);
    expect(after.earningsBalance - before.earningsBalance).toBe(3000 + 3000); // ₹30 per drop + ₹30 tip
    await c.signOut();
    await login(c, PRIYA);
    const titles = (await c.listNotifications()).map((n) => n.title);
    expect(titles).toEqual(expect.arrayContaining(['Order accepted', 'Packed and ready', 'On the way', 'Delivered']));
    expect(titles.filter((t) => t === 'On the way')).toHaveLength(1);
    await c.rateOrder({ orderId: placed.orderId, stars: 4, riderStars: 5, tags: ['On time'], comment: 'Good' });
    await expect(c.rateOrder({ orderId: placed.orderId, stars: 4 })).rejects.toThrow(/already rated/);
    await c.signOut();
    await login(c, OWNER);
    const r = await c.listRatings('S1');
    expect(r[0]).toMatchObject({ orderId: placed.orderId, stars: 4, riderStars: 5, riderName: 'Vikram Singh' });
  });

  it('store hours: closed store takes scheduled orders only', async () => {
    const c = fresh();
    await login(c, OWNER);
    const nowMin = Math.floor(((Date.now() + 330 * 60_000) % DAY) / 60_000);
    // closed for the next two hours, open otherwise
    await c.setStoreHours('S1', { openMin: (nowMin + 120) % 1440, closeMin: nowMin % 1440 === 0 ? 1439 : nowMin });
    await c.signOut();
    await login(c, PRIYA);
    const addr = (await c.myProfile()).addresses[0]!;
    const items = [{ productId: 'kapur-50', qty: 2 }];
    await expect(c.placeOrder({ addressId: addr.id, storeId: 'S1', items, paymentMethod: 'COD' })).rejects.toThrow(/closed now/);
    const { deliverySlots } = await import('@pansari/shared');
    const hours = (await c.shopPromos('S1')).hours!;
    const slot = deliverySlots(hours, Date.now())[0]!;
    const placed = await c.placeOrder({ addressId: addr.id, storeId: 'S1', items, paymentMethod: 'COD', slot: { startMs: slot.startMs, endMs: slot.endMs } });
    expect((await c.getOrder(placed.orderId))!.slot).toEqual({ startMs: slot.startMs, endMs: slot.endMs });
    await expect(c.placeOrder({ addressId: addr.id, storeId: 'S1', items, paymentMethod: 'COD', slot: { startMs: slot.startMs + 1, endMs: slot.endMs } })).rejects.toThrow(/no longer available/);
  });
});

describe('phase 6 — login and sessions', () => {
  it('registers devices, signs one out, records logins for the owner', async () => {
    const c = fresh();
    await login(c, SUNITA);
    await c.registerDevice({ deviceId: 'a'.repeat(24), label: 'Chrome on Android', platform: 'web', isLogin: true });
    await c.registerDevice({ deviceId: 'b'.repeat(24), label: 'Pansari app on Android', platform: 'android', isLogin: true });
    expect((await c.listDevices()).map((d) => d.label)).toEqual(expect.arrayContaining(['Chrome on Android', 'Pansari app on Android']));
    await c.signOutDevice('b'.repeat(24));
    expect((await c.registerDevice({ deviceId: 'b'.repeat(24), label: 'x', platform: 'android' })).revoked).toBe(true);
    expect((await c.listDevices()).map((d) => d.deviceId)).toEqual(['a'.repeat(24)]);
    await expect(c.registerDevice({ deviceId: 'bad', label: 'x', platform: 'web' })).rejects.toThrow(/device/);
    await c.signOut();
    await login(c, OWNER);
    const logins = await c.listLogins();
    expect(logins.some((l) => l.name === 'Sunita' && l.device === 'Pansari app on Android')).toBe(true);
    await c.signOutEverywhere();
    await expect(c.listDevices()).rejects.toThrow(/Sign in/);
  });

  it('compliance hears about new KYC uploads', async () => {
    const c = fresh();
    await login(c, ARJUN);
    await c.uploadKyc({ docType: 'DRIVING_LICENSE', file: new Blob(['x'], { type: 'image/jpeg' }), fileName: 'dl.jpg' });
    await c.signOut();
    await login(c, MEERA);
    expect((await c.listNotifications())[0]!.kind).toBe('KYC');
  });
});
