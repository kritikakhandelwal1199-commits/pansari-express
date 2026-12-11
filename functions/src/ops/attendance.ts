/**
 * Stage 6 — staff attendance. Staff and riders clock in / out from their phone; the server checks the distance
 * to the store (flagged when far, not refused — indoor GPS drifts). Owners read the register (rules).
 */
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { AttendanceError, checkLocation, COL, MAX_SHIFT_MS, planClockIn, planClockOut, type AttendanceEntry } from '@pansari/shared';
import { db, writeAudit } from '../lib/admin.js';
import { caller, id, toHttps } from '../lib/model.js';

function attErr(e: unknown): never {
  if (e instanceof AttendanceError) throw new HttpsError('failed-precondition', e.message, { code: e.code });
  toHttps(e);
}
const loc = (v: unknown) => {
  const l = v as { lat?: unknown; lng?: unknown } | null;
  return l && typeof l.lat === 'number' && typeof l.lng === 'number' ? { lat: l.lat, lng: l.lng } : null;
};
async function openShift(uid: string) {
  const s = await db.collection(COL.attendance).where('uid', '==', uid).where('outMs', '==', null).limit(1).get();
  return s.docs[0] ?? null;
}

export const clockIn = onCall(async (req) => {
  const c = caller(req);
  if (c.role !== 'staff' && c.role !== 'rider') throw new HttpsError('permission-denied', 'Attendance is for shop staff and riders');
  let storeId = id(req.data?.storeId, 'storeId');
  let vendorId: string;
  if (c.role === 'rider') {
    const r = await db.collection(COL.riders).doc(c.uid).get();
    storeId = String(r.get('homeStoreId') ?? storeId);
    vendorId = String(r.get('vendorId') ?? '');
  } else {
    if (!(c.claims.storeIds ?? []).includes(storeId)) throw new HttpsError('permission-denied', 'You do not work at this store');
    vendorId = String(c.claims.vendorId);
  }
  const store = await db.collection(COL.stores).doc(storeId).get();
  if (!store.exists || store.get('vendorId') !== vendorId) throw new HttpsError('not-found', 'Store not found');
  const open = await openShift(c.uid);
  const now = Date.now();
  try {
    planClockIn(open ? ({ ...(open.data() as AttendanceEntry) }) : null, now);
    const l = checkLocation(loc(req.data?.location), store.get('location') ?? null);
    const ref = db.collection(COL.attendance).doc();
    const batch = db.batch();
    if (open) batch.update(open.ref, { outMs: Number(open.get('inMs')) + MAX_SHIFT_MS, flagged: true, autoClosed: true });
    batch.create(ref, { uid: c.uid, name: (req.auth?.token.name as string | undefined) ?? (await db.collection(COL.users).doc(c.uid).get()).get('displayName') ?? req.auth?.token.phone_number ?? c.uid, role: c.role, vendorId, storeId, inMs: now, outMs: null, inDistanceM: l.distanceM, outDistanceM: null, flagged: l.far || !!open });
    await batch.commit();
    await writeAudit({ actorUid: c.uid, actorRole: c.role, action: 'attendance.in', target: { collection: COL.attendance, id: ref.id }, after: { storeId, distanceM: l.distanceM }, vendorId });
    return { entryId: ref.id };
  } catch (e) {
    attErr(e);
  }
});

export const clockOut = onCall(async (req) => {
  const c = caller(req);
  if (c.role !== 'staff' && c.role !== 'rider') throw new HttpsError('permission-denied', 'Attendance is for shop staff and riders');
  const open = await openShift(c.uid);
  try {
    const rec = planClockOut(open ? (open.data() as AttendanceEntry) : null);
    const store = await db.collection(COL.stores).doc(rec.storeId).get();
    const l = checkLocation(loc(req.data?.location), store.get('location') ?? null);
    await open!.ref.update({ outMs: Date.now(), outDistanceM: l.distanceM, flagged: rec.flagged || l.far });
    return { entryId: open!.id };
  } catch (e) {
    attErr(e);
  }
});
