'use client';
import * as React from 'react';
import { CalendarDays, Clock, Megaphone, Pencil, Percent, Plus, Ticket, Trash2 } from 'lucide-react';
import {
  CATEGORY_LABELS,
  couponTerms,
  DEFAULT_STORE_HOURS,
  FESTIVAL_THEME_IDS,
  FESTIVAL_THEMES,
  hhmm,
  istDayKey,
  istDayStartMs,
  normaliseCouponCode,
  promoState,
  type Banner,
  type CouponKind,
  type FestivalTheme,
} from '@pansari/shared';
import { ErrorNote, useToast } from '@/components/common';
import { BannerCard } from '@/components/engage';
import { PageHead, useSeller } from '@/components/seller';
import { Badge, Button, Card, CardTitle, Dialog, DialogContent, EmptyState, Field, Input, Segmented, Select, Skeleton } from '@/components/ui';
import { useData, useResource } from '@/lib/data/provider';
import type { Coupon, PromoKind, SaleEvent } from '@/lib/data/types';
import { cn, errMsg, rs, toPaise as toPaiseOrNull } from '@/lib/utils';

const toPaise = (v: string) => toPaiseOrNull(v) ?? 0;

const DAY = 86_400_000;
const today = () => istDayKey(Date.now());
const plusDays = (key: string, n: number) => istDayKey(istDayStartMs(key) + n * DAY + 12 * 3_600_000);
const toRange = (from: string, to: string) => ({ startsMs: istDayStartMs(from), endsMs: istDayStartMs(to) + DAY });
const fromRange = (startsMs: number, endsMs: number) => ({ from: istDayKey(startsMs), to: istDayKey(endsMs - 1) });
const dateText = (startsMs: number, endsMs: number) => {
  const f = (ms: number) => new Date(ms + 330 * 60_000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${f(startsMs)} – ${f(endsMs - 1)}`;
};
const STATE: Record<ReturnType<typeof promoState>, { label: string; tone: 'good' | 'warn' | 'neutral' | 'bad' }> = {
  LIVE: { label: 'Showing now', tone: 'good' },
  SCHEDULED: { label: 'Starts later', tone: 'warn' },
  ENDED: { label: 'Ended', tone: 'neutral' },
  OFF: { label: 'Switched off', tone: 'bad' },
};

function OnOff({ on, onChange, busy }: { on: boolean; onChange: (v: boolean) => void; busy?: boolean }) {
  return (
    <button role="switch" aria-checked={on} disabled={busy} onClick={() => onChange(!on)} className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50', on ? 'bg-leaf' : 'bg-line')} aria-label={on ? 'Switch off' : 'Switch on'}>
      <span className={cn('absolute top-0.5 size-6 rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-0.5')} />
    </button>
  );
}

type BannerForm = { bannerId?: string; placement: 'HOME' | 'POPUP'; theme: FestivalTheme; title: string; subtitle: string; ctaLabel: string; targetKind: '' | 'category' | 'coupon'; category: string; code: string; from: string; to: string; storeId: string; sort: string; notify: boolean };
type SaleForm = { saleId?: string; name: string; percent: string; scope: 'category' | 'products'; category: string; productIds: string[]; from: string; to: string };
type CouponForm = { code: string; title: string; kind: CouponKind; value: string; maxDiscount: string; minOrder: string; firstOrderOnly: boolean; perUserLimit: string; totalLimit: string; visible: boolean; from: string; to: string; notify: boolean; editing: boolean };

export default function OffersPage() {
  const data = useData();
  const toast = useToast();
  const { stores, storeId, store, isOwner } = useSeller();
  const promos = useResource(() => data.listPromos(), [data]);
  const products = useResource(() => data.listProducts(), [data]);
  const [tab, setTab] = React.useState<'banners' | 'sales' | 'coupons' | 'hours'>('banners');
  const [bForm, setBForm] = React.useState<BannerForm | null>(null);
  const [sForm, setSForm] = React.useState<SaleForm | null>(null);
  const [cForm, setCForm] = React.useState<CouponForm | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [hours, setHours] = React.useState({ open: '07:00', close: '22:00' });
  const now = Date.now();

  React.useEffect(() => {
    const h = store?.hours ?? DEFAULT_STORE_HOURS;
    const t = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    setHours({ open: t(h.openMin), close: t(h.closeMin) });
  }, [store?.storeId, store?.hours]);

  if (!isOwner) return <EmptyState title="Only the shop owner manages offers" />;

  const b = promos.data?.banners ?? [];
  const sl = promos.data?.sales ?? [];
  const cp = promos.data?.coupons ?? [];
  const cats = Object.entries(CATEGORY_LABELS);

  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    setErr(null);
    try {
      await fn();
      toast({ tone: 'good', text: ok });
      promos.reload();
      return true;
    } catch (e) {
      setErr(errMsg(e));
      toast({ tone: 'bad', text: errMsg(e) });
      return false;
    } finally {
      setBusy(null);
    }
  }
  const toggle = (kind: PromoKind, id: string, on: boolean) => run(`${kind}:${id}`, () => data.setPromoActive(kind, id, on), on ? 'Switched on — customers see it now' : 'Switched off — hidden from customers');
  const remove = (kind: PromoKind, id: string, what: string) => {
    if (!window.confirm(`Delete ${what}? You can switch it off instead to keep it for next year.`)) return;
    void run(`${kind}:${id}`, () => data.deletePromo(kind, id), 'Deleted');
  };

  const newBanner = (theme: FestivalTheme, placement: 'HOME' | 'POPUP' = 'HOME') => {
    const th = FESTIVAL_THEMES[theme];
    setErr(null);
    setBForm({ placement, theme, title: th.title, subtitle: th.subtitle, ctaLabel: 'Shop now', targetKind: '', category: 'pooja', code: cp[0]?.code ?? '', from: today(), to: plusDays(today(), 7), storeId: '', sort: '10', notify: false });
  };
  const editBanner = (x: Banner) => {
    setErr(null);
    setBForm({ bannerId: x.bannerId, placement: x.placement, theme: x.theme, title: x.title, subtitle: x.subtitle ?? '', ctaLabel: x.ctaLabel ?? '', targetKind: x.target?.kind === 'product' ? '' : (x.target?.kind ?? ''), category: x.target?.kind === 'category' ? x.target.category : 'pooja', code: x.target?.kind === 'coupon' ? x.target.code : '', ...fromRange(x.startsMs, x.endsMs), storeId: x.storeId ?? '', sort: String(x.sort), notify: false });
  };
  const bannerPreview = (f: BannerForm): Banner => ({ bannerId: 'preview', vendorId: '', storeId: null, placement: f.placement, theme: f.theme, title: f.title || 'Your title', subtitle: f.subtitle || null, ctaLabel: f.ctaLabel || null, target: f.targetKind === 'category' ? { kind: 'category', category: f.category } : f.targetKind === 'coupon' ? { kind: 'coupon', code: f.code } : null, startsMs: 0, endsMs: 0, active: true, sort: 0, createdMs: 0 });

  async function saveBanner() {
    if (!bForm) return;
    const f = bForm;
    const ok = await run('banner-save', () => data.saveBanner({ bannerId: f.bannerId, placement: f.placement, theme: f.theme, title: f.title, subtitle: f.subtitle, ctaLabel: f.ctaLabel || null, target: f.targetKind === 'category' ? { kind: 'category', category: f.category } : f.targetKind === 'coupon' ? { kind: 'coupon', code: f.code } : null, ...toRange(f.from, f.to), storeId: f.storeId || null, sort: Number(f.sort) || 100, notify: f.notify }), f.bannerId ? 'Banner updated' : 'Banner added');
    if (ok) setBForm(null);
  }
  async function saveSale() {
    if (!sForm) return;
    const f = sForm;
    const ok = await run('sale-save', () => data.saveSale({ saleId: f.saleId, name: f.name, percentOff: Number(f.percent), category: f.scope === 'category' ? f.category : null, productIds: f.scope === 'products' ? f.productIds : [], ...toRange(f.from, f.to) }), f.saleId ? 'Sale updated' : 'Sale prices are live');
    if (ok) setSForm(null);
  }
  async function saveCoupon() {
    if (!cForm) return;
    const f = cForm;
    const pct = f.kind === 'PERCENT';
    const ok = await run('coupon-save', () => data.saveCoupon({ code: f.code, title: f.title, kind: f.kind, value: f.kind === 'FREE_DELIVERY' ? 0 : pct ? Number(f.value) : toPaise(f.value), maxDiscount: pct && f.maxDiscount ? toPaise(f.maxDiscount) : 0, minOrder: f.minOrder ? toPaise(f.minOrder) : 0, firstOrderOnly: f.firstOrderOnly, perUserLimit: Number(f.perUserLimit) || 0, totalLimit: Number(f.totalLimit) || 0, visible: f.visible, ...toRange(f.from, f.to), notify: f.notify }), f.editing ? 'Coupon updated' : 'Coupon created');
    if (ok) setCForm(null);
  }

  return (
    <>
      <PageHead title="Offers & festivals" sub="Festival banners, the once-a-day popup, sale prices and coupon codes. Switch any of them off in one tap — they also hide by themselves after the end date." />

      <Segmented
        value={tab}
        onChange={setTab}
        className="mb-4"
        options={[
          { value: 'banners', label: 'Banners & popup' },
          { value: 'sales', label: 'Sale prices' },
          { value: 'coupons', label: 'Coupons' },
          { value: 'hours', label: 'Store hours' },
        ]}
      />
      {err && !bForm && !sForm && !cForm ? <ErrorNote>{err}</ErrorNote> : null}
      {promos.loading && !promos.data ? <Skeleton className="h-64" /> : null}

      {tab === 'banners' ? (
        <div className="grid gap-4">
          <Card className="grid gap-3">
            <CardTitle className="flex items-center gap-2">
              <Megaphone className="size-5 text-kum" /> Start a festival in one tap
            </CardTitle>
            <p className="-mt-2 text-sm text-muted">Pick a festival — the colours, title and a week of dates are filled in. Change anything before saving.</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {FESTIVAL_THEME_IDS.map((t) => {
                const th = FESTIVAL_THEMES[t];
                return (
                  <button key={t} onClick={() => newBanner(t)} className="rounded-2xl p-3 text-left text-[13px] font-bold transition-transform hover:scale-[1.02]" style={{ background: th.bg, color: th.fg }}>
                    <span className="block text-[10px] uppercase tracking-wide" style={{ color: th.accent }}>
                      {th.label}
                    </span>
                    {th.title}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => newBanner('sale', 'POPUP')}>
                <Plus className="size-4" /> New once-a-day popup
              </Button>
            </div>
          </Card>

          {b.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {b.map((x) => {
                const st = STATE[promoState(x, now)];
                return (
                  <Card key={x.bannerId} className="grid gap-3">
                    <BannerCard b={{ ...x, target: null }} className="min-h-[110px]" />
                    <div className="flex flex-wrap items-center gap-2 text-[13px]">
                      <Badge tone={st.tone}>{st.label}</Badge>
                      <Badge>{x.placement === 'POPUP' ? 'Popup · once a day' : 'Home banner'}</Badge>
                      <span className="flex items-center gap-1 text-muted">
                        <CalendarDays className="size-3.5" /> {dateText(x.startsMs, x.endsMs)}
                      </span>
                      {x.storeId ? <span className="text-muted">· {stores.find((s) => s.storeId === x.storeId)?.name ?? x.storeId}</span> : <span className="text-muted">· all stores</span>}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-semibold">
                        <OnOff on={x.active} busy={busy === `banner:${x.bannerId}`} onChange={(v) => void toggle('banner', x.bannerId, v)} /> {x.active ? 'On' : 'Off'}
                      </div>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="sm" onClick={() => editBanner(x)}>
                          <Pencil className="size-4" /> Edit
                        </Button>
                        <Button variant="ghost" size="sm" className="text-danger" onClick={() => remove('banner', x.bannerId, `“${x.title}”`)}>
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          ) : promos.data ? (
            <EmptyState title="No banners yet">Pick a festival above to add your first one.</EmptyState>
          ) : null}
        </div>
      ) : null}

      {tab === 'sales' ? (
        <div className="grid gap-3">
          <div>
            <Button onClick={() => (setErr(null), setSForm({ name: 'Festival sale', percent: '10', scope: 'category', category: 'dry', productIds: [], from: today(), to: plusDays(today(), 7) }))}>
              <Percent className="size-4" /> New sale
            </Button>
          </div>
          {sl.map((x) => {
            const st = STATE[promoState(x, now)];
            return (
              <Card key={x.saleId} className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-lg font-extrabold">{x.percentOff}% off</span>
                    <span className="font-bold">{x.name}</span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <div className="text-[13px] text-muted">
                    {x.category ? `All of ${CATEGORY_LABELS[x.category as keyof typeof CATEGORY_LABELS] ?? x.category}` : `${x.productIds.length} product${x.productIds.length === 1 ? '' : 's'}`} · {dateText(x.startsMs, x.endsMs)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <OnOff on={x.active} busy={busy === `sale:${x.saleId}`} onChange={(v) => void toggle('sale', x.saleId, v)} />
                  <Button variant="ghost" size="sm" onClick={() => (setErr(null), setSForm({ saleId: x.saleId, name: x.name, percent: String(x.percentOff), scope: x.category ? 'category' : 'products', category: x.category ?? 'dry', productIds: x.productIds, ...fromRange(x.startsMs, x.endsMs) }))}>
                    <Pencil className="size-4" />
                  </Button>
                  <Button variant="ghost" size="sm" className="text-danger" onClick={() => remove('sale', x.saleId, `the ${x.name}`)}>
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </Card>
            );
          })}
          {promos.data && !sl.length ? <EmptyState title="No sales yet">A sale shows the struck-through price on the shop and bills the lower price on the GST invoice.</EmptyState> : null}
        </div>
      ) : null}

      {tab === 'coupons' ? (
        <div className="grid gap-3">
          <div>
            <Button onClick={() => (setErr(null), setCForm({ code: '', title: '', kind: 'FLAT', value: '50', maxDiscount: '', minOrder: '299', firstOrderOnly: false, perUserLimit: '1', totalLimit: '', visible: true, from: today(), to: plusDays(today(), 30), notify: false, editing: false }))}>
              <Ticket className="size-4" /> New coupon
            </Button>
          </div>
          {cp.map((x) => {
            const st = STATE[promoState(x, now)];
            return (
              <Card key={x.code} className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg border border-dashed border-kum px-2 py-0.5 font-mono font-extrabold text-kum">{x.code}</span>
                    <span className="font-bold">{x.title}</span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                    {!x.visible ? <Badge>Hidden code</Badge> : null}
                  </div>
                  <div className="text-[13px] text-muted">
                    {couponTerms(x)} · used {x.usedCount}
                    {x.totalLimit ? ` of ${x.totalLimit}` : ''} times · {dateText(x.startsMs, x.endsMs)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <OnOff on={x.active} busy={busy === `coupon:${x.code}`} onChange={(v) => void toggle('coupon', x.code, v)} />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      (setErr(null),
                      setCForm({ code: x.code, title: x.title, kind: x.kind, value: x.kind === 'PERCENT' ? String(x.value) : String(x.value / 100), maxDiscount: x.maxDiscount ? String(x.maxDiscount / 100) : '', minOrder: x.minOrder ? String(x.minOrder / 100) : '', firstOrderOnly: x.firstOrderOnly, perUserLimit: String(x.perUserLimit), totalLimit: x.totalLimit ? String(x.totalLimit) : '', visible: x.visible, ...fromRange(x.startsMs, x.endsMs), notify: false, editing: true }))
                    }
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button variant="ghost" size="sm" className="text-danger" onClick={() => remove('coupon', x.code, `code ${x.code}`)}>
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </Card>
            );
          })}
          {promos.data && !cp.length ? <EmptyState title="No coupons yet" /> : null}
        </div>
      ) : null}

      {tab === 'hours' ? (
        <Card className="grid max-w-lg gap-3">
          <CardTitle className="flex items-center gap-2">
            <Clock className="size-5 text-kum" /> Delivery hours · {store?.name}
          </CardTitle>
          <p className="-mt-2 text-sm text-muted">Outside these hours customers can still order, for a 1-hour delivery slot. {store?.hours ? '' : 'No hours set yet — the store takes orders any time.'}</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Opens at">
              <Input type="time" value={hours.open} onChange={(e) => setHours((h) => ({ ...h, open: e.target.value }))} />
            </Field>
            <Field label="Closes at">
              <Input type="time" value={hours.close} onChange={(e) => setHours((h) => ({ ...h, close: e.target.value }))} />
            </Field>
          </div>
          <Button
            disabled={busy === 'hours' || !storeId}
            onClick={() => {
              const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
              void run('hours', () => data.setStoreHours(storeId!, { openMin: m(hours.open), closeMin: m(hours.close) }), `Hours saved: ${hhmm(m(hours.open))} – ${hhmm(m(hours.close))}`);
            }}
          >
            Save hours
          </Button>
        </Card>
      ) : null}

      {/* ---------------- banner dialog */}
      <Dialog open={!!bForm} onOpenChange={(o) => !o && setBForm(null)}>
        {bForm ? (
          <DialogContent title={bForm.bannerId ? 'Edit banner' : bForm.placement === 'POPUP' ? 'New popup' : 'New festival banner'} wide>
            <BannerCard b={bannerPreview(bForm)} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Shows as">
                <Select value={bForm.placement} onChange={(e) => setBForm({ ...bForm, placement: e.target.value as 'HOME' | 'POPUP' })}>
                  <option value="HOME">Banner on the shop home</option>
                  <option value="POPUP">Popup, once a day per customer</option>
                </Select>
              </Field>
              <Field label="Festival colours">
                <Select value={bForm.theme} onChange={(e) => setBForm({ ...bForm, theme: e.target.value as FestivalTheme })}>
                  {FESTIVAL_THEME_IDS.map((t) => (
                    <option key={t} value={t}>
                      {FESTIVAL_THEMES[t].label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Title">
                <Input value={bForm.title} maxLength={60} onChange={(e) => setBForm({ ...bForm, title: e.target.value })} />
              </Field>
              <Field label="Line under the title">
                <Input value={bForm.subtitle} maxLength={120} onChange={(e) => setBForm({ ...bForm, subtitle: e.target.value })} />
              </Field>
              <Field label="Button opens">
                <Select value={bForm.targetKind} onChange={(e) => setBForm({ ...bForm, targetKind: e.target.value as BannerForm['targetKind'] })}>
                  <option value="">Nothing (just a banner)</option>
                  <option value="category">A category</option>
                  <option value="coupon">The cart with a coupon code</option>
                </Select>
              </Field>
              {bForm.targetKind === 'category' ? (
                <Field label="Category">
                  <Select value={bForm.category} onChange={(e) => setBForm({ ...bForm, category: e.target.value })}>
                    {cats.map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : bForm.targetKind === 'coupon' ? (
                <Field label="Coupon code">
                  <Input value={bForm.code} onChange={(e) => setBForm({ ...bForm, code: normaliseCouponCode(e.target.value) })} list="px-codes" />
                  <datalist id="px-codes">
                    {cp.map((c) => (
                      <option key={c.code} value={c.code} />
                    ))}
                  </datalist>
                </Field>
              ) : (
                <div />
              )}
              {bForm.targetKind ? (
                <Field label="Button text">
                  <Input value={bForm.ctaLabel} maxLength={24} onChange={(e) => setBForm({ ...bForm, ctaLabel: e.target.value })} />
                </Field>
              ) : null}
              <Field label="Stores">
                <Select value={bForm.storeId} onChange={(e) => setBForm({ ...bForm, storeId: e.target.value })}>
                  <option value="">All stores</option>
                  {stores.map((s) => (
                    <option key={s.storeId} value={s.storeId}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="From">
                <Input type="date" value={bForm.from} onChange={(e) => setBForm({ ...bForm, from: e.target.value })} />
              </Field>
              <Field label="Until (last day)">
                <Input type="date" value={bForm.to} onChange={(e) => setBForm({ ...bForm, to: e.target.value })} />
              </Field>
              <Field label="Order (lower shows first)">
                <Input inputMode="numeric" value={bForm.sort} onChange={(e) => setBForm({ ...bForm, sort: e.target.value.replace(/\D/g, '') })} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={bForm.notify} onChange={(e) => setBForm({ ...bForm, notify: e.target.checked })} /> Also send it to customers&apos; phones as a notification
            </label>
            {err ? <ErrorNote>{err}</ErrorNote> : null}
            <Button size="lg" disabled={busy === 'banner-save'} onClick={saveBanner}>
              {bForm.bannerId ? 'Save banner' : 'Add banner'}
            </Button>
          </DialogContent>
        ) : null}
      </Dialog>

      {/* ---------------- sale dialog */}
      <Dialog open={!!sForm} onOpenChange={(o) => !o && setSForm(null)}>
        {sForm ? (
          <DialogContent title={sForm.saleId ? 'Edit sale' : 'New sale'} description="Customers see the struck-through price; the GST bill uses the sale price.">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name">
                <Input value={sForm.name} maxLength={60} onChange={(e) => setSForm({ ...sForm, name: e.target.value })} />
              </Field>
              <Field label="Percent off">
                <Input inputMode="numeric" value={sForm.percent} onChange={(e) => setSForm({ ...sForm, percent: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
              </Field>
              <Field label="On">
                <Select value={sForm.scope} onChange={(e) => setSForm({ ...sForm, scope: e.target.value as SaleForm['scope'] })}>
                  <option value="category">A whole category</option>
                  <option value="products">Chosen products</option>
                </Select>
              </Field>
              {sForm.scope === 'category' ? (
                <Field label="Category">
                  <Select value={sForm.category} onChange={(e) => setSForm({ ...sForm, category: e.target.value })}>
                    {cats.map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <div />
              )}
              <Field label="From">
                <Input type="date" value={sForm.from} onChange={(e) => setSForm({ ...sForm, from: e.target.value })} />
              </Field>
              <Field label="Until (last day)">
                <Input type="date" value={sForm.to} onChange={(e) => setSForm({ ...sForm, to: e.target.value })} />
              </Field>
            </div>
            {sForm.scope === 'products' ? (
              <div className="max-h-56 overflow-y-auto rounded-2xl border border-line p-2">
                {(products.data ?? [])
                  .filter((p) => p.complianceStatus === 'APPROVED')
                  .map((p) => (
                    <label key={p.productId} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
                      <input
                        type="checkbox"
                        checked={sForm.productIds.includes(p.productId)}
                        onChange={(e) => setSForm({ ...sForm, productIds: e.target.checked ? [...sForm.productIds, p.productId] : sForm.productIds.filter((x) => x !== p.productId) })}
                      />
                      {p.name}
                    </label>
                  ))}
              </div>
            ) : null}
            {err ? <ErrorNote>{err}</ErrorNote> : null}
            <Button size="lg" disabled={busy === 'sale-save'} onClick={saveSale}>
              {sForm.saleId ? 'Save sale' : 'Start sale'}
            </Button>
          </DialogContent>
        ) : null}
      </Dialog>

      {/* ---------------- coupon dialog */}
      <Dialog open={!!cForm} onOpenChange={(o) => !o && setCForm(null)}>
        {cForm ? (
          <DialogContent title={cForm.editing ? `Edit ${cForm.code}` : 'New coupon'} wide>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Code" hint="4–15 letters or digits, e.g. DIWALI100">
                <Input value={cForm.code} disabled={cForm.editing} onChange={(e) => setCForm({ ...cForm, code: normaliseCouponCode(e.target.value) })} className="font-mono uppercase" />
              </Field>
              <Field label="Offer line customers see">
                <Input value={cForm.title} maxLength={60} placeholder="₹50 off your order" onChange={(e) => setCForm({ ...cForm, title: e.target.value })} />
              </Field>
              <Field label="Type">
                <Select value={cForm.kind} onChange={(e) => setCForm({ ...cForm, kind: e.target.value as CouponKind })}>
                  <option value="FLAT">Flat ₹ off</option>
                  <option value="PERCENT">Percent off</option>
                  <option value="FREE_DELIVERY">Free delivery</option>
                </Select>
              </Field>
              {cForm.kind !== 'FREE_DELIVERY' ? (
                <Field label={cForm.kind === 'PERCENT' ? 'Percent off' : 'Rupees off'}>
                  <Input inputMode="decimal" value={cForm.value} onChange={(e) => setCForm({ ...cForm, value: e.target.value })} />
                </Field>
              ) : (
                <div />
              )}
              {cForm.kind === 'PERCENT' ? (
                <Field label="Largest discount (₹, optional)">
                  <Input inputMode="decimal" value={cForm.maxDiscount} onChange={(e) => setCForm({ ...cForm, maxDiscount: e.target.value })} />
                </Field>
              ) : null}
              <Field label="Minimum order (₹)">
                <Input inputMode="decimal" value={cForm.minOrder} onChange={(e) => setCForm({ ...cForm, minOrder: e.target.value })} />
              </Field>
              <Field label="Uses per customer" hint="0 = no limit">
                <Input inputMode="numeric" value={cForm.perUserLimit} onChange={(e) => setCForm({ ...cForm, perUserLimit: e.target.value.replace(/\D/g, '') })} />
              </Field>
              <Field label="Total uses (optional)">
                <Input inputMode="numeric" value={cForm.totalLimit} onChange={(e) => setCForm({ ...cForm, totalLimit: e.target.value.replace(/\D/g, '') })} />
              </Field>
              <Field label="From">
                <Input type="date" value={cForm.from} onChange={(e) => setCForm({ ...cForm, from: e.target.value })} />
              </Field>
              <Field label="Until (last day)">
                <Input type="date" value={cForm.to} onChange={(e) => setCForm({ ...cForm, to: e.target.value })} />
              </Field>
            </div>
            <div className="grid gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={cForm.firstOrderOnly} onChange={(e) => setCForm({ ...cForm, firstOrderOnly: e.target.checked })} /> First order only
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={cForm.visible} onChange={(e) => setCForm({ ...cForm, visible: e.target.checked })} /> Show in the cart&apos;s offer list (untick for a secret code you share on WhatsApp)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={cForm.notify} onChange={(e) => setCForm({ ...cForm, notify: e.target.checked })} /> Send it to customers&apos; phones as a notification
              </label>
            </div>
            {cForm.kind === 'FLAT' && cForm.value && cForm.minOrder ? <p className="text-[13px] text-muted">Customers get {rs(toPaise(cForm.value))} off orders above {rs(toPaise(cForm.minOrder))}.</p> : null}
            {err ? <ErrorNote>{err}</ErrorNote> : null}
            <Button size="lg" disabled={busy === 'coupon-save'} onClick={saveCoupon}>
              {cForm.editing ? 'Save coupon' : 'Create coupon'}
            </Button>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
