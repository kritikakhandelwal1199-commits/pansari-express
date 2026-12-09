/**
 * Promotions — festival banners, the once-a-day popup, festival sale prices and coupons.
 *
 * Everything here is pure so the demo client, the Cloud Functions and the phone app use the same rules.
 * Times are epoch ms; "a day" is a calendar day in India (IST, UTC+5:30). Money is integer paise.
 *
 *   Banner      a card on the shop's home screen (placement HOME) or the popup shown once a day (POPUP).
 *               Live between startsMs and endsMs while `active`; the owner can switch it off in one tap
 *               and it hides itself after the end date.
 *   SaleEvent   "Diwali sale: 10% off dry fruits" — percent off chosen products or a whole category.
 *               The customer sees the struck-through price; the invoice bills the sale price.
 *   Coupon      a code typed in the cart: flat ₹ off, % off (capped) or free delivery, with a minimum
 *               order, first-order-only, per-customer and total limits.
 */
import type { Paise } from '../money.js';
import { roundHalfUp } from '../money.js';
import type { TaxType } from '../schema.js';

export class PromoError extends Error {
  constructor(
    readonly code:
      | 'BAD_TITLE'
      | 'BAD_DATES'
      | 'BAD_THEME'
      | 'BAD_TARGET'
      | 'BAD_PERCENT'
      | 'BAD_SCOPE'
      | 'BAD_CODE'
      | 'BAD_VALUE'
      | 'BAD_LIMIT'
      | 'NO_COUPON'
      | 'COUPON_OFF'
      | 'COUPON_NOT_STARTED'
      | 'COUPON_EXPIRED'
      | 'MIN_ORDER'
      | 'FIRST_ORDER_ONLY'
      | 'USED_UP'
      | 'USER_LIMIT'
      | 'NO_DELIVERY_FEE',
    message: string,
  ) {
    super(message);
    this.name = 'PromoError';
  }
}

const DAY = 86_400_000;
const IST = 330 * 60_000;
/** Longest a banner, sale or coupon can run in one go (the owner can make a new one after). */
export const PROMO_MAX_DAYS = 120;

/** Calendar day in India for a timestamp, "YYYY-MM-DD". */
export function istDayKey(ms: number): string {
  return new Date(ms + IST).toISOString().slice(0, 10);
}
/** Midnight (IST) that starts the given "YYYY-MM-DD", as epoch ms. */
export function istDayStartMs(dayKey: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (!m) throw new PromoError('BAD_DATES', 'Dates must be YYYY-MM-DD');
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - IST;
}

function checkWindow(startsMs: number, endsMs: number, nowMs: number) {
  if (!Number.isFinite(startsMs) || !Number.isFinite(endsMs) || endsMs <= startsMs) throw new PromoError('BAD_DATES', 'The end must be after the start');
  if (endsMs <= nowMs) throw new PromoError('BAD_DATES', 'The end date has already passed');
  if (endsMs - startsMs > PROMO_MAX_DAYS * DAY) throw new PromoError('BAD_DATES', `Run it for at most ${PROMO_MAX_DAYS} days`);
}

const live = (p: { active: boolean; startsMs: number; endsMs: number }, nowMs: number) => p.active && p.startsMs <= nowMs && nowMs < p.endsMs;

/* ------------------------------------------------------------------ */
/* Festival themes                                                     */
/* ------------------------------------------------------------------ */

export type FestivalTheme = 'diwali' | 'holi' | 'rakhi' | 'navratri' | 'sankranti' | 'eid' | 'karwachauth' | 'wedding' | 'sale';

/** Colours for each theme (background, text, accent) and a ready title the owner can keep or change. */
export const FESTIVAL_THEMES: Record<FestivalTheme, { label: string; bg: string; fg: string; accent: string; title: string; subtitle: string }> = {
  diwali: { label: 'Diwali', bg: '#3b1d0f', fg: '#fff4d6', accent: '#f6b73c', title: 'Diwali dhamaka', subtitle: 'Dry fruit gift packs, diyas and pooja samagri' },
  holi: { label: 'Holi', bg: '#7b2cbf', fg: '#ffffff', accent: '#ffd60a', title: 'Holi hai!', subtitle: 'Herbal gulal, thandai masala and sweets' },
  rakhi: { label: 'Raksha Bandhan', bg: '#b5179e', fg: '#ffffff', accent: '#ffd166', title: 'Rakhi special', subtitle: 'Rakhi, roli-chawal and gift hampers' },
  navratri: { label: 'Navratri', bg: '#9d0208', fg: '#fff3e0', accent: '#ffba08', title: 'Navratri vrat essentials', subtitle: 'Sabudana, kuttu atta, sendha namak' },
  sankranti: { label: 'Makar Sankranti', bg: '#0077b6', fg: '#ffffff', accent: '#ffd60a', title: 'Sankranti til-gud', subtitle: 'Til, gud and patang season snacks' },
  eid: { label: 'Eid', bg: '#1b4332', fg: '#ffffff', accent: '#d8f3dc', title: 'Eid Mubarak', subtitle: 'Sewaiyan, dates and dry fruits' },
  karwachauth: { label: 'Karwa Chauth', bg: '#6a040f', fg: '#ffffff', accent: '#f48c06', title: 'Karwa Chauth thali', subtitle: 'Karwa, sargi and pooja samagri' },
  wedding: { label: 'Shaadi season', bg: '#8b0000', fg: '#fff8e7', accent: '#e9c46a', title: 'Shaadi samagri', subtitle: 'Everything for the mandap, in one order' },
  sale: { label: 'Sale', bg: '#14532d', fg: '#ffffff', accent: '#facc15', title: 'Big savings week', subtitle: 'Fresh offers on daily kirana' },
};
export const FESTIVAL_THEME_IDS = Object.keys(FESTIVAL_THEMES) as FestivalTheme[];

/* ------------------------------------------------------------------ */
/* Banners + once-a-day popup                                          */
/* ------------------------------------------------------------------ */

export type PromoTarget = { kind: 'category'; category: string } | { kind: 'product'; productId: string } | { kind: 'coupon'; code: string };
export type BannerPlacement = 'HOME' | 'POPUP';

export interface Banner {
  bannerId: string;
  vendorId: string;
  /** null = every store of the shop */
  storeId: string | null;
  placement: BannerPlacement;
  theme: FestivalTheme;
  title: string;
  subtitle: string | null;
  ctaLabel: string | null;
  target: PromoTarget | null;
  startsMs: number;
  endsMs: number;
  active: boolean;
  /** Lower shows first. */
  sort: number;
  createdMs: number;
}

export interface BannerInput {
  bannerId?: string;
  storeId?: string | null;
  placement: BannerPlacement;
  theme: FestivalTheme;
  title: string;
  subtitle?: string | null;
  ctaLabel?: string | null;
  target?: PromoTarget | null;
  startsMs: number;
  endsMs: number;
  active?: boolean;
  sort?: number;
}

const clean = (s: string | null | undefined, max: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function validateTarget(t: PromoTarget | null | undefined): PromoTarget | null {
  if (!t) return null;
  if (t.kind === 'category' && clean(t.category, 40)) return { kind: 'category', category: clean(t.category, 40) };
  if (t.kind === 'product' && /^[A-Za-z0-9_-]{1,64}$/.test(t.productId ?? '')) return { kind: 'product', productId: t.productId };
  if (t.kind === 'coupon') return { kind: 'coupon', code: normaliseCouponCode(t.code) };
  throw new PromoError('BAD_TARGET', 'Choose what the banner opens');
}

/** Checks and tidies an owner's banner. Existing banners may keep a start date in the past. */
export function validateBanner(i: BannerInput, nowMs: number): Omit<Banner, 'bannerId' | 'vendorId' | 'createdMs'> {
  if (!FESTIVAL_THEME_IDS.includes(i.theme)) throw new PromoError('BAD_THEME', 'Choose a festival theme');
  if (i.placement !== 'HOME' && i.placement !== 'POPUP') throw new PromoError('BAD_THEME', 'Choose where it shows');
  const title = clean(i.title, 60);
  if (title.length < 3) throw new PromoError('BAD_TITLE', 'Give the banner a title (3–60 letters)');
  checkWindow(i.startsMs, i.endsMs, nowMs);
  return {
    storeId: i.storeId ? clean(i.storeId, 40) : null,
    placement: i.placement,
    theme: i.theme,
    title,
    subtitle: clean(i.subtitle, 120) || null,
    ctaLabel: clean(i.ctaLabel, 24) || null,
    target: validateTarget(i.target),
    startsMs: i.startsMs,
    endsMs: i.endsMs,
    active: i.active !== false,
    sort: Number.isFinite(i.sort) ? Math.max(0, Math.min(999, Math.round(i.sort!))) : 100,
  };
}

export function bannerLive(b: Banner, nowMs: number, storeId?: string | null): boolean {
  return live(b, nowMs) && (b.storeId === null || !storeId || b.storeId === storeId);
}

/** Banners to show now for a store, in display order. */
export function liveBanners(list: Banner[], nowMs: number, storeId: string | null | undefined, placement: BannerPlacement = 'HOME'): Banner[] {
  return list.filter((b) => b.placement === placement && bannerLive(b, nowMs, storeId)).sort((a, b) => a.sort - b.sort || b.createdMs - a.createdMs);
}

/** What the owner's list shows next to each banner. */
export function promoState(p: { active: boolean; startsMs: number; endsMs: number }, nowMs: number): 'LIVE' | 'SCHEDULED' | 'ENDED' | 'OFF' {
  if (!p.active) return 'OFF';
  if (nowMs >= p.endsMs) return 'ENDED';
  if (nowMs < p.startsMs) return 'SCHEDULED';
  return 'LIVE';
}

/** Days each popup was last shown on this device: { bannerId: "YYYY-MM-DD" }. */
export type PopupSeen = Record<string, string>;

/** The popup to show now, or null: each live popup at most once per calendar day per device. */
export function dailyPopup(list: Banner[], seen: PopupSeen, nowMs: number, storeId: string | null | undefined): Banner | null {
  const today = istDayKey(nowMs);
  return liveBanners(list, nowMs, storeId, 'POPUP').find((b) => seen[b.bannerId] !== today) ?? null;
}

/** Records that a popup was shown today; drops entries older than a week so the record stays small. */
export function markPopupSeen(seen: PopupSeen, bannerId: string, nowMs: number): PopupSeen {
  const weekAgo = istDayKey(nowMs - 7 * DAY);
  const out: PopupSeen = {};
  for (const [k, v] of Object.entries(seen)) if (v >= weekAgo) out[k] = v;
  out[bannerId] = istDayKey(nowMs);
  return out;
}

/* ------------------------------------------------------------------ */
/* Festival sale prices                                                */
/* ------------------------------------------------------------------ */

export interface SaleEvent {
  saleId: string;
  vendorId: string;
  storeId: string | null;
  name: string;
  /** 1–90 */
  percentOff: number;
  /** Products on sale; empty when the sale covers a category. */
  productIds: string[];
  category: string | null;
  startsMs: number;
  endsMs: number;
  active: boolean;
  createdMs: number;
}

export interface SaleInput {
  saleId?: string;
  storeId?: string | null;
  name: string;
  percentOff: number;
  productIds?: string[];
  category?: string | null;
  startsMs: number;
  endsMs: number;
  active?: boolean;
}

export const SALE_MAX_PERCENT = 90;

export function validateSale(i: SaleInput, nowMs: number): Omit<SaleEvent, 'saleId' | 'vendorId' | 'createdMs'> {
  const name = clean(i.name, 60);
  if (name.length < 3) throw new PromoError('BAD_TITLE', 'Name the sale (3–60 letters)');
  if (!(Number.isInteger(i.percentOff) && i.percentOff >= 1 && i.percentOff <= SALE_MAX_PERCENT)) throw new PromoError('BAD_PERCENT', `Discount must be 1–${SALE_MAX_PERCENT}%`);
  const productIds = [...new Set((i.productIds ?? []).filter((p) => /^[A-Za-z0-9_-]{1,64}$/.test(p)))].slice(0, 200);
  const category = clean(i.category, 40) || null;
  if (!productIds.length && !category) throw new PromoError('BAD_SCOPE', 'Pick products or a category for the sale');
  if (productIds.length && category) throw new PromoError('BAD_SCOPE', 'Pick products or a category, not both');
  checkWindow(i.startsMs, i.endsMs, nowMs);
  return { storeId: i.storeId ? clean(i.storeId, 40) : null, name, percentOff: i.percentOff, productIds, category, startsMs: i.startsMs, endsMs: i.endsMs, active: i.active !== false };
}

export function saleCovers(s: SaleEvent, p: { productId: string; category?: string | null }, storeId: string): boolean {
  if (s.storeId && s.storeId !== storeId) return false;
  return s.category ? s.category === p.category : s.productIds.includes(p.productId);
}

/** The biggest live sale on a product at a store, or null. */
export function bestSale(sales: SaleEvent[], p: { productId: string; category?: string | null }, storeId: string, nowMs: number): SaleEvent | null {
  let best: SaleEvent | null = null;
  for (const s of sales) if (live(s, nowMs) && saleCovers(s, p, storeId) && (!best || s.percentOff > best.percentOff)) best = s;
  return best;
}

/** Price after a percent off, never below 1 paisa. Works on whichever price basis it is given. */
export function salePriceOf(price: Paise, percentOff: number): Paise {
  return Math.max(1, price - roundHalfUp((price * percentOff) / 100));
}

/** Sale prices for an order, in the stored price terms planSale uses. */
export function salePriceOverrides(
  items: { productId: string; category?: string | null; sellingPrice: Paise }[],
  sales: SaleEvent[],
  storeId: string,
  nowMs: number,
): { overrides: Record<string, Paise>; applied: Record<string, { saleId: string; name: string; percentOff: number }> } {
  const overrides: Record<string, Paise> = {};
  const applied: Record<string, { saleId: string; name: string; percentOff: number }> = {};
  for (const it of items) {
    const s = bestSale(sales, it, storeId, nowMs);
    if (!s || !(it.sellingPrice > 1)) continue;
    overrides[it.productId] = salePriceOf(it.sellingPrice, s.percentOff);
    applied[it.productId] = { saleId: s.saleId, name: s.name, percentOff: s.percentOff };
  }
  return { overrides, applied };
}

/* ------------------------------------------------------------------ */
/* Coupons                                                             */
/* ------------------------------------------------------------------ */

export type CouponKind = 'FLAT' | 'PERCENT' | 'FREE_DELIVERY';

export interface Coupon {
  code: string;
  vendorId: string;
  title: string;
  kind: CouponKind;
  /** FLAT: paise off; PERCENT: 1–90; FREE_DELIVERY: 0 */
  value: number;
  /** PERCENT only: largest discount in paise (0 = no cap). */
  maxDiscount: Paise;
  minOrder: Paise;
  firstOrderOnly: boolean;
  /** Times one customer may use it (0 = no limit). */
  perUserLimit: number;
  /** Times it may be used in all (0 = no limit). */
  totalLimit: number;
  usedCount: number;
  startsMs: number;
  endsMs: number;
  active: boolean;
  /** Shown in the cart's offer list for anyone to tap (hidden codes are shared by WhatsApp / poster). */
  visible: boolean;
  createdMs: number;
}

export interface CouponInput {
  code: string;
  title: string;
  kind: CouponKind;
  value: number;
  maxDiscount?: Paise;
  minOrder?: Paise;
  firstOrderOnly?: boolean;
  perUserLimit?: number;
  totalLimit?: number;
  startsMs: number;
  endsMs: number;
  active?: boolean;
  visible?: boolean;
}

/** Codes are 4–15 capital letters / digits, e.g. DIWALI100. */
export function normaliseCouponCode(raw: string | null | undefined): string {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
}

const intIn = (n: unknown, lo: number, hi: number) => Number.isSafeInteger(n) && (n as number) >= lo && (n as number) <= hi;

export function validateCoupon(i: CouponInput, nowMs: number): Omit<Coupon, 'vendorId' | 'usedCount' | 'createdMs'> {
  const code = normaliseCouponCode(i.code);
  if (code.length < 4) throw new PromoError('BAD_CODE', 'Use 4–15 letters or digits for the code, e.g. DIWALI100');
  const title = clean(i.title, 60);
  if (title.length < 3) throw new PromoError('BAD_TITLE', 'Describe the offer, e.g. "₹100 off above ₹999"');
  if (!['FLAT', 'PERCENT', 'FREE_DELIVERY'].includes(i.kind)) throw new PromoError('BAD_VALUE', 'Choose the type of offer');
  let value = 0;
  if (i.kind === 'FLAT' && !intIn((value = i.value), 100, 500_000)) throw new PromoError('BAD_VALUE', 'Flat discount must be ₹1–₹5,000');
  if (i.kind === 'PERCENT' && !intIn((value = i.value), 1, SALE_MAX_PERCENT)) throw new PromoError('BAD_VALUE', `Percent off must be 1–${SALE_MAX_PERCENT}`);
  const maxDiscount = i.kind === 'PERCENT' ? i.maxDiscount ?? 0 : 0;
  const minOrder = i.minOrder ?? 0;
  if (!intIn(maxDiscount, 0, 500_000)) throw new PromoError('BAD_VALUE', 'Largest discount must be up to ₹5,000');
  if (!intIn(minOrder, 0, 5_000_000)) throw new PromoError('BAD_VALUE', 'Minimum order must be up to ₹50,000');
  if (i.kind === 'FLAT' && minOrder > 0 && value >= minOrder) throw new PromoError('BAD_VALUE', 'The discount must be less than the minimum order');
  const perUserLimit = i.perUserLimit ?? 1;
  const totalLimit = i.totalLimit ?? 0;
  if (!intIn(perUserLimit, 0, 100) || !intIn(totalLimit, 0, 1_000_000)) throw new PromoError('BAD_LIMIT', 'Limits must be whole numbers');
  checkWindow(i.startsMs, i.endsMs, nowMs);
  return { code, title, kind: i.kind, value, maxDiscount, minOrder, firstOrderOnly: i.firstOrderOnly === true, perUserLimit, totalLimit, startsMs: i.startsMs, endsMs: i.endsMs, active: i.active !== false, visible: i.visible !== false };
}

export interface CouponContext {
  /** Items total the customer pays (GST included, after sale prices). */
  itemsTotal: Paise;
  deliveryFee: Paise;
  /** Delivered or open orders this customer placed before (cancelled ones don't count). */
  ordersBefore: number;
  /** Times this customer already used this code. */
  usesByUser: number;
  nowMs: number;
}

const rupees = (p: Paise) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** What the coupon gives for this cart, or a PromoError with a reason the customer can act on. */
export function evaluateCoupon(c: Coupon | null, ctx: CouponContext): { discount: Paise; freeDelivery: boolean } {
  if (!c) throw new PromoError('NO_COUPON', 'This code is not valid');
  if (!c.active) throw new PromoError('COUPON_OFF', 'This offer has ended');
  if (ctx.nowMs < c.startsMs) throw new PromoError('COUPON_NOT_STARTED', 'This offer has not started yet');
  if (ctx.nowMs >= c.endsMs) throw new PromoError('COUPON_EXPIRED', 'This offer has expired');
  if (c.totalLimit > 0 && c.usedCount >= c.totalLimit) throw new PromoError('USED_UP', 'This offer has been fully used');
  if (c.perUserLimit > 0 && ctx.usesByUser >= c.perUserLimit) throw new PromoError('USER_LIMIT', c.perUserLimit === 1 ? 'You have already used this code' : `You can use this code ${c.perUserLimit} times`);
  if (c.firstOrderOnly && ctx.ordersBefore > 0) throw new PromoError('FIRST_ORDER_ONLY', 'This code is for your first order');
  if (ctx.itemsTotal < c.minOrder) throw new PromoError('MIN_ORDER', `Add items worth ${rupees(c.minOrder - ctx.itemsTotal)} more to use this code`);
  if (c.kind === 'FREE_DELIVERY') {
    if (ctx.deliveryFee <= 0) throw new PromoError('NO_DELIVERY_FEE', 'Delivery is already free on this order');
    return { discount: 0, freeDelivery: true };
  }
  let discount = c.kind === 'FLAT' ? c.value : roundHalfUp((ctx.itemsTotal * c.value) / 100);
  if (c.kind === 'PERCENT' && c.maxDiscount > 0) discount = Math.min(discount, c.maxDiscount);
  // Never take the bill below ₹1 of goods.
  discount = Math.max(0, Math.min(discount, ctx.itemsTotal - 100));
  return { discount, freeDelivery: false };
}

/** Short line under the code in the offer list, e.g. "Above ₹499 · first order". */
export function couponTerms(c: Coupon): string {
  const bits: string[] = [];
  if (c.minOrder > 0) bits.push(`Above ${rupees(c.minOrder)}`);
  if (c.kind === 'PERCENT' && c.maxDiscount > 0) bits.push(`up to ${rupees(c.maxDiscount)} off`);
  if (c.firstOrderOnly) bits.push('first order only');
  if (c.perUserLimit === 1 && !c.firstOrderOnly) bits.push('once per customer');
  return bits.join(' · ') || 'On any order';
}

/**
 * Splits an order-level discount across lines in proportion to each line's value (largest remainder,
 * so the parts add up exactly). Values and the result are GST-inclusive amounts.
 */
export function allocateDiscount(lines: { productId: string; value: Paise }[], discount: Paise): Record<string, Paise> {
  const total = lines.reduce((a, l) => a + Math.max(0, l.value), 0);
  const out: Record<string, Paise> = {};
  if (!(discount > 0) || total <= 0) return out;
  const d = Math.min(discount, total);
  const parts = lines.map((l) => {
    const exact = (d * Math.max(0, l.value)) / total;
    return { productId: l.productId, base: Math.floor(exact), rem: exact - Math.floor(exact), cap: Math.max(0, l.value) };
  });
  let left = d - parts.reduce((a, p) => a + p.base, 0);
  for (const p of [...parts].sort((a, b) => b.rem - a.rem)) {
    if (left <= 0) break;
    if (p.base < p.cap) {
      p.base += 1;
      left -= 1;
    }
  }
  for (const p of parts) if (p.base > 0) out[p.productId] = (out[p.productId] ?? 0) + p.base;
  return out;
}

/** Converts a GST-inclusive discount on a line into the line's own price terms (pre-tax for EXCLUSIVE lines). */
export function discountInLineTerms(inclusive: Paise, taxType: TaxType, gstSlab: number, cessRate = 0): Paise {
  if (taxType !== 'EXCLUSIVE') return inclusive;
  return roundHalfUp((inclusive * 100) / (100 + gstSlab + cessRate));
}
