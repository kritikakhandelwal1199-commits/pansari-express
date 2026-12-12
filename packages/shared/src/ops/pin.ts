/**
 * PIN sign-in — keeps the SMS bill close to zero.
 *
 *   Sign-up      mobile OTP (one SMS) + email verified by link (free) + a 4-digit PIN.
 *   Every day    the PIN opens the app on a trusted device. No SMS, no email.
 *   Forgot PIN   email sign-in link (free) or a mobile OTP (one SMS), then a new PIN.
 *   New device   same as "forgot": verify by email or OTP, then enter (or reset) the PIN.
 *
 * A PIN only works together with a device secret that the server gave this phone / browser when it
 * was trusted, so a 4-digit PIN cannot be guessed from another device. Five wrong PINs lock the PIN
 * until the person verifies again by email or OTP.
 */

export const PIN_LENGTH = 4;
export const PIN_MAX_FAILS = 5;
/** Setting a PIN needs a fresh OTP / email sign-in (seconds since the token's auth_time). */
export const PIN_SET_FRESH_SECONDS = 15 * 60;
/** One-time code that carries an email-link sign-in from a browser into the phone app. */
export const LOGIN_CODE_LENGTH = 6;
export const LOGIN_CODE_TTL_MS = 10 * 60_000;
export const LOGIN_CODE_MAX_TRIES = 5;
/** People that can be trusted on one shared device (counter tablet). */
export const MAX_TRUSTED_PROFILES = 8;

/** Null when the PIN can be used, else the reason in plain words. */
export function pinProblem(pin: string): string | null {
  if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) return `Enter ${PIN_LENGTH} digits`;
  if (/^(\d)\1+$/.test(pin)) return 'Do not use the same digit four times';
  const d = pin.split('').map(Number);
  const up = d.every((x, i) => i === 0 || x === (d[i - 1]! + 1) % 10);
  const down = d.every((x, i) => i === 0 || x === (d[i - 1]! + 9) % 10);
  if (up || down) return 'Do not use digits in a row like 1234';
  return null;
}

export const validEmail = (s: unknown): s is string => typeof s === 'string' && s.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());

export const normaliseEmail = (s: string) => s.trim().toLowerCase();

/** "ra****@gmail.com" — shown on the PIN screen and on emails sent. */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return '';
  const [u, d] = email.split('@');
  if (!u || !d) return email;
  return `${u.slice(0, 2)}${'*'.repeat(Math.max(2, u.length - 2))}@${d}`;
}

/** "+91 98XXXXX210" */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  const d = phone.replace(/\D/g, '').slice(-10);
  return d.length === 10 ? `+91 ${d.slice(0, 2)}XXXXX${d.slice(7)}` : phone;
}

/** What still has to happen before the account is ready. */
export type SetupStep = 'email' | 'pin-new' | 'pin-trust' | null;

export interface SecurityStatus {
  phone: string | null;
  email: string | null;
  emailVerified: boolean;
  hasPin: boolean;
  /** This device already has a secret for this person. */
  deviceTrusted: boolean;
  pinLocked: boolean;
}

/**
 * Next step after a sign-in. `viaVerification` = the person just proved who they are by OTP or email
 * (so they may set a new PIN); a PIN sign-in never needs a step.
 */
export function nextSetupStep(s: SecurityStatus): SetupStep {
  if (!s.email || !s.emailVerified) return 'email';
  if (!s.hasPin || s.pinLocked) return 'pin-new';
  if (!s.deviceTrusted) return 'pin-trust';
  return null;
}

/** A person trusted on this device, kept on the device (the secret never leaves it except to sign in). */
export interface TrustedProfile {
  uid: string;
  name: string | null;
  phoneMasked: string;
  role: string;
  deviceSecret: string;
  addedMs: number;
}

/** Newest first, one per uid, at most MAX_TRUSTED_PROFILES. */
export function upsertProfile(list: TrustedProfile[], p: TrustedProfile): TrustedProfile[] {
  return [p, ...list.filter((x) => x.uid !== p.uid)].slice(0, MAX_TRUSTED_PROFILES);
}

export const validDeviceSecret = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
