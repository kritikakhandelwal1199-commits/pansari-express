import { describe, expect, it } from 'vitest';
import { nextSetupStep } from '@pansari/shared';
import { DemoDataClient } from '@/lib/data/demo';

function mem(): Storage {
  const m = new Map<string, string>();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear() };
}
const fresh = () => new DemoDataClient({ storage: mem(), sessionStorage: null, noWindowSync: true });
const login = async (c: DemoDataClient, phone: string) => c.verifyOtp((await c.sendOtp(phone)).verificationId, '123456');
const DEV = 'a'.repeat(24);
const pinIn = (pin: string, mode: 'new' | 'trust' | 'change' = 'new', currentPin?: string) => ({ mode, pin, currentPin, deviceId: DEV, label: 'Test', platform: 'web' as const });

describe('PIN sign-in — one SMS at sign-up, then PIN; email link when the PIN is forgotten', () => {
  it('new customer: OTP → email → PIN, then opens with the PIN alone', async () => {
    const c = fresh();
    const u = await login(c, '+919812345678');
    expect(nextSetupStep(await c.securityStatus(DEV))).toBe('email');
    await expect(c.savePin(pinIn('4826'))).rejects.toThrow(/email/i);
    await c.sendEmailVerification('Rahul.Test@Gmail.com');
    expect(await c.refreshEmailVerified()).toBe(true);
    expect(nextSetupStep(await c.securityStatus(DEV))).toBe('pin-new');
    await expect(c.savePin(pinIn('1234'))).rejects.toThrow(/in a row/);
    await c.savePin(pinIn('4826'));
    expect(nextSetupStep(await c.securityStatus(DEV))).toBeNull();
    await c.signOut();
    const profiles = await c.trustedProfiles();
    expect(profiles.map((p) => p.uid)).toEqual([u.uid]);
    expect(profiles[0]!.phoneMasked).toBe('+91 98XXXXX678');
    const back = await c.pinLogin(u.uid, DEV, '4826');
    expect(back.uid).toBe(u.uid);
    expect(back.email).toBe('rahul.test@gmail.com');
  });

  it('five wrong PINs lock it; an email-link code lets the person set a new PIN', async () => {
    const c = fresh();
    const u = await login(c, '+919812345678');
    await c.sendEmailVerification('rahul.test@gmail.com');
    await c.refreshEmailVerified();
    await c.savePin(pinIn('4826'));
    await c.signOut();
    for (let i = 0; i < 4; i++) await expect(c.pinLogin(u.uid, DEV, '1111')).rejects.toThrow(/Wrong PIN/);
    await expect(c.pinLogin(u.uid, DEV, '1111')).rejects.toMatchObject({ code: 'PIN_LOCKED' });
    await expect(c.pinLogin(u.uid, DEV, '4826')).rejects.toMatchObject({ code: 'PIN_LOCKED' });
    expect(await c.sendEmailLoginLink('nobody@else.com', 'x')).toEqual({});
    const { demoCode } = await c.sendEmailLoginLink('rahul.test@gmail.com', 'x');
    await expect(c.redeemLoginCode('rahul.test@gmail.com', '000000')).rejects.toThrow(/wrong or has expired/);
    const again = await c.redeemLoginCode('rahul.test@gmail.com', demoCode!);
    expect(again.uid).toBe(u.uid);
    await c.savePin(pinIn('7391'));
    await c.signOut();
    expect((await c.pinLogin(u.uid, DEV, '7391')).uid).toBe(u.uid);
    // A PIN session can change the PIN only with the current PIN.
    await expect(c.savePin(pinIn('5150', 'change', '0000'))).rejects.toThrow();
  });

  it('one email per account; demo team accounts come ready with PIN 2580', async () => {
    const c = fresh();
    await login(c, '+919812345678');
    await c.sendEmailVerification('shared@gmail.com');
    await c.refreshEmailVerified();
    await login(c, '+919812345679');
    await expect(c.sendEmailVerification('shared@gmail.com')).rejects.toThrow(/another account/);
    const owner = await login(c, '+919999999991');
    expect(nextSetupStep(await c.securityStatus(DEV))).toBeNull();
    await c.signOut();
    expect((await c.pinLogin(owner.uid, DEV, '2580')).role).toBe('seller');
  });
});
