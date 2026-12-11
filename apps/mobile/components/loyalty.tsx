/** Stage 3 on the phone: rewards (points + referral), repeat orders, "repeat this order". */
import * as React from 'react';
import { Pressable, Share, View } from 'react-native';
import { Text } from '@/components/text';
import { router } from 'expo-router';
import { BRAND, featureOn, REPEAT_EVERY_DAYS, repeatLabel, type RepeatEvery } from '@pansari/shared';
import type { OrderRow, RepeatOrderRow } from '@pansari/client';
import { fmtTime, Sheet } from '@/components/role';
import { Badge, Button, Card, ErrorText, Field, rs } from '@/components/ui';
import { errMsg, useData, useResource } from '@/lib/data';
import { useShop } from '@/lib/shop';

const hourText = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const HOURS = [6, 7, 8, 9, 10, 12, 15, 17, 18, 19, 20, 21];

function Chips<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View className="flex-row flex-wrap gap-1.5">
      {options.map((o) => (
        <Pressable key={String(o.value)} onPress={() => onChange(o.value)} className={`rounded-full px-3 py-1.5 ${o.value === value ? 'bg-kum' : 'border border-line bg-surface'}`}>
          <Text className={`text-[13px] font-semibold ${o.value === value ? 'text-white' : 'text-ink'}`}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function RewardsBox() {
  const { client } = useData();
  const shop = useShop();
  const r = useResource(() => (shop.isCustomer ? client.myRewards() : Promise.resolve(null)), [client, shop.isCustomer]);
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  if (!featureOn('loyalty') && !featureOn('referral')) return null;
  const s = r.data;
  if (!s) return null;
  const redeemable = Math.min(s.points, 5000);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      r.reload();
      shop.reloadProfile();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="gap-3">
      <Text className="text-[16px] font-bold text-ink">Rewards</Text>
      {featureOn('loyalty') ? (
        <View className="gap-2 rounded-xl bg-surface-2 p-3">
          <Text className="text-2xl font-extrabold text-ink">{s.points} points</Text>
          <Text className="text-[13px] text-muted">Worth {rs(s.points * s.pointValue)} · 1 point for every ₹100 on delivered orders</Text>
          <Button title={s.points < s.minRedeem ? `Redeem from ${s.minRedeem} points` : `Add ${rs(redeemable * s.pointValue)} to wallet`} disabled={s.points < s.minRedeem} busy={busy} onPress={() => run(() => client.redeemPoints(redeemable))} />
        </View>
      ) : null}
      {featureOn('referral') ? (
        <View className="gap-2 rounded-xl border border-line p-3">
          <Text className="text-[14px] text-ink">
            Invite friends: they get {rs(s.referralBonus)} and you get {rs(s.referralBonus)} after their first delivered order.{s.referralsDone ? ` ${s.referralsDone} joined so far.` : ''}
          </Text>
          <View className="flex-row items-center gap-2">
            <Text className="rounded-lg border border-dashed border-kum px-3 py-1.5 text-lg font-extrabold tracking-wider text-kum">{s.referralCode}</Text>
            <Button className="flex-1" variant="leaf" title="Share" onPress={() => void Share.share({ message: `Order from ${BRAND.name} with my code ${s.referralCode} — we both get ${rs(s.referralBonus)} in the wallet after your first order.` })} />
          </View>
          {s.referredByCode ? <Text className="text-[13px] text-muted">You joined with code {s.referredByCode}{s.referralPending ? ' — reward comes with your first delivered order.' : '.'}</Text> : null}
          {s.canApplyCode ? (
            <View className="gap-2">
              <Field label="Have a friend's code?" value={code} onChangeText={(t) => setCode(t.toUpperCase())} autoCapitalize="characters" maxLength={12} />
              <Button variant="outline" title="Apply code" disabled={code.length < 4} busy={busy} onPress={() => run(async () => { await client.applyReferral(code); setCode(''); })} />
            </View>
          ) : null}
        </View>
      ) : null}
      {err ? <ErrorText>{err}</ErrorText> : null}
      {s.history.slice(0, 4).map((h) => (
        <View key={h.id} className="flex-row justify-between gap-2 border-t border-line pt-2">
          <Text className="flex-1 text-[13px] text-ink">{h.note} · {fmtTime(h.atMs)}</Text>
          <Text className={`text-[13px] font-bold ${h.points < 0 ? 'text-danger' : 'text-leaf'}`}>{h.points ? `${h.points > 0 ? '+' : ''}${h.points} pts` : `+${rs(h.amount)}`}</Text>
        </View>
      ))}
    </Card>
  );
}

function RepeatForm({ initial, onSave, busy }: { initial: { every: RepeatEvery; hourIst: number; payment: 'COD' | 'WALLET' }; onSave: (v: { every: RepeatEvery; hourIst: number; payment: 'COD' | 'WALLET' }) => void; busy: boolean }) {
  const [every, setEvery] = React.useState<RepeatEvery>(initial.every);
  const [hour, setHour] = React.useState(initial.hourIst);
  const [payment, setPayment] = React.useState(initial.payment);
  return (
    <View className="gap-3">
      <Text className="font-semibold text-ink">How often</Text>
      <Chips value={every} onChange={setEvery} options={REPEAT_EVERY_DAYS.map((d) => ({ value: d, label: repeatLabel(d) }))} />
      <Text className="font-semibold text-ink">Place it at</Text>
      <Chips value={hour} onChange={setHour} options={HOURS.map((h) => ({ value: h, label: hourText(h) }))} />
      <Text className="font-semibold text-ink">Pay by</Text>
      <Chips value={payment} onChange={setPayment} options={[{ value: 'COD', label: 'Cash on delivery' }, { value: 'WALLET', label: BRAND.walletName }]} />
      <Button title="Save repeat order" busy={busy} onPress={() => onSave({ every, hourIst: hour, payment })} />
    </View>
  );
}

export function RepeatThisOrder({ order }: { order: OrderRow }) {
  const { client } = useData();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  if (!featureOn('subscriptions') || order.status === 'CANCELLED' || order.status === 'REJECTED' || !order.deliveryAddress?.id) return null;
  async function save(v: { every: RepeatEvery; hourIst: number; payment: 'COD' | 'WALLET' }) {
    setBusy(true);
    setErr(null);
    try {
      const r = await client.saveRepeatOrder({ addressId: order.deliveryAddress!.id, storeId: order.storeId, items: order.lines.map((l) => ({ productId: l.productId, qty: l.qty })), ...v });
      setDone(`${repeatLabel(r.every)} — next on ${fmtTime(r.nextRunMs)}`);
      setOpen(false);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {done ? <Text className="text-center text-[13px] font-semibold text-leaf">Repeat order saved · {done}</Text> : <Button variant="outline" title="Repeat this order" onPress={() => setOpen(true)} />}
      <Sheet open={open} title="Repeat this order" onClose={() => setOpen(false)}>
        <Text className="mb-3 text-[13px] text-muted">We place the same items for you automatically. Pause or change it any time from Account.</Text>
        <RepeatForm initial={{ every: 7, hourIst: 8, payment: 'COD' }} onSave={save} busy={busy} />
        {err ? <ErrorText>{err}</ErrorText> : null}
      </Sheet>
    </>
  );
}

export function RepeatOrdersBox() {
  const { client } = useData();
  const shop = useShop();
  const list = useResource(() => (shop.isCustomer && featureOn('subscriptions') ? client.listRepeatOrders() : Promise.resolve([] as RepeatOrderRow[])), [client, shop.isCustomer]);
  const [edit, setEdit] = React.useState<RepeatOrderRow | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  if (!featureOn('subscriptions')) return null;
  const rows = list.data ?? [];
  async function act(r: RepeatOrderRow, fn: () => Promise<unknown>) {
    setBusy(r.repeatId);
    setErr(null);
    try {
      await fn();
      list.reload();
      shop.reloadProfile();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <Card className="gap-2">
      <Text className="text-[16px] font-bold text-ink">Repeat orders</Text>
      {!rows.length ? <Text className="text-[13px] text-muted">Open any order and tap “Repeat this order” to get it every few days.</Text> : null}
      {err ? <ErrorText>{err}</ErrorText> : null}
      {rows.map((r) => (
        <View key={r.repeatId} className="gap-2 rounded-xl border border-line p-3">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 font-bold text-ink">{repeatLabel(r.every)} at {hourText(r.hourIst)}</Text>
            <Badge label={r.active ? `Next ${fmtTime(r.nextRunMs)}` : 'Paused'} tone={r.active ? 'good' : 'neutral'} />
          </View>
          <Text className="text-[13px] text-muted">{r.items.map((i) => `${i.name} × ${i.qty}`).join(', ')} · {r.payment === 'COD' ? 'Cash on delivery' : BRAND.walletName}</Text>
          {r.lastError ? <Text className="text-[13px] text-danger">Last time: {r.lastError}</Text> : null}
          {r.lastOrderId && !r.lastError ? (
            <Pressable onPress={() => router.push(`/order/${r.lastOrderId}`)}>
              <Text className="text-[13px] font-semibold text-kum">Last order #{r.lastOrderId.slice(-6).toUpperCase()} ›</Text>
            </Pressable>
          ) : null}
          <View className="flex-row gap-2">
            <Button className="flex-1" title="Order now" busy={busy === r.repeatId} onPress={() => act(r, () => client.runRepeatNow(r.repeatId))} />
            <Button className="flex-1" variant="outline" title={r.active ? 'Pause' : 'Resume'} onPress={() => act(r, () => client.setRepeatActive(r.repeatId, !r.active))} />
          </View>
          <View className="flex-row gap-2">
            <Button className="flex-1" variant="ghost" title="Change" onPress={() => setEdit(r)} />
            <Button className="flex-1" variant="danger" title="Remove" onPress={() => act(r, () => client.deleteRepeatOrder(r.repeatId))} />
          </View>
        </View>
      ))}
      <Sheet open={!!edit} title="Change repeat order" onClose={() => setEdit(null)}>
        {edit ? (
          <RepeatForm
            initial={{ every: edit.every, hourIst: edit.hourIst, payment: edit.payment }}
            busy={busy === edit.repeatId}
            onSave={(v) => act(edit, async () => {
              await client.saveRepeatOrder({ repeatId: edit.repeatId, addressId: edit.addressId, storeId: edit.storeId, items: edit.items.map((i) => ({ productId: i.productId, qty: i.qty })), ...v });
              setEdit(null);
            })}
          />
        ) : null}
      </Sheet>
    </Card>
  );
}
