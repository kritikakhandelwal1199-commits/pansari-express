'use client';
/**
 * Stage 3 on the web shop: points + referral card, repeat orders (list and "repeat this order").
 */
import * as React from 'react';
import Link from 'next/link';
import { Gift, Pause, Play, Repeat, Share2, Trash2 } from 'lucide-react';
import { BRAND, featureOn, REPEAT_EVERY_DAYS, repeatLabel, type RepeatEvery } from '@pansari/shared';
import { ErrorNote, useToast } from '@/components/common';
import { useShop } from '@/components/shop';
import { Badge, Button, Card, CardTitle, Dialog, DialogContent, Field, Input, Select } from '@/components/ui';
import { useData, useResource } from '@/lib/data/provider';
import type { OrderRow, RepeatOrderRow } from '@/lib/data/types';
import { errMsg, fmtTime, rs } from '@/lib/utils';

const hourText = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const HOURS = Array.from({ length: 16 }, (_, i) => i + 6);

export function RewardsCard() {
  const shop = useShop();
  const data = useData();
  const toast = useToast();
  const r = useResource(() => (shop.isCustomer ? data.myRewards() : Promise.resolve(null)), [data, shop.user?.uid, shop.isCustomer]);
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [showAll, setShowAll] = React.useState(false);
  if (!featureOn('loyalty') && !featureOn('referral')) return null;
  const s = r.data;
  if (!s) return null;
  const redeemable = Math.min(s.points, 5000);

  async function redeem() {
    setBusy(true);
    setErr(null);
    try {
      const out = await data.redeemPoints(redeemable);
      toast({ tone: 'good', text: `${rs(redeemable * s!.pointValue)} added to your ${BRAND.walletName}` });
      r.reload();
      shop.reloadProfile();
      void out;
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    setBusy(true);
    setErr(null);
    try {
      await data.applyReferral(code);
      toast({ tone: 'good', text: 'Code added. Your reward comes with your first delivered order.' });
      setCode('');
      r.reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  const shareText = `Order from ${BRAND.name} with my code ${s.referralCode} — we both get ${rs(s.referralBonus)} in the wallet after your first order.`;

  return (
    <Card className="grid gap-3">
      <CardTitle className="flex items-center gap-2">
        <Gift className="size-5 text-kum" /> Rewards
      </CardTitle>
      {featureOn('loyalty') ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-haldi/15 p-3">
          <div>
            <div className="num text-2xl font-extrabold">{s.points} points</div>
            <div className="text-[13px] text-muted">
              Worth {rs(s.points * s.pointValue)} · 1 point for every ₹100 on delivered orders
            </div>
          </div>
          <Button variant="haldi" disabled={s.points < s.minRedeem || busy} onClick={redeem}>
            {s.points < s.minRedeem ? `Redeem from ${s.minRedeem} points` : `Add ${rs(redeemable * s.pointValue)} to wallet`}
          </Button>
        </div>
      ) : null}
      {featureOn('referral') ? (
        <div className="grid gap-2 rounded-xl border border-line p-3">
          <div className="text-[14px]">
            Invite friends: they get {rs(s.referralBonus)} and you get {rs(s.referralBonus)} after their first delivered order.
            {s.referralsDone ? <span className="text-muted"> · {s.referralsDone} friend{s.referralsDone === 1 ? '' : 's'} joined</span> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="num rounded-lg border border-dashed border-kum px-3 py-1.5 text-lg font-extrabold tracking-wider text-kum">{s.referralCode}</span>
            <Button size="sm" variant="outline" onClick={() => navigator.clipboard?.writeText(s.referralCode).then(() => toast({ tone: 'good', text: 'Code copied' }))}>
              Copy
            </Button>
            <Button size="sm" variant="leaf" asChild>
              <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer">
                <Share2 className="size-4" /> Share on WhatsApp
              </a>
            </Button>
          </div>
          {s.referredByCode ? <p className="text-[13px] text-muted">You joined with code {s.referredByCode}{s.referralPending ? ' — your reward comes with your first delivered order.' : '.'}</p> : null}
          {s.canApplyCode ? (
            <div className="flex items-end gap-2">
              <Field label="Have a friend's code?" className="flex-1">
                <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={12} placeholder="e.g. PANK7Q2M" />
              </Field>
              <Button disabled={code.length < 4 || busy} onClick={apply}>
                Apply
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {err ? <ErrorNote>{err}</ErrorNote> : null}
      {s.history.length ? (
        <ul className="grid gap-1 text-[13px]">
          {(showAll ? s.history : s.history.slice(0, 4)).map((h) => (
            <li key={h.id} className="flex justify-between gap-2 border-b border-line py-1 last:border-0">
              <span>
                {h.note} <span className="text-muted">· {fmtTime(h.atMs)}</span>
              </span>
              <span className={`num font-bold ${h.points < 0 ? 'text-danger' : 'text-leaf'}`}>{h.points ? `${h.points > 0 ? '+' : ''}${h.points} pts` : `+${rs(h.amount)}`}</span>
            </li>
          ))}
          {s.history.length > 4 && !showAll ? (
            <button className="justify-self-start text-[13px] font-semibold text-kum" onClick={() => setShowAll(true)}>
              Show all
            </button>
          ) : null}
        </ul>
      ) : null}
    </Card>
  );
}

function RepeatForm({ initial, onSave, busy }: { initial: { every: RepeatEvery; hourIst: number; payment: 'COD' | 'WALLET' }; onSave: (v: { every: RepeatEvery; hourIst: number; payment: 'COD' | 'WALLET' }) => void; busy: boolean }) {
  const [every, setEvery] = React.useState<RepeatEvery>(initial.every);
  const [hour, setHour] = React.useState(initial.hourIst);
  const [payment, setPayment] = React.useState(initial.payment);
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="How often">
          <Select value={every} onChange={(e) => setEvery(Number(e.target.value) as RepeatEvery)}>
            {REPEAT_EVERY_DAYS.map((d) => (
              <option key={d} value={d}>
                {repeatLabel(d)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Place it at">
          <Select value={hour} onChange={(e) => setHour(Number(e.target.value))}>
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {hourText(h)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Pay by">
        <Select value={payment} onChange={(e) => setPayment(e.target.value as 'COD' | 'WALLET')}>
          <option value="COD">Cash on delivery</option>
          <option value="WALLET">{BRAND.walletName}</option>
        </Select>
      </Field>
      <Button disabled={busy} onClick={() => onSave({ every, hourIst: hour, payment })}>
        Save repeat order
      </Button>
    </div>
  );
}

/** On an order page: set the same items to come again every N days. */
export function RepeatThisOrder({ order }: { order: OrderRow }) {
  const data = useData();
  const toast = useToast();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  if (!featureOn('subscriptions') || order.status === 'CANCELLED' || order.status === 'REJECTED') return null;
  const addressId = order.deliveryAddress?.id;
  if (!addressId) return null;
  async function save(v: { every: RepeatEvery; hourIst: number; payment: 'COD' | 'WALLET' }) {
    setBusy(true);
    setErr(null);
    try {
      const r = await data.saveRepeatOrder({ addressId: addressId!, storeId: order.storeId, items: order.lines.map((l) => ({ productId: l.productId, qty: l.qty })), ...v });
      toast({ tone: 'good', text: `${repeatLabel(r.every)} — next on ${fmtTime(r.nextRunMs)}` });
      setOpen(false);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Repeat className="size-4" /> Repeat this order
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Repeat this order" description="We place the same items for you automatically. You can pause or change it any time from Account.">
          <RepeatForm initial={{ every: 7, hourIst: 8, payment: 'COD' }} onSave={save} busy={busy} />
          {err ? <ErrorNote>{err}</ErrorNote> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function RepeatOrdersCard() {
  const shop = useShop();
  const data = useData();
  const toast = useToast();
  const list = useResource(() => (shop.isCustomer && featureOn('subscriptions') ? data.listRepeatOrders() : Promise.resolve([] as RepeatOrderRow[])), [data, shop.user?.uid, shop.isCustomer]);
  const [edit, setEdit] = React.useState<RepeatOrderRow | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  if (!featureOn('subscriptions')) return null;
  const rows = list.data ?? [];

  async function act(r: RepeatOrderRow, fn: () => Promise<unknown>, ok?: string) {
    setBusy(r.repeatId);
    setErr(null);
    try {
      await fn();
      if (ok) toast({ tone: 'good', text: ok });
      list.reload();
      shop.reloadProfile();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <Card className="grid gap-3">
      <CardTitle className="flex items-center gap-2">
        <Repeat className="size-5 text-kum" /> Repeat orders
      </CardTitle>
      {!rows.length ? <p className="text-[14px] text-muted">Milk-run items like ghee, dry fruits or pooja samagri? Open any order and tap “Repeat this order”.</p> : null}
      {err ? <ErrorNote>{err}</ErrorNote> : null}
      {rows.map((r) => (
        <div key={r.repeatId} className="grid gap-2 rounded-xl border border-line p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold">
              {repeatLabel(r.every)} at {hourText(r.hourIst)} · {r.payment === 'COD' ? 'Cash on delivery' : BRAND.walletName}
            </div>
            <Badge tone={r.active ? 'good' : 'neutral'}>{r.active ? `Next: ${fmtTime(r.nextRunMs)}` : 'Paused'}</Badge>
          </div>
          <div className="text-[13px] text-muted">
            {r.items.map((i) => `${i.name} × ${i.qty}`).join(', ')}
            {r.addressLabel ? ` · to ${r.addressLabel}` : ''}
          </div>
          {r.lastError ? <p className="text-[13px] text-danger">Last time: {r.lastError}</p> : null}
          {r.lastOrderId && !r.lastError ? (
            <Link className="text-[13px] font-semibold text-kum" href={`/shop/orders/view?id=${r.lastOrderId}`}>
              Last order #{r.lastOrderId.slice(-6).toUpperCase()} ›
            </Link>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy === r.repeatId} onClick={() => act(r, () => data.runRepeatNow(r.repeatId), 'Order placed')}>
              Order now
            </Button>
            <Button size="sm" variant="outline" disabled={busy === r.repeatId} onClick={() => act(r, () => data.setRepeatActive(r.repeatId, !r.active))}>
              {r.active ? <Pause className="size-4" /> : <Play className="size-4" />} {r.active ? 'Pause' : 'Resume'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setEdit(r)}>
              Change
            </Button>
            <Button size="sm" variant="ghost" disabled={busy === r.repeatId} onClick={() => act(r, () => data.deleteRepeatOrder(r.repeatId), 'Repeat order removed')} aria-label="Remove repeat order">
              <Trash2 className="size-4" />
            </Button>
          </div>
        </div>
      ))}
      <Dialog open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>
        {edit ? (
          <DialogContent title="Change repeat order">
            <RepeatForm
              initial={{ every: edit.every, hourIst: edit.hourIst, payment: edit.payment }}
              busy={busy === edit.repeatId}
              onSave={(v) =>
                act(edit, async () => {
                  await data.saveRepeatOrder({ repeatId: edit.repeatId, addressId: edit.addressId, storeId: edit.storeId, items: edit.items.map((i) => ({ productId: i.productId, qty: i.qty })), ...v });
                  setEdit(null);
                }, 'Saved')
              }
            />
          </DialogContent>
        ) : null}
      </Dialog>
    </Card>
  );
}
