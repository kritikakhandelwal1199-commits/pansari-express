import * as React from 'react';
import { Linking, RefreshControl, ScrollView, View } from 'react-native';
import { Text, TextInput } from '@/components/text';
import { useFocusEffect } from 'expo-router';
import { khataAge, khataReminderText, khataTotals, whatsappLink } from '@pansari/shared';
import type { KhataAccountRow } from '@pansari/client';
import { Empty, fmtTime, Seg, Sheet, toPaise, useStore } from '@/components/role';
import { Badge, Button, Card, ErrorText, Field, rs } from '@/components/ui';
import { errMsg, useData, useResource } from '@/lib/data';
import { BRAND } from '@pansari/shared';

type Mode = { kind: 'new' } | { kind: 'pay'; a: KhataAccountRow } | { kind: 'book'; a: KhataAccountRow };
const KIND: Record<string, string> = { CREDIT_SALE: 'Bill on khata', PAYMENT: 'Payment received', OPENING: 'Opening dues' };

export default function Khata() {
  const { client } = useData();
  const { store } = useStore();
  const list = useResource(() => client.listKhata(), [client]);
  const [q, setQ] = React.useState('');
  const [show, setShow] = React.useState<'due' | 'all'>('due');
  const [mode, setMode] = React.useState<Mode | null>(null);
  const [form, setForm] = React.useState({ name: '', phone: '', limit: '', opening: '' });
  const [amount, setAmount] = React.useState('');
  const [method, setMethod] = React.useState<'CASH' | 'UPI'>('CASH');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState<string | null>(null);
  const entries = useResource(() => (mode && mode.kind !== 'new' ? client.listKhataEntries(mode.a.accountId) : Promise.resolve([])), [client, mode && mode.kind !== 'new' ? mode.a.accountId : '']);
  useFocusEffect(React.useCallback(() => list.reload(), [])); // eslint-disable-line react-hooks/exhaustive-deps

  const all = list.data ?? [];
  const totals = khataTotals(all);
  const needle = q.trim().toLowerCase();
  const rows = all
    .filter((a) => (show === 'due' ? a.balance > 0 : true))
    .filter((a) => !needle || a.name.toLowerCase().includes(needle) || (needle.replace(/\D/g, '').length >= 3 && a.phone.includes(needle.replace(/\D/g, ''))))
    .sort((a, b) => b.balance - a.balance);
  const shopName = store?.name ?? BRAND.name;

  async function create() {
    setBusy(true);
    setErr(null);
    try {
      const a = await client.saveKhataAccount({ name: form.name, phone: form.phone, creditLimit: toPaise(form.limit || '0') ?? 0, openingBalance: toPaise(form.opening || '0') ?? 0 });
      setMsg(`Khata opened for ${a.name}`);
      setMode(null);
      list.reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  async function receive() {
    if (mode?.kind !== 'pay') return;
    setBusy(true);
    setErr(null);
    try {
      const p = toPaise(amount) ?? 0;
      const r = await client.recordKhataPayment({ accountId: mode.a.accountId, amount: p, method });
      setMsg(`${rs(p)} received from ${mode.a.name} · ${r.balance ? `${rs(r.balance)} still due` : 'settled'}`);
      setMode(null);
      list.reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={list.loading} onRefresh={list.reload} />}>
      <Card className="gap-1 bg-kum">
        <Text className="text-sm font-semibold text-white/80">To collect</Text>
        <Text className="text-3xl font-extrabold text-white">{rs(totals.totalDue)}</Text>
        <Text className="text-sm text-white/80">{totals.withDue} of {totals.customers} khata customer{totals.customers === 1 ? '' : 's'} {totals.withDue === 1 ? 'owes' : 'owe'} money</Text>
      </Card>
      {msg ? <Text className="font-semibold text-leaf">{msg}</Text> : null}
      <View className="flex-row items-center gap-2">
        <TextInput value={q} onChangeText={setQ} placeholder="Search name or mobile" placeholderTextColor="#7a6352" className="h-11 flex-1 rounded-xl border border-line bg-surface px-3 text-ink" />
        <Button title="+ New" onPress={() => (setErr(null), setForm({ name: '', phone: '', limit: '', opening: '' }), setMode({ kind: 'new' }))} />
      </View>
      <Seg value={show} onChange={setShow} options={[{ value: 'due', label: 'Money due' }, { value: 'all', label: 'Everyone' }]} />
      {!list.loading && !rows.length ? <Empty title={all.length ? 'Nobody matches' : 'No khata yet'} sub={all.length ? undefined : 'Open a khata for a regular customer.'} /> : null}
      {list.error ? <ErrorText>{list.error}</ErrorText> : null}
      {rows.map((a) => {
        const age = khataAge(a, Date.now());
        return (
          <Card key={a.accountId} className="gap-2">
            <View className="flex-row items-start justify-between gap-2">
              <View className="flex-1">
                <Text className="text-[16px] font-bold text-ink">{a.name}</Text>
                <Text className="text-sm text-muted">{a.phone}</Text>
              </View>
              <View className="items-end">
                <Text className={`text-xl font-extrabold ${a.balance > 0 ? 'text-kum' : 'text-leaf'}`}>{a.balance > 0 ? rs(a.balance) : 'Settled'}</Text>
                <Text className="text-xs text-muted">{a.creditLimit ? `Limit ${rs(a.creditLimit)}` : 'No limit'}</Text>
              </View>
            </View>
            {age !== null ? <Badge label={`Last entry ${age === 0 ? 'today' : `${age} days ago`}`} tone={age > 30 ? 'bad' : age > 14 ? 'warn' : 'neutral'} /> : null}
            <View className="flex-row flex-wrap gap-2">
              <Button variant="leaf" className="flex-1" disabled={a.balance <= 0} title="Receive payment" onPress={() => (setErr(null), setAmount(String(a.balance / 100)), setMethod('CASH'), setMode({ kind: 'pay', a }))} />
              {a.balance > 0 ? <Button variant="outline" title="WhatsApp" onPress={() => void Linking.openURL(whatsappLink(a.phone, khataReminderText(a, shopName)))} /> : null}
              <Button variant="ghost" title="Entries" onPress={() => setMode({ kind: 'book', a })} />
            </View>
          </Card>
        );
      })}
      <Sheet open={!!mode} title={!mode ? '' : mode.kind === 'new' ? 'New khata' : mode.kind === 'pay' ? `Payment from ${mode.a.name}` : `Khata · ${mode.a.name}`} onClose={() => setMode(null)}>
        {mode?.kind === 'new' ? (
          <>
            <Field label="Customer name" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} maxLength={60} />
            <Field label="Mobile number" keyboardType="phone-pad" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} />
            <Field label="Credit limit ₹ (blank = no limit)" keyboardType="decimal-pad" value={form.limit} onChangeText={(v) => setForm({ ...form, limit: v })} />
            <Field label="Old dues ₹ (from the paper khata)" keyboardType="decimal-pad" value={form.opening} onChangeText={(v) => setForm({ ...form, opening: v })} />
            <ErrorText>{err}</ErrorText>
            <Button busy={busy} disabled={form.name.trim().length < 2 || form.phone.replace(/\D/g, '').length < 10} title="Open khata" onPress={create} />
          </>
        ) : null}
        {mode?.kind === 'pay' ? (
          <>
            <Text className="text-sm text-muted">{rs(mode.a.balance)} is due. Count the money first, then record it.</Text>
            <Field label="Amount received ₹" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} autoFocus />
            <Seg value={method} onChange={setMethod} options={[{ value: 'CASH', label: 'Cash' }, { value: 'UPI', label: 'UPI' }]} />
            <ErrorText>{err}</ErrorText>
            <Button variant="leaf" busy={busy} disabled={!(toPaise(amount) ?? 0)} title="Record payment" onPress={receive} />
          </>
        ) : null}
        {mode && mode.kind !== 'new'
          ? (entries.data ?? []).map((e) => (
              <View key={e.entryId} className="flex-row justify-between gap-2 border-b border-line py-1.5">
                <View className="flex-1">
                  <Text className="text-sm font-semibold text-ink">{KIND[e.kind] ?? e.kind}</Text>
                  <Text className="text-xs text-muted">{fmtTime(e.atMs)}{e.invoiceNo ? ` · ${e.invoiceNo}` : ''}{e.method ? ` · ${e.method === 'UPI' ? 'UPI' : 'Cash'}` : ''}</Text>
                </View>
                <View className="items-end">
                  <Text className={`text-sm font-bold ${e.amount < 0 ? 'text-leaf' : 'text-ink'}`}>{e.amount < 0 ? '−' : '+'}{rs(Math.abs(e.amount))}</Text>
                  <Text className="text-xs text-muted">due {rs(e.balanceAfter)}</Text>
                </View>
              </View>
            ))
          : null}
      </Sheet>
    </ScrollView>
  );
}
