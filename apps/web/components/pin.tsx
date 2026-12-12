'use client';
/**
 * PIN sign-in screens (rules: @pansari/shared ops/pin.ts).
 *   AccountSetup  after an OTP / email sign-in: verify email → create PIN (or enter it to trust this device)
 *   PinUnlock     people trusted on this browser: tap a name, enter the PIN
 *   EmailLogin    forgot PIN / new device: free sign-in link by email, or the 6-digit code from the link page
 */
import * as React from 'react';
import { KeyRound, Loader2, Mail, MailCheck, Smartphone, Trash2, UserRound } from 'lucide-react';
import { authErrorText, maskEmail, nextSetupStep, PIN_LENGTH, pinProblem, type SetupStep, type TrustedProfile } from '@pansari/shared';
import type { AppUser } from '@/lib/data/types';
import { Button, Card, Field, Input } from '@/components/ui';
import { ErrorNote } from '@/components/common';
import { useData } from '@/lib/data/provider';
import { errMsg } from '@/lib/utils';
import { deviceId } from '@/components/engage';
import { deviceLabel } from '@pansari/shared';

const authText = (e: unknown) => authErrorText((e as { code?: string })?.code, errMsg(e));
const codeOf = (e: unknown) => (e as { code?: string })?.code;

/** Absolute URL of the page the email sign-in link opens. */
export function emailLinkUrl(reset = false): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
  return `${window.location.origin}${base}/auth/email/${reset ? '?reset=1' : ''}`;
}

/** What to do next after any sign-in: null = ready. */
export async function setupStepFor(data: ReturnType<typeof useData>): Promise<SetupStep> {
  return nextSetupStep(await data.securityStatus(deviceId()));
}

function PinInput({ value, onChange, label, autoFocus, hint }: { value: string; onChange: (v: string) => void; label: string; autoFocus?: boolean; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <Input
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={PIN_LENGTH}
        placeholder={'•'.repeat(PIN_LENGTH)}
        className="num text-center text-2xl tracking-[0.6em]"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
        autoFocus={autoFocus}
      />
    </Field>
  );
}

function useBusy() {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const run = React.useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(authText(e));
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

/* ------------------------------------------------------------------ setup after sign-in */

export function AccountSetup({ step: first, onDone, onSessionEnded }: { step: Exclude<SetupStep, null>; onDone: () => void; onSessionEnded: (email: string) => void }) {
  const data = useData();
  const [step, setStep] = React.useState<Exclude<SetupStep, null>>(first);
  const [email, setEmail] = React.useState('');
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  const [pin, setPin] = React.useState('');
  const [pin2, setPin2] = React.useState('');
  const { busy, error, setError, run } = useBusy();
  const demo = data.mode === 'demo';

  const after = async () => {
    const s = nextSetupStep(await data.securityStatus(deviceId()));
    if (s) setStep(s);
    else onDone();
  };

  if (step === 'email') {
    return (
      <Card className="grid gap-4">
        <Steps at={1} />
        {!sentTo ? (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await data.sendEmailVerification(email);
                setSentTo(email.trim().toLowerCase());
              });
            }}
          >
            <Field label="Your email" hint="Used only to verify you and to recover a forgotten PIN — free, no SMS.">
              <Input type="email" inputMode="email" autoComplete="email" placeholder="name@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
            </Field>
            <Button type="submit" size="lg" disabled={busy || !email.includes('@')}>
              {busy ? <Loader2 className="size-5 animate-spin" /> : <Mail className="size-5" />} Send verification link
            </Button>
          </form>
        ) : (
          <div className="grid gap-4">
            <p className="text-sm">
              We sent a link to <b>{sentTo}</b>. Open it (check spam too), then come back here.
              {demo ? <span className="mt-1 block text-muted">Demo: no email is sent — just tap the button.</span> : null}
            </p>
            <Button
              size="lg"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  try {
                    if (await data.refreshEmailVerified()) await after();
                    else setError('Not verified yet. Open the link in the email, then tap again.');
                  } catch (e) {
                    if (codeOf(e) === 'SESSION_ENDED') onSessionEnded(sentTo);
                    else throw e;
                  }
                })
              }
            >
              {busy ? <Loader2 className="size-5 animate-spin" /> : <MailCheck className="size-5" />} I have opened the link
            </Button>
            <div className="flex justify-between text-sm">
              <button type="button" className="font-semibold text-muted underline" onClick={() => setSentTo(null)}>
                Change email
              </button>
              <button type="button" className="font-semibold text-kum underline" disabled={busy} onClick={() => run(() => data.sendEmailVerification(sentTo))}>
                Send again
              </button>
            </div>
          </div>
        )}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </Card>
    );
  }

  if (step === 'pin-trust') {
    return (
      <Card className="grid gap-4">
        <Steps at={2} />
        <p className="text-sm">You already have a PIN. Enter it once to use it on this device too.</p>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await data.savePin({ mode: 'trust', pin, deviceId: deviceId(), label: deviceLabel(navigator.userAgent), platform: 'web' });
              await after();
            });
          }}
        >
          <PinInput label="Your PIN" value={pin} onChange={setPin} autoFocus />
          <Button type="submit" size="lg" disabled={busy || pin.length !== PIN_LENGTH}>
            {busy ? <Loader2 className="size-5 animate-spin" /> : <KeyRound className="size-5" />} Continue
          </Button>
        </form>
        <button type="button" className="text-sm font-semibold text-kum underline" onClick={() => (setPin(''), setStep('pin-new'))}>
          Forgot PIN? Set a new one
        </button>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </Card>
    );
  }

  const weak = pin.length === PIN_LENGTH ? pinProblem(pin) : null;
  return (
    <Card className="grid gap-4">
      <Steps at={2} />
      <p className="text-sm">From now on you open the app with this PIN — no OTP needed.</p>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (pin !== pin2) return setError('The two PINs are not the same');
          void run(async () => {
            await data.savePin({ mode: 'new', pin, deviceId: deviceId(), label: deviceLabel(navigator.userAgent), platform: 'web' });
            await after();
          });
        }}
      >
        <PinInput label={`New ${PIN_LENGTH}-digit PIN`} value={pin} onChange={setPin} autoFocus hint={weak ?? 'Not your birth year or 1234.'} />
        <PinInput label="Enter it again" value={pin2} onChange={setPin2} />
        <Button type="submit" size="lg" disabled={busy || !!weak || pin.length !== PIN_LENGTH || pin2.length !== PIN_LENGTH}>
          {busy ? <Loader2 className="size-5 animate-spin" /> : <KeyRound className="size-5" />} Save PIN
        </Button>
      </form>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </Card>
  );
}

function Steps({ at }: { at: 1 | 2 }) {
  const items = ['Mobile verified', 'Email', 'PIN'];
  return (
    <ol className="flex gap-2 text-[12px] font-bold">
      {items.map((t, i) => (
        <li key={t} className={`flex-1 rounded-full px-2 py-1 text-center ${i < at ? 'bg-leaf text-white' : i === at ? 'bg-haldi text-ink' : 'bg-line text-muted'}`}>
          {i < at ? '✓ ' : ''}
          {t}
        </li>
      ))}
    </ol>
  );
}

/* ------------------------------------------------------------------ PIN unlock */

export function PinUnlock({ profiles, onSignedIn, onOtp, onEmail, onForgot, onChanged }: { profiles: TrustedProfile[]; onSignedIn: (u: AppUser) => void; onOtp: () => void; onEmail: () => void; onForgot: (how: 'otp' | 'email') => void; onChanged: () => void }) {
  const data = useData();
  const [who, setWho] = React.useState<TrustedProfile | null>(profiles.length === 1 ? profiles[0]! : null);
  const [pin, setPin] = React.useState('');
  const [forgot, setForgot] = React.useState(false);
  const { busy, error, setError, run } = useBusy();

  if (!who) {
    return (
      <Card className="grid gap-3">
        <h2 className="font-bold">Who is signing in?</h2>
        {profiles.map((p) => (
          <button key={p.uid} onClick={() => setWho(p)} className="flex items-center gap-3 rounded-2xl border border-line px-4 py-3 text-left hover:border-haldi">
            <UserRound className="size-5 text-muted" />
            <span className="flex-1">
              <span className="block font-bold">{p.name ?? 'Account'}</span>
              <span className="num text-[13px] text-muted">{p.phoneMasked}</span>
            </span>
          </button>
        ))}
        <Others onOtp={onOtp} onEmail={onEmail} />
      </Card>
    );
  }

  if (forgot) {
    return (
      <Card className="grid gap-3">
        <h2 className="font-bold">Forgot PIN</h2>
        <p className="text-sm text-muted">Verify it is you, then set a new PIN.</p>
        <Button size="lg" onClick={() => onForgot('email')}>
          <Mail className="size-5" /> Email me a sign-in link (free)
        </Button>
        <Button size="lg" variant="outline" onClick={() => onForgot('otp')}>
          <Smartphone className="size-5" /> Send OTP to my mobile
        </Button>
        <button type="button" className="text-sm font-semibold text-muted underline" onClick={() => setForgot(false)}>
          Back to PIN
        </button>
      </Card>
    );
  }

  return (
    <Card className="grid gap-4">
      <div className="flex items-center gap-3">
        <UserRound className="size-6 text-muted" />
        <div className="flex-1">
          <div className="font-bold">{who.name ?? 'Account'}</div>
          <div className="num text-[13px] text-muted">{who.phoneMasked}</div>
        </div>
        {profiles.length > 1 ? (
          <button className="text-sm font-semibold text-muted underline" onClick={() => (setWho(null), setPin(''), setError(null))}>
            Change
          </button>
        ) : null}
      </div>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            try {
              onSignedIn(await data.pinLogin(who.uid, deviceId(), pin));
            } catch (err) {
              setPin('');
              if (codeOf(err) === 'PIN_LOCKED') setForgot(true);
              if (codeOf(err) === 'DEVICE_NOT_TRUSTED') onChanged();
              throw err;
            }
          });
        }}
      >
        <PinInput label="Enter your PIN" value={pin} onChange={setPin} autoFocus hint={data.mode === 'demo' ? 'Demo team accounts use PIN 2580' : undefined} />
        <Button type="submit" size="lg" disabled={busy || pin.length !== PIN_LENGTH}>
          {busy ? <Loader2 className="size-5 animate-spin" /> : <KeyRound className="size-5" />} Open
        </Button>
      </form>
      <div className="flex items-center justify-between text-sm">
        <button type="button" className="font-semibold text-kum underline" onClick={() => setForgot(true)}>
          Forgot PIN?
        </button>
        <button
          type="button"
          className="flex items-center gap-1 font-semibold text-muted underline"
          onClick={async () => {
            await data.forgetProfile(who.uid);
            onChanged();
          }}
        >
          <Trash2 className="size-3.5" /> Remove from this device
        </button>
      </div>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <Others onOtp={onOtp} onEmail={onEmail} />
    </Card>
  );
}

function Others({ onOtp, onEmail }: { onOtp: () => void; onEmail: () => void }) {
  return (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 border-t border-line pt-3 text-sm">
      <span className="text-muted">Someone else?</span>
      <button type="button" className="font-semibold text-kum underline" onClick={onOtp}>
        Sign in with mobile OTP
      </button>
      <button type="button" className="font-semibold text-kum underline" onClick={onEmail}>
        Email link
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ email sign-in link */

export function EmailLogin({ initialEmail, reset, onSignedIn, onBack }: { initialEmail?: string; reset?: boolean; onSignedIn: (u: AppUser) => void; onBack: () => void }) {
  const data = useData();
  const [email, setEmail] = React.useState(initialEmail ?? '');
  const [sent, setSent] = React.useState(false);
  const [code, setCode] = React.useState('');
  const [demoCode, setDemoCode] = React.useState<string | null>(null);
  const { busy, error, run } = useBusy();

  return (
    <Card className="grid gap-4">
      <h2 className="font-bold">Sign in with an email link</h2>
      {!sent ? (
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await data.sendEmailLoginLink(email, emailLinkUrl(reset));
              setDemoCode(r.demoCode ?? null);
              setSent(true);
            });
          }}
        >
          <Field label="Your verified email" hint="Free — no SMS. Works for a forgotten PIN or a new device.">
            <Input type="email" inputMode="email" autoComplete="email" placeholder="name@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Button type="submit" size="lg" disabled={busy || !email.includes('@')}>
            {busy ? <Loader2 className="size-5 animate-spin" /> : <Mail className="size-5" />} Send sign-in link
          </Button>
        </form>
      ) : (
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => onSignedIn(await data.redeemLoginCode(email, code)));
          }}
        >
          <p className="text-sm">
            If <b>{maskEmail(email.trim().toLowerCase())}</b> has an account, a link is on its way. Open it in this browser to continue — or, if you open it on another phone or
            computer, type the 6-digit code it shows here.
          </p>
          {demoCode ? <p className="rounded-xl bg-haldi/20 px-3 py-2 text-sm">Demo: the link page would show the code <b className="num">{demoCode}</b></p> : null}
          <Field label="Code from the link page">
            <Input inputMode="numeric" maxLength={6} placeholder="6-digit code" className="num" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </Field>
          <Button type="submit" size="lg" disabled={busy || code.length !== 6}>
            {busy ? <Loader2 className="size-5 animate-spin" /> : null} Continue
          </Button>
        </form>
      )}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <button type="button" className="text-sm font-semibold text-muted underline" onClick={onBack}>
        Back
      </button>
    </Card>
  );
}
