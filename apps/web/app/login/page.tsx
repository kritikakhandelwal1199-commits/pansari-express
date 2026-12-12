'use client';
import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2, LogOut, Smartphone } from 'lucide-react';
import { Brand, ErrorNote } from '@/components/common';
import { Button, Card, Field, Input } from '@/components/ui';
import { useData, useStaff } from '@/lib/data/provider';
import { errMsg } from '@/lib/utils';
import { authErrorText, OTP_MAX_WRONG, otpSendBlocked, resendWaitSeconds } from '@pansari/shared';
import { markJustLoggedIn } from '@/components/engage';
import { LangSwitch } from '@/components/lang';
import { AccountSetup, EmailLogin, PinUnlock, setupStepFor } from '@/components/pin';
import type { AppUser } from '@/lib/data/types';
import type { SetupStep, TrustedProfile } from '@pansari/shared';

const SENT_KEY = 'px-otp-sent';
const sentLog = (phone: string): number[] => {
  try {
    return (JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}') as Record<string, number[]>)[phone] ?? [];
  } catch {
    return [];
  }
};
const logSend = (phone: string) => {
  try {
    const all = JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}') as Record<string, number[]>;
    all[phone] = [...(all[phone] ?? []).filter((t) => Date.now() - t < 3_600_000), Date.now()];
    localStorage.setItem(SENT_KEY, JSON.stringify(all));
  } catch {}
};
const authText = (e: unknown) => authErrorText((e as { code?: string })?.code, errMsg(e));

function LoginInner() {
  const data = useData();
  const { user } = useStaff();
  const router = useRouter();
  const params = useSearchParams();
  const asked = params.get('next');
  const next = asked || '/seller';
  /** Without an explicit destination, each role lands in its own app. */
  const landing = (role: string) => (asked ? next : ({ staff: '/staff', rider: '/rider', compliance: '/compliance', super_admin: '/admin', customer: '/shop' } as Record<string, string>)[role] ?? '/seller');
  const [phone, setPhone] = React.useState('');
  const [code, setCode] = React.useState('');
  const [vid, setVid] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const forShop = next.startsWith('/shop');
  /** pin = trusted people on this device; phone = OTP; email = sign-in link; setup = email + PIN after sign-in. */
  const [mode, setMode] = React.useState<'loading' | 'pin' | 'phone' | 'email' | 'setup'>('loading');
  const [profiles, setProfiles] = React.useState<TrustedProfile[]>([]);
  const [step, setStep] = React.useState<Exclude<SetupStep, null>>('email');
  const [emailFor, setEmailFor] = React.useState<string | undefined>();
  const wantsSetup = params.get('setup') === '1';
  /** Came from "Forgot PIN": after verifying, always set a new PIN. */
  const [forgot, setForgot] = React.useState(params.get('reset') === '1');

  const loadProfiles = React.useCallback(async () => {
    const list = await data.trustedProfiles();
    setProfiles(list);
    return list;
  }, [data]);
  React.useEffect(() => {
    let alive = true;
    void (async () => {
      const list = await loadProfiles();
      if (!alive) return;
      if (wantsSetup && user && !user.isAnonymous) {
        try {
          let s = await setupStepFor(data);
          if (!alive) return;
          if (forgot && (s === null || s === 'pin-trust')) s = 'pin-new';
          if (s) {
            setStep(s);
            setMode('setup');
            return;
          }
          router.replace(landing(user.role));
          return;
        } catch {
          /* fall through to sign-in */
        }
      }
      setMode((m) => (m === 'loading' ? (list.length && !user ? 'pin' : 'phone') : m));
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, wantsSetup, user?.uid]);

  /** After OTP or email: finish setting up (email, PIN) before opening the app. */
  async function finish(u: AppUser) {
    markJustLoggedIn();
    let s = await setupStepFor(data).catch(() => null);
    if (forgot && (s === null || s === 'pin-trust')) s = 'pin-new';
    if (s) {
      setStep(s);
      setMode('setup');
    } else router.replace(landing(u.role));
  }
  const all = data.demoAccounts?.() ?? [];
  const accounts = forShop ? [...all].sort((a, b) => Number(b.label.startsWith('Customer')) - Number(a.label.startsWith('Customer'))) : all;

  const e164 = (v: string) => {
    const d = v.replace(/\D/g, '');
    return d.length === 10 ? `+91${d}` : d.length === 12 && d.startsWith('91') ? `+${d}` : v.trim();
  };

  const [wrong, setWrong] = React.useState(0);
  const [lastSent, setLastSent] = React.useState<number | null>(null);
  const [, tick] = React.useState(0);
  React.useEffect(() => {
    if (!lastSent) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [lastSent]);
  const wait = resendWaitSeconds(lastSent, Date.now());

  async function send(p = phone) {
    const num = e164(p);
    const blocked = otpSendBlocked(sentLog(num), Date.now());
    if (blocked) {
      setError(blocked);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await data.sendOtp(num);
      logSend(num);
      setLastSent(Date.now());
      setVid(r.verificationId);
      setPhone(p);
      setCode('');
      setWrong(0);
    } catch (e) {
      setError(authText(e));
    } finally {
      setBusy(false);
    }
  }
  async function verify(c = code) {
    if (!vid) return;
    if (wrong >= OTP_MAX_WRONG) {
      setError('Too many wrong codes. Tap "Resend code" to get a new one.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const u = await data.verifyOtp(vid, c);
      setVid(null);
      await finish(u);
    } catch (e) {
      setWrong((w) => w + 1);
      setError(authText(e));
    } finally {
      setBusy(false);
    }
  }
  async function quick(p: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await data.sendOtp(p);
      const u = await data.verifyOtp(r.verificationId, '123456');
      await finish(u);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto grid min-h-[calc(100dvh-28px)] max-w-md content-center gap-6 px-4 py-10">
      <div className="flex items-start justify-between gap-3">
        <Brand sub={forShop ? 'Sign in to order — any mobile number works' : 'Sign in'} />
        <LangSwitch />
      </div>
      {mode === 'loading' ? null : mode === 'setup' ? (
        <AccountSetup
          step={step}
          onDone={() => {
            void loadProfiles();
            router.replace(landing(user?.role ?? 'customer'));
          }}
          onSessionEnded={(email) => {
            setEmailFor(email);
            setMode('email');
          }}
        />
      ) : mode === 'pin' ? (
        <PinUnlock
          profiles={profiles}
          onSignedIn={(u) => {
            markJustLoggedIn();
            router.replace(landing(u.role));
          }}
          onOtp={() => (setForgot(false), setMode('phone'))}
          onEmail={() => (setForgot(false), setMode('email'))}
          onForgot={(how) => (setForgot(true), setMode(how === 'otp' ? 'phone' : 'email'))}
          onChanged={() => void loadProfiles().then((l) => !l.length && setMode('phone'))}
        />
      ) : mode === 'email' ? (
        <EmailLogin initialEmail={emailFor} reset={forgot} onSignedIn={(u) => void finish(u)} onBack={() => setMode(profiles.length ? 'pin' : 'phone')} />
      ) : (
        <>
      {user ? (
          <Card className="flex items-center justify-between gap-3">
            <div className="text-sm">
              Signed in as <b>{user.displayName ?? user.phone}</b> ({user.role.replace('_', ' ')})
            </div>
            <Button variant="outline" size="sm" onClick={() => data.signOut()}>
              <LogOut className="size-4" /> Sign out
            </Button>
          </Card>
        ) : null}
        <Card className="grid gap-4">
          {!vid ? (
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <Field label="Mobile number" hint="New here? We send one OTP, then you verify your email and set a PIN.">
                <Input inputMode="tel" autoComplete="tel" placeholder="98XXXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} autoFocus />
              </Field>
              <Button type="submit" size="lg" disabled={busy || phone.replace(/\D/g, '').length < 10}>
                {busy ? <Loader2 className="size-5 animate-spin" /> : <Smartphone className="size-5" />} Send OTP
              </Button>
            </form>
          ) : (
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void verify();
              }}
            >
              <Field label={`OTP sent to ${e164(phone)}`}>
                <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
              </Field>
              <Button type="submit" size="lg" disabled={busy || code.length !== 6}>
                {busy ? <Loader2 className="size-5 animate-spin" /> : null} Verify and continue
              </Button>
              <div className="flex items-center justify-between gap-3 text-sm">
                <button type="button" className="font-semibold text-muted underline" onClick={() => setVid(null)}>
                  Use a different number
                </button>
                <button type="button" className="font-semibold text-kum underline disabled:text-muted disabled:no-underline" disabled={busy || wait > 0} onClick={() => void send(phone)}>
                  {wait > 0 ? <span className="num">Resend code in {wait} s</span> : 'Resend code'}
                </button>
              </div>
            </form>
          )}
          {error ? <ErrorNote>{error}</ErrorNote> : null}
        </Card>
          <div className="flex flex-wrap justify-center gap-x-4 text-sm">
            <button type="button" className="font-semibold text-kum underline" onClick={() => setMode('email')}>
              Sign in with an email link (free)
            </button>
            {profiles.length ? (
              <button type="button" className="font-semibold text-kum underline" onClick={() => setMode('pin')}>
                Use my PIN
              </button>
            ) : null}
          </div>
        </>
      )}

      {accounts.length && (mode === 'phone' || mode === 'pin') ? (
        <section className="grid gap-2">
          <h2 className="text-sm font-bold text-muted">Demo accounts — one tap</h2>
          {accounts.map((a) => (
            <button key={a.phone} disabled={busy} onClick={() => quick(a.phone)} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left hover:border-haldi disabled:opacity-60">
              <span>
                <span className="block font-bold">{a.label}</span>
                <span className="text-[13px] text-muted">{a.note}</span>
              </span>
              <span className="num text-[13px] text-muted">{a.phone.replace('+91', '')}</span>
            </button>
          ))}
        </section>
      ) : null}
    </main>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense fallback={null}>
      <LoginInner />
    </React.Suspense>
  );
}
