'use client';
/**
 * Returns and partial refunds.
 *   ReturnSection   customer order page: report damaged / missing / wrong items, see what happened to earlier reports
 *   ReturnsQueue    seller portal: approve (refund + credit note + optional restock) or reject
 */
import * as React from 'react';
import { Minus, PackageX, Plus, RotateCcw } from 'lucide-react';
import { BRAND, RETURN_REASON_LABEL, RETURN_REASONS, RETURN_WINDOW_MS, type ReturnReason } from '@pansari/shared';
import { useToast } from '@/components/common';
import { Badge, Button, Card, CardTitle, Dialog, DialogContent, EmptyState, Field, Segmented, Select, Skeleton, Textarea } from '@/components/ui';
import { useData, useResource } from '@/lib/data/provider';
import type { OrderRow, ReturnRow } from '@/lib/data/types';
import { cn, errMsg, fmtTime, rs } from '@/lib/utils';

const STATUS: Record<ReturnRow['status'], { label: string; tone: 'warn' | 'good' | 'bad' }> = {
  REQUESTED: { label: 'Waiting for the store', tone: 'warn' },
  APPROVED: { label: 'Refunded', tone: 'good' },
  REJECTED: { label: 'Not accepted', tone: 'bad' },
};

function Qty({ value, max, onChange }: { value: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center gap-1 rounded-xl border border-line">
      <Button variant="ghost" size="sm" aria-label="Less" disabled={value <= 0} onClick={() => onChange(Math.max(0, value - 1))}>
        <Minus className="size-4" />
      </Button>
      <span className="w-7 text-center font-bold tabular-nums">{value}</span>
      <Button variant="ghost" size="sm" aria-label="More" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
        <Plus className="size-4" />
      </Button>
    </div>
  );
}

export function ReturnSection({ order, onDone }: { order: OrderRow; onDone: () => void }) {
  const data = useData();
  const toast = useToast();
  const list = useResource(() => (order.status === 'DELIVERED' ? data.listReturns({ orderId: order.orderId }) : Promise.resolve([])), [data, order.orderId, order.status]);
  const [open, setOpen] = React.useState(false);
  const [picks, setPicks] = React.useState<Record<string, { qty: number; reason: ReturnReason }>>({});
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  if (order.status !== 'DELIVERED') return null;
  const returns = list.data ?? [];
  const done: Record<string, number> = {};
  for (const r of returns) if (r.status !== 'REJECTED') for (const i of r.items) done[i.productId] = (done[i.productId] ?? 0) + i.qty;
  const open1 = returns.some((r) => r.status === 'REQUESTED');
  const inWindow = order.deliveredMs != null && Date.now() - order.deliveredMs <= RETURN_WINDOW_MS;
  const lines = order.lines.map((l) => ({ ...l, left: Math.max(0, l.qty - (done[l.productId] ?? 0)) })).filter((l) => l.left > 0);
  const chosen = Object.entries(picks).filter(([, p]) => p.qty > 0);

  async function submit() {
    setBusy(true);
    try {
      const r = await data.requestReturn({ orderId: order.orderId, items: chosen.map(([productId, p]) => ({ productId, qty: p.qty, reason: p.reason })), note });
      toast({ tone: 'good', text: `Sent to the store · ${rs(r.refund)} if they approve` });
      setOpen(false);
      setPicks({});
      setNote('');
      list.reload();
      onDone();
    } catch (e) {
      toast({ tone: 'bad', text: errMsg(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!returns.length && (!inWindow || !lines.length)) return null;
  return (
    <Card className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <PackageX className="size-5 text-kum" /> Problem with an item?
        </CardTitle>
        {inWindow && !open1 && lines.length ? (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            Report a problem
          </Button>
        ) : null}
      </div>
      {!returns.length ? (
        <p className="text-sm text-muted">Damaged, missing or wrong items can be reported until {fmtTime(order.deliveredMs! + RETURN_WINDOW_MS)}. Approved refunds go to your {BRAND.walletName}.</p>
      ) : (
        <ul className="grid gap-2">
          {returns.map((r) => (
            <li key={r.returnId} className="rounded-xl border border-line p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                <span className="font-bold tabular-nums">{rs(r.refund)}</span>
              </div>
              <div className="mt-1 text-muted">{r.items.map((i) => `${i.name} × ${i.qty} (${RETURN_REASON_LABEL[i.reason].toLowerCase()})`).join(', ')}</div>
              {r.status === 'APPROVED' ? <div className="mt-1 text-leaf">Refunded to your {BRAND.walletName} · credit note {r.creditNoteNo}</div> : null}
              {r.status === 'REJECTED' && r.decisionNote ? <div className="mt-1">Store: {r.decisionNote}</div> : null}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Report a problem" description="Choose the items and what went wrong. The store checks and refunds approved items to your wallet.">
          <div className="grid gap-3">
            {lines.map((l) => {
              const p = picks[l.productId] ?? { qty: 0, reason: 'DAMAGED' as ReturnReason };
              return (
                <div key={l.productId} className={cn('grid gap-2 rounded-xl border p-3', p.qty ? 'border-kum' : 'border-line')}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 font-semibold">{l.name}</div>
                    <Qty value={p.qty} max={l.left} onChange={(qty) => setPicks({ ...picks, [l.productId]: { ...p, qty } })} />
                  </div>
                  {p.qty ? (
                    <Select aria-label={`What went wrong with ${l.name}`} value={p.reason} onChange={(e) => setPicks({ ...picks, [l.productId]: { ...p, reason: e.target.value as ReturnReason } })}>
                      {RETURN_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {RETURN_REASON_LABEL[r]}
                        </option>
                      ))}
                    </Select>
                  ) : null}
                </div>
              );
            })}
            <Field label="Anything else the store should know (optional)">
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} />
            </Field>
            <Button disabled={!chosen.length || busy} onClick={submit}>
              Send to the store
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function ReturnsQueue({ storeId }: { storeId: string }) {
  const data = useData();
  const toast = useToast();
  const [tab, setTab] = React.useState<'REQUESTED' | 'ALL'>('REQUESTED');
  const list = useResource(() => (storeId ? data.listReturns({ storeId, status: tab }) : Promise.resolve([])), [data, storeId, tab]);
  const [restock, setRestock] = React.useState<Record<string, Set<string>>>({});
  const [reject, setReject] = React.useState<ReturnRow | null>(null);
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState<string | null>(null);

  async function decide(r: ReturnRow, decision: 'APPROVED' | 'REJECTED', why?: string) {
    setBusy(r.returnId);
    try {
      const out = await data.decideReturn(r.returnId, { decision, restock: [...(restock[r.returnId] ?? defaultRestock(r))], note: why ?? null });
      toast({ tone: 'good', text: decision === 'APPROVED' ? `Refunded ${rs(out.refund)} · credit note ${out.creditNoteNo}` : 'Return rejected — the customer was told why' });
      setReject(null);
      setNote('');
      list.reload();
    } catch (e) {
      toast({ tone: 'bad', text: errMsg(e) });
    } finally {
      setBusy(null);
    }
  }
  const defaultRestock = (r: ReturnRow) => new Set(r.items.filter((i) => i.reason === 'WRONG_ITEM').map((i) => i.productId));

  return (
    <div className="grid gap-4">
      <Segmented value={tab} onChange={setTab} options={[{ value: 'REQUESTED', label: 'Waiting' }, { value: 'ALL', label: 'All' }]} className="w-fit" />
      {list.loading && !list.data ? <Skeleton className="h-32 rounded-2xl" /> : null}
      {list.data && !list.data.length ? <EmptyState title={tab === 'REQUESTED' ? 'No return requests waiting' : 'No returns yet'}>Customers can report damaged, missing or wrong items for 48 hours after delivery.</EmptyState> : null}
      {(list.data ?? []).map((r) => {
        const sel = restock[r.returnId] ?? defaultRestock(r);
        return (
          <Card key={r.returnId} className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold">
                  Order #{r.orderId.slice(-6).toUpperCase()} · {r.customerName ?? 'Customer'}
                </div>
                <div className="text-[13px] text-muted">Reported {fmtTime(r.requestedMs)}</div>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={STATUS[r.status].tone}>{r.status === 'REQUESTED' ? 'Waiting' : STATUS[r.status].label}</Badge>
                <span className="text-lg font-extrabold tabular-nums">{rs(r.refund)}</span>
              </div>
            </div>
            <ul className="grid gap-1.5">
              {r.items.map((i) => (
                <li key={i.productId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
                  <span>
                    <b>{i.name}</b> × {i.qty} · {RETURN_REASON_LABEL[i.reason]} · {rs(i.amount)}
                  </span>
                  {r.status === 'REQUESTED' && i.reason !== 'MISSING' ? (
                    <label className="flex items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        checked={sel.has(i.productId)}
                        onChange={(e) => {
                          const n = new Set(sel);
                          if (e.target.checked) n.add(i.productId);
                          else n.delete(i.productId);
                          setRestock({ ...restock, [r.returnId]: n });
                        }}
                      />
                      Fit to sell — put back on shelf
                    </label>
                  ) : r.restocked.includes(i.productId) ? (
                    <span className="text-[13px] text-leaf">Back on shelf</span>
                  ) : null}
                </li>
              ))}
            </ul>
            {r.note ? <p className="text-sm">Customer: “{r.note}”</p> : null}
            {r.status === 'APPROVED' ? <p className="text-sm text-leaf">Refunded to the customer's wallet · credit note {r.creditNoteNo}</p> : null}
            {r.status === 'REJECTED' ? <p className="text-sm text-danger">Rejected: {r.decisionNote}</p> : null}
            {r.status === 'REQUESTED' ? (
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy === r.returnId} onClick={() => decide(r, 'APPROVED')}>
                  <RotateCcw className="size-4" /> Approve and refund {rs(r.refund)}
                </Button>
                <Button variant="outline" disabled={busy === r.returnId} onClick={() => setReject(r)}>
                  Reject
                </Button>
              </div>
            ) : null}
          </Card>
        );
      })}
      <Dialog open={!!reject} onOpenChange={(o) => !o && setReject(null)}>
        <DialogContent title="Reject this return?" description="The customer sees your reason.">
          <div className="grid gap-3">
            <Field label="Reason">
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={3} placeholder="e.g. The seal was intact when packed — photo on file" />
            </Field>
            <Button variant="destructive" disabled={note.trim().length < 3 || !!busy} onClick={() => reject && decide(reject, 'REJECTED', note)}>
              Reject return
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
