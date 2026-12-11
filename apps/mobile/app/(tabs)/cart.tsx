import * as React from 'react';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, ScrollView, View } from 'react-native';
import { Text, TextInput } from '@/components/text';
import { router, useLocalSearchParams } from 'expo-router';
import { COD_LIMIT, couponTerms, DEFAULT_STORE_HOURS, deliverySlots, MIN_ORDER_VALUE, normaliseCouponCode, storeOpenAt, TIP_OPTIONS, type OnlinePaymentMethod } from '@pansari/shared';
import type { CartQuote } from '@pansari/client';
import { Picker } from '@/components/role';
import { PriceText, unitPrice } from '@/lib/engage';
import { QtyButton } from '@/components/QtyButton';
import { Button, Card, ErrorText, rs } from '@/components/ui';
import { errMsg, useData } from '@/lib/data';
import { useShop } from '@/lib/shop';
import { BRAND } from '@pansari/shared';

const METHODS: { id: OnlinePaymentMethod; label: string; sub: string }[] = [
  { id: 'UPI_INTENT', label: 'UPI', sub: 'GPay, PhonePe, Paytm, BHIM' },
  { id: 'CARD', label: 'Card', sub: 'Debit or credit card' },
  { id: 'WALLET', label: BRAND.walletName, sub: '' },
  { id: 'COD', label: 'Cash on delivery', sub: `Up to ${rs(COD_LIMIT)}` },
];

export default function Cart() {
  const shop = useShop();
  const { client } = useData();
  const methods = client.onlinePayments ? METHODS : METHODS.filter((m) => m.id === 'COD' || m.id === 'WALLET');
  const [method, setMethod] = React.useState<OnlinePaymentMethod>(client.onlinePayments ? 'UPI_INTENT' : 'COD');
  const [fail, setFail] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const wallet = shop.profile?.walletBalance ?? 0;
  const params = useLocalSearchParams<{ code?: string }>();
  const [codeInput, setCodeInput] = React.useState('');
  const [code, setCode] = React.useState<string | null>(null);
  const [tip, setTip] = React.useState(0);
  const [when, setWhen] = React.useState<'now' | 'slot'>('now');
  const [slotKey, setSlotKey] = React.useState('');
  const [quote, setQuote] = React.useState<CartQuote | null>(null);
  React.useEffect(() => {
    if (params.code) {
      const c = normaliseCouponCode(String(params.code));
      setCode(c);
      setCodeInput(c);
    }
  }, [params.code]);
  const hours = shop.promos?.hours ?? null;
  const closed = !!hours && !storeOpenAt(hours, Date.now());
  const slots = React.useMemo(() => deliverySlots(hours ?? DEFAULT_STORE_HOURS, Date.now()), [hours]);
  React.useEffect(() => {
    if (closed) setWhen('slot');
  }, [closed]);
  const slot = when === 'slot' ? slots.find((x) => String(x.startMs) === slotKey) ?? slots[0] ?? null : null;
  const items = shop.lines.map((l) => ({ productId: l.row.productId, qty: l.qty }));
  const itemsKey = JSON.stringify(items);
  const canQuote = shop.isCustomer && !!shop.address && !!shop.check?.serviceable && items.length > 0;
  React.useEffect(() => {
    if (!canQuote) return setQuote(null);
    let alive = true;
    const t = setTimeout(() => {
      client
        .quoteOrder({ addressId: shop.address!.id, storeId: shop.storeId!, items, paymentMethod: method, couponCode: code, tip })
        .then((q) => alive && setQuote(q))
        .catch(() => alive && setQuote(null));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [canQuote, itemsKey, code, tip, method, shop.address?.id, shop.storeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const payable = quote?.payable ?? shop.total + tip;
  const blocked = (m: OnlinePaymentMethod) => (m === 'COD' && payable > COD_LIMIT ? `Above ${rs(COD_LIMIT)}` : m === 'WALLET' && wallet < payable ? `Balance ${rs(wallet)}` : null);

  if (!shop.lines.length)
    return (
      <View className="flex-1 items-center justify-center gap-3 p-6">
        <Text className="text-lg font-bold text-ink">Your cart is empty</Text>
        <Button title="Start shopping" onPress={() => router.push('/')} />
      </View>
    );

  async function place() {
    if (!shop.address || !shop.storeId) return;
    setBusy(true);
    setErr(null);
    try {
      if (client.onlineCheckout === 'link' && (method === 'UPI_INTENT' || method === 'CARD')) {
        // Live payments: Razorpay page in the in-app browser; the order is placed when the payment arrives.
        const p = await client.startOnlinePayment({ addressId: shop.address.id, storeId: shop.storeId, items, paymentMethod: method, couponCode: quote?.couponCode ?? null, tip, slot: slot ? { startMs: slot.startMs, endMs: slot.endMs } : null, payable });
        await WebBrowser.openBrowserAsync(p.url);
        router.push({ pathname: '/pay/[session]', params: { session: p.sessionId } });
        return;
      }
      const r = await client.placeOrder({ addressId: shop.address.id, storeId: shop.storeId, items, paymentMethod: method, simulateOutcome: method === 'UPI_INTENT' || method === 'CARD' ? (fail ? 'fail' : 'success') : undefined, couponCode: quote?.couponCode ?? null, tip, slot: slot ? { startMs: slot.startMs, endMs: slot.endMs } : null });
      shop.clearCart();
      shop.reloadCatalog();
      shop.reloadProfile();
      router.push({ pathname: '/order/[id]', params: { id: r.orderId, new: '1' } });
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  const canPlace = shop.isCustomer && !!shop.address && !!shop.check?.serviceable && shop.itemsTotal >= MIN_ORDER_VALUE && !blocked(method) && (when === 'now' || !!slot);

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
      <Card className="gap-3">
        {shop.lines.map(({ row, qty }) => (
          <View key={row.productId} className="flex-row items-center gap-3">
            <View className="flex-1">
              <Text className="font-bold text-ink">{row.product.name}</Text>
              <PriceText r={row} />
            </View>
            <QtyButton row={row} />
            <Text className="w-20 text-right font-bold text-ink">{rs(unitPrice(row) * qty)}</Text>
          </View>
        ))}
      </Card>

      <Card className="gap-2">
        <Text className="text-[16px] font-bold text-ink">Delivery address</Text>
        {!shop.isCustomer ? (
          <Button title="Sign in to continue" onPress={() => router.push('/login')} />
        ) : shop.address ? (
          <Pressable onPress={() => router.push('/address')}>
            <Text className="font-bold text-ink">{shop.address.label}</Text>
            <Text className="text-sm text-muted">
              {shop.address.line1}, {shop.address.city} {shop.address.pincode}
            </Text>
            <Text className="mt-1 font-bold text-kum">Change</Text>
          </Pressable>
        ) : (
          <Button variant="outline" title="Add delivery address" onPress={() => router.push('/address')} />
        )}
        {shop.check && !shop.check.serviceable ? <Text className="font-semibold text-danger">We don&apos;t deliver here yet.</Text> : null}
      </Card>

      <Card className="gap-2">
        <Text className="text-[16px] font-bold text-ink">Delivery time</Text>
        {closed ? <Text className="text-[13px] font-semibold text-warn">The store is closed now — pick a slot.</Text> : null}
        <View className="flex-row gap-2">
          {(['now', 'slot'] as const).map((w) => (
            <Pressable key={w} disabled={w === 'now' && closed} onPress={() => setWhen(w)} className={`flex-1 rounded-2xl border p-3 ${when === w ? 'border-kum bg-[#fdf2f4]' : 'border-line'} ${w === 'now' && closed ? 'opacity-40' : ''}`}>
              <Text className="font-bold text-ink">{w === 'now' ? 'Now' : 'Schedule'}</Text>
              <Text className="text-xs text-muted">{w === 'now' ? `About ${shop.check?.etaMinutes ?? 10} min` : 'Pick a 1-hour slot'}</Text>
            </Pressable>
          ))}
        </View>
        {when === 'slot' ? <Picker label="Slot" value={slot ? String(slot.startMs) : ''} options={slots.map((x) => ({ value: String(x.startMs), label: x.label }))} onChange={setSlotKey} /> : null}
      </Card>

      <Card className="gap-2">
        <Text className="text-[16px] font-bold text-ink">Offers and coupons</Text>
        {quote?.couponCode ? (
          <View className="flex-row items-center justify-between rounded-xl border border-leaf bg-[#e3f1df] p-3">
            <Text className="font-bold text-leaf">{quote.couponCode} applied · {quote.freeDelivery ? 'free delivery' : `save ${rs(quote.couponDiscount)}`}</Text>
            <Pressable onPress={() => (setCode(null), setCodeInput(''))}><Text className="font-bold text-danger">Remove</Text></Pressable>
          </View>
        ) : (
          <View className="flex-row gap-2">
            <TextInput value={codeInput} onChangeText={(t) => setCodeInput(t.toUpperCase())} autoCapitalize="characters" placeholder="Enter code" placeholderTextColor="#b3a090" accessibilityLabel="Coupon code" className="h-12 flex-1 rounded-xl border border-line bg-surface px-3 text-base text-ink" />
            <Button variant="outline" title="Apply" disabled={!codeInput.trim() || !shop.isCustomer} onPress={() => setCode(normaliseCouponCode(codeInput) || null)} />
          </View>
        )}
        {quote?.couponError && code ? <Text className="text-[13px] font-semibold text-danger">{quote.couponError}</Text> : null}
        {(shop.promos?.coupons ?? []).filter((c) => c.code !== quote?.couponCode).map((c) => (
          <Pressable key={c.code} disabled={!shop.isCustomer} onPress={() => (setCode(c.code), setCodeInput(c.code))} className="flex-row items-center justify-between rounded-xl border border-dashed border-line p-3">
            <View className="flex-1">
              <Text className="font-bold text-ink">{c.title}</Text>
              <Text className="text-xs text-muted">{c.code} · {couponTerms(c)}</Text>
            </View>
            <Text className="font-bold text-kum">Apply</Text>
          </Pressable>
        ))}
      </Card>

      <Card className="gap-2">
        <Text className="text-[16px] font-bold text-ink">Tip your delivery partner</Text>
        <Text className="text-xs text-muted">The whole tip goes to the rider.</Text>
        <View className="flex-row flex-wrap gap-2">
          {[0, ...TIP_OPTIONS].map((t) => (
            <Pressable key={t} onPress={() => setTip(t)} className={`h-10 justify-center rounded-full border px-4 ${tip === t ? 'border-kum bg-kum' : 'border-line'}`}>
              <Text className={`font-bold ${tip === t ? 'text-white' : 'text-ink'}`}>{t ? rs(t) : 'No tip'}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <Card className="gap-1.5">
        <Text className="mb-1 text-[16px] font-bold text-ink">Bill details</Text>
        {quote ? (
          <>
            <Row l="Items total" r={rs(quote.itemsTotal)} />
            {quote.saleSavings ? <Row l="Festival sale savings" r={`−${rs(quote.saleSavings)}`} /> : null}
            {quote.couponDiscount ? <Row l={`Coupon ${quote.couponCode}`} r={`−${rs(quote.couponDiscount)}`} /> : null}
            <Row l="Delivery charge" r={quote.deliveryFee ? rs(quote.deliveryFee) : 'FREE'} />
            {quote.tip ? <Row l="Rider tip" r={rs(quote.tip)} /> : null}
            {quote.roundOff ? <Row l="Round off" r={`${quote.roundOff > 0 ? '+' : '−'}${rs(Math.abs(quote.roundOff))}`} /> : null}
            <View className="mt-1 border-t border-line pt-2">
              <Row l="To pay" r={rs(quote.payable)} bold />
            </View>
            {quote.saleSavings + quote.couponDiscount > 0 ? <Text className="font-bold text-leaf">You save {rs(quote.saleSavings + quote.couponDiscount + (quote.freeDelivery ? quote.deliveryFeeBefore : 0))}</Text> : null}
          </>
        ) : (
          <>
            <Row l="Items total" r={rs(shop.itemsTotal)} />
            <Row l="Delivery charge" r={shop.fee ? rs(shop.fee) : 'FREE'} />
            {tip ? <Row l="Rider tip" r={rs(tip)} /> : null}
            {shop.roundOff ? <Row l="Round off" r={`${shop.roundOff > 0 ? '+' : '−'}${rs(Math.abs(shop.roundOff))}`} /> : null}
            <View className="mt-1 border-t border-line pt-2">
              <Row l="To pay" r={rs(shop.total + tip)} bold />
            </View>
          </>
        )}
        <Text className="text-xs text-muted">Prices include GST. The GST invoice is issued when the order leaves the store.</Text>
        {shop.minOrderShort ? <Text className="rounded-lg bg-[#fff1cc] px-2 py-1.5 text-[13px] font-semibold text-warn">Add {rs(shop.minOrderShort)} more — minimum order is {rs(MIN_ORDER_VALUE)}.</Text> : null}
      </Card>

      <Card className="gap-2">
        <Text className="mb-1 text-[16px] font-bold text-ink">Pay with</Text>
        {methods.map((m) => {
          const why = blocked(m.id);
          return (
            <Pressable key={m.id} disabled={!!why} onPress={() => setMethod(m.id)} className={`flex-row items-center rounded-2xl border p-3 ${method === m.id ? 'border-kum bg-[#fdf2f4]' : 'border-line'} ${why ? 'opacity-50' : ''}`}>
              <View className="flex-1">
                <Text className="font-bold text-ink">{m.label}</Text>
                <Text className="text-xs text-muted">{why ?? (m.id === 'WALLET' ? `Balance ${rs(wallet)}` : m.sub)}</Text>
              </View>
              <View className={`h-4 w-4 rounded-full border-2 ${method === m.id ? 'border-kum bg-kum' : 'border-line'}`} />
            </Pressable>
          );
        })}
        {(method === 'UPI_INTENT' || method === 'CARD') && client.onlineCheckout === 'mock' ? (
          <Pressable onPress={() => setFail((v) => !v)} className="rounded-xl border border-dashed border-line p-3">
            <Text className="text-[13px] text-ink">Test mode — no money moves. Outcome: <Text className="font-bold">{fail ? 'payment fails' : 'payment succeeds'}</Text> (tap to switch)</Text>
          </Pressable>
        ) : null}
        <ErrorText>{err}</ErrorText>
        <Button variant="leaf" busy={busy} disabled={!canPlace} title={method === 'COD' ? (slot ? `Place order · ${slot.label}` : 'Place order') : `Pay ${rs(payable)}`} onPress={place} />
      </Card>
    </ScrollView>
  );
}

function Row({ l, r, bold }: { l: string; r: string; bold?: boolean }) {
  return (
    <View className="flex-row justify-between">
      <Text className={`${bold ? 'text-lg font-extrabold' : 'text-[15px]'} text-ink`}>{l}</Text>
      <Text className={`${bold ? 'text-lg font-extrabold' : 'text-[15px]'} text-ink`}>{r}</Text>
    </View>
  );
}
