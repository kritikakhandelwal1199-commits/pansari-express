/**
 * Stage 6 — the shop counter keeps working:
 *   offline bills     a sale made with no internet is kept on the device with a clientRef and sent when the
 *                     connection is back; the server remembers clientRefs, so a retry never bills twice
 *   weighing scale    readings from a serial / USB scale ("ST,GS,+  1.250kg", "1.250 kg", "  0.750") and the
 *                     price/weight barcodes that label-printing scales put on packets (EAN-13 starting with 2)
 */
import { randomId } from '../qrToken.js';

/* ---------------- offline bills ---------------- */
export interface OfflineSale {
  clientRef: string;
  storeId: string;
  createdMs: number;
  items: { productId: string; name: string; qty: number; price: number }[];
  payment: { method: 'CASH' | 'UPI_QR' | 'CARD'; providerRef?: string | null };
  buyer?: { name?: string | null; gstin?: string | null } | null;
  /** Estimated total at shelf prices when the bill was made offline (paise). */
  estimate: number;
  status: 'QUEUED' | 'SENDING' | 'FAILED';
  attempts: number;
  lastError: string | null;
}

export const OFFLINE_KEY = 'px-pos-outbox';
export const CATALOG_CACHE_KEY = (storeId: string) => `px-pos-catalog-${storeId}`;
/** A queued bill older than this needs the owner's attention instead of silent retries. */
export const OFFLINE_MAX_AGE_MS = 7 * 86_400_000;

export function newClientRef(nowMs = Date.now()): string {
  return `off-${nowMs.toString(36)}-${randomId(6)}`;
}

export function validClientRef(ref: unknown): ref is string {
  return typeof ref === 'string' && /^off-[a-z0-9]{6,12}-[A-Za-z0-9_-]{4,16}$/.test(ref);
}

/** Network-type failures are retried; anything the server rejected (stock, price, permission) is not. */
export function isRetryable(err: unknown): boolean {
  const e = err as { code?: string; message?: string; name?: string } | null;
  const code = String(e?.code ?? '');
  const msg = String(e?.message ?? '');
  if (/unavailable|deadline-exceeded|internal|network|NETWORK|OFFLINE/i.test(code)) return true;
  return /network|fetch|offline|timed? ?out|Failed to fetch|Load failed|connection/i.test(msg) || e?.name === 'TypeError';
}

/** Next retry delay: 5 s, 15 s, 45 s … capped at 5 minutes. */
export function retryDelayMs(attempts: number): number {
  return Math.min(5_000 * 3 ** Math.max(0, attempts), 300_000);
}

/* ---------------- weighing scale ---------------- */
export interface ScaleReading {
  kg: number;
  stable: boolean;
}

/**
 * Parses one line from a shop scale. Handles the common Indian / Chinese counter scales:
 *   "ST,GS,+  1.250kg"   (ST = stable, US = unstable)   "1.250 kg"   "+001.250"   "  750 g"   "W:0.500KG"
 */
export function parseScaleReading(line: string): ScaleReading | null {
  const s = line.trim();
  if (!s) return null;
  const unstable = /\bUS\b|\bM\b|unstable|\?/i.test(s);
  const m = /([+-]?)\s*(\d{1,4}(?:\.\d{1,4})?)\s*(kg|g|gm|lb)?\b/i.exec(s.replace(/^[A-Z]{1,3}:/i, ''));
  if (!m) return null;
  if (m[1] === '-') return null;
  let n = Number(m[2]);
  const unit = (m[3] ?? 'kg').toLowerCase();
  if (unit === 'g' || unit === 'gm') n = n / 1000;
  if (unit === 'lb') n = n * 0.45359237;
  if (!Number.isFinite(n) || n <= 0 || n > 500) return null;
  return { kg: Math.round(n * 1000) / 1000, stable: !unstable };
}

/** Latest stable reading in a chunk of serial output (scales stream many lines a second). */
export function latestStableReading(chunk: string): ScaleReading | null {
  const lines = chunk.split(/[\r\n]+/).reverse();
  for (const l of lines) {
    const r = parseScaleReading(l);
    if (r?.stable) return r;
  }
  return null;
}

export function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}

export function validEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

/**
 * In-store barcode printed by a label scale: 2 + item code (5) + weight in grams or price in paise (5) + check.
 * Prefixes 20–24 are weight, 25–29 are price (the common default; change WEIGHED_PRICE_PREFIXES if your scale differs).
 */
export const WEIGHED_PRICE_PREFIXES = ['25', '26', '27', '28', '29'];
export function parseWeighedBarcode(code: string): { itemCode: string; kg: number | null; price: number | null } | null {
  if (!validEan13(code) || code[0] !== '2') return null;
  const itemCode = code.slice(2, 7);
  const value = Number(code.slice(7, 12));
  if (WEIGHED_PRICE_PREFIXES.includes(code.slice(0, 2))) return { itemCode, kg: null, price: value };
  return { itemCode, kg: value / 1000, price: null };
}

/** In-store EAN-13 (prefix 200) for a product without a printed barcode — stable for the same id. */
export function inStoreEan13(productId: string): string {
  let h = 0;
  for (let i = 0; i < productId.length; i++) h = (Math.imul(h, 31) + productId.charCodeAt(i)) >>> 0;
  const body = `200${String(h % 1_000_000_000).padStart(9, '0')}`;
  return body + ean13CheckDigit(body);
}

/** Matches a scanned code to a product: exact barcode, product id, or the item code of a scale label. */
export function matchCounterScan<P extends { productId: string; barcode: string | null }>(code: string, products: P[]): { product: P; qty: number | null } | null {
  const c = code.trim();
  const exact = products.find((p) => p.barcode === c || p.productId === c) ?? (c.startsWith('200') ? products.find((p) => !p.barcode && inStoreEan13(p.productId) === c) : undefined);
  if (exact) return { product: exact, qty: null };
  const w = parseWeighedBarcode(c);
  if (w) {
    const p = products.find((x) => x.barcode === w.itemCode || x.barcode?.endsWith(w.itemCode) || x.barcode === `2${w.itemCode}`);
    if (p && w.kg !== null) return { product: p, qty: w.kg };
    if (p) return { product: p, qty: null };
  }
  return null;
}
