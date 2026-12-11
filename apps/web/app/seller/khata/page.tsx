'use client';
import * as React from 'react';
import { BookOpen, MessageCircle, Phone, Plus, Search } from 'lucide-react';
import { khataAge, khataReminderText, khataTotals, whatsappLink } from '@pansari/shared';
import { ErrorNote, useToast } from '@/components/common';
import { PageHead, useSeller } from '@/components/seller';
import { Badge, Button, Card, CardTitle, Dialog, DialogContent, EmptyState, Field, Input, Segmented, Skeleton, Stat } from '@/components/ui';
import { useData, useResource } from '@/lib/data/provider';
import type { KhataAccountRow } from '@/lib/data/types';
import { cn, errMsg, fmtTime, rs, toPaise } from '@/lib/utils';
import { BRAND } from '@pansari/shared';

type Sheet = { kind: 'new' } | { kind: 'edit'; a: KhataAccountRow } | { kind: 'pay'; a: KhataAccountRow } | { kind: 'book'; a: KhataAccountRow };

const KIND: Record<string, string> = { CREDIT_SALE: 'Bill on khata', PAYMENT: 'Payment received', OPENING: 'Opening dues' };

export default function KhataPage() {
  const data = useData();
  const toast = useToast();
  const { store } = useSeller();
  const list = useResource(() => data.listKhata(), [data]);
  const [q, setQ] = React.useState('');
  const [show, setShow] = React.useState<'due' | 'all'>('due');
  const [sheet, setSheet] = React.useState<Sheet | null>(null);
  const [form, setForm] = React.useState({ name: '', phone: '', limit: '', opening: '', note: '' });
  const [pay, setPay] = React.useState({ amount: '', method: 'CASH' as 'CASH' | 'UPI', note: '' });
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const entries = useResource(() => (sheet && sheet.kind !== 'new' ? data.listKhataEntries(sheet.a.accountId) : Promise.resolve([])), [data, sheet && sheet.kind !== 'new' ? sheet.a.accountId : '', sheet?.kind]);

  const now = Date.now();
  const all = list.data ?? [];
  const totals = khataTotals(all);
  const needle = q.trim().toLowerCase();
  const rows = all
    .filter((a) => (show === 'due' ? a.balance > 0 : true))
    .filter((a) => !needle || a.name.toLowerCase().includes(needle) || a.phone.includes(needle.replace(/\D/g, '') || '~'))
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
  const shopName = store?.name ?? BRAND.name;

  function open(s: Sheet) {
    setErr(null);
    if (s.kind === 'new') setForm({ name: '', phone: '', limit: '', opening: '', note: '' });
    if (s.kind === 'edit') setForm({ name: s.a.name, phone: s.a.phone, limit: s.a.creditLimit ? String(s.a.creditLimit / 100) : '', opening: '', note: s.a.note ?? '' });
    if (s.kind === 'pay') setPay({ amount: String(s.a.balance / 100), method: 'CASH', note: '' });
    setSheet(s);
  }

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      const a = await data.saveKhataAccount({
        accountId: sheet?.kind === 'edit' ? sheet.a.accountId : undefined,
        name: form.name,
        phone: form.phone,
        creditLimit: toPaise(form.limit || '0') ?? 0,
        note: form.note || null,
        openingBalance: sheet?.kind === 'new' ? toPaise(form.opening || '0') ?? 0 : undefined,
      });
      toast({ tone: 'good', text: sheet?.kind === 'edit' ? `Saved ${a.name}` : `Khata opened for ${a.name}` });
      setSheet(null);
      list.reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function receive() {
    if (sheet?.kind !== 'pay') return;
    setBusy(true);
    setErr(null);
    try {
      const amt = toPaise(pay.amount) ?? 0;
      const r = await data.recordKhataPayment({ accountId: sheet.a.accountId, amount: amt, method: pay.method, note: pay.note || null });
      toast({ tone: 'good', text: `${rs(amt)} received from ${sheet.a.name} · ${r.balance ? `${rs(r.balance)} still due` : 'khata settled'}` });
      setSheet(null);
      list.reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead
        title="Khata (udhaar)"
        sub="Credit for regular customers. Put a counter bill on khata from the POS, take payments here, and send a polite WhatsApp reminder."
        actions={
          <Button onClick={() => open({ kind: 'new' })}>
            <Plus className="size-4" /> New khata
          </Button>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Stat tone="brand" label="To collect" value={rs(totals.totalDue)} sub={totals.withDue === 1 ? '1 customer owes money' : `${totals.withDue} customers owe money`} />
        <Stat label="Khata customers" value={totals.customers} sub="Across all your stores" />
        <Stat label="Oldest unpaid" value={(() => {
          const ages = all.map((a) => khataAge(a, now)).filter((x): x is number => x !== null);
          return ages.length ? `${Math.max(...ages)} days` : '—';
        })()} sub="Since the last entry" />
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or mobile" className="pl-9" aria-label="Search khata" />
        </div>
        <Segmented value={show} onChange={setShow} options={[{ value: 'due', label: 'Money due' }, { value: 'all', label: 'Everyone' }]} />
      </div>
      {list.loading && !list.data ? <Skeleton className="h-40 rounded-2xl" /> : null}
      {list.error ? <ErrorNote>{list.error}</ErrorNote> : null}
      {list.data && !rows.length ? <EmptyState title={all.length ? 'Nobody matches' : 'No khata yet'}>{all.length ? 'Try another name or show everyone.' : 'Open a khata for a regular customer, then choose “Khata” when billing them at the POS.'}</EmptyState> : null}
      <div className="grid gap-3 lg:grid-cols-2">
        {rows.map((a) => {
          const age = khataAge(a, now);
          const near = a.creditLimit > 0 && a.balance >= a.creditLimit * 0.9;
          return (
            <Card key={a.accountId} className="grid gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <CardTitle className="truncate">{a.name}</CardTitle>
                  <div className="num text-sm text-muted">{a.phone.replace('+91', '+91 ')}{a.note ? ` · ${a.note}` : ''}</div>
                </div>
                <div className="text-right">
                  <div className={cn('num text-xl font-extrabold', a.balance > 0 ? 'text-kum' : 'text-leaf')}>{a.balance > 0 ? rs(a.balance) : 'Settled'}</div>
                  <div className="text-[12px] text-muted">{a.creditLimit ? `Limit ${rs(a.creditLimit)}` : 'No limit'}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {age !== null ? <Badge tone={age > 30 ? 'bad' : age > 14 ? 'warn' : 'neutral'}>Last entry {age === 0 ? 'today' : `${age} day${age === 1 ? '' : 's'} ago`}</Badge> : null}
                {near ? <Badge tone="warn">Near limit</Badge> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="leaf" disabled={a.balance <= 0} onClick={() => open({ kind: 'pay', a })}>
                  Receive payment
                </Button>
                {a.balance > 0 ? (
                  <Button size="sm" variant="outline" asChild>
                    <a
                      href={whatsappLink(a.phone, khataReminderText(a, shopName))}
                      target="_blank"
                      rel="noreferrer"
                      onClick={async (ev) => {
                        // WhatsApp Business on: the shop's number sends it; otherwise open WhatsApp with the text.
                        ev.preventDefault();
                        const href = ev.currentTarget.href;
                        const r = await data.sendKhataReminder(a.accountId).catch(() => ({ sent: false }));
                        if (r.sent) toast({ tone: 'good', text: `Reminder sent to ${a.name} on WhatsApp` });
                        else window.open(href, '_blank', 'noopener');
                      }}
                    >
                      <MessageCircle className="size-4" /> WhatsApp reminder
                    </a>
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" onClick={() => open({ kind: 'book', a })}>
                  <BookOpen className="size-4" /> Entries
                </Button>
                <Button size="sm" variant="ghost" onClick={() => open({ kind: 'edit', a })}>
                  Edit
                </Button>
                <Button size="sm" variant="ghost" asChild>
                  <a href={`tel:${a.phone}`} aria-label={`Call ${a.name}`}>
                    <Phone className="size-4" />
                  </a>
                </Button>
              </div>
            </Card>
          );
        })}
      </div>

      <Dialog open={!!sheet} onOpenChange={(v) => !v && setSheet(null)}>
        <DialogContent
          title={!sheet ? '' : sheet.kind === 'new' ? 'New khata' : sheet.kind === 'edit' ? `Edit · ${sheet.a.name}` : sheet.kind === 'pay' ? `Payment from ${sheet.a.name}` : `Khata · ${sheet.a.name}`}
          description={sheet?.kind === 'pay' ? `${rs(sheet.a.balance)} is due. Count the money first, then record it.` : sheet?.kind === 'new' ? `The customer can see this khata in the ${BRAND.shortName} app when they sign in with the same mobile number.` : undefined}
        >
          {sheet && (sheet.kind === 'new' || sheet.kind === 'edit') ? (
            <>
              <Field label="Customer name">
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={60} autoFocus />
              </Field>
              <Field label="Mobile number" hint={sheet.kind === 'edit' ? 'The number can’t change — open a new khata instead.' : undefined}>
                <Input inputMode="tel" value={form.phone} disabled={sheet.kind === 'edit'} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="98XXXXXXXX" className="num" />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Credit limit ₹" hint="Blank = no limit">
                  <Input inputMode="decimal" value={form.limit} onChange={(e) => setForm({ ...form, limit: e.target.value })} className="num" />
                </Field>
                {sheet.kind === 'new' ? (
                  <Field label="Old dues ₹" hint="From the paper khata">
                    <Input inputMode="decimal" value={form.opening} onChange={(e) => setForm({ ...form, opening: e.target.value })} className="num" />
                  </Field>
                ) : null}
              </div>
              <Field label="Note (optional)">
                <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={120} placeholder="Pays on the 5th" />
              </Field>
              {err ? <ErrorNote>{err}</ErrorNote> : null}
              <Button size="lg" disabled={busy || form.name.trim().length < 2 || form.phone.replace(/\D/g, '').length < 10} onClick={save}>
                {sheet.kind === 'new' ? 'Open khata' : 'Save'}
              </Button>
            </>
          ) : null}
          {sheet?.kind === 'pay' ? (
            <>
              <div className="grid grid-cols-[1fr_auto] items-end gap-2">
                <Field label="Amount received ₹">
                  <Input inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} autoFocus className="num text-xl" />
                </Field>
                <Segmented value={pay.method} onChange={(m) => setPay({ ...pay, method: m })} options={[{ value: 'CASH', label: 'Cash' }, { value: 'UPI', label: 'UPI' }]} />
              </div>
              <Field label="Note (optional)">
                <Input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} maxLength={120} placeholder="UPI ref or who brought it" />
              </Field>
              {err ? <ErrorNote>{err}</ErrorNote> : null}
              <Button size="lg" variant="leaf" disabled={busy || !(toPaise(pay.amount) ?? 0)} onClick={receive}>
                Record payment
              </Button>
            </>
          ) : null}
          {sheet && sheet.kind !== 'new' && sheet.kind !== 'edit' ? (
            <div className="grid max-h-72 gap-1 overflow-auto text-sm">
              {entries.loading ? <Skeleton /> : null}
              {(entries.data ?? []).map((e) => (
                <div key={e.entryId} className="flex justify-between gap-2 border-b border-line py-1.5">
                  <span className="min-w-0">
                    <span className="font-semibold">{KIND[e.kind] ?? e.kind}</span>
                    <span className="num block text-[12px] text-muted">
                      {fmtTime(e.atMs)}
                      {e.invoiceNo ? ` · ${e.invoiceNo}` : ''}
                      {e.method ? ` · ${e.method === 'UPI' ? 'UPI' : 'Cash'}` : ''}
                      {e.note ? ` · ${e.note}` : ''}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className={cn('num block font-bold', e.amount < 0 ? 'text-leaf' : '')}>{e.amount < 0 ? '−' : '+'}{rs(Math.abs(e.amount))}</span>
                    <span className="num text-[12px] text-muted">due {rs(e.balanceAfter)}</span>
                  </span>
                </div>
              ))}
              {entries.data && !entries.data.length ? <span className="text-muted">No entries yet.</span> : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
