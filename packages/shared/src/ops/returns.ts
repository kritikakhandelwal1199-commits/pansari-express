/**
 * Returns and partial refunds for delivered online orders.
 *
 * The customer reports items (damaged, missing, wrong, expired) within RETURN_WINDOW_MS of delivery.
 * The store approves or rejects. On approval:
 *   - refund = the share of each line's billed total (GST included, after sale + coupon discounts),
 *     paid to the customer's wallet at once;
 *   - a GST credit note is issued against the invoice for exactly those values (scaled from the
 *     invoice's own computed lines, so the tax split always matches what was charged);
 *   - items in good condition can go back on the shelf (into the batches they came from).
 * Delivery charges and the rider tip are not refunded here.
 */
import type { Paise } from '../money.js';
import type { ComputedLine, HsnSummaryRow, InvoiceComputation } from '../gst/engine.js';
import { amountInWords } from '../gst/words.js';
import { deriveInventory, StockError, type BatchState, type DerivedInventory, type LedgerPlan } from '../inventory/stock.js';

export const RETURN_WINDOW_MS = 48 * 3600_000;
export const RETURN_REASONS = ['DAMAGED', 'MISSING', 'WRONG_ITEM', 'EXPIRED', 'QUALITY', 'OTHER'] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];
export const RETURN_REASON_LABEL: Record<ReturnReason, string> = {
  DAMAGED: 'Damaged or leaking',
  MISSING: 'Missing from the bag',
  WRONG_ITEM: 'Wrong item',
  EXPIRED: 'Expired or near expiry',
  QUALITY: 'Poor quality',
  OTHER: 'Something else',
};
export type ReturnStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED';

export class ReturnError extends Error {
  constructor(readonly code: 'NOT_DELIVERED' | 'WINDOW_OVER' | 'BAD_ITEM' | 'TOO_MANY' | 'NOTHING' | 'OPEN_REQUEST' | 'BAD_STATE', message: string) {
    super(message);
    this.name = 'ReturnError';
  }
}

export interface ReturnItemInput {
  productId: string;
  qty: number;
  reason: ReturnReason;
}

export interface ReturnLine {
  productId: string;
  name: string;
  qty: number;
  reason: ReturnReason;
  /** What the customer paid for these units (GST included). */
  amount: Paise;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** When the order was delivered (from its status history), or null. */
export function deliveredAtMs(history: { status: string; at: number }[]): number | null {
  const h = [...history].reverse().find((x) => x.status === 'DELIVERED');
  return h ? h.at : null;
}

/** Units of each product already returned (approved) or waiting for a decision. */
export function returnedQty(previous: { status: ReturnStatus; items: { productId: string; qty: number }[] }[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const r of previous) if (r.status !== 'REJECTED') for (const i of r.items) m[i.productId] = r3((m[i.productId] ?? 0) + i.qty);
  return m;
}

/**
 * Checks a customer's return request against the delivered order and prices it.
 * `computation` is the order's frozen invoice computation (lines carry the billed totals).
 */
export function planReturnRequest(input: {
  status: string;
  history: { status: string; at: number }[];
  computation: InvoiceComputation;
  previous: { status: ReturnStatus; items: { productId: string; qty: number }[] }[];
  items: ReturnItemInput[];
  nowMs: number;
}): { lines: ReturnLine[]; refund: Paise } {
  if (input.status !== 'DELIVERED') throw new ReturnError('NOT_DELIVERED', 'You can report a problem once the order is delivered');
  const at = deliveredAtMs(input.history);
  if (at == null || input.nowMs - at > RETURN_WINDOW_MS) throw new ReturnError('WINDOW_OVER', 'Problems can be reported within 48 hours of delivery');
  if (input.previous.some((p) => p.status === 'REQUESTED')) throw new ReturnError('OPEN_REQUEST', 'The store is still looking at your earlier report for this order');
  const done = returnedQty(input.previous);
  const items = input.items.filter((i) => i.qty > 0);
  if (!items.length) throw new ReturnError('NOTHING', 'Choose at least one item');
  const lines: ReturnLine[] = [];
  for (const it of items) {
    if (!(RETURN_REASONS as readonly string[]).includes(it.reason)) throw new ReturnError('BAD_ITEM', 'Choose what went wrong');
    const billed = input.computation.lines.filter((l) => l.productId === it.productId);
    const billedQty = r3(billed.reduce((a, l) => a + l.qty, 0));
    if (!billed.length || it.productId.startsWith('charge:')) throw new ReturnError('BAD_ITEM', 'That item is not on this order');
    const left = r3(billedQty - (done[it.productId] ?? 0));
    if (!(it.qty > 0) || r3(it.qty) !== it.qty || it.qty > left + 1e-9) throw new ReturnError('TOO_MANY', `${billed[0]!.name}: at most ${left} can be returned`);
    const total = billed.reduce((a, l) => a + l.total, 0);
    lines.push({ productId: it.productId, name: billed[0]!.name, qty: it.qty, reason: it.reason, amount: Math.round((total * it.qty) / billedQty) });
  }
  return { lines, refund: lines.reduce((a, l) => a + l.amount, 0) };
}

/** Credit note computation: the invoice's own lines, scaled to the returned quantities. */
export function creditNoteComputation(invoice: InvoiceComputation, items: { productId: string; qty: number }[]): InvoiceComputation {
  const lines: ComputedLine[] = [];
  let sl = 0;
  for (const it of items) {
    const billed = invoice.lines.filter((l) => l.productId === it.productId);
    const billedQty = billed.reduce((a, l) => a + l.qty, 0);
    if (!billedQty) continue;
    let left = it.qty;
    for (const l of billed) {
      if (left <= 0) break;
      const q = r3(Math.min(left, l.qty));
      left = r3(left - q);
      const f = q / l.qty;
      const s = (v: number) => Math.round(v * f);
      const taxable = s(l.taxable), cgst = s(l.cgst), sgst = s(l.sgst), igst = s(l.igst), cess = s(l.cess);
      const totalTax = cgst + sgst + igst + cess;
      lines.push({ ...l, slNo: ++sl, qty: q, gross: s(l.gross), discount: s(l.discount), taxable, cgst, sgst, igst, cess, totalTax, total: taxable + totalTax });
    }
  }
  const hsn = new Map<string, HsnSummaryRow>();
  for (const l of lines) {
    const k = `${l.hsnCode}|${l.gstSlab}|${l.cessRate}`;
    const h = hsn.get(k) ?? { hsnCode: l.hsnCode, gstSlab: l.gstSlab, cessRate: l.cessRate, qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, totalTax: 0 };
    h.qty = r3(h.qty + l.qty); h.taxable += l.taxable; h.cgst += l.cgst; h.sgst += l.sgst; h.igst += l.igst; h.cess += l.cess; h.totalTax += l.totalTax;
    hsn.set(k, h);
  }
  const sum = (k: keyof ComputedLine) => lines.reduce((a, l) => a + (l[k] as number), 0);
  const grand = sum('total');
  return {
    ...invoice,
    lines,
    hsnSummary: [...hsn.values()],
    totals: { gross: sum('gross'), discount: sum('discount'), taxable: sum('taxable'), cgst: sum('cgst'), sgst: sum('sgst'), igst: sum('igst'), cess: sum('cess'), totalTax: sum('totalTax'), preRound: grand, roundOff: 0, grandTotal: grand },
    amountInWords: amountInWords(grand),
  };
}

export interface ReturnRestockPlan {
  batchWrites: { productId: string; batchId: string; qty: number }[];
  inventoryWrites: ({ productId: string } & DerivedInventory)[];
  ledger: LedgerPlan[];
}

/**
 * Puts returned units that are fit to sell back into the batches they were sold from
 * (newest allocation first). Recalled batches take the units back but don't count them as on hand.
 */
export function planReturnRestock(
  orderLines: { productId: string; batchAllocations: { batchId: string; qty: number }[] }[],
  items: { productId: string; qty: number }[],
  snap: { nowMs: number; batches: Record<string, BatchState[]>; reorderThreshold: Record<string, number> },
): ReturnRestockPlan {
  const out: ReturnRestockPlan = { batchWrites: [], inventoryWrites: [], ledger: [] };
  for (const it of items) {
    const allocs = orderLines.filter((l) => l.productId === it.productId).flatMap((l) => l.batchAllocations).reverse();
    const batches = (snap.batches[it.productId] ?? []).map((b) => ({ ...b }));
    let running = deriveInventory(batches, snap.reorderThreshold[it.productId] ?? 0, snap.nowMs).onHand;
    let left = it.qty;
    for (const a of allocs) {
      if (left <= 0) break;
      const b = batches.find((x) => x.batchId === a.batchId);
      if (!b) throw new StockError('BAD_BATCH', `Batch ${a.batchId} missing for ${it.productId}`, it.productId);
      const q = r3(Math.min(left, a.qty));
      left = r3(left - q);
      b.qty = r3(b.qty + q);
      if (!b.recalled) running = r3(running + q);
      out.batchWrites.push({ productId: it.productId, batchId: b.batchId, qty: b.qty });
      out.ledger.push({ productId: it.productId, batchId: b.batchId, movement: 'CUSTOMER_RETURN', qtyDelta: q, balanceAfter: running });
    }
    out.inventoryWrites.push({ productId: it.productId, ...deriveInventory(batches, snap.reorderThreshold[it.productId] ?? 0, snap.nowMs) });
  }
  return out;
}

/** Credit note number: the invoice prefix + "CN", same financial-year format as invoices (≤ 16 chars). */
export function creditNotePrefix(invoicePrefix: string): string {
  return `${invoicePrefix.slice(0, 3)}CN`;
}
