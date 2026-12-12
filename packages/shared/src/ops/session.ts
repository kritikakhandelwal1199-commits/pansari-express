/**
 * Login and session rules shared by the web and phone apps.
 *
 *   OTP       30 s before "Resend", at most 5 codes per number in 15 min, at most 5 wrong tries per code
 *             (Firebase also limits on its side; these keep the app honest and the SMS bill small).
 *   Devices   each signed-in browser / phone registers itself (label, platform, push token, last active).
 *             The person can sign a device out, or sign out everywhere.
 *   Idle      staff screens (owner, picker, cashier, admin, compliance) lock after 30 min without use,
 *             with a one-minute warning, and open again with the PIN (no SMS). Customers and riders
 *             stay signed in.
 */
import type { Role } from '../roles.js';
import { BRAND } from '../brand.js';

export const OTP_RESEND_SECONDS = 30;
export const OTP_MAX_SENDS = 5;
export const OTP_WINDOW_MS = 15 * 60_000;
export const OTP_MAX_WRONG = 5;

/** Seconds until "Resend" is allowed again (0 = now). */
export function resendWaitSeconds(lastSentMs: number | null, nowMs: number): number {
  if (!lastSentMs) return 0;
  return Math.max(0, Math.ceil((lastSentMs + OTP_RESEND_SECONDS * 1000 - nowMs) / 1000));
}

/** Null when another code may be sent, else the reason. `sentAt` = times codes were sent to this number. */
export function otpSendBlocked(sentAt: number[], nowMs: number): string | null {
  const recent = sentAt.filter((t) => nowMs - t < OTP_WINDOW_MS).sort((a, b) => a - b);
  const wait = resendWaitSeconds(recent.at(-1) ?? null, nowMs);
  if (wait > 0) return `Wait ${wait} s to get a new code`;
  if (recent.length >= OTP_MAX_SENDS) {
    const mins = Math.ceil((recent[0]! + OTP_WINDOW_MS - nowMs) / 60_000);
    return `Too many codes asked for this number. Try again in ${mins} min.`;
  }
  return null;
}

/** Plain messages for Firebase Auth error codes. */
export function authErrorText(code: string | undefined, fallback: string): string {
  switch (code) {
    case 'auth/invalid-verification-code':
      return 'That code is wrong. Check the SMS and try again.';
    case 'auth/code-expired':
    case 'auth/session-expired':
      return 'This code has expired. Tap "Resend code" for a new one.';
    case 'auth/too-many-requests':
      return 'Too many tries from this device. Wait a few minutes and try again.';
    case 'auth/invalid-phone-number':
      return 'Enter a valid 10-digit mobile number.';
    case 'auth/quota-exceeded':
      return 'SMS limit reached for today. Try again later.';
    case 'auth/network-request-failed':
      return 'No internet connection. Check your network and try again.';
    case 'auth/captcha-check-failed':
      return 'The human check failed. Try again.';
    case 'auth/email-already-in-use':
      return 'This email is already used by another account.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/requires-recent-login':
      return 'For safety, sign in again by OTP or email link first.';
    case 'auth/invalid-action-code':
    case 'auth/expired-action-code':
      return 'This email link has expired or was already used. Ask for a new one.';
    case 'auth/user-disabled':
      return 'This account is switched off. Contact the shop.';
    default:
      return fallback;
  }
}

/* ------------------------------------------------------------------ devices */

export interface DeviceInfo {
  deviceId: string;
  /** "Chrome on Android", "Pansari app on iPhone" */
  label: string;
  platform: 'web' | 'android' | 'ios';
  pushToken: string | null;
  createdMs: number;
  lastActiveMs: number;
  /** Set when the person signed this device out from another one. */
  revokedMs: number | null;
}

/** Friendly name for a browser from its user agent. */
export function deviceLabel(userAgent: string, app?: 'android' | 'ios'): string {
  if (app) return app === 'ios' ? `${BRAND.shortName} app on iPhone` : `${BRAND.shortName} app on Android`;
  const ua = userAgent || '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'a device';
  return `${browser} on ${os}`;
}

export function newDeviceId(): string {
  const a = new Uint8Array(12);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const validDeviceId = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{24}$/.test(s);

/* ------------------------------------------------------------------ idle sign-out */

export const STAFF_IDLE_MINUTES = 30;
export const IDLE_WARNING_SECONDS = 60;

/** Roles whose screens sign out by themselves after STAFF_IDLE_MINUTES. */
export function idleSignOutApplies(role: Role | 'anonymous' | null | undefined): boolean {
  return role === 'seller' || role === 'staff' || role === 'super_admin' || role === 'compliance';
}

export function idleState(lastActivityMs: number, nowMs: number, minutes = STAFF_IDLE_MINUTES): { warn: boolean; expired: boolean; secondsLeft: number } {
  const left = Math.ceil((lastActivityMs + minutes * 60_000 - nowMs) / 1000);
  return { warn: left <= IDLE_WARNING_SECONDS && left > 0, expired: left <= 0, secondsLeft: Math.max(0, left) };
}
