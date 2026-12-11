import { describe, expect, it } from 'vitest';
import { advanceRepeat, checkReferral, goodsValue, nextRepeatRun, planRedeem, pointsClawback, pointsFor, referralCodeFor, suggestSubstitutes, validateRepeat } from '../src/index.js';

describe('loyalty + referral + substitutes + repeat orders', () => {
  it('earns 1 point per ₹100 of goods and redeems 1 point = ₹1', () => {
    expect(pointsFor(goodsValue(54_900, [{ amount: 3_000 }]))).toBe(5);
    expect(pointsFor(9_999)).toBe(0);
    expect(planRedeem(60, 75)).toEqual({ points: 60, amount: 6_000 });
    expect(() => planRedeem(40, 75)).toThrow(/at least 50/);
    expect(() => planRedeem(80, 75)).toThrow(/75 points/);
    expect(pointsClawback(25_000, 1)).toBe(1);
  });
  it('referral codes are stable and rules hold', () => {
    const a = referralCodeFor('uidA');
    expect(a).toBe(referralCodeFor('uidA'));
    expect(a).not.toBe(referralCodeFor('uidB'));
    expect(a).toMatch(/^[A-Z]{3}[A-Z2-9]{5}$/);
    const base = { code: a, ownerUid: 'uidA', uid: 'uidB', referredBy: null, ordersBefore: 0, referrerCount: 0 };
    expect(checkReferral(base)).toBe('uidA');
    expect(() => checkReferral({ ...base, uid: 'uidA' })).toThrow(/own code/);
    expect(() => checkReferral({ ...base, ordersBefore: 1 })).toThrow(/first order/);
    expect(() => checkReferral({ ...base, ownerUid: null })).toThrow(/does not exist/);
  });
  it('suggests in-stock items from the same category, closest first', () => {
    const t = { productId: 'p1', name: 'Kaju W320 500 g', category: 'dry_fruits', price: 50_000, inStock: false };
    const all = [t, { productId: 'p2', name: 'Kaju W240 500 g', category: 'dry_fruits', price: 62_000, inStock: true }, { productId: 'p3', name: 'Badam 500 g', category: 'dry_fruits', price: 48_000, inStock: true }, { productId: 'p4', name: 'Kaju broken', category: 'dry_fruits', price: 30_000, inStock: false }, { productId: 'p5', name: 'Kaju roli', category: 'pooja', price: 50_000, inStock: true }];
    expect(suggestSubstitutes(t, all).map((x) => x.productId)).toEqual(['p2', 'p3']);
  });
  it('schedules repeat orders at a fixed IST hour', () => {
    const now = Date.UTC(2026, 11, 11, 4, 0); // 9:30 am IST
    const first = nextRepeatRun(now, 7, 8);
    expect(new Date(first).toISOString()).toBe('2026-12-12T02:30:00.000Z'); // tomorrow 8 am IST
    expect(nextRepeatRun(now, 1, 18)).toBe(Date.UTC(2026, 11, 11, 12, 30));
    expect(advanceRepeat(first, 7, first + 1000)).toBe(first + 7 * 86_400_000);
    expect(() => validateRepeat({ items: [{ productId: 'a', qty: 1 }], every: 5, hourIst: 8, payment: 'COD' })).toThrow(/how often/);
    expect(() => validateRepeat({ items: [{ productId: 'a', qty: 1 }], every: 7, hourIst: 8, payment: 'CARD' })).toThrow(/cash on delivery/);
  });
});
