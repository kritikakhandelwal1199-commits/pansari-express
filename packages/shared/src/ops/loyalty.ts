/**
 * Stage 3 — keep customers coming back:
 *   loyalty points   1 point per ₹100 of goods on a delivered order; 1 point = ₹1 into the wallet (min 50)
 *   referral         new customer types a friend's code before their first order; when that first order
 *                    is delivered both get ₹50 in the wallet (a referrer earns at most 20 times)
 *   substitutes      similar in-stock items when something is out of stock
 *   repeat orders    the same basket every N days, placed automatically (COD or wallet)
 * Money is paise. Everything here is pure so the demo and Cloud Functions share it.
 */
import type { Paise } from '../money.js';
import { BRAND } from '../brand.js';
import type { NotifMessage } from './notify.js';

export class RewardError extends Error {
  constructor(
    public code: 'MIN_POINTS' | 'NOT_ENOUGH_POINTS' | 'BAD_CODE' | 'OWN_CODE' | 'ALREADY_REFERRED' | 'NOT_NEW' | 'BAD_SCHEDULE' | 'EMPTY',
    message: string,
  ) {
    super(message);
    this.name = 'RewardError';
  }
}

export const LOYALTY = {
  /** Goods value (paise) per point earned. */
  earnEvery: 10_000,
  /** Wallet paise per point redeemed. */
  pointValue: 100,
  minRedeem: 50,
  /** Points cannot be redeemed more than this many at a time (keeps a stolen login from draining years of points). */
  maxRedeem: 5_000,
} as const;

export const REFERRAL = { bonus: 5_000 as Paise, refereeBonus: 5_000 as Paise, maxPerReferrer: 20 } as const;

/** Goods value of an order: grand total less delivery and other charges (tip is never on the invoice). */
export function goodsValue(grandTotal: Paise, charges: { amount: Paise }[] = []): Paise {
  return Math.max(0, grandTotal - charges.reduce((a, c) => a + c.amount, 0));
}

export function pointsFor(goods: Paise): number {
  return Math.max(0, Math.floor(goods / LOYALTY.earnEvery));
}

/** Points taken back when part of an order is refunded (never below zero). */
export function pointsClawback(refund: Paise, balance: number): number {
  return Math.min(Math.max(0, balance), pointsFor(refund));
}

export function planRedeem(points: number, balance: number): { points: number; amount: Paise } {
  if (!Number.isInteger(points) || points < LOYALTY.minRedeem) throw new RewardError('MIN_POINTS', `Redeem at least ${LOYALTY.minRedeem} points`);
  if (points > balance) throw new RewardError('NOT_ENOUGH_POINTS', `You have ${balance} points`);
  if (points > LOYALTY.maxRedeem) throw new RewardError('MIN_POINTS', `Redeem up to ${LOYALTY.maxRedeem} points at a time`);
  return { points, amount: points * LOYALTY.pointValue };
}

/* ---------------- referral ---------------- */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Stable, readable code for a user: brand prefix + 5 characters hashed from the uid (no 0/O/1/I/L). */
export function referralCodeFor(uid: string, salt = 0): string {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < uid.length; i++) h = Math.imul(h ^ uid.charCodeAt(i), 16777619) >>> 0;
  let s = '';
  for (let i = 0; i < 5; i++) {
    s += CODE_ALPHABET[h % CODE_ALPHABET.length];
    h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0;
  }
  const prefix = BRAND.shortName.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'REF';
  return `${prefix}${s}`;
}

export function normaliseReferralCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

export function checkReferral(i: { code: string; ownerUid: string | null; uid: string; referredBy: string | null; ordersBefore: number; referrerCount: number }): string {
  if (!i.ownerUid) throw new RewardError('BAD_CODE', 'That referral code does not exist');
  if (i.ownerUid === i.uid) throw new RewardError('OWN_CODE', 'You cannot use your own code');
  if (i.referredBy) throw new RewardError('ALREADY_REFERRED', 'A referral code is already on your account');
  if (i.ordersBefore > 0) throw new RewardError('NOT_NEW', 'Referral codes are for your first order only');
  if (i.referrerCount >= REFERRAL.maxPerReferrer) throw new RewardError('BAD_CODE', 'This code has been used the maximum number of times');
  return i.ownerUid;
}

/* ---------------- substitutes ---------------- */
export interface SubCandidate {
  productId: string;
  name: string;
  category: string | null;
  price: Paise;
  inStock: boolean;
}

const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9ऀ-ॿ]+/).filter((w) => w.length > 2));

/** Up to `n` in-stock items from the same category, closest in name and price first. */
export function suggestSubstitutes(target: SubCandidate, all: SubCandidate[], n = 3): SubCandidate[] {
  const tw = words(target.name);
  return all
    .filter((c) => c.productId !== target.productId && c.inStock && c.category && c.category === target.category)
    .map((c) => {
      const cw = words(c.name);
      let shared = 0;
      for (const w of cw) if (tw.has(w)) shared++;
      const priceGap = target.price > 0 ? Math.abs(c.price - target.price) / target.price : 1;
      return { c, score: shared * 2 - Math.min(priceGap, 3) };
    })
    .sort((a, b) => b.score - a.score || a.c.price - b.c.price)
    .slice(0, n)
    .map((x) => x.c);
}

/* ---------------- repeat orders ---------------- */
export const REPEAT_EVERY_DAYS = [1, 2, 3, 7, 14, 30] as const;
export type RepeatEvery = (typeof REPEAT_EVERY_DAYS)[number];
export const REPEAT_PAYMENTS = ['COD', 'WALLET'] as const;
export type RepeatPayment = (typeof REPEAT_PAYMENTS)[number];
export const REPEAT_MAX_ITEMS = 30;

const IST = 330 * 60_000;
const DAY = 86_400_000;

export function repeatLabel(every: number): string {
  return every === 1 ? 'Every day' : every === 7 ? 'Every week' : every === 14 ? 'Every 2 weeks' : every === 30 ? 'Every month' : `Every ${every} days`;
}

/** Next time (ms) at `hourIst`:00 IST that is at least `minGapMs` after `afterMs`, stepping `every` days from the first. */
export function nextRepeatRun(afterMs: number, every: number, hourIst: number, minGapMs = 60 * 60_000): number {
  if (!REPEAT_EVERY_DAYS.includes(every as RepeatEvery)) throw new RewardError('BAD_SCHEDULE', 'Choose how often');
  if (!Number.isInteger(hourIst) || hourIst < 6 || hourIst > 21) throw new RewardError('BAD_SCHEDULE', 'Choose a time between 6 am and 9 pm');
  const dayStartIst = Math.floor((afterMs + IST) / DAY) * DAY - IST;
  let t = dayStartIst + hourIst * 3_600_000;
  while (t < afterMs + minGapMs) t += DAY;
  return t;
}

/** After a run (placed or failed), the next run is `every` days after the scheduled time. */
export function advanceRepeat(scheduledMs: number, every: number, nowMs: number): number {
  let t = scheduledMs + every * DAY;
  while (t <= nowMs) t += every * DAY;
  return t;
}

export function validateRepeat(i: { items: { productId: string; qty: number }[]; every: number; hourIst: number; payment: string }): void {
  if (!i.items.length) throw new RewardError('EMPTY', 'Add at least one item');
  if (i.items.length > REPEAT_MAX_ITEMS) throw new RewardError('EMPTY', `Up to ${REPEAT_MAX_ITEMS} items`);
  for (const it of i.items) if (!Number.isInteger(it.qty) || it.qty < 1 || it.qty > 50) throw new RewardError('EMPTY', 'Quantity must be 1–50');
  if (!REPEAT_PAYMENTS.includes(i.payment as RepeatPayment)) throw new RewardError('BAD_SCHEDULE', 'Repeat orders are paid by cash on delivery or wallet');
  nextRepeatRun(0, i.every, i.hourIst);
}

/* ---------------- messages ---------------- */
export const rewardTexts: Record<'points' | 'referral' | 'backInStock' | 'repeatPlaced' | 'repeatFailed', (...a: never[]) => NotifMessage> & {
  points: (pts: number, orderId: string) => NotifMessage;
  referral: (amount: Paise) => NotifMessage;
  backInStock: (name: string, productId: string) => NotifMessage;
  repeatPlaced: (orderId: string) => NotifMessage;
  repeatFailed: (why: string) => NotifMessage;
} = {
  points: (pts: number, orderId: string) => ({ kind: 'SYSTEM', title: `You earned ${pts} points`, body: `For order #${orderId.slice(-6).toUpperCase()}. Turn points into ${BRAND.walletName} money from your account.`, link: '/shop/account' }),
  referral: (amount: Paise) => ({ kind: 'SYSTEM', title: 'Referral reward added', body: `₹${amount / 100} is in your ${BRAND.walletName}. Thanks for spreading the word!`, link: '/shop/account' }),
  backInStock: (name: string, productId: string) => ({ kind: 'STOCK', title: `${name} is back in stock`, body: 'Order now before it runs out again.', link: `/shop?p=${productId}` }),
  repeatPlaced: (orderId: string) => ({ kind: 'ORDER', title: 'Your repeat order is placed', body: `Order #${orderId.slice(-6).toUpperCase()} is on its way to the store.`, link: `/shop/orders/view?id=${orderId}` }),
  repeatFailed: (why: string) => ({ kind: 'ORDER', title: 'Repeat order could not be placed', body: why, link: '/shop/account' }),
};
