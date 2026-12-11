/** Back from Razorpay: wait until the payment is confirmed and the order placed, then open it. */
import * as React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import type { PaymentSession } from '@pansari/client';
import { BRAND } from '@pansari/shared';
import { Text } from '@/components/text';
import { Button, Card, ErrorText } from '@/components/ui';
import { errMsg, useData } from '@/lib/data';
import { useShop } from '@/lib/shop';

export default function PayStatus() {
  const { session } = useLocalSearchParams<{ session: string }>();
  const { client } = useData();
  const shop = useShop();
  const [s, setS] = React.useState<PaymentSession | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  React.useEffect(() => {
    let stop = false;
    let n = 0;
    const tick = async () => {
      try {
        const r = await client.paymentSession(String(session));
        if (stop) return;
        setS(r);
        if (r.status === 'PLACED' && r.orderId) {
          shop.clearCart();
          shop.reloadProfile();
          router.replace({ pathname: '/order/[id]', params: { id: r.orderId, new: '1' } });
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
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = !s || s.status === 'AWAITING' || s.status === 'PLACING';
  return (
    <View className="flex-1 justify-center bg-bg p-5">
      <Card className="items-center gap-3 p-6">
        {waiting && !err ? <ActivityIndicator color={BRAND.colors.primary} /> : null}
        <Text className="text-center text-xl font-extrabold text-ink">{err ? 'Could not check the payment' : waiting ? 'Confirming your payment…' : s?.status === 'PLACED' ? 'Order placed!' : 'Payment not completed'}</Text>
        {err ? <ErrorText>{err}</ErrorText> : <Text className="text-center text-muted">{waiting ? 'This takes a few seconds.' : s?.error ?? ''}</Text>}
        {s?.status === 'AWAITING' ? <Button variant="outline" title="Open the payment page again" onPress={() => void WebBrowser.openBrowserAsync(s.url)} /> : null}
        {!waiting ? <Button title="Back to cart" onPress={() => router.replace('/cart')} /> : null}
      </Card>
    </View>
  );
}
