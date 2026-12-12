/**
 * PIN sign-in screens for the phone app (rules: @pansari/shared ops/pin.ts) — same flow as the website:
 *   AccountSetup  after OTP / email: verify email → create PIN (or enter it to trust this phone)
 *   PinUnlock     people trusted on this phone: tap a name, enter the PIN
 *   EmailLogin    forgot PIN / new phone: free email link; the link page shows a 6-digit code to type here
 */
import * as React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/text';
import { Button, Card, ErrorText, Field } from '@/components/ui';
import { errMsg, useData } from '@/lib/data';
import { appDeviceLabel, appPlatform, deviceIdFrom } from '@/lib/engage';
import { EMAIL_LINK_URL } from '@/lib/live';
import { authErrorText, maskEmail, nextSetupStep, PIN_LENGTH, pinProblem, type SetupStep, type TrustedProfile } from '@pansari/shared';
import type { AppUser } from '@pansari/client';

const authText = (e: unknown) => authErrorText((e as { code?: string })?.code, errMsg(e));
const codeOf = (e: unknown) => (e as { code?: string })?.code;

function useBusy() {
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const run = React.useCallback(async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(authText(e));
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, err, setErr, run };
}

function PinField({ label, value, onChange, autoFocus }: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return <Field label={label} keyboardType="number-pad" secureTextEntry maxLength={PIN_LENGTH} value={value} onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, PIN_LENGTH))} autoFocus={autoFocus} placeholder={'•'.repeat(PIN_LENGTH)} style={{ textAlign: 'center', fontSize: 22, letterSpacing: 12 }} />;
}

const Link = ({ title, onPress, muted }: { title: string; onPress: () => void; muted?: boolean }) => (
  <Pressable onPress={onPress}>
    <Text className={`text-center font-semibold underline ${muted ? 'text-muted' : 'text-kum'}`}>{title}</Text>
  </Pressable>
);

export function AccountSetup({ step: first, onDone, onSessionEnded }: { step: Exclude<SetupStep, null>; onDone: () => void; onSessionEnded: (email: string) => void }) {
  const { client, storage } = useData();
  const [step, setStep] = React.useState(first);
  const [email, setEmail] = React.useState('');
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  const [pin, setPin] = React.useState('');
  const [pin2, setPin2] = React.useState('');
  const { busy, err, setErr, run } = useBusy();
  const dev = () => ({ deviceId: deviceIdFrom(storage), label: appDeviceLabel(), platform: appPlatform() });
  const after = async () => {
    const s = nextSetupStep(await client.securityStatus(deviceIdFrom(storage)));
    if (s) setStep(s);
    else onDone();
  };

  if (step === 'email') {
    return (
      <Card className="gap-3">
        <Text className="font-bold text-ink">Step 2 of 3 · Verify your email</Text>
        {!sentTo ? (
          <>
            <Field label="Your email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email} onChangeText={setEmail} placeholder="name@gmail.com" autoFocus />
            <Text className="text-[13px] text-muted">Used only to verify you and to recover a forgotten PIN — free, no SMS.</Text>
            <Button title="Send verification link" busy={busy} disabled={!email.includes('@')} onPress={() => run(async () => { await client.sendEmailVerification(email); setSentTo(email.trim().toLowerCase()); })} />
          </>
        ) : (
          <>
            <Text className="text-sm text-ink">We sent a link to {sentTo}. Open it (check spam too), then come back here.{client.mode === 'demo' ? '\nDemo: no email is sent — just tap the button.' : ''}</Text>
            <Button
              title="I have opened the link"
              busy={busy}
              onPress={() =>
                run(async () => {
                  try {
                    if (await client.refreshEmailVerified()) await after();
                    else setErr('Not verified yet. Open the link in the email, then tap again.');
                  } catch (e) {
                    if (codeOf(e) === 'SESSION_ENDED') onSessionEnded(sentTo);
                    else throw e;
                  }
                })
              }
            />
            <View className="flex-row justify-between">
              <Link title="Change email" muted onPress={() => setSentTo(null)} />
              <Link title="Send again" onPress={() => run(() => client.sendEmailVerification(sentTo))} />
            </View>
          </>
        )}
        <ErrorText>{err}</ErrorText>
      </Card>
    );
  }

  if (step === 'pin-trust') {
    return (
      <Card className="gap-3">
        <Text className="font-bold text-ink">Use your PIN on this phone</Text>
        <Text className="text-sm text-muted">You already have a PIN. Enter it once to use it here too.</Text>
        <PinField label="Your PIN" value={pin} onChange={setPin} autoFocus />
        <Button title="Continue" busy={busy} disabled={pin.length !== PIN_LENGTH} onPress={() => run(async () => { await client.savePin({ mode: 'trust', pin, ...dev() }); await after(); })} />
        <Link title="Forgot PIN? Set a new one" onPress={() => (setPin(''), setStep('pin-new'))} />
        <ErrorText>{err}</ErrorText>
      </Card>
    );
  }

  const weak = pin.length === PIN_LENGTH ? pinProblem(pin) : null;
  return (
    <Card className="gap-3">
      <Text className="font-bold text-ink">Step 3 of 3 · Set your PIN</Text>
      <Text className="text-sm text-muted">From now on you open the app with this PIN — no OTP needed.</Text>
      <PinField label={`New ${PIN_LENGTH}-digit PIN`} value={pin} onChange={setPin} autoFocus />
      <Text className="text-[13px] text-muted">{weak ?? 'Not your birth year or 1234.'}</Text>
      <PinField label="Enter it again" value={pin2} onChange={setPin2} />
      <Button
        title="Save PIN"
        busy={busy}
        disabled={!!weak || pin.length !== PIN_LENGTH || pin2.length !== PIN_LENGTH}
        onPress={() => (pin !== pin2 ? setErr('The two PINs are not the same') : run(async () => { await client.savePin({ mode: 'new', pin, ...dev() }); await after(); }))}
      />
      <ErrorText>{err}</ErrorText>
    </Card>
  );
}

export function PinUnlock({ profiles, onSignedIn, onOtp, onEmail, onForgot, onChanged }: { profiles: TrustedProfile[]; onSignedIn: (u: AppUser) => void; onOtp: () => void; onEmail: () => void; onForgot: (how: 'otp' | 'email') => void; onChanged: () => void }) {
  const { client, storage } = useData();
  const [who, setWho] = React.useState<TrustedProfile | null>(profiles.length === 1 ? profiles[0]! : null);
  const [pin, setPin] = React.useState('');
  const [forgot, setForgot] = React.useState(false);
  const { busy, err, setErr, run } = useBusy();

  if (!who) {
    return (
      <Card className="gap-2">
        <Text className="font-bold text-ink">Who is signing in?</Text>
        {profiles.map((p) => (
          <Pressable key={p.uid} onPress={() => setWho(p)} className="rounded-2xl border border-line p-3">
            <Text className="font-bold text-ink">{p.name ?? 'Account'}</Text>
            <Text className="text-[13px] text-muted">{p.phoneMasked}</Text>
          </Pressable>
        ))}
        <Link title="Someone else? Sign in with mobile OTP" onPress={onOtp} />
      </Card>
    );
  }
  if (forgot) {
    return (
      <Card className="gap-3">
        <Text className="font-bold text-ink">Forgot PIN</Text>
        <Text className="text-sm text-muted">Verify it is you, then set a new PIN.</Text>
        <Button title="Email me a sign-in link (free)" onPress={() => onForgot('email')} />
        <Button title="Send OTP to my mobile" variant="outline" onPress={() => onForgot('otp')} />
        <Link title="Back to PIN" muted onPress={() => setForgot(false)} />
      </Card>
    );
  }
  return (
    <Card className="gap-3">
      <View className="flex-row items-center justify-between">
        <View>
          <Text className="font-bold text-ink">{who.name ?? 'Account'}</Text>
          <Text className="text-[13px] text-muted">{who.phoneMasked}</Text>
        </View>
        {profiles.length > 1 ? <Link title="Change" muted onPress={() => (setWho(null), setPin(''), setErr(null))} /> : null}
      </View>
      <PinField label="Enter your PIN" value={pin} onChange={setPin} autoFocus />
      {client.mode === 'demo' ? <Text className="text-[13px] text-muted">Demo team accounts use PIN 2580</Text> : null}
      <Button
        title="Open"
        busy={busy}
        disabled={pin.length !== PIN_LENGTH}
        onPress={() =>
          run(async () => {
            try {
              onSignedIn(await client.pinLogin(who.uid, deviceIdFrom(storage), pin));
            } catch (e) {
              setPin('');
              if (codeOf(e) === 'PIN_LOCKED') setForgot(true);
              if (codeOf(e) === 'DEVICE_NOT_TRUSTED') onChanged();
              throw e;
            }
          })
        }
      />
      <View className="flex-row justify-between">
        <Link title="Forgot PIN?" onPress={() => setForgot(true)} />
        <Link title="Remove from this phone" muted onPress={() => void client.forgetProfile(who.uid).then(onChanged)} />
      </View>
      <View className="gap-1 border-t border-line pt-3">
        <Link title="Someone else? Sign in with mobile OTP" onPress={onOtp} />
        <Link title="Sign in with an email link" onPress={onEmail} />
      </View>
      <ErrorText>{err}</ErrorText>
    </Card>
  );
}

export function EmailLogin({ initialEmail, reset, onSignedIn, onBack }: { initialEmail?: string; reset?: boolean; onSignedIn: (u: AppUser) => void; onBack: () => void }) {
  const { client } = useData();
  const [email, setEmail] = React.useState(initialEmail ?? '');
  const [sent, setSent] = React.useState(false);
  const [code, setCode] = React.useState('');
  const [demoCode, setDemoCode] = React.useState<string | null>(null);
  const { busy, err, run } = useBusy();
  return (
    <Card className="gap-3">
      <Text className="font-bold text-ink">Sign in with an email link</Text>
      {!sent ? (
        <>
          <Field label="Your verified email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email} onChangeText={setEmail} placeholder="name@gmail.com" autoFocus />
          <Text className="text-[13px] text-muted">Free — no SMS. Works for a forgotten PIN or a new phone.</Text>
          <Button
            title="Send sign-in link"
            busy={busy}
            disabled={!email.includes('@')}
            onPress={() =>
              run(async () => {
                const r = await client.sendEmailLoginLink(email, `${EMAIL_LINK_URL}${reset ? '?reset=1' : ''}`);
                setDemoCode(r.demoCode ?? null);
                setSent(true);
              })
            }
          />
        </>
      ) : (
        <>
          <Text className="text-sm text-ink">If {maskEmail(email.trim().toLowerCase())} has an account, a link is on its way. Open it — the page shows a 6-digit code. Type it here.</Text>
          {demoCode ? <Text className="rounded-xl bg-[#fff4d6] px-3 py-2 text-sm text-ink">Demo: the link page would show the code {demoCode}</Text> : null}
          <Field label="Code from the link page" keyboardType="number-pad" maxLength={6} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, ''))} />
          <Button title="Continue" busy={busy} disabled={code.length !== 6} onPress={() => run(async () => onSignedIn(await client.redeemLoginCode(email, code)))} />
        </>
      )}
      <ErrorText>{err}</ErrorText>
      <Link title="Back" muted onPress={onBack} />
    </Card>
  );
}
