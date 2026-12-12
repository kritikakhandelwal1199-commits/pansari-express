import * as React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/text';
import { LangSwitch } from '@/components/text';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, ErrorText, Field } from '@/components/ui';
import { errMsg, useData } from '@/lib/data';
import { landing } from '@/lib/roles';
import { markJustLoggedIn } from '@/lib/engage';
import { authErrorText, otpSendBlocked, resendWaitSeconds } from '@pansari/shared';
import { BRAND, nextSetupStep, type SetupStep, type TrustedProfile } from '@pansari/shared';
import { AccountSetup, EmailLogin, PinUnlock } from '@/components/pin';
import { deviceIdFrom } from '@/lib/engage';

export default function Login() {
  const { client, user, storage } = useData();
  const params = useLocalSearchParams<{ setup?: string; reset?: string }>();
  const [mode, setMode] = React.useState<'loading' | 'pin' | 'phone' | 'email' | 'setup'>('loading');
  const [profiles, setProfiles] = React.useState<TrustedProfile[]>([]);
  const [step, setStep] = React.useState<Exclude<SetupStep, null>>('email');
  const [emailFor, setEmailFor] = React.useState<string | undefined>();
  const [forgot, setForgot] = React.useState(params.reset === '1');
  const loadProfiles = React.useCallback(async () => {
    const l = await client.trustedProfiles();
    setProfiles(l);
    return l;
  }, [client]);
  React.useEffect(() => {
    void (async () => {
      const l = await loadProfiles();
      if (params.setup === '1' && user && !user.isAnonymous) {
        const s = nextSetupStep(await client.securityStatus(deviceIdFrom(storage)).catch(() => null as never));
        if (s) {
          setStep(s);
          return setMode('setup');
        }
      }
      setMode((m) => (m === 'loading' ? (l.length && !user ? 'pin' : 'phone') : m));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, params.setup]);
  /** After OTP or email: finish setting up (email, PIN) before opening the app. */
  const finish = async (u: { role: string }) => {
    markJustLoggedIn();
    let s = await client.securityStatus(deviceIdFrom(storage)).then(nextSetupStep).catch(() => null);
    if (forgot && (s === null || s === 'pin-trust')) s = 'pin-new';
    if (s) {
      setStep(s);
      setMode('setup');
    } else await done(u);
  };
  const [phone, setPhone] = React.useState('');
  const [code, setCode] = React.useState('');
  const [vid, setVid] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const e164 = (v: string) => `+91${v.replace(/\D/g, '').slice(-10)}`;
  const [sent, setSent] = React.useState<number[]>([]);
  const [, tick] = React.useState(0);
  React.useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const wait = resendWaitSeconds(sent.at(-1) ?? null, Date.now());
  const sendCode = () =>
    go(async () => {
      const blocked = otpSendBlocked(sent, Date.now());
      if (blocked) throw new Error(blocked);
      const r = await client.sendOtp(e164(phone));
      setSent((x) => [...x, Date.now()]);
      setVid(r.verificationId);
    });

  async function go(fn: () => Promise<void>) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(authErrorText((e as { code?: string })?.code, errMsg(e)));
    } finally {
      setBusy(false);
    }
  }
  /** Customers go back to where they were; team members open their own app. */
  async function done(u: { role: string }) {
    markJustLoggedIn();
    const to = landing(u?.role);
    if (to === '/' && router.canGoBack()) router.back();
    else router.replace(to);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
      <View className="flex-row items-center justify-between">
        <Text className="text-2xl font-extrabold text-kum">{BRAND.name}</Text>
        <LangSwitch />
      </View>
      {mode === 'loading' ? null : mode === 'setup' ? (
        <AccountSetup step={step} onDone={() => void loadProfiles().then(() => done(user ?? { role: 'customer' }))} onSessionEnded={(e) => (setEmailFor(e), setMode('email'))} />
      ) : mode === 'pin' ? (
        <PinUnlock
          profiles={profiles}
          onSignedIn={(u) => void done(u)}
          onOtp={() => (setForgot(false), setMode('phone'))}
          onEmail={() => (setForgot(false), setMode('email'))}
          onForgot={(how) => (setForgot(true), setMode(how === 'otp' ? 'phone' : 'email'))}
          onChanged={() => void loadProfiles().then((l) => !l.length && setMode('phone'))}
        />
      ) : mode === 'email' ? (
        <EmailLogin initialEmail={emailFor} reset={forgot} onSignedIn={(u) => void finish(u)} onBack={() => setMode(profiles.length ? 'pin' : 'phone')} />
      ) : (
        <>
      <Text className="text-muted">New here? One OTP, then verify your email and set a PIN.{client.mode === 'demo' ? ' Demo OTP is 123456.' : ''}</Text>
      {!vid ? (
        <>
          <Field label="Mobile number" keyboardType="phone-pad" value={phone} onChangeText={setPhone} placeholder="98XXXXXXXX" autoFocus />
          <Button title="Send OTP" busy={busy} disabled={phone.replace(/\D/g, '').length < 10} onPress={sendCode} />
        </>
      ) : (
        <>
          <Field label={`OTP sent to ${e164(phone)}`} keyboardType="number-pad" maxLength={6} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, ''))} autoFocus />
          <Button title="Verify and continue" busy={busy} disabled={code.length !== 6} onPress={() => go(async () => { setVid(null); await finish(await client.verifyOtp(vid, code)); })} />
          <Pressable disabled={wait > 0 || busy} onPress={sendCode}><Text className={`text-center font-semibold ${wait > 0 ? 'text-muted' : 'text-kum underline'}`}>{wait > 0 ? `Resend code in ${wait} s` : 'Resend code'}</Text></Pressable>
          <Pressable onPress={() => setVid(null)}><Text className="text-center font-semibold text-muted underline">Use a different number</Text></Pressable>
        </>
      )}
          <Pressable onPress={() => setMode('email')}><Text className="text-center font-semibold text-kum underline">Sign in with an email link (free)</Text></Pressable>
          {profiles.length ? <Pressable onPress={() => setMode('pin')}><Text className="text-center font-semibold text-kum underline">Use my PIN</Text></Pressable> : null}
        </>
      )}
      <ErrorText>{err}</ErrorText>
      {client.demoAccounts && (mode === 'phone' || mode === 'pin') ? (
        <View className="mt-4 gap-2">
          <Text className="text-sm font-bold text-muted">Demo accounts — one tap</Text>
          {client.demoAccounts().map((a) => (
            <Pressable
              key={a.phone}
              onPress={() => go(async () => { const r = await client.sendOtp(a.phone); await finish(await client.verifyOtp(r.verificationId, '123456')); })}
              className="rounded-2xl border border-line bg-surface p-4"
            >
              <Text className="font-bold text-ink">{a.label}</Text>
              <Text className="text-[13px] text-muted">{a.note}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
