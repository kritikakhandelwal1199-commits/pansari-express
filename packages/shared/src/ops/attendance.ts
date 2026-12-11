/**
 * Stage 6 — staff attendance: clock in / out from the phone with the location checked against the store
 * (within ATTENDANCE_RADIUS_M, otherwise the entry is flagged for the owner, not refused — GPS indoors can drift).
 * A shift left open is closed at the end of the day for the register (and flagged).
 */
import { haversineMeters } from '../geo/geo.js';

export const ATTENDANCE_RADIUS_M = 200;
export const MAX_SHIFT_MS = 16 * 3_600_000;

export class AttendanceError extends Error {
  constructor(public code: 'ALREADY_IN' | 'NOT_IN' | 'NO_LOCATION' | 'NOT_STAFF', message: string) {
    super(message);
    this.name = 'AttendanceError';
  }
}

export interface AttendanceEntry {
  uid: string;
  name: string;
  storeId: string;
  inMs: number;
  outMs: number | null;
  inDistanceM: number | null;
  outDistanceM: number | null;
  flagged: boolean;
}

export function checkLocation(loc: { lat: number; lng: number } | null | undefined, store: { lat: number; lng: number } | null | undefined): { distanceM: number | null; far: boolean } {
  if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng) || Math.abs(loc.lat) > 90 || Math.abs(loc.lng) > 180) throw new AttendanceError('NO_LOCATION', 'Turn on location to clock in');
  if (!store) return { distanceM: null, far: false };
  const d = Math.round(haversineMeters(loc, store));
  return { distanceM: d, far: d > ATTENDANCE_RADIUS_M };
}

export function planClockIn(open: AttendanceEntry | null, nowMs: number): void {
  if (open && nowMs - open.inMs < MAX_SHIFT_MS) throw new AttendanceError('ALREADY_IN', `You clocked in at ${new Date(open.inMs + 330 * 60_000).toISOString().slice(11, 16)} — clock out first`);
}

export function planClockOut(open: AttendanceEntry | null): AttendanceEntry {
  if (!open) throw new AttendanceError('NOT_IN', 'You have not clocked in');
  return open;
}

const IST = 330 * 60_000;
const DAY = 86_400_000;
export const istDayKeyOf = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);

/** Hours worked per person per day (open shifts count up to now, capped at MAX_SHIFT_MS). */
export function attendanceRegister(entries: AttendanceEntry[], nowMs: number): { uid: string; name: string; days: Record<string, number>; totalHours: number; daysPresent: number; flagged: number }[] {
  const by = new Map<string, { uid: string; name: string; days: Record<string, number>; flagged: number }>();
  for (const e of entries) {
    const r = by.get(e.uid) ?? { uid: e.uid, name: e.name, days: {}, flagged: 0 };
    const end = Math.min(e.outMs ?? nowMs, e.inMs + MAX_SHIFT_MS);
    const h = Math.max(0, end - e.inMs) / 3_600_000;
    const k = istDayKeyOf(e.inMs);
    r.days[k] = Math.round(((r.days[k] ?? 0) + h) * 100) / 100;
    if (e.flagged || (!e.outMs && nowMs - e.inMs > MAX_SHIFT_MS)) r.flagged++;
    by.set(e.uid, r);
  }
  return [...by.values()]
    .map((r) => ({ ...r, totalHours: Math.round(Object.values(r.days).reduce((a, b) => a + b, 0) * 100) / 100, daysPresent: Object.keys(r.days).length }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function hoursText(h: number): string {
  const m = Math.round(h * 60);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

export function monthDays(fromMs: number, toMs: number): string[] {
  const out: string[] = [];
  for (let t = Math.floor((fromMs + IST) / DAY) * DAY - IST; t <= toMs; t += DAY) out.push(istDayKeyOf(t));
  return out;
}
