'use client';
/**
 * The page an email sign-in link opens (forgot PIN / new device — free, no SMS).
 *  - Same browser that asked for the link: signs in and goes on to set the PIN.
 *  - Another browser or phone: signs in here and shows a 6-digit code to type into the app.
 */
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, MailCheck } from 'lucide-react';
import { Brand, ErrorNote } from '@/components/common';
import { Button, Card, Field, Input } from '@/components/ui';
import { useData } from '@/lib/data/provider';
import { errMsg } from '@/lib/utils';
import { authErrorText } from '@pansari/shared';

export default function EmailLinkPage() {
  const data = useData();
  const router = useRouter();
  const [state, setState] = React.useState<'checking' | 'ask' | 'busy' | 'code' | 'bad' | 'done'>('checking');
  const [email, setEmail] = React.useState('');
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const reset = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('reset') === '1';

  const complete = React.useCallback(
    async (mail: string, sameBrowser: boolean) => {
      setState('busy');
      setError(null);
      try {
        await data.completeEmailLogin(window.location.href, mail);
        if (sameBrowser) {
          router.replace(`/login?setup=1${reset ? '&reset=1' : ''}`);
          return;
        }
        setCode((await data.createLoginCode()).code);
        setState('code');
      } catch (e) {
        setError(authErrorText((e as { code?: string })?.code, errMsg(e)));
        setState(sameBrowser ? 'bad' : 'ask');
      }
    },
    [data, router, reset],
  );

  React.useEffect(() => {
    void (async () => {
      if (!data.isEmailLoginLink(window.location.href)) return setState('bad');
      const mail = await data.pendingEmailLogin();
      if (mail) void complete(mail, true);
      else setState('ask');
    })();
  }, [data, complete]);

  return (
    <main className="mx-auto grid min-h-[calc(100dvh-28px)] max-w-md content-center gap-6 px-4 py-10">
      <Brand sub="Email sign-in" />
      <Card className="grid gap-4">
        {state === 'checking' || state === 'busy' ? (
          <p className="flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" /> Checking the link…
          </p>
        ) : state === 'done' ? (
          <p className="text-sm">Signed out in this browser. Go back to the app and type the code.</p>
        ) : state === 'bad' ? (
          <p className="text-sm">This link is not valid any more. Ask for a new one from the sign-in screen.</p>
        ) : state === 'ask' ? (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void complete(email, false);
            }}
          >
            <Field label="Confirm your email" hint="The same email the link was sent to.">
              <Input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
            </Field>
            <Button type="submit" size="lg" disabled={!email.includes('@')}>
              <MailCheck className="size-5" /> Continue
            </Button>
          </form>
        ) : (
          <div className="grid gap-3">
            <p className="text-sm">You are verified. Type this code in the app or on the sign-in screen where you asked for the link:</p>
            <p className="num text-center text-4xl font-extrabold tracking-[0.3em]">{code}</p>
            <p className="text-[13px] text-muted">Works once, for 10 minutes. Do not share it with anyone.</p>
            <Button variant="outline" onClick={() => router.replace(`/login?setup=1${reset ? '&reset=1' : ''}`)}>
              Continue in this browser instead
            </Button>
            <Button
              variant="ghost"
              onClick={async () => {
                await data.signOut();
                setState('done');
              }}
            >
              Done — sign out here
            </Button>
          </div>
        )}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </Card>
    </main>
  );
}
