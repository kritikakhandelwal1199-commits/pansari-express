import { describe, expect, it } from 'vitest';
import { maskEmail, maskPhone, nextSetupStep, pinProblem, upsertProfile, validEmail, MAX_TRUSTED_PROFILES, type TrustedProfile } from '../src/index.js';

describe('PIN rules', () => {
  it('needs 4 digits and refuses the easiest guesses', () => {
    expect(pinProblem('4826')).toBeNull();
    expect(pinProblem('482')).toMatch(/4 digits/);
    expect(pinProblem('48a6')).toMatch(/4 digits/);
    expect(pinProblem('7777')).toMatch(/same digit/);
    expect(pinProblem('1234')).toMatch(/in a row/);
    expect(pinProblem('9876')).toMatch(/in a row/);
    expect(pinProblem('8901')).toMatch(/in a row/);
    expect(pinProblem('2580')).toBeNull();
  });

  it('walks a new account through email, then PIN, then trusting a new device', () => {
    const base = { phone: '+919812345678', email: null, emailVerified: false, hasPin: false, deviceTrusted: false, pinLocked: false };
    expect(nextSetupStep(base)).toBe('email');
    expect(nextSetupStep({ ...base, email: 'a@b.in', emailVerified: false })).toBe('email');
    expect(nextSetupStep({ ...base, email: 'a@b.in', emailVerified: true })).toBe('pin-new');
    expect(nextSetupStep({ ...base, email: 'a@b.in', emailVerified: true, hasPin: true })).toBe('pin-trust');
    expect(nextSetupStep({ ...base, email: 'a@b.in', emailVerified: true, hasPin: true, pinLocked: true })).toBe('pin-new');
    expect(nextSetupStep({ ...base, email: 'a@b.in', emailVerified: true, hasPin: true, deviceTrusted: true })).toBeNull();
  });

  it('masks what the lock screen shows and keeps a short list of people per device', () => {
    expect(maskPhone('+919812345678')).toBe('+91 98XXXXX678');
    expect(maskEmail('rahul.saini@gmail.com')).toBe('ra*********@gmail.com');
    expect(validEmail('a@b.in')).toBe(true);
    expect(validEmail('no-at-sign')).toBe(false);
    const p = (uid: string): TrustedProfile => ({ uid, name: uid, phoneMasked: '', role: 'staff', deviceSecret: 'x'.repeat(43), addedMs: 0 });
    let list: TrustedProfile[] = [];
    for (let i = 0; i < 12; i++) list = upsertProfile(list, p(`u${i}`));
    expect(list).toHaveLength(MAX_TRUSTED_PROFILES);
    list = upsertProfile(list, p('u5'));
    expect(list[0]!.uid).toBe('u5');
    expect(list.filter((x) => x.uid === 'u5')).toHaveLength(1);
  });
});
