'use client';
/** Back from Razorpay: wait for the payment to be confirmed and the order placed, then open it. */
import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { useShop } from '@/components/shop';
import { Button, Card } from '@/components/ui';
import { useData } from '@/lib/data/provider';
import type { PaymentSession } from '@/lib/data/types';
import { errMsg } from '@/lib/utils';

function PayInner() {
  const data = useData();
  const shop = useShop();
  const router = useRouter();
  const params = useSearchParams();
  const [s, setS] = React.useState<PaymentSession | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const sessionId = params.get('session') ?? (typeof window !== 'undefined' ? sessionStorage.getItem('px-pay-session') : null);
  React.useEffect(() => {
    if (!sessionId || !shop.user) return;
    let stop = false;
    let n = 0;
    const tick = async () => {
      try {
        const r = await data.paymentSession(sessionId);
        if (stop) return;
        setS(r);
        if (r.status === 'PLACED' && r.orderId) {
          shop.clearCart();
          shop.reloadProfile();
          sessionStorage.removeItem('px-pay-session');
          router.replace(`/shop/orders/view?id=${r.orderId}&new=1`);
          return;
        }
        if (['AWAITING', 'PLACING'].includes(r.status) && n++ < 90) setTimeout(tick, 2000);
      } catch (e) {
        setErr(errMsg(e));
      }
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [sessionId, shop.user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const waiting = !s || s.status === 'AWAITING' || s.status === 'PLACING';
  return (
    <main className="mx-auto grid max-w-md gap-4 px-4 pt-10">
      <Card className="grid justify-items-center gap-3 p-8 text-center">
        {err ? <XCircle className="size-10 text-danger" /> : waiting ? <Loader2 className="size-10 animate-spin text-kum" /> : s?.status === 'PLACED' ? <CheckCircle2 className="size-10 text-leaf" /> : <XCircle className="size-10 text-danger" />}
        <h1 className="text-xl font-extrabold">{err ? 'Could not check the payment' : waiting ? 'Confirming your payment…' : s?.status === 'PLACED' ? 'Order placed!' : 'Payment not completed'}</h1>
        <p className="text-muted">{err ?? (waiting ? 'This takes a few seconds. Please keep this page open.' : s?.error ?? '')}</p>
        {s?.status === 'AWAITING' ? (
          <Button variant="outline" asChild>
            <a href={s.url}>Open the payment page again</a>
          </Button>
        ) : null}
        {!waiting ? (
          <Button asChild>
            <Link href="/shop/cart">Back to cart</Link>
          </Button>
        ) : null}
      </Card>
    </main>
  );
}

export default function PayPage() {
  return (
    <React.Suspense fallback={null}>
      <PayInner />
    </React.Suspense>
  );
}
