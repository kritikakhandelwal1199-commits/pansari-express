import { describe, expect, it } from 'vitest';
import {
  allocateDiscount,
  authErrorText,
  bestSale,
  checkSlot,
  customerOrderNotif,
  dailyPopup,
  deliverySlots,
  deviceLabel,
  discountInLineTerms,
  etaWithLoad,
  evaluateCoupon,
  hoursLabel,
  idleSignOutApplies,
  idleState,
  istDayKey,
  liveBanners,
  markPopupSeen,
  normaliseCouponCode,
  otpSendBlocked,
  priceOnlineOrder,
  promoState,
  PromoError,
  ratingSummary,
  resendWaitSeconds,
  salePriceOf,
  storeOpenAt,
  unreadCount,
  validateBanner,
  validateCoupon,
  validateRating,
  validateSale,
  validateTip,
  OrderError,
  type BatchState,
  type Banner,
  type Coupon,
  type SaleEvent,
  type SaleSnapshot,
} from '../src/index.js';

// 10 Dec 2026, 11:30 IST
const NOW = Date.parse('2026-12-10T06:00:00Z');
const DAY = 86_400_000;
const HOUR = 3_600_000;

const banner = (o: Partial<Banner>): Banner => ({ bannerId: 'b1', vendorId: 'V1', storeId: null, placement: 'HOME', theme: 'diwali', title: 'Diwali', subtitle: null, ctaLabel: null, target: null, startsMs: NOW - DAY, endsMs: NOW + DAY, active: true, sort: 100, createdMs: NOW - DAY, ...o });
const coupon = (o: Partial<Coupon>): Coupon => ({ code: 'DIWALI100', vendorId: 'V1', title: '₹100 off', kind: 'FLAT', value: 10_000, maxDiscount: 0, minOrder: 49_900, firstOrderOnly: false, perUserLimit: 1, totalLimit: 0, usedCount: 0, startsMs: NOW - DAY, endsMs: NOW + DAY, active: true, visible: true, createdMs: NOW - DAY, ...o });
const sale = (o: Partial<SaleEvent>): SaleEvent => ({ saleId: 's1', vendorId: 'V1', storeId: null, name: 'Dry fruit week', percentOff: 10, productIds: [], category: 'Dry fruits', startsMs: NOW - DAY, endsMs: NOW + DAY, active: true, createdMs: NOW - DAY, ...o });

describe('festival banners and the daily popup', () => {
  it('shows live banners only, in order, and hides ended / switched-off / other-store ones', () => {
    const list = [banner({ bannerId: 'a', sort: 5 }), banner({ bannerId: 'b', sort: 1 }), banner({ bannerId: 'off', active: false }), banner({ bannerId: 'old', endsMs: NOW - 1 }), banner({ bannerId: 'later', startsMs: NOW + HOUR }), banner({ bannerId: 's2', storeId: 'S2' }), banner({ bannerId: 'pop', placement: 'POPUP' })];
    expect(liveBanners(list, NOW, 'S1').map((b) => b.bannerId)).toEqual(['b', 'a']);
    expect(liveBanners(list, NOW, 'S2').map((b) => b.bannerId)).toEqual(['b', 'a', 's2']);
    expect(promoState(list[3]!, NOW)).toBe('ENDED');
    expect(promoState(list[4]!, NOW)).toBe('SCHEDULED');
    expect(promoState(list[2]!, NOW)).toBe('OFF');
  });

  it('shows each popup once per Indian calendar day', () => {
    const list = [banner({ bannerId: 'p', placement: 'POPUP' })];
    expect(dailyPopup(list, {}, NOW, 'S1')?.bannerId).toBe('p');
    const seen = markPopupSeen({}, 'p', NOW);
    expect(dailyPopup(list, seen, NOW + 5 * HOUR, 'S1')).toBeNull(); // 4:30 pm same day
    // 10 Dec 23:59 IST vs 11 Dec 00:01 IST
    const lateNight = Date.parse('2026-12-10T18:29:00Z');
    expect(istDayKey(lateNight)).toBe('2026-12-10');
    expect(dailyPopup(list, seen, lateNight, 'S1')).toBeNull();
    expect(dailyPopup(list, seen, lateNight + 2 * 60_000, 'S1')?.bannerId).toBe('p');
  });

  it('forgets popup records older than a week', () => {
    const seen = markPopupSeen({ old: '2026-11-01' }, 'p', NOW);
    expect(seen).toEqual({ p: '2026-12-10' });
  });

  it('validates banners', () => {
    expect(() => validateBanner({ placement: 'HOME', theme: 'diwali', title: 'Hi', startsMs: NOW, endsMs: NOW + DAY }, NOW)).toThrow(PromoError);
    expect(() => validateBanner({ placement: 'HOME', theme: 'diwali', title: 'Diwali sale', startsMs: NOW, endsMs: NOW - 1 }, NOW)).toThrow(/after the start/);
    expect(() => validateBanner({ placement: 'HOME', theme: 'diwali', title: 'Diwali sale', startsMs: NOW, endsMs: NOW + 200 * DAY }, NOW)).toThrow(/at most/);
    const v = validateBanner({ placement: 'POPUP', theme: 'holi', title: '  Holi   hai ', startsMs: NOW, endsMs: NOW + DAY, target: { kind: 'coupon', code: 'holi-50' } }, NOW);
    expect(v.title).toBe('Holi hai');
    expect(v.target).toEqual({ kind: 'coupon', code: 'HOLI50' });
  });
});

describe('festival sale prices', () => {
  it('takes the biggest live sale for a product or its category', () => {
    const list = [sale({ saleId: 'cat', percentOff: 10 }), sale({ saleId: 'prod', percentOff: 15, category: null, productIds: ['kaju'] }), sale({ saleId: 'off', percentOff: 50, active: false })];
    expect(bestSale(list, { productId: 'kaju', category: 'Dry fruits' }, 'S1', NOW)?.saleId).toBe('prod');
    expect(bestSale(list, { productId: 'badam', category: 'Dry fruits' }, 'S1', NOW)?.saleId).toBe('cat');
    expect(bestSale(list, { productId: 'kapur', category: 'Pooja' }, 'S1', NOW)).toBeNull();
    expect(salePriceOf(52_000, 10)).toBe(46_800);
    expect(salePriceOf(1, 90)).toBe(1);
  });
  it('rejects a sale with no products and no category', () => {
    expect(() => validateSale({ name: 'Sale', percentOff: 10, startsMs: NOW, endsMs: NOW + DAY }, NOW)).toThrow(/Pick products/);
    expect(() => validateSale({ name: 'Sale', percentOff: 95, category: 'X', startsMs: NOW, endsMs: NOW + DAY }, NOW)).toThrow(/1–90/);
  });
});

describe('coupons', () => {
  const ctx = { itemsTotal: 60_000, deliveryFee: 2500, ordersBefore: 2, usesByUser: 0, nowMs: NOW };
  it('gives flat, capped percent and free delivery', () => {
    expect(evaluateCoupon(coupon({}), ctx)).toEqual({ discount: 10_000, freeDelivery: false });
    expect(evaluateCoupon(coupon({ kind: 'PERCENT', value: 20, maxDiscount: 5000 }), ctx).discount).toBe(5000);
    expect(evaluateCoupon(coupon({ kind: 'PERCENT', value: 10, maxDiscount: 0 }), ctx).discount).toBe(6000);
    expect(evaluateCoupon(coupon({ kind: 'FREE_DELIVERY', value: 0, minOrder: 0 }), ctx)).toEqual({ discount: 0, freeDelivery: true });
  });
  it('explains why a code does not apply', () => {
    expect(() => evaluateCoupon(null, ctx)).toThrow(/not valid/);
    expect(() => evaluateCoupon(coupon({}), { ...ctx, itemsTotal: 40_000 })).toThrow(/₹99 more/);
    expect(() => evaluateCoupon(coupon({ firstOrderOnly: true }), ctx)).toThrow(/first order/);
    expect(() => evaluateCoupon(coupon({}), { ...ctx, usesByUser: 1 })).toThrow(/already used/);
    expect(() => evaluateCoupon(coupon({ totalLimit: 5, usedCount: 5 }), ctx)).toThrow(/fully used/);
    expect(() => evaluateCoupon(coupon({ endsMs: NOW }), ctx)).toThrow(/expired/);
    expect(() => evaluateCoupon(coupon({ kind: 'FREE_DELIVERY', value: 0 }), { ...ctx, deliveryFee: 0 })).toThrow(/already free/);
  });
  it('normalises and validates codes', () => {
    expect(normaliseCouponCode(' diwali-100 ')).toBe('DIWALI100');
    expect(() => validateCoupon({ code: 'ab', title: 'x off', kind: 'FLAT', value: 100, startsMs: NOW, endsMs: NOW + DAY }, NOW)).toThrow(/4–15/);
    expect(() => validateCoupon({ code: 'FLAT500', title: 'Big', kind: 'FLAT', value: 50_000, minOrder: 40_000, startsMs: NOW, endsMs: NOW + DAY }, NOW)).toThrow(/less than the minimum/);
  });
  it('splits a discount across lines exactly', () => {
    const s = allocateDiscount([{ productId: 'a', value: 333 }, { productId: 'b', value: 333 }, { productId: 'c', value: 334 }], 100);
    expect(Object.values(s).reduce((a, b) => a + b, 0)).toBe(100);
    expect(discountInLineTerms(11_800, 'EXCLUSIVE', 18)).toBe(10_000);
    expect(discountInLineTerms(11_800, 'INCLUSIVE', 18)).toBe(11_800);
  });
});

describe('checkout pricing (sale + coupon + tip)', () => {
  const b = (id: string, qty: number): BatchState => ({ batchId: id, batchNumber: id, mfgMs: null, expiryMs: NOW + 200 * DAY, receivedMs: NOW - DAY, qty, recalled: false, purchasePrice: 30_000, mrp: 60_000 });
  const snap = (): SaleSnapshot => ({
    nowMs: NOW,
    store: { storeId: 'S1', vendorId: 'V1', name: 'Johari', stateCode: '08', addressLine: 'Johari', city: 'Jaipur', pincode: '302003', gstin: null, fssaiLicenseNo: null, isActive: true },
    vendor: { vendorId: 'V1', legalName: 'PX', tradeName: 'PX', gstin: null, fssaiLicenseNo: null, stateCode: '08', invoicePrefix: 'PX', registeredAddress: 'Jaipur' },
    products: {
      kaju: { productId: 'kaju', name: 'Kaju', hsnCode: '0801', gstSlab: 5, cessRate: 0, taxType: 'INCLUSIVE', unit: 'PAC', complianceStatus: 'APPROVED', category: 'Dry fruits' },
      dhoop: { productId: 'dhoop', name: 'Dhoop', hsnCode: '3307', gstSlab: 12, cessRate: 0, taxType: 'EXCLUSIVE', unit: 'PAC', complianceStatus: 'APPROVED', category: 'Pooja' },
    },
    inventory: {
      kaju: { productId: 'kaju', productName: 'Kaju', sellingPrice: 52_000, mrp: 60_000, onHand: 5, reorderThreshold: 1, aisleBinCode: 'A', isListed: true },
      dhoop: { productId: 'dhoop', productName: 'Dhoop', sellingPrice: 10_000, mrp: 15_000, onHand: 5, reorderThreshold: 1, aisleBinCode: 'B', isListed: true },
    },
    batches: { kaju: [b('k1', 5)], dhoop: [b('d1', 5)] },
    counterLastSeq: 0,
  });
  const base = { channel: 'ONLINE' as const, items: [{ productId: 'kaju', qty: 1 }, { productId: 'dhoop', qty: 1 }], payment: { method: 'COD' as const, status: 'PENDING' as const, providerRef: null }, buyer: { placeOfSupplyStateCode: '08' }, actorUid: 'u' };
  const fees = { baseDeliveryFee: 2500, freeDeliveryAbove: 99_900, surgeMultiplierBps: 10_000 };

  it('bills sale prices, the coupon as an invoice discount and the tip on top', () => {
    const r = priceOnlineOrder({ base, snap: snap(), fees, sales: [sale({})], couponCode: 'diwali100', coupon: coupon({}), ordersBefore: 0, usesByUser: 0, tip: 2000, walletBalance: 0 });
    // kaju 520 → 468 on sale; dhoop 100 + 12% = 112 → items 580
    expect(r.itemsTotal).toBe(58_000);
    expect(r.saleSavings).toBe(5200);
    expect(r.couponDiscount).toBe(10_000);
    expect(r.plan.lines.find((l) => l.productId === 'kaju')?.listPrice).toBe(52_000);
    expect(r.plan.computation.totals.discount).toBeGreaterThan(0);
    // 580 − 100 + 25 delivery = 505
    expect(r.plan.computation.totals.grandTotal).toBe(50_500);
    expect(r.tip).toBe(2000);
    expect(r.payable).toBe(52_500);
    expect(r.couponCode).toBe('DIWALI100');
  });

  it('free-delivery coupon drops the delivery line', () => {
    const r = priceOnlineOrder({ base, snap: snap(), fees, sales: [], couponCode: 'FREEDEL', coupon: coupon({ code: 'FREEDEL', kind: 'FREE_DELIVERY', value: 0, minOrder: 0 }), ordersBefore: 0, usesByUser: 0, walletBalance: 0 });
    expect(r.charges).toEqual([]);
    expect(r.deliveryFeeBefore).toBe(2500);
    expect(r.freeDelivery).toBe(true);
  });

  it('a bad code stops the order with the reason', () => {
    expect(() => priceOnlineOrder({ base, snap: snap(), fees, sales: [], couponCode: 'NOPE', coupon: null, ordersBefore: 0, usesByUser: 0, walletBalance: 0 })).toThrow(PromoError);
  });

  it('checks the COD limit on the amount payable including the tip', () => {
    const big = { ...base, items: [{ productId: 'kaju', qty: 5 }, { productId: 'dhoop', qty: 5 }] };
    expect(() => priceOnlineOrder({ base: big, snap: snap(), fees, sales: [], ordersBefore: 0, usesByUser: 0, tip: 20_000, walletBalance: 0 })).toThrow(OrderError);
  });
});

describe('store hours, slots and ETA', () => {
  const h = { openMin: 7 * 60, closeMin: 22 * 60 };
  it('knows when the store is open', () => {
    expect(storeOpenAt(h, NOW)).toBe(true); // 11:30
    const night = Date.parse('2026-12-10T17:00:00Z'); // 22:30 IST
    expect(storeOpenAt(h, night)).toBe(false);
    expect(hoursLabel(h, night)).toBe('Closed · opens 7 am');
    expect(storeOpenAt({ openMin: 18 * 60, closeMin: 60 }, night)).toBe(true); // runs past midnight
  });
  it('offers hourly slots from an hour after now, today and tomorrow', () => {
    const s = deliverySlots(h, NOW);
    expect(s[0]!.label).toBe('Today, 1–2 pm'); // 11:30 + 60 min lead → first full slot 1 pm (12:30 not aligned)
    expect(s.filter((x) => x.day === 'Tomorrow')).toHaveLength(15);
    expect(s.at(-1)!.label).toBe('Tomorrow, 9–10 pm');
    expect(checkSlot(h, s[0]!, NOW)?.label).toBe(s[0]!.label);
    expect(() => checkSlot(h, { startMs: s[0]!.startMs + 1, endMs: s[0]!.endMs }, NOW)).toThrow(/no longer available/);
    const night = Date.parse('2026-12-10T17:00:00Z');
    expect(() => checkSlot(h, null, night)).toThrow(/closed now/);
  });
  it('adds a little time per queued order', () => {
    expect(etaWithLoad(18, 0, 2)).toBe(18);
    expect(etaWithLoad(18, 6, 2)).toBe(26);
    expect(etaWithLoad(5, 0, 1)).toBe(10);
    expect(etaWithLoad(null, 3, 1)).toBeNull();
  });
});

describe('ratings, tips and notifications', () => {
  it('validates tips and ratings', () => {
    expect(validateTip(2000)).toBe(2000);
    expect(validateTip(undefined)).toBe(0);
    expect(() => validateTip(50)).toThrow(/₹1–₹200/);
    expect(() => validateTip(30_000)).toThrow();
    const r = validateRating({ orderId: 'o', stars: 5, riderStars: 4, tags: ['On time', 'On time'], comment: '  great  ' }, { status: 'DELIVERED', rated: false, hadRider: true }, NOW);
    expect(r).toMatchObject({ stars: 5, riderStars: 4, tags: ['On time'], comment: 'great' });
    expect(() => validateRating({ orderId: 'o', stars: 5 }, { status: 'PACKED', rated: false, hadRider: false }, NOW)).toThrow(/after it is delivered/);
    expect(() => validateRating({ orderId: 'o', stars: 5 }, { status: 'DELIVERED', rated: true, hadRider: false }, NOW)).toThrow(/already/);
    expect(() => validateRating({ orderId: 'o', stars: 4, tags: ['Made up'] }, { status: 'DELIVERED', rated: false, hadRider: false }, NOW)).toThrow(/listed tags/);
    expect(ratingSummary([5, 4, 4, 1])).toEqual({ avg: 3.5, count: 4, dist: [1, 0, 0, 2, 1] });
  });
  it('writes order messages without the delivery code', () => {
    const m = customerOrderNotif('OUT_FOR_DELIVERY', { orderId: 'abcdef123456', storeName: 'Johari' });
    expect(m?.title).toBe('On the way');
    expect(m?.body).not.toMatch(/\d{4}\b(?!.*page)/);
    expect(customerOrderNotif('CANCELLED', { orderId: 'x123456', storeName: 'J', refunded: 56_000 })?.body).toMatch(/₹560 is back/);
    expect(customerOrderNotif('PICKING', { orderId: 'x', storeName: 'J' })).toBeNull();
    expect(unreadCount([{ atMs: 1 }, { atMs: 5 }, { atMs: 9 }], 5)).toBe(1);
  });
});

describe('login and sessions', () => {
  it('limits OTP resends', () => {
    expect(resendWaitSeconds(NOW - 10_000, NOW)).toBe(20);
    expect(otpSendBlocked([NOW - 10_000], NOW)).toMatch(/Wait 20 s/);
    const five = [1, 2, 3, 4, 5].map((m) => NOW - m * 60_000);
    expect(otpSendBlocked(five, NOW)).toMatch(/Try again in 10 min/);
    expect(otpSendBlocked(five.map((t) => t - 20 * 60_000), NOW)).toBeNull();
    expect(authErrorText('auth/invalid-verification-code', 'x')).toMatch(/wrong/);
    expect(authErrorText('auth/whatever', 'Fallback')).toBe('Fallback');
  });
  it('names devices and signs idle staff out', () => {
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14) AppleWebKit Chrome/131 Mobile Safari/537.36')).toBe('Chrome on Android');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit Version/17.0 Mobile Safari/604.1')).toBe('Safari on iPhone');
    expect(deviceLabel('', 'ios')).toBe('Pansari app on iPhone');
    expect(idleSignOutApplies('staff')).toBe(true);
    expect(idleSignOutApplies('customer')).toBe(false);
    expect(idleSignOutApplies('rider')).toBe(false);
    expect(idleState(NOW - 29.5 * 60_000, NOW)).toEqual({ warn: true, expired: false, secondsLeft: 30 });
    expect(idleState(NOW - 31 * 60_000, NOW).expired).toBe(true);
  });
});

describe('search', () => {
  it('finds products by Hindi or English names and spelling variants', async () => {
    const { searchItems, pushRecentSearch } = await import('../src/index.js');
    const items = [{ name: 'Kaju W320 500 g', nameHi: 'काजू' }, { name: 'Badam California 500 g' }, { name: 'Kapur (camphor) 50 g' }, { name: 'Chai patti 250 g' }];
    const names = (q: string) => searchItems(items, q, (x) => x).map((x) => x.name);
    expect(names('cashew')).toEqual(['Kaju W320 500 g']);
    expect(names('almond')).toEqual(['Badam California 500 g']);
    expect(names('badaam')).toEqual(['Badam California 500 g']);
    expect(names('tea')).toEqual(['Chai patti 250 g']);
    expect(names('काजू')).toEqual(['Kaju W320 500 g']);
    expect(names('kap')).toEqual(['Kapur (camphor) 50 g']);
    expect(names('xyz')).toEqual([]);
    expect(names('')).toHaveLength(4);
    expect(pushRecentSearch(['kaju', 'tea'], 'Tea')).toEqual(['Tea', 'kaju']);
  });
});

describe('brand', () => {
  it('exposes the brand and module switches', async () => {
    const { BRAND, featureOn } = await import('../src/brand.js');
    expect(BRAND.name.length).toBeGreaterThan(2);
    expect(BRAND.colors.primary).toMatch(/^#[0-9a-f]{6}$/i);
    expect(featureOn('khata')).toBe(BRAND.features.khata !== false);
  });
});
