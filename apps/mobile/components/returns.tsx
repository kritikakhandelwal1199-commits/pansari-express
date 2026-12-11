/**
 * Returns on the phone: the customer reports a problem on a delivered order (ReturnBox);
 * the owner / staff approve or reject (ReturnsList, used by the owner Returns screen).
 */
import * as React from 'react';
import { Pressable, Switch, View } from 'react-native';
import { Text } from '@/components/text';
import { BRAND, RETURN_REASON_LABEL, RETURN_REASONS, RETURN_WINDOW_MS, type ReturnReason } from '@pansari/shared';
import type { OrderRow, ReturnRow } from '@pansari/client';
import { Empty, fmtTime, Seg, Sheet } from '@/components/role';
import { Badge, Button, Card, ErrorText, Field, rs } from '@/components/ui';
import { errMsg, useData, useResource } from '@/lib/data';

const STATUS: Record<ReturnRow['status'], { label: string; tone: 'warn' | 'good' | 'bad' }> = {
  REQUESTED: { label: 'Waiting for the store', tone: 'warn' },
  APPROVED: { label: 'Refunded', tone: 'good' },
  REJECTED: { label: 'Not accepted', tone: 'bad' },
};

function Stepper({ value, max, onChange }: { value: number; max: number; onChange: (n: number) => void }) {
  return (
    <View className="flex-row items-center rounded-xl border border-line">
      <Pressable accessibilityLabel="Less" className="h-10 w-10 items-center justify-center" onPress={() => onChange(Math.max(0, value - 1))}>
        <Text className="text-xl font-bold text-kum">−</Text>
      </Pressable>
      <Text className="w-6 text-center font-bold text-ink">{value}</Text>
      <Pressable accessibilityLabel="More" className="h-10 w-10 items-center justify-center" onPress={() => onChange(Math.min(max, value + 1))}>
        <Text className="text-xl font-bold text-kum">+</Text>
      </Pressable>
    </View>
  );
}

export function ReturnBox({ order, onDone }: { order: OrderRow; onDone: () => void }) {
  const { client } = useData();
  const list = useResource(() => (order.status === 'DELIVERED' ? client.listReturns({ orderId: order.orderId }) : Promise.resolve([] as ReturnRow[])), [client, order.orderId, order.status]);
  const [open, setOpen] = React.useState(false);
  const [picks, setPicks] = React.useState<Record<string, { qty: number; reason: ReturnReason }>>({});
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  if (order.status !== 'DELIVERED') return null;
  const returns = list.data ?? [];
  const done: Record<string, number> = {};
  for (const r of returns) if (r.status !== 'REJECTED') for (const i of r.items) done[i.productId] = (done[i.productId] ?? 0) + i.qty;
  const inWindow = order.deliveredMs != null && Date.now() - order.deliveredMs <= RETURN_WINDOW_MS;
  const waiting = returns.some((r) => r.status === 'REQUESTED');
  const lines = order.lines.map((l) => ({ ...l, left: Math.max(0, l.qty - (done[l.productId] ?? 0)) })).filter((l) => l.left > 0);
  const chosen = Object.entries(picks).filter(([, p]) => p.qty > 0);
  if (!returns.length && (!inWindow || !lines.length)) return null;

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      await client.requestReturn({ orderId: order.orderId, items: chosen.map(([productId, p]) => ({ productId, qty: p.qty, reason: p.reason })), note });
      setOpen(false);
      setPicks({});
      setNote('');
      list.reload();
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="gap-2">
      <Text className="text-[16px] font-bold text-ink">Problem with an item?</Text>
      {returns.map((r) => (
        <View key={r.returnId} className="gap-1 rounded-xl border border-line p-3">
          <View className="flex-row items-center justify-between">
            <Badge label={STATUS[r.status].label} tone={STATUS[r.status].tone} />
            <Text className="font-bold text-ink">{rs(r.refund)}</Text>
          </View>
          <Text className="text-[13px] text-muted">{r.items.map((i) => `${i.name} × ${i.qty}`).join(', ')}</Text>
          {r.status === 'REJECTED' && r.decisionNote ? <Text className="text-[13px] text-ink">Store: {r.decisionNote}</Text> : null}
        </View>
      ))}
      {!returns.length ? <Text className="text-[13px] text-muted">Damaged, missing or wrong items can be reported for 48 hours after delivery. Refunds go to your {BRAND.walletName}.</Text> : null}
      {inWindow && !waiting && lines.length ? <Button variant="outline" title="Report a problem" onPress={() => setOpen(true)} /> : null}
      <Sheet open={open} title="Report a problem" onClose={() => setOpen(false)}>
        <View className="gap-3">
          {lines.map((l) => {
            const p = picks[l.productId] ?? { qty: 0, reason: 'DAMAGED' as ReturnReason };
            return (
              <View key={l.productId} className={`gap-2 rounded-xl border p-3 ${p.qty ? 'border-kum' : 'border-line'}`}>
                <View className="flex-row items-center justify-between gap-2">
                  <Text className="flex-1 font-semibold text-ink">{l.name}</Text>
                  <Stepper value={p.qty} max={l.left} onChange={(qty) => setPicks({ ...picks, [l.productId]: { ...p, qty } })} />
                </View>
                {p.qty ? (
                  <View className="flex-row flex-wrap gap-1.5">
                    {RETURN_REASONS.map((r) => (
                      <Pressable key={r} onPress={() => setPicks({ ...picks, [l.productId]: { ...p, reason: r } })} className={`rounded-full px-3 py-1.5 ${p.reason === r ? 'bg-kum' : 'border border-line bg-surface'}`}>
                        <Text className={`text-[12px] font-semibold ${p.reason === r ? 'text-white' : 'text-ink'}`}>{RETURN_REASON_LABEL[r]}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
          <Field label="Anything else (optional)" value={note} onChangeText={setNote} maxLength={300} />
          {err ? <ErrorText>{err}</ErrorText> : null}
          <Button title="Send to the store" busy={busy} disabled={!chosen.length} onPress={submit} />
        </View>
      </Sheet>
    </Card>
  );
}

export function ReturnsList({ storeId }: { storeId: string }) {
  const { client } = useData();
  const [tab, setTab] = React.useState<'REQUESTED' | 'ALL'>('REQUESTED');
  const list = useResource(() => (storeId ? client.listReturns({ storeId, status: tab }) : Promise.resolve([] as ReturnRow[])), [client, storeId, tab]);
  const [restock, setRestock] = React.useState<Record<string, string[]>>({});
  const [reject, setReject] = React.useState<ReturnRow | null>(null);
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const sel = (r: ReturnRow) => restock[r.returnId] ?? r.items.filter((i) => i.reason === 'WRONG_ITEM').map((i) => i.productId);

  async function decide(r: ReturnRow, decision: 'APPROVED' | 'REJECTED', why?: string) {
    setBusy(r.returnId);
    setErr(null);
    try {
      await client.decideReturn(r.returnId, { decision, restock: sel(r), note: why ?? null });
      setReject(null);
      setNote('');
      list.reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <View className="gap-3">
      <Seg value={tab} onChange={setTab} options={[{ value: 'REQUESTED', label: 'Waiting' }, { value: 'ALL', label: 'All' }]} />
      {err ? <ErrorText>{err}</ErrorText> : null}
      {list.data && !list.data.length ? <Empty title={tab === 'REQUESTED' ? 'No return requests waiting' : 'No returns yet'} sub="Customers can report items for 48 hours after delivery." /> : null}
      {(list.data ?? []).map((r) => (
        <Card key={r.returnId} className="gap-2">
          <View className="flex-row items-center justify-between">
            <Text className="font-bold text-ink">#{r.orderId.slice(-6).toUpperCase()} · {r.customerName ?? 'Customer'}</Text>
            <Text className="text-[16px] font-extrabold text-ink">{rs(r.refund)}</Text>
          </View>
          <Text className="text-[12px] text-muted">Reported {fmtTime(r.requestedMs)}</Text>
          {r.items.map((i) => (
            <View key={i.productId} className="gap-1 rounded-xl bg-surface-2 p-2.5">
              <Text className="text-[14px] text-ink">
                <Text className="font-bold">{i.name}</Text> × {i.qty} · {RETURN_REASON_LABEL[i.reason]}
              </Text>
              {r.status === 'REQUESTED' && i.reason !== 'MISSING' ? (
                <View className="flex-row items-center justify-between">
                  <Text className="text-[13px] text-muted">Fit to sell — back on shelf</Text>
                  <Switch
                    value={sel(r).includes(i.productId)}
                    onValueChange={(v) => setRestock({ ...restock, [r.returnId]: v ? [...sel(r), i.productId] : sel(r).filter((x) => x !== i.productId) })}
                  />
                </View>
              ) : null}
            </View>
          ))}
          {r.note ? <Text className="text-[13px] text-ink">Customer: “{r.note}”</Text> : null}
          {r.status === 'APPROVED' ? <Text className="text-[13px] text-leaf">Refunded · credit note {r.creditNoteNo}</Text> : null}
          {r.status === 'REJECTED' ? <Text className="text-[13px] text-danger">Rejected: {r.decisionNote}</Text> : null}
          {r.status === 'REQUESTED' ? (
            <View className="flex-row gap-2">
              <Button className="flex-1" title={`Approve ${rs(r.refund)}`} busy={busy === r.returnId} onPress={() => decide(r, 'APPROVED')} />
              <Button className="flex-1" variant="outline" title="Reject" onPress={() => setReject(r)} />
            </View>
          ) : null}
        </Card>
      ))}
      <Sheet open={!!reject} title="Reject this return?" onClose={() => setReject(null)}>
        <View className="gap-3">
          <Field label="Reason (the customer sees this)" value={note} onChangeText={setNote} maxLength={200} />
          <Button variant="danger" title="Reject return" disabled={note.trim().length < 3} busy={!!busy} onPress={() => reject && decide(reject, 'REJECTED', note)} />
        </View>
      </Sheet>
    </View>
  );
}
