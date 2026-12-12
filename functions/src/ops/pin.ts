/**
 * PIN sign-in (see packages/shared/src/ops/pin.ts for the rules).
 *
 *   pinStatus        signed in: has a PIN? is this device trusted? is the PIN locked?
 *   setPin           signed in by a fresh OTP / email link (or by PIN + the current PIN): saves a new PIN
 *                    and trusts this device. Needs a verified mobile number and a verified email.
 *   trustDevice      signed in by a fresh OTP / email link: the existing PIN trusts this device.
 *   pinLogin         not signed in: device secret + PIN → a custom sign-in token. 5 wrong PINs lock it.
 *   createLoginCode  just signed in by an email link in a browser: a 6-digit code for the phone app.
 *   redeemLoginCode  not signed in: email + that code → a custom sign-in token (10 min, 5 tries).
 *
 * Secrets live in auth_pins / auth_devices / auth_codes, which the database rules close to every client.
 */
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import {
  COL,
  LOGIN_CODE_LENGTH,
  LOGIN_CODE_MAX_TRIES,
  LOGIN_CODE_TTL_MS,
  PIN_MAX_FAILS,
  PIN_SET_FRESH_SECONDS,
  normaliseEmail,
  pinProblem,
  validDeviceId,
  validDeviceSecret,
  validEmail,
} from '@pansari/shared';
import { adminAuth, db, writeAudit } from '../lib/admin.js';
import { caller } from '../lib/model.js';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const hashPin = (pin: string, salt: Buffer) => scryptSync(pin, salt, 32, { N: 16384, r: 8, p: 1 });
const deviceDoc = (uid: string, deviceId: string) => db.collection(COL.authDevices).doc(`${uid}_${deviceId}`);

interface Token {
  phone_number?: string;
  email?: string;
  email_verified?: boolean;
  auth_time?: number;
  firebase?: { sign_in_provider?: string };
}
const tok = (req: CallableRequest) => (req.auth?.token ?? {}) as Token;
const provider = (req: CallableRequest) => tok(req).firebase?.sign_in_provider ?? '';
/** Signed in in the last few minutes by OTP or an email link (not by PIN, not anonymous). */
function freshlyVerified(req: CallableRequest): boolean {
  const t = tok(req);
  const age = Date.now() / 1000 - Number(t.auth_time ?? 0);
  return (provider(req) === 'phone' || provider(req) === 'password') && age < PIN_SET_FRESH_SECONDS;
}

function pinMatches(doc: FirebaseFirestore.DocumentData, pin: string): boolean {
  const salt = Buffer.from(String(doc.salt), 'base64');
  const want = Buffer.from(String(doc.hash), 'base64');
  const got = hashPin(pin, salt);
  return want.length === got.length && timingSafeEqual(want, got);
}

async function issueDevice(uid: string, deviceId: string, label: string, platform: string): Promise<string> {
  const secret = randomBytes(32).toString('base64url');
  await deviceDoc(uid, deviceId).set({ uid, deviceId, secretHash: sha(secret), label, platform, createdMs: Date.now(), lastUsedMs: Date.now(), revokedMs: null });
  return secret;
}

function deviceInput(d: Record<string, unknown>) {
  if (!validDeviceId(d.deviceId)) throw new HttpsError('invalid-argument', 'Bad device id');
  const platform = d.platform === 'android' || d.platform === 'ios' ? d.platform : 'web';
  const label = (typeof d.label === 'string' ? d.label : '').replace(/[^\p{L}\p{N} .,()'-]/gu, '').slice(0, 60) || 'Device';
  return { deviceId: d.deviceId, platform, label };
}

export const pinStatus = onCall(async (req) => {
  const c = caller(req);
  if (c.isAnonymous) throw new HttpsError('permission-denied', 'Sign in first');
  const d = req.data ?? {};
  const [pin, dev] = await Promise.all([
    db.collection(COL.authPins).doc(c.uid).get(),
    validDeviceId(d.deviceId) ? deviceDoc(c.uid, d.deviceId).get() : Promise.resolve(null),
  ]);
  return {
    hasPin: pin.exists,
    pinLocked: pin.exists && Number(pin.get('fails') ?? 0) >= PIN_MAX_FAILS,
    deviceTrusted: !!dev?.exists && !dev.get('revokedMs'),
  };
});

export const setPin = onCall(async (req) => {
  const c = caller(req);
  if (c.isAnonymous) throw new HttpsError('permission-denied', 'Sign in first');
  const d = (req.data ?? {}) as Record<string, unknown>;
  const pin = String(d.pin ?? '');
  const bad = pinProblem(pin);
  if (bad) throw new HttpsError('invalid-argument', bad);
  const t = tok(req);
  if (!t.phone_number) throw new HttpsError('failed-precondition', 'Verify your mobile number first');
  if (!t.email || t.email_verified !== true) throw new HttpsError('failed-precondition', 'Verify your email first');
  const ref = db.collection(COL.authPins).doc(c.uid);
  const prev = await ref.get();
  if (!freshlyVerified(req)) {
    // Changing the PIN from a PIN session needs the current PIN.
    if (!prev.exists || typeof d.currentPin !== 'string' || !pinMatches(prev.data()!, d.currentPin)) {
      throw new HttpsError('permission-denied', 'Verify by email or OTP first, or enter your current PIN');
    }
  }
  const dev = deviceInput(d);
  const salt = randomBytes(16);
  await ref.set({ hash: hashPin(pin, salt).toString('base64'), salt: salt.toString('base64'), fails: 0, setMs: Date.now() });
  const deviceSecret = await issueDevice(c.uid, dev.deviceId, dev.label, dev.platform);
  await writeAudit({ actorUid: c.uid, actorRole: c.role as 'seller', action: prev.exists ? 'auth.pin_changed' : 'auth.pin_set', target: { collection: COL.users, id: c.uid }, after: { device: dev.label }, vendorId: c.claims.vendorId ?? null });
  return { deviceSecret };
});

export const trustDevice = onCall(async (req) => {
  const c = caller(req);
  if (c.isAnonymous) throw new HttpsError('permission-denied', 'Sign in first');
  if (!freshlyVerified(req)) throw new HttpsError('permission-denied', 'Verify by email or OTP first');
  const d = (req.data ?? {}) as Record<string, unknown>;
  const dev = deviceInput(d);
  const ref = db.collection(COL.authPins).doc(c.uid);
  const s = await ref.get();
  if (!s.exists) throw new HttpsError('failed-precondition', 'Set a PIN first');
  if (Number(s.get('fails') ?? 0) >= PIN_MAX_FAILS) throw new HttpsError('failed-precondition', 'PIN_LOCKED');
  if (!pinMatches(s.data()!, String(d.pin ?? ''))) {
    const fails = Number(s.get('fails') ?? 0) + 1;
    await ref.update({ fails });
    throw new HttpsError('permission-denied', fails >= PIN_MAX_FAILS ? 'PIN_LOCKED' : `Wrong PIN. ${PIN_MAX_FAILS - fails} tries left.`);
  }
  await ref.update({ fails: 0 });
  return { deviceSecret: await issueDevice(c.uid, dev.deviceId, dev.label, dev.platform) };
});

export const pinLogin = onCall(async (req) => {
  const d = (req.data ?? {}) as Record<string, unknown>;
  const uid = typeof d.uid === 'string' && /^[A-Za-z0-9]{6,128}$/.test(d.uid) ? d.uid : null;
  if (!uid || !validDeviceId(d.deviceId) || !validDeviceSecret(d.deviceSecret) || typeof d.pin !== 'string') throw new HttpsError('invalid-argument', 'Bad request');
  const dev = await deviceDoc(uid, d.deviceId).get();
  const want = Buffer.from(String(dev.get('secretHash') ?? ''), 'hex');
  const got = Buffer.from(sha(d.deviceSecret), 'hex');
  if (!dev.exists || dev.get('revokedMs') || want.length !== got.length || !timingSafeEqual(want, got)) {
    throw new HttpsError('permission-denied', 'DEVICE_NOT_TRUSTED');
  }
  const ref = db.collection(COL.authPins).doc(uid);
  const out = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return { error: 'PIN_LOCKED' };
    const fails = Number(s.get('fails') ?? 0);
    if (fails >= PIN_MAX_FAILS) return { error: 'PIN_LOCKED' };
    if (!pinMatches(s.data()!, d.pin as string)) {
      tx.update(ref, { fails: fails + 1 });
      return { error: fails + 1 >= PIN_MAX_FAILS ? 'PIN_LOCKED' : `Wrong PIN. ${PIN_MAX_FAILS - fails - 1} tries left.` };
    }
    if (fails) tx.update(ref, { fails: 0 });
    return { error: null };
  });
  if (out.error) throw new HttpsError('permission-denied', out.error);
  const user = await adminAuth.getUser(uid).catch(() => null);
  if (!user || user.disabled) throw new HttpsError('permission-denied', 'This account is switched off. Contact the shop.');
  await dev.ref.update({ lastUsedMs: Date.now() });
  return { token: await adminAuth.createCustomToken(uid) };
});

export const createLoginCode = onCall(async (req) => {
  const c = caller(req);
  const t = tok(req);
  if (c.isAnonymous || provider(req) !== 'password' || !freshlyVerified(req) || !t.email || t.email_verified !== true) {
    throw new HttpsError('permission-denied', 'Open the sign-in link from your email again');
  }
  const code = String(randomInt(0, 10 ** LOGIN_CODE_LENGTH)).padStart(LOGIN_CODE_LENGTH, '0');
  await db.collection(COL.authCodes).doc(sha(normaliseEmail(t.email))).set({ uid: c.uid, codeHash: sha(code), expMs: Date.now() + LOGIN_CODE_TTL_MS, tries: 0 });
  return { code };
});

export const redeemLoginCode = onCall(async (req) => {
  const d = (req.data ?? {}) as Record<string, unknown>;
  if (!validEmail(d.email) || typeof d.code !== 'string' || !/^\d{6}$/.test(d.code)) throw new HttpsError('invalid-argument', 'Enter your email and the 6-digit code');
  const ref = db.collection(COL.authCodes).doc(sha(normaliseEmail(d.email)));
  const uid = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || Number(s.get('expMs')) < Date.now()) return null;
    const tries = Number(s.get('tries') ?? 0);
    if (tries >= LOGIN_CODE_MAX_TRIES) return null;
    if (s.get('codeHash') !== sha(d.code as string)) {
      tx.update(ref, { tries: tries + 1 });
      return null;
    }
    tx.delete(ref);
    return String(s.get('uid'));
  });
  if (!uid) throw new HttpsError('permission-denied', 'That code is wrong or has expired. Open the email link again.');
  logger.info('auth.login_code.redeemed', { uid });
  return { token: await adminAuth.createCustomToken(uid) };
});

/** Called when a device is signed out (one or everywhere): its PIN secret stops working. */
export async function revokePinDevice(uid: string, deviceId: string | null) {
  const q = deviceId ? [await deviceDoc(uid, deviceId).get()] : (await db.collection(COL.authDevices).where('uid', '==', uid).get()).docs;
  await Promise.all(q.filter((s) => s.exists).map((s) => s.ref.update({ revokedMs: Date.now() })));
}
