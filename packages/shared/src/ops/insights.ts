import { BRAND } from '../brand.js';
/**
 * Owner dashboard figures and the customer's "buy again" list, computed from data the screen
 * already reads (invoices, orders) — no extra collections, works the same in demo and live.
 */
const DAY = 86_400_000;
const IST = 330 * 60_000;

export function istDayStart(ms: number): number {
  const ist = ms + IST;
  return ist - (ist % DAY) - IST;
}

export interface InsightInvoice {
  issuedMs: number;
  grandTotal: number;
  totalTax: number;
  paymentMethod: string;
  lines: { productId: string; name: string; qty: number; total: number }[];
}

/** Sales per IST day for the last `days` days, oldest first (today last). */
export function salesByDay(invoices: Pick<InsightInvoice, 'issuedMs' | 'grandTotal'>[], nowMs: number, days = 7) {
  const today = istDayStart(nowMs);
  const out = Array.from({ length: days }, (_, i) => ({ dayStartMs: today - (days - 1 - i) * DAY, total: 0, bills: 0 }));
  const first = today - (days - 1) * DAY;
  for (const inv of invoices) {
    const slot = out[Math.floor((istDayStart(inv.issuedMs) - first) / DAY)];
    if (slot) {
      slot.total += inv.grandTotal;
      slot.bills += 1;
    }
  }
  return out;
}

/** Best sellers by value over the given invoices. */
export function topItems(invoices: Pick<InsightInvoice, 'lines'>[], limit = 5) {
  const m = new Map<string, { productId: string; name: string; qty: number; value: number }>();
  for (const inv of invoices)
    for (const l of inv.lines) {
      const r = m.get(l.productId) ?? { productId: l.productId, name: l.name, qty: 0, value: 0 };
      r.qty = Math.round((r.qty + l.qty) * 1000) / 1000;
      r.value += l.total;
      m.set(l.productId, r);
    }
  return [...m.values()].sort((a, b) => b.value - a.value || b.qty - a.qty).slice(0, limit);
}

/** Month-to-date total and the same days of last month, for a "vs last month" line. */
export function monthCompare(invoices: Pick<InsightInvoice, 'issuedMs' | 'grandTotal'>[], nowMs: number) {
  const d = new Date(nowMs + IST);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth();
  const dayOfMonth = d.getUTCDate();
  const thisStart = Date.UTC(y, mo, 1) - IST;
  const lastStart = Date.UTC(y, mo - 1, 1) - IST;
  const lastSameDayEnd = Math.min(Date.UTC(y, mo - 1, dayOfMonth + 1) - IST, thisStart);
  let mtd = 0;
  let lastMtd = 0;
  for (const i of invoices) {
    if (i.issuedMs >= thisStart && i.issuedMs <= nowMs) mtd += i.grandTotal;
    else if (i.issuedMs >= lastStart && i.issuedMs < lastSameDayEnd) lastMtd += i.grandTotal;
  }
  return { monthStartMs: thisStart, lastMonthStartMs: lastStart, mtd, lastMtd, changePct: lastMtd > 0 ? Math.round(((mtd - lastMtd) / lastMtd) * 100) : null };
}

/**
 * Products the customer bought before, most recent and most often first. Only orders that
 * were actually received count (cancelled ones are ignored).
 */
export function buyAgainList(orders: { status: string; createdMs: number; lines: { productId: string; qty: number }[] }[], limit = 8) {
  const m = new Map<string, { productId: string; times: number; lastMs: number; lastQty: number }>();
  for (const o of orders) {
    if (o.status === 'CANCELLED' || o.status === 'REJECTED') continue;
    for (const l of o.lines) {
      const r = m.get(l.productId) ?? { productId: l.productId, times: 0, lastMs: 0, lastQty: 1 };
      r.times += 1;
      if (o.createdMs >= r.lastMs) {
        r.lastMs = o.createdMs;
        r.lastQty = Math.max(1, Math.round(l.qty));
      }
      m.set(l.productId, r);
    }
  }
  return [...m.values()].sort((a, b) => b.lastMs - a.lastMs || b.times - a.times).slice(0, limit);
}

/** A ready-to-send WhatsApp update for an online order (the store presses send; no API needed). */
export function orderUpdateText(status: string, o: { storeName: string; orderId: string; grandTotal: number; codDue?: boolean }): string {
  const no = `#${o.orderId.slice(-6).toUpperCase()}`;
  const amt = `₹${(o.grandTotal / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const line: Record<string, string> = {
    PLACED: `we have received your order ${no} (${amt}).`,
    ACCEPTED: `your order ${no} is accepted and being packed.`,
    PICKING: `your order ${no} is being packed.`,
    PACKED: `your order ${no} is packed and will leave soon.`,
    HANDED_TO_RIDER: `your order ${no} is with our delivery partner.`,
    OUT_FOR_DELIVERY: `your order ${no} is on the way.${o.codDue ? ` Please keep ${amt} ready.` : ''} Share the delivery code from the app only at the door.`,
    DELIVERED: `your order ${no} is delivered. Thank you for shopping with us!`,
    CANCELLED: `your order ${no} was cancelled. Any amount paid is back in your ${BRAND.walletName}.`,
  };
  return `Namaste! ${o.storeName}: ${line[status] ?? `update on your order ${no}.`}`;
}
