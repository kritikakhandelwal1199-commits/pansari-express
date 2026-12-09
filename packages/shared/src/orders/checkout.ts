/**
 * Prices an online order the one way both the demo and Cloud Functions do it:
 *
 *   1. festival sale prices (best live sale per product)
 *   2. items total → delivery fee from the zone
 *   3. coupon (₹ off spread over the lines as an invoice discount, or free delivery)
 *   4. GST invoice computation (planSale) with those prices, discounts and the delivery charge
 *   5. rider tip on top (not on the invoice) → amount payable, then payment checks
 */
import type { Paise } from '../money.js';
import { planSale, type SalePlan, type SaleRequest, type SaleSnapshot, type SaleCharge } from '../inventory/stock.js';
import { checkOnlinePayment, deliveryCharge, deliveryFee, type ZoneFees } from './online.js';
import { allocateDiscount, discountInLineTerms, evaluateCoupon, normaliseCouponCode, salePriceOverrides, type Coupon, type SaleEvent } from '../ops/promo.js';
import { validateTip } from '../ops/feedback.js';

export interface OnlineOrderPricingInput {
  base: Omit<SaleRequest, 'charges' | 'priceOverrides' | 'lineDiscounts'>;
  snap: SaleSnapshot;
  fees: ZoneFees;
  sales: SaleEvent[];
  couponCode?: string | null;
  /** The coupon document for couponCode (null when it doesn't exist for this shop). */
  coupon?: Coupon | null;
  ordersBefore: number;
  usesByUser: number;
  tip?: number | null;
  walletBalance: Paise;
}

export interface OnlineOrderPricing {
  plan: SalePlan;
  charges: SaleCharge[];
  /** Items total after sale prices, before the coupon (GST included). */
  itemsTotal: Paise;
  /** What the festival sale saved, GST included. */
  saleSavings: Paise;
  couponCode: string | null;
  couponDiscount: Paise;
  freeDelivery: boolean;
  /** Delivery fee the zone would have charged (shown struck through when a coupon made it free). */
  deliveryFeeBefore: Paise;
  tip: Paise;
  /** grandTotal + tip */
  payable: Paise;
  saleApplied: Record<string, { saleId: string; name: string; percentOff: number }>;
}

export function priceOnlineOrder(i: OnlineOrderPricingInput): OnlineOrderPricing {
  const { base, snap } = i;
  const storeId = snap.store.storeId;
  const items = [...new Set(base.items.map((x) => x.productId))].map((productId) => ({
    productId,
    category: snap.products[productId]?.category ?? null,
    sellingPrice: snap.inventory[productId]?.sellingPrice ?? 0,
  }));
  const { overrides, applied } = salePriceOverrides(items, i.sales, storeId, snap.nowMs);
  const hasSale = Object.keys(overrides).length > 0;

  const pre = planSale({ ...base, priceOverrides: overrides }, snap);
  const itemsTotal = pre.computation.totals.grandTotal;
  const saleSavings = hasSale ? Math.max(0, planSale(base, snap).computation.totals.grandTotal - itemsTotal) : 0;
  const feeBefore = deliveryFee(itemsTotal, i.fees);

  let couponDiscount = 0;
  let freeDelivery = false;
  const code = i.couponCode ? normaliseCouponCode(i.couponCode) : null;
  if (code) {
    const r = evaluateCoupon(i.coupon ?? null, { itemsTotal, deliveryFee: feeBefore, ordersBefore: i.ordersBefore, usesByUser: i.usesByUser, nowMs: snap.nowMs });
    couponDiscount = r.discount;
    freeDelivery = r.freeDelivery;
  }

  let lineDiscounts: Record<string, Paise> | undefined;
  if (couponDiscount > 0) {
    const shares = allocateDiscount(
      pre.computation.lines.map((l) => ({ productId: l.productId, value: l.total })),
      couponDiscount,
    );
    lineDiscounts = {};
    for (const l of pre.lines) {
      const share = shares[l.productId];
      if (share) lineDiscounts[l.productId] = Math.min(discountInLineTerms(share, l.taxType, l.gstSlab, l.cessRate), Math.round(l.unitPrice * l.qty));
    }
  }

  const charges = freeDelivery ? [] : deliveryCharge(itemsTotal, i.fees);
  const plan = planSale({ ...base, priceOverrides: overrides, ...(lineDiscounts ? { lineDiscounts } : {}), charges }, snap);
  const tip = validateTip(i.tip ?? 0);
  const payable = plan.computation.totals.grandTotal + tip;
  checkOnlinePayment(base.payment.method, itemsTotal, payable, i.walletBalance);
  return {
    plan,
    charges,
    itemsTotal,
    saleSavings,
    couponCode: code && (couponDiscount > 0 || freeDelivery) ? code : null,
    couponDiscount,
    freeDelivery,
    deliveryFeeBefore: feeBefore,
    tip,
    payable,
    saleApplied: applied,
  };
}
