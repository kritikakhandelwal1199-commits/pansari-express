/**
 * Ratings and rider tips.
 *
 * After delivery the customer rates the order (1–5) and, optionally, the rider (1–5), picks a few tags
 * and may leave a comment. One rating per order. A tip is chosen at checkout and goes fully to the rider:
 * it is not part of the GST invoice (it is not the shop's supply), it is added to what the customer pays
 * and to the rider's earnings when the order is delivered. Cash orders: the rider collects it in cash.
 */
import type { Paise } from '../money.js';

export const TIP_OPTIONS: Paise[] = [1000, 2000, 3000, 5000];
export const TIP_MAX: Paise = 20_000;

export const GOOD_TAGS = ['On time', 'Fresh items', 'Well packed', 'Polite rider', 'Good prices'] as const;
export const BAD_TAGS = ['Late', 'Item missing', 'Damaged', 'Wrong item', 'Rude behaviour', 'Expiry close'] as const;

export class FeedbackError extends Error {
  constructor(readonly code: 'BAD_TIP' | 'BAD_STARS' | 'BAD_TAG' | 'NOT_DELIVERED' | 'ALREADY_RATED', message: string) {
    super(message);
    this.name = 'FeedbackError';
  }
}

export function validateTip(tip: unknown): Paise {
  const t = tip === undefined || tip === null ? 0 : tip;
  if (!(Number.isSafeInteger(t) && (t as number) >= 0 && (t as number) <= TIP_MAX) || ((t as number) > 0 && (t as number) < 100)) throw new FeedbackError('BAD_TIP', 'Tip must be ₹1–₹200');
  return t as Paise;
}

export interface RatingInput {
  orderId: string;
  stars: number;
  riderStars?: number | null;
  tags?: string[];
  comment?: string | null;
}

export interface Rating {
  orderId: string;
  stars: number;
  riderStars: number | null;
  tags: string[];
  comment: string | null;
  atMs: number;
}

const star = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 5;

export function validateRating(i: RatingInput, order: { status: string; rated: boolean; hadRider: boolean }, nowMs: number): Rating {
  if (order.status !== 'DELIVERED') throw new FeedbackError('NOT_DELIVERED', 'You can rate the order after it is delivered');
  if (order.rated) throw new FeedbackError('ALREADY_RATED', 'You have already rated this order');
  if (!star(i.stars)) throw new FeedbackError('BAD_STARS', 'Pick 1 to 5 stars');
  const riderStars = order.hadRider && i.riderStars !== null && i.riderStars !== undefined ? i.riderStars : null;
  if (riderStars !== null && !star(riderStars)) throw new FeedbackError('BAD_STARS', 'Pick 1 to 5 stars for the rider');
  const allowed = new Set<string>([...GOOD_TAGS, ...BAD_TAGS]);
  const tags = [...new Set(i.tags ?? [])];
  if (tags.length > 6 || tags.some((t) => !allowed.has(t))) throw new FeedbackError('BAD_TAG', 'Pick from the listed tags');
  const comment = (i.comment ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
  return { orderId: i.orderId, stars: i.stars, riderStars, tags, comment, atMs: nowMs };
}

export function ratingSummary(stars: number[]): { avg: number | null; count: number; dist: [number, number, number, number, number] } {
  const dist: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (const s of stars) if (star(s)) dist[s - 1]! += 1;
  const count = dist.reduce((a, b) => a + b, 0);
  const avg = count ? Math.round((dist.reduce((a, n, i) => a + n * (i + 1), 0) / count) * 10) / 10 : null;
  return { avg, count, dist };
}
