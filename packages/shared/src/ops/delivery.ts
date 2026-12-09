/**
 * Store hours, "deliver now" vs "schedule a slot", and the ETA badge.
 *
 * Hours are minutes after midnight in India (IST). A store with closeMin < openMin runs past
 * midnight (e.g. 07:00–01:00). While a store is closed, customers can still order for a slot.
 */
const IST = 330 * 60_000;
const DAY = 86_400_000;

export interface StoreHours {
  /** minutes after IST midnight, 0–1439 */
  openMin: number;
  closeMin: number;
}

export const DEFAULT_STORE_HOURS: StoreHours = { openMin: 7 * 60, closeMin: 22 * 60 };
/** Slots start at least this long after now (packing + riding). */
export const SLOT_LEAD_MIN = 60;
export const SLOT_LENGTH_MIN = 60;
/** Customers can book today and the next day. */
export const SLOT_DAYS = 2;

export class DeliveryError extends Error {
  constructor(readonly code: 'BAD_HOURS' | 'STORE_CLOSED' | 'BAD_SLOT', message: string) {
    super(message);
    this.name = 'DeliveryError';
  }
}

export const istMinutes = (ms: number) => Math.floor(((ms + IST) % DAY) / 60_000);
const istMidnight = (ms: number) => ms - ((ms + IST) % DAY);

export function hhmm(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  const ap = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, '0')} ${ap}` : `${h12} ${ap}`;
}

export function validateHours(h: StoreHours): StoreHours {
  const ok = (n: number) => Number.isInteger(n) && n >= 0 && n < 1440;
  if (!ok(h.openMin) || !ok(h.closeMin) || h.openMin === h.closeMin) throw new DeliveryError('BAD_HOURS', 'Opening and closing times must differ');
  return { openMin: h.openMin, closeMin: h.closeMin };
}

export function storeOpenAt(h: StoreHours, ms: number): boolean {
  const m = istMinutes(ms);
  return h.openMin < h.closeMin ? m >= h.openMin && m < h.closeMin : m >= h.openMin || m < h.closeMin;
}

/** "Open · closes 10 pm" / "Closed · opens 7 am". */
export function hoursLabel(h: StoreHours, ms: number): string {
  return storeOpenAt(h, ms) ? `Open · closes ${hhmm(h.closeMin)}` : `Closed · opens ${hhmm(h.openMin)}`;
}

export interface Slot {
  startMs: number;
  endMs: number;
  /** "Today, 6–7 pm" */
  label: string;
  day: 'Today' | 'Tomorrow';
}

function slotLabel(startMs: number, endMs: number, day: Slot['day']) {
  const a = hhmm(istMinutes(startMs));
  const b = hhmm(istMinutes(endMs));
  const sameHalf = a.slice(-2) === b.slice(-2);
  return `${day}, ${sameHalf ? a.slice(0, -3) : a}–${b}`;
}

/** Hourly slots inside store hours, today and tomorrow, starting at least SLOT_LEAD_MIN from now. */
export function deliverySlots(h: StoreHours, nowMs: number): Slot[] {
  const out: Slot[] = [];
  const earliest = nowMs + SLOT_LEAD_MIN * 60_000;
  const today0 = istMidnight(nowMs);
  for (let d = 0; d < SLOT_DAYS; d++) {
    const day0 = today0 + d * DAY;
    const close = h.closeMin > h.openMin ? h.closeMin : h.closeMin + 1440;
    for (let m = h.openMin; m + SLOT_LENGTH_MIN <= close; m += SLOT_LENGTH_MIN) {
      const startMs = day0 + m * 60_000;
      if (startMs < earliest) continue;
      const endMs = startMs + SLOT_LENGTH_MIN * 60_000;
      out.push({ startMs, endMs, day: d === 0 ? 'Today' : 'Tomorrow', label: slotLabel(startMs, endMs, d === 0 ? 'Today' : 'Tomorrow') });
    }
  }
  return out;
}

/** Server check: the slot is one the app offered (aligned, inside hours, not too soon, not too far). */
export function checkSlot(h: StoreHours, slot: { startMs: number; endMs: number } | null | undefined, nowMs: number): Slot | null {
  if (!slot) {
    if (!storeOpenAt(h, nowMs)) throw new DeliveryError('STORE_CLOSED', `The store is closed now (${hoursLabel(h, nowMs).split(' · ')[1]}). Choose a delivery slot.`);
    return null;
  }
  // allow a few minutes of grace for a slot picked just before the cut-off
  const match = deliverySlots(h, nowMs - 10 * 60_000).find((s) => s.startMs === slot.startMs && s.endMs === slot.endMs);
  if (!match) throw new DeliveryError('BAD_SLOT', 'That delivery slot is no longer available — pick another');
  return match;
}

/**
 * Order-time check used by placeOrder. A store without hours set takes orders any time (slots then
 * follow DEFAULT_STORE_HOURS); once the owner sets hours, "deliver now" works only while it is open.
 */
export function checkOrderTiming(h: StoreHours | null | undefined, slot: { startMs: number; endMs: number } | null | undefined, nowMs: number): Slot | null {
  if (!slot) {
    if (h) checkSlot(h, null, nowMs);
    return null;
  }
  return checkSlot(h ?? DEFAULT_STORE_HOURS, slot, nowMs);
}

/** Label for a stored slot on order screens. */
export function slotText(slot: { startMs: number; endMs: number }, nowMs: number): string {
  const d = Math.round((istMidnight(slot.startMs) - istMidnight(nowMs)) / DAY);
  const day = d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d === -1 ? 'Yesterday' : new Date(slot.startMs + IST).toISOString().slice(5, 10).split('-').reverse().join('/');
  return slotLabel(slot.startMs, slot.endMs, day as Slot['day']);
}

/**
 * ETA badge for "deliver now": packing time + riding time, plus a little for each order already in the queue.
 * Clamped to 10–60 min so the badge stays honest.
 */
export function etaWithLoad(baseMinutes: number | null, openOrders: number, ridersOnShift: number): number | null {
  if (baseMinutes === null) return null;
  const perRider = ridersOnShift > 0 ? openOrders / ridersOnShift : openOrders;
  return Math.max(10, Math.min(60, Math.round(baseMinutes + Math.max(0, perRider - 1) * 4)));
}
