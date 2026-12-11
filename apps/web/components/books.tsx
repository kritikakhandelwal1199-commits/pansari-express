'use client';
/**
 * Stage 5 web UI: purchase orders (create → send on WhatsApp → receive), suppliers + bills + payments,
 * expenses, profit and loss, and the accountant's exports (Excel workbook, Tally XML, e-way bill JSON).
 */
import * as React from 'react';
import { Download, FileSpreadsheet, IndianRupee, PackagePlus, Plus, Send, Trash2, Truck } from 'lucide-react';
import {
  BRAND,
  buildXlsx,
  EWAY_THRESHOLD,
  ewayBillJson,
  EXPENSE_CATEGORIES,
  EXPENSE_LABEL,
  PAY_METHOD_LABEL,
  PAY_METHODS,
  PO_STATUS_LABEL,
  poMessage,
  rupees,
  stateName,
  summarizeGstr1,
  tallyXml,
  type ExpenseCategory,
  type PoStatus,
  type SupplierPayMethod,
} from '@pansari/shared';
import { ErrorNote, useToast } from '@/components/common';
import { SellerContext, useSeller } from '@/components/seller';
import { Badge, Button, Card, CardTitle, Dialog, DialogContent, EmptyState, Field, Input, Segmented, Select, Skeleton, Stat, Table, Td, Th } from '@/components/ui';
import { useData, useResource } from '@/lib/data/provider';
import type { ExpenseRow, InvoiceRow, PnlReport, ProductInfo, PurchaseOrderRow, SupplierRow } from '@/lib/data/types';
import { downloadBlob, errMsg, fmtDate, rs, toPaise } from '@/lib/utils';

const IST = 330 * 60_000;
export const dayMs = (s: string) => Date.parse(`${s}T00:00:00+05:30`);
export const dayStr = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);
const today = () => dayStr(Date.now());
const PO_TONE: Record<PoStatus, 'neutral' | 'warn' | 'brand' | 'good' | 'bad'> = { DRAFT: 'neutral', SENT: 'warn', PARTIAL: 'brand', RECEIVED: 'good', CANCELLED: 'bad' };
const wa = (phone: string | null, text: string) => `https://wa.me/${(phone ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

export type Period = 'month' | 'last' | 'fy' | 'quarter';
export function periodRange(p: Period, now = Date.now()): { from: number; to: number; label: string } {
  const d = new Date(now + IST);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const start = (yy: number, mm: number) => Date.UTC(yy, mm, 1) - IST;
  if (p === 'month') return { from: start(y, m), to: now, label: 'This month' };
  if (p === 'last') return { from: start(y, m - 1), to: start(y, m) - 1, label: 'Last month' };
  if (p === 'quarter') return { from: start(y, m - 2), to: now, label: 'Last 3 months' };
  const fyStart = m >= 3 ? y : y - 1;
  return { from: start(fyStart, 3), to: now, label: `FY ${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}` };
}

/* ====================================================================== purchase orders */
function ProductLinePicker({ products, onAdd }: { products: ProductInfo[]; onAdd: (p: ProductInfo) => void }) {
  const [q, setQ] = React.useState('');
  const hits = q.trim().length > 1 ? products.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) || p.barcode === q.trim()).slice(0, 6) : [];
  return (
    <div className="grid gap-1.5">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type an item name or barcode" aria-label="Find item" />
      {hits.map((p) => (
        <button key={p.productId} type="button" className="flex justify-between rounded-lg border border-line px-3 py-2 text-left text-[14px] hover:bg-surface-2" onClick={() => (onAdd(p), setQ(''))}>
          <span>{p.name}</span>
          <span className="text-muted">MRP {rs(p.mrp)}</span>
        </button>
      ))}
    </div>
  );
}

function NewPoDialog({ open, onOpenChange, suppliers, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; suppliers: SupplierRow[]; onSaved: () => void }) {
  const data = useData();
  const toast = useToast();
  const { storeId, stores } = useSeller();
  const products = useResource(() => (open ? data.listProducts() : Promise.resolve([] as ProductInfo[])), [data, open]);
  const [supplierId, setSupplierId] = React.useState('');
  const [store, setStore] = React.useState(storeId);
  const [lines, setLines] = React.useState<{ productId: string; name: string; qty: string; rate: string }[]>([]);
  const [expected, setExpected] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  React.useEffect(() => setStore(storeId), [storeId]);
  const total = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (toPaise(l.rate) ?? 0), 0);
  async function save() {
    setBusy(true);
    setErr(null);
    try {
      await data.savePurchaseOrder({ storeId: store, supplierId, expectedMs: expected ? dayMs(expected) : null, lines: lines.map((l) => ({ productId: l.productId, name: l.name, qty: Number(l.qty), rate: toPaise(l.rate) ?? -1 })) });
      toast({ tone: 'good', text: 'Purchase order saved as draft' });
      setLines([]);
      onOpenChange(false);
      onSaved();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide title="New purchase order" description="Rates are per unit as on the supplier's bill, GST included.">
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Supplier">
              <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">Choose…</option>
                {suppliers.map((s) => (
                  <option key={s.supplierId} value={s.supplierId}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Deliver to">
              <Select value={store} onChange={(e) => setStore(e.target.value)}>
                {stores.map((s) => (
                  <option key={s.storeId} value={s.storeId}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Expected by (optional)">
              <Input type="date" value={expected} min={today()} onChange={(e) => setExpected(e.target.value)} />
            </Field>
          </div>
          <ProductLinePicker products={products.data ?? []} onAdd={(p) => !lines.some((l) => l.productId === p.productId) && setLines([...lines, { productId: p.productId, name: p.name, qty: '10', rate: '' }])} />
          {lines.length ? (
            <Table>
              <thead>
                <tr>
                  <Th>Item</Th>
                  <Th className="w-24">Qty</Th>
                  <Th className="w-32">Rate ₹ / unit</Th>
                  <Th className="w-28 text-right">Amount</Th>
                  <Th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.productId}>
                    <Td>{l.name}</Td>
                    <Td>
                      <Input inputMode="numeric" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/\D/g, '') } : x)))} aria-label={`Quantity of ${l.name}`} />
                    </Td>
                    <Td>
                      <Input inputMode="decimal" value={l.rate} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} aria-label={`Rate of ${l.name}`} />
                    </Td>
                    <Td className="num text-right">{rs((Number(l.qty) || 0) * (toPaise(l.rate) ?? 0))}</Td>
                    <Td>
                      <Button size="icon" variant="ghost" aria-label="Remove line" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                        <Trash2 className="size-4" />
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <p className="text-[14px] text-muted">Search above to add items.</p>
          )}
          {err ? <ErrorNote>{err}</ErrorNote> : null}
          <div className="flex items-center justify-between">
            <span className="num text-lg font-extrabold">Total {rs(total)}</span>
            <Button disabled={!supplierId || !lines.length || busy} onClick={save}>
              Save draft
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Receive what arrived against a PO (owner or storekeeper). */
export function ReceivePoDialog({ po, onClose, onDone }: { po: PurchaseOrderRow | null; onClose: () => void; onDone: () => void }) {
  const data = useData();
  const toast = useToast();
  const [rows, setRows] = React.useState<Record<string, { qty: string; batch: string; expiry: string; mrp: string; rate: string }>>({});
  const [billNo, setBillNo] = React.useState('');
  const [billDate, setBillDate] = React.useState(today());
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!po) return;
    setRows(Object.fromEntries(po.lines.map((l) => [l.productId, { qty: String(l.qty - l.received), batch: '', expiry: '', mrp: '', rate: (l.rate / 100).toFixed(2) }])));
    setBillNo('');
    setErr(null);
  }, [po]);
  if (!po) return null;
  async function receive() {
    setBusy(true);
    setErr(null);
    try {
      const out = await data.receivePurchaseOrder({
        poId: po!.poId,
        supplierBillNo: billNo,
        billDateMs: dayMs(billDate),
        items: po!.lines
          .filter((l) => Number(rows[l.productId]?.qty) > 0)
          .map((l) => {
            const r = rows[l.productId]!;
            return { productId: l.productId, qty: Number(r.qty), batchNumber: r.batch, expiryDate: r.expiry || null, mrp: toPaise(r.mrp) ?? -1, rate: toPaise(r.rate) ?? l.rate };
          }),
      });
      toast({ tone: 'good', text: `Stock added · supplier bill ${rs(out.billAmount)} booked${out.status === 'PARTIAL' ? ' · rest still due' : ''}` });
      onDone();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  const set = (id: string, k: 'qty' | 'batch' | 'expiry' | 'mrp' | 'rate', v: string) => setRows({ ...rows, [id]: { ...rows[id]!, [k]: v } });
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent wide title={`Receive ${po.poNo}`} description={`From ${po.supplierName}. Enter what actually arrived — the rest stays due on the order.`}>
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Supplier bill number">
              <Input value={billNo} onChange={(e) => setBillNo(e.target.value)} maxLength={30} placeholder="e.g. JDF/1182" />
            </Field>
            <Field label="Bill date">
              <Input type="date" value={billDate} max={today()} onChange={(e) => setBillDate(e.target.value)} />
            </Field>
          </div>
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>Item</Th>
                  <Th className="w-20">Arrived</Th>
                  <Th className="w-28">Batch</Th>
                  <Th className="w-36">Expiry</Th>
                  <Th className="w-24">MRP ₹</Th>
                  <Th className="w-24">Rate ₹</Th>
                </tr>
              </thead>
              <tbody>
                {po.lines.map((l) => {
                  const r = rows[l.productId];
                  const due = l.qty - l.received;
                  if (!r) return null;
                  return (
                    <tr key={l.productId} className={due <= 0 ? 'opacity-50' : ''}>
                      <Td>
                        {l.name}
                        <div className="text-[12px] text-muted">{due > 0 ? `${due} of ${l.qty} due` : 'All received'}</div>
                      </Td>
                      <Td>
                        <Input inputMode="numeric" disabled={due <= 0} value={r.qty} onChange={(e) => set(l.productId, 'qty', e.target.value.replace(/\D/g, ''))} aria-label={`Arrived of ${l.name}`} />
                      </Td>
                      <Td>
                        <Input disabled={due <= 0} value={r.batch} onChange={(e) => set(l.productId, 'batch', e.target.value.toUpperCase())} maxLength={20} aria-label={`Batch of ${l.name}`} />
                      </Td>
                      <Td>
                        <Input type="date" disabled={due <= 0} value={r.expiry} onChange={(e) => set(l.productId, 'expiry', e.target.value)} aria-label={`Expiry of ${l.name}`} />
                      </Td>
                      <Td>
                        <Input inputMode="decimal" disabled={due <= 0} value={r.mrp} onChange={(e) => set(l.productId, 'mrp', e.target.value)} aria-label={`MRP of ${l.name}`} />
                      </Td>
                      <Td>
                        <Input inputMode="decimal" disabled={due <= 0} value={r.rate} onChange={(e) => set(l.productId, 'rate', e.target.value)} aria-label={`Rate of ${l.name}`} />
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
          {err ? <ErrorNote>{err}</ErrorNote> : null}
          <Button disabled={busy || !billNo.trim()} onClick={receive}>
            <PackagePlus className="size-4" /> Add to stock and book the bill
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PurchaseOrders({ canEdit, storeId: forStore }: { canEdit: boolean; storeId?: string }) {
  const data = useData();
  const toast = useToast();
  const seller = React.useContext(SellerContext);
  const storeId = forStore ?? seller?.storeId ?? '';
  const [tab, setTab] = React.useState<'OPEN' | 'ALL'>('OPEN');
  const pos = useResource(() => data.listPurchaseOrders({ storeId: canEdit ? undefined : storeId, status: tab }), [data, tab, storeId, canEdit]);
  const sups = useResource(() => (canEdit ? data.listSuppliers() : Promise.resolve([] as SupplierRow[])), [data, canEdit]);
  const [newOpen, setNewOpen] = React.useState(false);
  const [receive, setReceive] = React.useState<PurchaseOrderRow | null>(null);
  async function send(p: PurchaseOrderRow) {
    try {
      if (p.status === 'DRAFT') await data.setPurchaseOrderStatus(p.poId, 'SENT');
      window.open(wa(p.supplierPhone, poMessage(p, BRAND.name)), '_blank', 'noopener');
      pos.reload();
    } catch (e) {
      toast({ tone: 'bad', text: errMsg(e) });
    }
  }
  async function cancel(p: PurchaseOrderRow) {
    try {
      await data.setPurchaseOrderStatus(p.poId, 'CANCELLED');
      pos.reload();
    } catch (e) {
      toast({ tone: 'bad', text: errMsg(e) });
    }
  }
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'OPEN', label: 'Open' }, { value: 'ALL', label: 'All' }]} />
        {canEdit ? (
          <Button onClick={() => setNewOpen(true)} disabled={!sups.data?.length}>
            <Plus className="size-4" /> New purchase order
          </Button>
        ) : null}
      </div>
      {pos.loading && !pos.data ? <Skeleton className="h-40 rounded-2xl" /> : null}
      {pos.data && !pos.data.length ? <EmptyState title={tab === 'OPEN' ? 'No open purchase orders' : 'No purchase orders yet'}>{canEdit ? 'Add a supplier first, then make a purchase order and send it on WhatsApp.' : 'Orders the owner places for this store show up here to receive.'}</EmptyState> : null}
      {(pos.data ?? []).map((p) => (
        <Card key={p.poId} className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="num font-extrabold">{p.poNo}</span> · {p.supplierName}
              <div className="text-[13px] text-muted">
                {fmtDate(p.createdMs)}
                {p.expectedMs ? ` · expected ${fmtDate(p.expectedMs)}` : ''}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone={PO_TONE[p.status]}>{PO_STATUS_LABEL[p.status]}</Badge>
              <span className="num font-bold">{rs(p.total)}</span>
            </div>
          </div>
          <div className="text-[13px] text-muted">{p.lines.map((l) => `${l.name} ${l.received ? `${l.received}/` : ''}${l.qty}`).join(' · ')}</div>
          <div className="flex flex-wrap gap-2">
            {(p.status === 'SENT' || p.status === 'PARTIAL' || p.status === 'DRAFT') ? (
              <Button size="sm" onClick={() => setReceive(p)}>
                <Truck className="size-4" /> Receive
              </Button>
            ) : null}
            {canEdit && (p.status === 'DRAFT' || p.status === 'SENT') ? (
              <Button size="sm" variant="leaf" onClick={() => send(p)}>
                <Send className="size-4" /> {p.status === 'DRAFT' ? 'Send on WhatsApp' : 'Send again'}
              </Button>
            ) : null}
            {canEdit && (p.status === 'DRAFT' || p.status === 'SENT') ? (
              <Button size="sm" variant="ghost" onClick={() => cancel(p)}>
                Cancel order
              </Button>
            ) : null}
          </div>
        </Card>
      ))}
      {canEdit ? <NewPoDialog open={newOpen} onOpenChange={setNewOpen} suppliers={sups.data ?? []} onSaved={pos.reload} /> : null}
      <ReceivePoDialog po={receive} onClose={() => setReceive(null)} onDone={pos.reload} />
    </div>
  );
}

/* ====================================================================== suppliers, bills, payments */
export function Suppliers() {
  const data = useData();
  const toast = useToast();
  const sups = useResource(() => data.listSuppliers(), [data]);
  const [edit, setEdit] = React.useState<Partial<SupplierRow> | null>(null);
  const [pay, setPay] = React.useState<SupplierRow | null>(null);
  const [bill, setBill] = React.useState<SupplierRow | null>(null);
  const [view, setView] = React.useState<SupplierRow | null>(null);
  const [f, setF] = React.useState({ amount: '', method: 'UPI' as SupplierPayMethod, ref: '', billNo: '', billDate: today(), tax: '' });
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const ledger = useResource(() => (view ? Promise.all([data.listSupplierBills({ supplierId: view.supplierId }), data.listSupplierPayments({ supplierId: view.supplierId })]) : Promise.resolve(null)), [data, view?.supplierId]);
  const owed = (sups.data ?? []).reduce((a, s) => a + Math.max(0, s.balance), 0);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      toast({ tone: 'good', text: ok });
      setEdit(null);
      setPay(null);
      setBill(null);
      setF({ amount: '', method: 'UPI', ref: '', billNo: '', billDate: today(), tax: '' });
      sups.reload();
      ledger.reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Stat label="You owe suppliers" value={rs(owed)} />
        <Button onClick={() => (setErr(null), setEdit({}))}>
          <Plus className="size-4" /> Add supplier
        </Button>
      </div>
      {sups.data && !sups.data.length ? <EmptyState title="No suppliers yet">Add the wholesalers you buy from to make purchase orders and track what you owe.</EmptyState> : null}
      {sups.data?.length ? (
        <Table>
          <thead>
            <tr>
              <Th>Supplier</Th>
              <Th className="text-right">Bills</Th>
              <Th className="text-right">Paid</Th>
              <Th className="text-right">You owe</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {sups.data.map((s) => (
              <tr key={s.supplierId}>
                <Td>
                  <button className="text-left font-bold hover:underline" onClick={() => setView(s)}>
                    {s.name}
                  </button>
                  <div className="text-[12px] text-muted">{[s.phone, s.gstin].filter(Boolean).join(' · ') || stateName(s.stateCode)}</div>
                </Td>
                <Td className="num text-right">{rs(s.billsTotal)}</Td>
                <Td className="num text-right">{rs(s.paidTotal)}</Td>
                <Td className={`num text-right font-bold ${s.balance > 0 ? 'text-kum' : 'text-leaf'}`}>{rs(s.balance)}</Td>
                <Td className="whitespace-nowrap text-right">
                  <Button size="sm" variant="outline" onClick={() => (setErr(null), setBill(s))}>
                    Add bill
                  </Button>{' '}
                  <Button size="sm" onClick={() => (setErr(null), setPay(s))}>
                    <IndianRupee className="size-4" /> Pay
                  </Button>{' '}
                  <Button size="sm" variant="ghost" onClick={() => (setErr(null), setEdit(s))}>
                    Edit
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : null}

      <Dialog open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>
        {edit ? (
          <DialogContent title={edit.supplierId ? 'Edit supplier' : 'Add supplier'}>
            <form
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                void run(() => data.saveSupplier({ supplierId: edit.supplierId, name: String(fd.get('name')), phone: String(fd.get('phone')), gstin: String(fd.get('gstin')), address: String(fd.get('address')), openingBalance: toPaise(String(fd.get('opening') || '0')) ?? -1 }), 'Supplier saved');
              }}
            >
              <Field label="Name">
                <Input name="name" defaultValue={edit.name} required maxLength={80} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="WhatsApp / mobile">
                  <Input name="phone" inputMode="tel" defaultValue={edit.phone ?? ''} placeholder="98XXXXXXXX" />
                </Field>
                <Field label="GSTIN (if any)">
                  <Input name="gstin" defaultValue={edit.gstin ?? ''} maxLength={15} />
                </Field>
              </div>
              <Field label="Address">
                <Input name="address" defaultValue={edit.address ?? ''} maxLength={160} />
              </Field>
              <Field label="Already owed to them when added (₹)">
                <Input name="opening" inputMode="decimal" defaultValue={edit.openingBalance ? (edit.openingBalance / 100).toFixed(2) : ''} placeholder="0" />
              </Field>
              {err ? <ErrorNote>{err}</ErrorNote> : null}
              <Button type="submit" disabled={busy}>
                Save supplier
              </Button>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>

      <Dialog open={!!pay} onOpenChange={(v) => !v && setPay(null)}>
        {pay ? (
          <DialogContent title={`Pay ${pay.name}`} description={`You owe ${rs(pay.balance)}.`}>
            <div className="grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Amount ₹">
                  <Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
                </Field>
                <Field label="Paid by">
                  <Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as SupplierPayMethod })}>
                    {PAY_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {PAY_METHOD_LABEL[m]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="UTR / cheque no. (optional)">
                <Input value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} maxLength={40} />
              </Field>
              {err ? <ErrorNote>{err}</ErrorNote> : null}
              <Button disabled={busy} onClick={() => run(() => data.paySupplier({ supplierId: pay.supplierId, amount: toPaise(f.amount) ?? -1, method: f.method, reference: f.ref }), 'Payment recorded')}>
                Record payment
              </Button>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>

      <Dialog open={!!bill} onOpenChange={(v) => !v && setBill(null)}>
        {bill ? (
          <DialogContent title={`Bill from ${bill.name}`} description="For goods bought without a purchase order. Bills from received purchase orders are booked automatically.">
            <div className="grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Bill number">
                  <Input value={f.billNo} onChange={(e) => setF({ ...f, billNo: e.target.value })} maxLength={30} />
                </Field>
                <Field label="Bill date">
                  <Input type="date" value={f.billDate} max={today()} onChange={(e) => setF({ ...f, billDate: e.target.value })} />
                </Field>
                <Field label="Bill total ₹ (with GST)">
                  <Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
                </Field>
                <Field label="GST on the bill ₹">
                  <Input inputMode="decimal" value={f.tax} onChange={(e) => setF({ ...f, tax: e.target.value })} placeholder="0" />
                </Field>
              </div>
              {err ? <ErrorNote>{err}</ErrorNote> : null}
              <Button disabled={busy} onClick={() => run(() => data.addSupplierBill({ supplierId: bill.supplierId, billNo: f.billNo, billDateMs: dayMs(f.billDate), amount: toPaise(f.amount) ?? -1, taxAmount: toPaise(f.tax || '0') ?? -1 }), 'Bill added')}>
                Add bill
              </Button>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>

      <Dialog open={!!view} onOpenChange={(v) => !v && setView(null)}>
        {view ? (
          <DialogContent wide title={view.name} description={`Opening ${rs(view.openingBalance)} · you owe ${rs(view.balance)}`}>
            {ledger.data ? (
              <Table>
                <thead>
                  <tr>
                    <Th>Date</Th>
                    <Th>Entry</Th>
                    <Th className="text-right">Bill</Th>
                    <Th className="text-right">Paid</Th>
                  </tr>
                </thead>
                <tbody>
                  {[...ledger.data[0].map((b) => ({ at: b.billDateMs, k: `b${b.billId}`, text: `Bill ${b.billNo}${b.poNo ? ` (${b.poNo})` : ''}`, bill: b.amount, paid: 0 })), ...ledger.data[1].map((p) => ({ at: p.paidMs, k: `p${p.paymentId}`, text: `${PAY_METHOD_LABEL[p.method]}${p.reference ? ` · ${p.reference}` : ''}`, bill: 0, paid: p.amount }))]
                    .sort((a, b) => b.at - a.at)
                    .map((r) => (
                      <tr key={r.k}>
                        <Td>{fmtDate(r.at)}</Td>
                        <Td>{r.text}</Td>
                        <Td className="num text-right">{r.bill ? rs(r.bill) : ''}</Td>
                        <Td className="num text-right text-leaf">{r.paid ? rs(r.paid) : ''}</Td>
                      </tr>
                    ))}
                </tbody>
              </Table>
            ) : (
              <Skeleton className="h-32" />
            )}
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}

/* ====================================================================== expenses */
export function Expenses() {
  const data = useData();
  const toast = useToast();
  const { stores } = useSeller();
  const [period, setPeriod] = React.useState<Period>('month');
  const r = periodRange(period);
  const list = useResource(() => data.listExpenses({ fromMs: r.from, toMs: r.to }), [data, period]);
  const [edit, setEdit] = React.useState<Partial<ExpenseRow> | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const total = (list.data ?? []).reduce((a, e) => a + e.amount, 0);
  async function remove(id: string) {
    try {
      await data.deleteExpense(id);
      list.reload();
    } catch (e) {
      toast({ tone: 'bad', text: errMsg(e) });
    }
  }
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented value={period} onChange={setPeriod} options={[{ value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'quarter', label: '3 months' }, { value: 'fy', label: 'This FY' }]} />
        <Button onClick={() => (setErr(null), setEdit({ category: 'OTHER', dateMs: Date.now(), paidBy: 'CASH' }))}>
          <Plus className="size-4" /> Add expense
        </Button>
      </div>
      <Stat label={`Expenses · ${r.label}`} value={rs(total)} />
      {list.data && !list.data.length ? <EmptyState title="No expenses in this period">Rent, salaries, electricity, packing — add them here so profit is right.</EmptyState> : null}
      {list.data?.length ? (
        <Table>
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>What</Th>
              <Th>Paid by</Th>
              <Th className="text-right">Amount</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {list.data.map((e) => (
              <tr key={e.expenseId}>
                <Td>{fmtDate(e.dateMs)}</Td>
                <Td>
                  <b>{EXPENSE_LABEL[e.category]}</b>
                  {e.note ? <div className="text-[12px] text-muted">{e.note}</div> : null}
                </Td>
                <Td>{PAY_METHOD_LABEL[e.paidBy]}</Td>
                <Td className="num text-right">
                  {rs(e.amount)}
                  {e.gstAmount ? <div className="text-[12px] text-muted">GST {rs(e.gstAmount)}</div> : null}
                </Td>
                <Td className="whitespace-nowrap text-right">
                  <Button size="sm" variant="ghost" onClick={() => (setErr(null), setEdit(e))}>
                    Edit
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Delete expense" onClick={() => remove(e.expenseId)}>
                    <Trash2 className="size-4" />
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : null}
      <Dialog open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>
        {edit ? (
          <DialogContent title={edit.expenseId ? 'Edit expense' : 'Add expense'}>
            <form
              className="grid gap-3"
              onSubmit={async (ev) => {
                ev.preventDefault();
                const fd = new FormData(ev.currentTarget);
                setBusy(true);
                setErr(null);
                try {
                  await data.saveExpense({ expenseId: edit.expenseId, category: String(fd.get('category')) as ExpenseCategory, amount: toPaise(String(fd.get('amount'))) ?? -1, gstAmount: toPaise(String(fd.get('gst') || '0')) ?? -1, dateMs: dayMs(String(fd.get('date'))), note: String(fd.get('note')), paidBy: String(fd.get('paidBy')) as SupplierPayMethod, storeId: String(fd.get('store')) || null });
                  setEdit(null);
                  list.reload();
                } catch (e) {
                  setErr(errMsg(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Category">
                  <Select name="category" defaultValue={edit.category}>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {EXPENSE_LABEL[c]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Date">
                  <Input name="date" type="date" max={today()} defaultValue={dayStr(edit.dateMs ?? Date.now())} />
                </Field>
                <Field label="Amount ₹ (total paid)">
                  <Input name="amount" inputMode="decimal" defaultValue={edit.amount ? (edit.amount / 100).toFixed(2) : ''} required />
                </Field>
                <Field label="GST you can claim ₹" hint="Only if the bill has your GSTIN">
                  <Input name="gst" inputMode="decimal" defaultValue={edit.gstAmount ? (edit.gstAmount / 100).toFixed(2) : ''} placeholder="0" />
                </Field>
                <Field label="Paid by">
                  <Select name="paidBy" defaultValue={edit.paidBy}>
                    {PAY_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {PAY_METHOD_LABEL[m]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Store">
                  <Select name="store" defaultValue={edit.storeId ?? ''}>
                    <option value="">Whole business</option>
                    {stores.map((s) => (
                      <option key={s.storeId} value={s.storeId}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="Note">
                <Input name="note" defaultValue={edit.note ?? ''} maxLength={200} />
              </Field>
              {err ? <ErrorNote>{err}</ErrorNote> : null}
              <Button type="submit" disabled={busy}>
                Save expense
              </Button>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}

/* ====================================================================== profit and loss + exports */
function PnlTable({ p }: { p: PnlReport }) {
  const row = (label: string, v: number, opts: { bold?: boolean; minus?: boolean; sub?: string } = {}) => (
    <tr>
      <Td className={opts.bold ? 'font-extrabold' : ''}>
        {label}
        {opts.sub ? <div className="text-[12px] text-muted">{opts.sub}</div> : null}
      </Td>
      <Td className={`num text-right ${opts.bold ? 'font-extrabold' : ''} ${v < 0 ? 'text-danger' : ''}`}>{opts.minus && v ? `− ${rs(v)}` : rs(v)}</Td>
    </tr>
  );
  return (
    <Table>
      <tbody>
        {row('Sales (before GST)', p.sales, { sub: `${p.invoices} invoices` })}
        {row('Returns (credit notes)', p.returns, { minus: true, sub: `${p.creditNotes} credit notes` })}
        {row('Net sales', p.netSales, { bold: true })}
        {row('Cost of goods sold', p.cogs, { minus: true, sub: 'Purchase price of the batches that left the shelf, before GST' })}
        {row(`Gross profit · ${p.grossMarginPct}%`, p.grossProfit, { bold: true })}
        {p.expensesByCategory.map((e) => (
          <React.Fragment key={e.category}>{row(EXPENSE_LABEL[e.category], e.amount, { minus: true })}</React.Fragment>
        ))}
        {row(`Net profit · ${p.netMarginPct}%`, p.netProfit, { bold: true })}
      </tbody>
    </Table>
  );
}

export function Reports() {
  const data = useData();
  const toast = useToast();
  const { stores } = useSeller();
  const [period, setPeriod] = React.useState<Period>('month');
  const r = periodRange(period);
  const pnl = useResource(() => data.profitAndLoss({ fromMs: r.from, toMs: r.to }), [data, period]);
  const [busy, setBusy] = React.useState<string | null>(null);
  const storeName = (id: string | null) => stores.find((s) => s.storeId === id)?.name ?? (id ? id : 'Whole business');
  const fileTag = `${dayStr(r.from)}_to_${dayStr(r.to)}`;

  async function excel() {
    setBusy('xlsx');
    try {
      const [inv, cns, bills, pays, exps, sups] = await Promise.all([
        data.listInvoices({ fromMs: r.from, toMs: r.to }),
        data.listCreditNotes({ fromMs: r.from, toMs: r.to }),
        data.listSupplierBills({ fromMs: r.from, toMs: r.to }),
        data.listSupplierPayments({ fromMs: r.from, toMs: r.to }),
        data.listExpenses({ fromMs: r.from, toMs: r.to }),
        data.listSuppliers(),
      ]);
      const stock = (await Promise.all(stores.map((s) => data.listInventory(s.storeId).then((rows) => rows.map((x) => ({ s, x })))))).flat();
      const gstr = summarizeGstr1(
        [...inv.map((i) => ({ invoiceNo: i.invoiceNo, issuedMs: i.issuedMs, kind: i.kind, buyerGstin: i.buyer.gstin, placeOfSupplyStateCode: i.buyer.placeOfSupplyStateCode, computation: i.computation })), ...cns.map((c) => ({ invoiceNo: c.creditNoteNo, issuedMs: c.issuedMs, kind: 'B2C' as const, buyerGstin: null, placeOfSupplyStateCode: c.buyer.placeOfSupplyStateCode, computation: c.computation, creditNote: true }))],
        { fromMs: r.from, toMs: r.to, b2clThreshold: 2_50_000_00 },
      );
      const p = pnl.data;
      const x = buildXlsx([
        { name: 'Sales register', widths: [20, 12, 8, 24, 16, 10, 12, 10, 10, 10, 10, 12, 12], rows: [['Invoice no', 'Date', 'Type', 'Buyer', 'Buyer GSTIN', 'Place of supply', 'Taxable ₹', 'CGST ₹', 'SGST ₹', 'IGST ₹', 'Cess ₹', 'Total ₹', 'Paid by'], ...inv.map((i) => [i.invoiceNo, fmtDate(i.issuedMs), i.kind, i.buyer.name ?? 'Walk-in', i.buyer.gstin ?? '', stateName(i.buyer.placeOfSupplyStateCode), rupees(i.computation.totals.taxable), rupees(i.computation.totals.cgst), rupees(i.computation.totals.sgst), rupees(i.computation.totals.igst), rupees(i.computation.totals.cess), rupees(i.grandTotal), i.paymentMethod])] },
        { name: 'Credit notes', rows: [['Credit note', 'Date', 'Against invoice', 'Taxable ₹', 'Tax ₹', 'Refund ₹'], ...cns.map((c) => [c.creditNoteNo, fmtDate(c.issuedMs), c.invoiceNo ?? '', rupees(c.computation.totals.taxable), rupees(c.computation.totals.totalTax), rupees(c.grandTotal)])] },
        { name: 'HSN summary', rows: [['HSN', 'GST %', 'Qty', 'Taxable ₹', 'CGST ₹', 'SGST ₹', 'IGST ₹', 'Cess ₹'], ...[...gstr.hsnB2C, ...gstr.hsnB2B].map((h) => [h.hsnCode, h.rate, h.qty, rupees(h.taxable), rupees(h.cgst), rupees(h.sgst), rupees(h.igst), rupees(h.cess)])] },
        { name: 'Purchase register', rows: [['Supplier', 'Bill no', 'Date', 'PO', 'Store', 'Bill total ₹', 'GST ₹'], ...bills.map((b) => [b.supplierName, b.billNo, fmtDate(b.billDateMs), b.poNo ?? '', storeName(b.storeId), rupees(b.amount), rupees(b.taxAmount)])] },
        { name: 'Supplier payments', rows: [['Supplier', 'Date', 'Paid by', 'Reference', 'Amount ₹'], ...pays.map((x) => [x.supplierName, fmtDate(x.paidMs), PAY_METHOD_LABEL[x.method], x.reference ?? '', rupees(x.amount)])] },
        { name: 'Payables', rows: [['Supplier', 'GSTIN', 'Opening ₹', 'Bills ₹', 'Paid ₹', 'You owe ₹'], ...sups.map((s) => [s.name, s.gstin ?? '', rupees(s.openingBalance), rupees(s.billsTotal), rupees(s.paidTotal), rupees(s.balance)])] },
        { name: 'Expenses', rows: [['Date', 'Category', 'Note', 'Store', 'Paid by', 'Amount ₹', 'GST ₹'], ...exps.map((e) => [fmtDate(e.dateMs), EXPENSE_LABEL[e.category], e.note ?? '', storeName(e.storeId), PAY_METHOD_LABEL[e.paidBy], rupees(e.amount), rupees(e.gstAmount)])] },
        { name: 'Stock on hand', rows: [['Store', 'Item', 'HSN', 'On hand', 'Shelf price ₹', 'Stock value at shelf price ₹'], ...stock.map(({ s, x }) => [s.name, x.product.name, x.product.hsnCode, x.onHand, rupees(x.sellingPrice), rupees(Math.round(x.onHand * x.sellingPrice))])] },
        ...(p ? [{ name: 'Profit and loss', rows: [['Line', 'Amount ₹'], ['Sales (before GST)', rupees(p.sales)], ['Returns (credit notes)', -rupees(p.returns)], ['Net sales', rupees(p.netSales)], ['Cost of goods sold', -rupees(p.cogs)], ['Gross profit', rupees(p.grossProfit)], ...p.expensesByCategory.map((e) => [EXPENSE_LABEL[e.category], -rupees(e.amount)] as [string, number]), ['Net profit', rupees(p.netProfit)]] }] : []),
      ]);
      downloadBlob(new Blob([x as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${BRAND.shortName}-books_${fileTag}.xlsx`);
    } catch (e) {
      toast({ tone: 'bad', text: errMsg(e) });
    } finally {
      setBusy(null);
    }
  }
  async function tally() {
    setBusy('tally');
    try {
      const [inv, cns, bills, pays, sups] = await Promise.all([data.listInvoices({ fromMs: r.from, toMs: r.to }), data.listCreditNotes({ fromMs: r.from, toMs: r.to }), data.listSupplierBills({ fromMs: r.from, toMs: r.to }), data.listSupplierPayments({ fromMs: r.from, toMs: r.to }), data.listSuppliers()]);
      const supState = new Map(sups.map((s) => [s.supplierId, s]));
      const sellerState = inv[0]?.sellerSnapshot.stateCode ?? '08';
      const xml = tallyXml(inv[0]?.sellerSnapshot.legalName ?? BRAND.name, {
        sales: [
          ...inv.map((i) => ({ number: i.invoiceNo, dateMs: i.issuedMs, party: i.buyer.name, partyGstin: i.buyer.gstin, taxable: i.computation.totals.taxable, cgst: i.computation.totals.cgst, sgst: i.computation.totals.sgst, igst: i.computation.totals.igst, roundOff: i.computation.totals.roundOff, grandTotal: i.grandTotal, narration: `${i.kind} · ${i.paymentMethod}` })),
          ...cns.map((c) => ({ number: c.creditNoteNo, dateMs: c.issuedMs, party: c.buyer.name, partyGstin: null, taxable: c.computation.totals.taxable, cgst: c.computation.totals.cgst, sgst: c.computation.totals.sgst, igst: c.computation.totals.igst, roundOff: c.computation.totals.roundOff, grandTotal: c.grandTotal, creditNote: true, narration: `Return against ${c.invoiceNo ?? ''}` })),
        ],
        purchases: bills.map((b) => ({ number: b.billNo, dateMs: b.billDateMs, supplier: b.supplierName, supplierGstin: supState.get(b.supplierId)?.gstin ?? null, amount: b.amount, tax: b.taxAmount, interState: (supState.get(b.supplierId)?.stateCode ?? sellerState) !== sellerState, narration: b.poNo ?? '' })),
        payments: pays.map((x) => ({ number: x.paymentId.slice(-8).toUpperCase(), dateMs: x.paidMs, supplier: x.supplierName, amount: x.amount, method: x.method, narration: x.reference ?? '' })),
      });
      downloadBlob(new Blob([xml], { type: 'application/xml' }), `${BRAND.shortName}-tally_${fileTag}.xml`);
    } catch (e) {
      toast({ tone: 'bad', text: errMsg(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-4">
      <Segmented value={period} onChange={setPeriod} options={[{ value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'quarter', label: '3 months' }, { value: 'fy', label: 'This FY' }]} />
      {pnl.loading && !pnl.data ? <Skeleton className="h-64 rounded-2xl" /> : null}
      {pnl.error ? <ErrorNote>{pnl.error}</ErrorNote> : null}
      {pnl.data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Net sales" value={rs(pnl.data.netSales)} />
            <Stat label="Gross profit" value={rs(pnl.data.grossProfit)} sub={`${pnl.data.grossMarginPct}% margin`} />
            <Stat label="Expenses" value={rs(pnl.data.expenses)} />
            <Stat label="Net profit" value={rs(pnl.data.netProfit)} sub={`${pnl.data.netMarginPct}% of sales`} tone="brand" />
          </div>
          <Card className="grid gap-2">
            <CardTitle>Profit and loss · {r.label}</CardTitle>
            <PnlTable p={pnl.data} />
            <p className="text-[12px] text-muted">All figures before GST. GST you collected: {rs(pnl.data.outputGst)}. GST on expenses you can claim: {rs(pnl.data.expenseGst)}. A guide for running the shop — your CA files the returns.</p>
          </Card>
        </>
      ) : null}
      <Card className="grid gap-3">
        <CardTitle>For your accountant</CardTitle>
        <p className="text-[14px] text-muted">{r.label}: sales register, credit notes, HSN summary, purchase register, supplier payments, payables, expenses, stock and profit and loss in one Excel file — or vouchers for Tally.</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!!busy} onClick={excel}>
            <FileSpreadsheet className="size-4" /> {busy === 'xlsx' ? 'Preparing…' : 'Excel workbook'}
          </Button>
          <Button variant="outline" disabled={!!busy} onClick={tally}>
            <Download className="size-4" /> {busy === 'tally' ? 'Preparing…' : 'Tally XML'}
          </Button>
        </div>
        <p className="text-[12px] text-muted">Tally: Gateway → Import → Vouchers, choose the file. Ledgers used: Sales Account, Output/Input CGST, SGST, IGST, Round Off, Cash, Bank Account, Purchase Account and each supplier by name — create or map them once.</p>
      </Card>
    </div>
  );
}

/* ====================================================================== e-way bill */
export function EwayBillButton({ inv }: { inv: InvoiceRow }) {
  const [open, setOpen] = React.useState(false);
  const [km, setKm] = React.useState('10');
  const [vehicle, setVehicle] = React.useState('');
  const [err, setErr] = React.useState<string | null>(null);
  function make() {
    setErr(null);
    try {
      const j = ewayBillJson(
        inv,
        { gstin: inv.sellerSnapshot.gstin, name: inv.sellerSnapshot.legalName, address: inv.sellerSnapshot.address, stateCode: inv.sellerSnapshot.stateCode },
        { gstin: inv.buyer.gstin, name: inv.buyer.name ?? 'Customer', address: inv.buyer.address ?? '', stateCode: inv.buyer.placeOfSupplyStateCode },
        { distanceKm: Number(km), vehicleNo: vehicle },
      );
      downloadBlob(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' }), `ewaybill_${inv.invoiceNo.replace(/\//g, '-')}.json`);
      setOpen(false);
    } catch (e) {
      setErr(errMsg(e));
    }
  }
  return (
    <>
      <Button size="sm" variant={inv.grandTotal > EWAY_THRESHOLD ? 'outline' : 'ghost'} onClick={() => setOpen(true)} title="E-way bill JSON">
        <Truck className="size-4" /> E-way
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={`E-way bill · ${inv.invoiceNo}`} description={inv.grandTotal > EWAY_THRESHOLD ? 'Goods above ₹50,000 moving by road need an e-way bill.' : 'Below ₹50,000 — usually not needed, but you can still make one.'}>
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Vehicle number">
                <Input value={vehicle} onChange={(e) => setVehicle(e.target.value.toUpperCase())} placeholder="RJ14CK4821" maxLength={13} />
              </Field>
              <Field label="Distance (km)">
                <Input inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value.replace(/\D/g, ''))} />
              </Field>
            </div>
            {err ? <ErrorNote>{err}</ErrorNote> : null}
            <Button onClick={make}>
              <Download className="size-4" /> Download JSON for the portal
            </Button>
            <p className="text-[12px] text-muted">Upload at ewaybillgst.gov.in → e-Waybill → Generate Bulk. The portal checks the rules and gives the e-way bill number.</p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
