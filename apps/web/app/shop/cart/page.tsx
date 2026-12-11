'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Banknote, Bike, CalendarClock, CreditCard, HeartHandshake, Loader2, MapPin, ShieldCheck, Smartphone, Ticket, Wallet, X } from 'lucide-react';
import { COD_LIMIT, couponTerms, DEFAULT_STORE_HOURS, deliverySlots, MIN_ORDER_VALUE, normaliseCouponCode, storeOpenAt, TIP_OPTIONS, type OnlinePaymentMethod } from '@pansari/shared';
import { PriceTag, unitPrice } from '@/components/engage';
import type { CartQuote } from '@/lib/data/types';
import { Input } from '@/components/ui';
import { ErrorNote, useToast } from '@/components/common';
import { QtyButton, deliveryText, useShop } from '@/components/shop';
import { Button, Card, CardTitle, EmptyState } from '@/components/ui';
import { useData } from '@/lib/data/provider';
import { productArtUrl } from '@/lib/data/types';
import { cn, errMsg, rs } from '@/lib/utils';
import { BRAND } from '@pansari/shared';

const METHODS: { id: OnlinePaymentMethod; label: string; sub: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'UPI_INTENT', label: 'UPI', sub: 'GPay, PhonePe, Paytm, BHIM', icon: Smartphone },
  { id: 'CARD', label: 'Card', sub: 'Debit or credit card', icon: CreditCard },
  { id: 'WALLET', label: BRAND.walletName, sub: 'Refunds and added money', icon: Wallet },
  { id: 'COD', label: 'Cash on delivery', sub: `Up to ${rs(COD_LIMIT)}`, icon: Banknote },
];

function CartInner() {
  const shop = useShop();
  const data = useData();
  const toast = useToast();
  const router = useRouter();
  const methods = data.onlinePayments ? METHODS : METHODS.filter((m) => m.id === 'COD' || m.id === 'WALLET');
  const [method, setMethod] = React.useState<OnlinePaymentMethod>(data.onlinePayments ? 'UPI_INTENT' : 'COD');
  const [simulate, setSimulate] = React.useState<'success' | 'fail'>('success');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const d = deliveryText(shop.check, shop.checking);
  const wallet = shop.profile?.walletBalance ?? 0;
  const params = useSearchParams();
  const [codeInput, setCodeInput] = React.useState('');
  const [code, setCode] = React.useState<string | null>(null);
  const [tip, setTip] = React.useState(0);
  const [when, setWhen] = React.useState<'now' | 'slot'>('now');
  const [slotKey, setSlotKey] = React.useState('');
  const [quote, setQuote] = React.useState<CartQuote | null>(null);
  const [quoting, setQuoting] = React.useState(false);
  React.useEffect(() => {
    let c = params.get('code');
    try {
      c ||= localStorage.getItem('px-cart-code');
      localStorage.removeItem('px-cart-code');
    } catch {}
    if (c) {
      setCode(normaliseCouponCode(c));
      setCodeInput(normaliseCouponCode(c));
    }
  }, [params]);
  const hours = shop.promos?.hours ?? null;
  const closed = !!hours && !storeOpenAt(hours, Date.now());
  const slots = React.useMemo(() => deliverySlots(hours ?? DEFAULT_STORE_HOURS, Date.now()), [hours]);
  React.useEffect(() => {
    if (closed) setWhen('slot');
  }, [closed]);
  const slot = when === 'slot' ? slots.find((x) => String(x.startMs) === slotKey) ?? slots[0] ?? null : null;
  const items = shop.lines.map((l) => ({ productId: l.row.productId, qty: l.qty }));
  const itemsKey = JSON.stringify(items);
  const canQuote = shop.isCustomer && !!shop.address && !!shop.check?.serviceable && !!shop.storeId && items.length > 0;
  React.useEffect(() => {
    if (!canQuote) {
      setQuote(null);
      return;
    }
    let alive = true;
    setQuoting(true);
    const t = setTimeout(() => {
      data
        .quoteOrder({ addressId: shop.address!.id, storeId: shop.storeId!, items, paymentMethod: method, couponCode: code, tip })
        .then((q) => alive && setQuote(q))
        .catch(() => alive && setQuote(null))
        .finally(() => alive && setQuoting(false));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [canQuote, itemsKey, code, tip, method, shop.address?.id, shop.storeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const payable = quote?.payable ?? shop.total + tip;
  const methodBlocked = (m: OnlinePaymentMethod) => (m === 'COD' && payable > COD_LIMIT ? `Above ${rs(COD_LIMIT)}` : m === 'WALLET' && wallet < payable ? `Balance ${rs(wallet)}` : null);

  async function place() {
    if (!shop.address || !shop.storeId) return;
    setBusy(true);
    setErr(null);
    try {
      if (data.onlineCheckout === 'link' && (method === 'UPI_INTENT' || method === 'CARD')) {
        // Live payments: pay on Razorpay's page; the order is placed when the payment arrives (/shop/pay).
        const p = await data.startOnlinePayment({ addressId: shop.address.id, storeId: shop.storeId, items, paymentMethod: method, couponCode: quote?.couponCode ?? null, tip, slot: slot ? { startMs: slot.startMs, endMs: slot.endMs } : null, payable });
        try {
          sessionStorage.setItem('px-pay-session', p.sessionId);
        } catch {}
        window.location.href = p.url;
        return;
      }
      const r = await data.placeOrder({ addressId: shop.address.id, storeId: shop.storeId, items, paymentMethod: method, simulateOutcome: method === 'UPI_INTENT' || method === 'CARD' ? simulate : undefined, couponCode: quote?.couponCode ?? null, tip, slot: slot ? { startMs: slot.startMs, endMs: slot.endMs } : null });
      shop.clearCart();
      shop.reloadCatalog();
      shop.reloadProfile();
      toast({ tone: 'good', text: `Order placed · ${rs(r.grandTotal + tip)}` });
      router.push(`/shop/orders/view?id=${r.orderId}&new=1`);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'STORE_CHANGED') shop.reloadCatalog();
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  if (!shop.lines.length) {
    return (
      <main className="mx-auto max-w-xl px-4 pt-6">
        <EmptyState title="Your cart is empty">
          <Link href="/shop" className="font-bold text-kum underline">
            Start shopping
          </Link>
        </EmptyState>
      </main>
    );
  }

  const blocked = methodBlocked(method);
  const canPlace = shop.isCustomer && !!shop.address && !!shop.check?.serviceable && shop.itemsTotal >= MIN_ORDER_VALUE && !blocked && (when === 'now' || !!slot);

  return (
    <main className="mx-auto grid max-w-5xl gap-4 px-4 pt-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="grid content-start gap-4">
        <Card className="flex items-center gap-3">
          <span className={cn('grid size-11 place-items-center rounded-xl', d.tone === 'good' ? 'bg-leaf/15 text-leaf' : 'bg-danger/10 text-danger')}>
            <Bike className="size-6" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="font-extrabold">{d.title}</div>
            <div className="text-[13px] text-muted">
              {shop.lines.length} product{shop.lines.length === 1 ? '' : 's'} from {shop.check?.storeName ?? 'the store'}
            </div>
          </div>
        </Card>

        <Card className="grid gap-0 p-0 sm:p-0">
          <ul className="divide-y divide-line">
            {shop.lines.map(({ row, qty }) => (
              <li key={row.productId} className="flex items-center gap-3 px-4 py-3">
                <Thumb id={row.productId} />
                <div className="min-w-0 flex-1">
                  <div className="font-bold leading-snug">{row.product.name}</div>
                  <div className="text-[13px] text-muted">
                    {row.product.netQuantity}
                    {row.saleName ? <span className="ml-1 rounded bg-leaf/15 px-1 text-[11px] font-bold text-leaf">{row.salePercent}% off · {row.saleName}</span> : null}
                  </div>
                  <PriceTag r={row} size="sm" />
                </div>
                <QtyButton row={row} />
                <div className="num w-20 text-right font-bold">{rs(unitPrice(row) * qty)}</div>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="grid gap-3">
          <div className="flex items-center justify-between">
            <CardTitle>Delivery address</CardTitle>
            {shop.isCustomer ? (
              <button onClick={shop.openLocation} className="text-sm font-bold text-kum">
                {shop.address ? 'Change' : 'Add'}
              </button>
            ) : null}
          </div>
          {!shop.ready ? null : !shop.isCustomer ? (
            <div className="grid gap-2">
              <p className="text-sm text-muted">{shop.user ? 'You are signed in with a shop account. Sign in with a customer number to order.' : 'Sign in with your mobile number to save your address and place the order.'}</p>
              <Button asChild size="lg">
                <Link href="/login?next=/shop/cart">Sign in to continue</Link>
              </Button>
            </div>
          ) : shop.address ? (
            <div className="flex items-start gap-3">
              <MapPin className="mt-0.5 size-5 shrink-0 text-kum" />
              <div className="text-sm">
                <div className="font-bold">{shop.address.label}</div>
                <div className="text-muted">
                  {shop.address.line1}
                  {shop.address.line2 ? `, ${shop.address.line2}` : ''}, {shop.address.city} {shop.address.pincode}
                </div>
                {shop.check && !shop.check.serviceable ? <div className="mt-1 font-semibold text-danger">We don&apos;t deliver here yet.</div> : null}
              </div>
            </div>
          ) : (
            <Button variant="outline" onClick={shop.openLocation}>
              <MapPin className="size-4" /> Add delivery address
            </Button>
          )}
        </Card>

        <Card className="grid gap-3">
          <CardTitle className="flex items-center gap-2">
            <CalendarClock className="size-5 text-kum" /> Delivery time
          </CardTitle>
          {closed ? <p className="-mt-1 text-[13px] font-semibold text-warn">The store is closed now — pick a slot and we will deliver then.</p> : null}
          <div className="grid grid-cols-2 gap-2">
            <button disabled={closed} onClick={() => setWhen('now')} className={cn('rounded-2xl border p-3 text-left disabled:opacity-50', when === 'now' ? 'border-kum bg-kum/5' : 'border-line')}>
              <span className="block font-bold">Now</span>
              <span className="text-[13px] text-muted">{shop.check?.etaMinutes ? `In about ${shop.check.etaMinutes} min` : 'As soon as possible'}</span>
            </button>
            <button onClick={() => setWhen('slot')} className={cn('rounded-2xl border p-3 text-left', when === 'slot' ? 'border-kum bg-kum/5' : 'border-line')}>
              <span className="block font-bold">Schedule</span>
              <span className="text-[13px] text-muted">Pick a 1-hour slot</span>
            </button>
          </div>
          {when === 'slot' ? (
            slots.length ? (
              <select aria-label="Delivery slot" value={slot ? String(slot.startMs) : ''} onChange={(e) => setSlotKey(e.target.value)} className="h-11 rounded-xl border border-line bg-surface px-3 text-[15px]">
                {slots.map((x) => (
                  <option key={x.startMs} value={String(x.startMs)}>
                    {x.label}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-sm text-muted">No slots left today or tomorrow.</p>
            )
          ) : null}
        </Card>

        <Card className="grid gap-3">
          <CardTitle className="flex items-center gap-2">
            <Ticket className="size-5 text-kum" /> Offers and coupons
          </CardTitle>
          {quote?.couponCode ? (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-leaf/50 bg-leaf/10 p-3">
              <div>
                <div className="font-bold text-leaf">{quote.couponCode} applied</div>
                <div className="text-[13px]">{quote.freeDelivery ? 'Free delivery on this order' : `You save ${rs(quote.couponDiscount)}`}</div>
              </div>
              <button aria-label="Remove code" onClick={() => (setCode(null), setCodeInput(''))} className="rounded-full p-1.5 hover:bg-surface-2">
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setCode(normaliseCouponCode(codeInput) || null);
              }}
            >
              <Input value={codeInput} onChange={(e) => setCodeInput(e.target.value.toUpperCase())} placeholder="Enter code" aria-label="Coupon code" className="uppercase" maxLength={15} />
              <Button type="submit" variant="outline" disabled={!codeInput.trim() || !shop.isCustomer}>
                Apply
              </Button>
            </form>
          )}
          {quote?.couponError && code ? <p className="text-[13px] font-semibold text-danger">{quote.couponError}</p> : null}
          {!shop.isCustomer && code ? <p className="text-[13px] text-muted">Sign in to use code {code}.</p> : null}
          {shop.promos?.coupons.filter((c) => c.code !== quote?.couponCode).length ? (
            <ul className="grid gap-2">
              {shop.promos.coupons
                .filter((c) => c.code !== quote?.couponCode)
                .map((c) => (
                  <li key={c.code} className="flex items-center justify-between gap-2 rounded-2xl border border-dashed border-line p-3">
                    <div className="min-w-0">
                      <div className="font-bold">{c.title}</div>
                      <div className="text-[12px] text-muted">
                        <b className="text-ink">{c.code}</b> · {couponTerms(c)}
                      </div>
                    </div>
                    <Button size="sm" variant="ghost" className="text-kum" disabled={!shop.isCustomer} onClick={() => (setCode(c.code), setCodeInput(c.code))}>
                      Apply
                    </Button>
                  </li>
                ))}
            </ul>
          ) : null}
        </Card>

        <Card className="grid gap-3">
          <CardTitle className="flex items-center gap-2">
            <HeartHandshake className="size-5 text-kum" /> Tip your delivery partner
          </CardTitle>
          <p className="-mt-2 text-[13px] text-muted">The whole tip goes to the rider. {method === 'COD' ? 'Pay it in cash with the bill.' : ''}</p>
          <div className="flex flex-wrap gap-2">
            {[0, ...TIP_OPTIONS].map((t) => (
              <button key={t} onClick={() => setTip(t)} className={cn('num h-10 rounded-full border px-4 text-sm font-bold', tip === t ? 'border-kum bg-kum text-kum-ink' : 'border-line')}>
                {t ? rs(t) : 'No tip'}
              </button>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid content-start gap-4 lg:sticky lg:top-20">
        <Card className="grid gap-2 text-[15px]">
          <CardTitle className="mb-1 flex items-center justify-between">
            Bill details {quoting ? <Loader2 className="size-4 animate-spin text-muted" /> : null}
          </CardTitle>
          {quote ? (
            <>
              <div className="flex justify-between">
                <span>Items total</span>
                <span className="num">
                  {quote.saleSavings ? <span className="mr-1.5 text-muted line-through">{rs(quote.mrpTotal)}</span> : null}
                  {rs(quote.itemsTotal)}
                </span>
              </div>
              {quote.saleSavings ? (
                <div className="flex justify-between text-leaf">
                  <span>Festival sale savings</span>
                  <span className="num">−{rs(quote.saleSavings)}</span>
                </div>
              ) : null}
              {quote.couponDiscount ? (
                <div className="flex justify-between text-leaf">
                  <span>Coupon {quote.couponCode}</span>
                  <span className="num">−{rs(quote.couponDiscount)}</span>
                </div>
              ) : null}
              <div className="flex justify-between">
                <span>Delivery charge</span>
                <span className={cn('num', quote.deliveryFee === 0 && 'font-bold text-leaf')}>
                  {quote.deliveryFee === 0 && quote.deliveryFeeBefore ? <span className="mr-1.5 font-normal text-muted line-through">{rs(quote.deliveryFeeBefore)}</span> : null}
                  {quote.deliveryFee === 0 ? 'FREE' : rs(quote.deliveryFee)}
                </span>
              </div>
              {quote.tip ? (
                <div className="flex justify-between">
                  <span>Rider tip</span>
                  <span className="num">{rs(quote.tip)}</span>
                </div>
              ) : null}
              {quote.roundOff ? (
                <div className="flex justify-between text-muted">
                  <span>Round off</span>
                  <span className="num">{quote.roundOff > 0 ? '+' : '−'}{rs(Math.abs(quote.roundOff))}</span>
                </div>
              ) : null}
              <div className="mt-1 flex justify-between border-t border-line pt-2 text-lg font-extrabold">
                <span>To pay</span>
                <span className="num">{rs(quote.payable)}</span>
              </div>
              {quote.saleSavings + quote.couponDiscount + (quote.freeDelivery ? quote.deliveryFeeBefore : 0) > 0 ? (
                <p className="rounded-lg bg-leaf/10 px-2 py-1.5 text-[13px] font-bold text-leaf">You save {rs(quote.saleSavings + quote.couponDiscount + (quote.freeDelivery ? quote.deliveryFeeBefore : 0))} on this order</p>
              ) : null}
            </>
          ) : (
            <>
              <div className="flex justify-between">
                <span>Items total</span>
                <span className="num">{rs(shop.itemsTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery charge</span>
                <span className={cn('num', shop.fee === 0 && 'font-bold text-leaf')}>{shop.fee === 0 ? 'FREE' : rs(shop.fee)}</span>
              </div>
              {tip ? (
                <div className="flex justify-between">
                  <span>Rider tip</span>
                  <span className="num">{rs(tip)}</span>
                </div>
              ) : null}
              {shop.roundOff ? (
                <div className="flex justify-between text-muted">
                  <span>Round off</span>
                  <span className="num">{shop.roundOff > 0 ? '+' : '−'}{rs(Math.abs(shop.roundOff))}</span>
                </div>
              ) : null}
              <div className="mt-1 flex justify-between border-t border-line pt-2 text-lg font-extrabold">
                <span>To pay</span>
                <span className="num">{rs(shop.total + tip)}</span>
              </div>
            </>
          )}
          {shop.check?.freeDeliveryAbove && (quote ? quote.deliveryFee > 0 : shop.fee > 0) ? <div className="text-[13px] text-muted">Free delivery above {rs(shop.check.freeDeliveryAbove)}</div> : null}
          <p className="text-[12px] text-muted">Prices include GST. Your GST invoice is issued when the order leaves the store; the final amount is confirmed by the store system.</p>
          {shop.minOrderShort ? <p className="rounded-lg bg-haldi/20 px-2 py-1.5 text-[13px] font-semibold">Add {rs(shop.minOrderShort)} more — minimum order is {rs(MIN_ORDER_VALUE)}.</p> : null}
        </Card>

        <Card className="grid gap-2">
          <CardTitle className="mb-1">Pay with</CardTitle>
          {methods.map((m) => {
            const why = methodBlocked(m.id);
            return (
              <button key={m.id} disabled={!!why} onClick={() => setMethod(m.id)} className={cn('flex items-center gap-3 rounded-2xl border p-3 text-left disabled:opacity-50', method === m.id ? 'border-kum bg-kum/5' : 'border-line hover:border-haldi')}>
                <m.icon className="size-5 text-kum" />
                <span className="flex-1">
                  <span className="block font-bold">{m.label}</span>
                  <span className="text-[13px] text-muted">{why ?? (m.id === 'WALLET' ? `Balance ${rs(wallet)}` : m.sub)}</span>
                </span>
                <span className={cn('size-4 rounded-full border-2', method === m.id ? 'border-kum bg-kum' : 'border-line')} />
              </button>
            );
          })}
          {!data.onlinePayments ? <p className="text-[12px] text-muted">UPI and card payment are coming soon. Pay cash to the delivery partner.</p> : null}
          {(method === 'UPI_INTENT' || method === 'CARD') && data.onlineCheckout === 'mock' ? (
            <div className="rounded-xl border border-dashed border-line p-3 text-[13px]">
              <div className="font-bold">Test mode — no money moves</div>
              <div className="mt-1 flex gap-3">
                <label className="flex items-center gap-1.5">
                  <input type="radio" checked={simulate === 'success'} onChange={() => setSimulate('success')} /> Payment succeeds
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="radio" checked={simulate === 'fail'} onChange={() => setSimulate('fail')} /> Payment fails
                </label>
              </div>
            </div>
          ) : null}
          {err ? <ErrorNote>{err}</ErrorNote> : null}
          <Button size="lg" variant="leaf" disabled={!canPlace || busy} onClick={place}>
            {busy ? <Loader2 className="size-5 animate-spin" /> : <ShieldCheck className="size-5" />} {method === 'COD' ? (slot ? `Place order · ${slot.label}` : 'Place order') : `Pay ${rs(payable)}`}
          </Button>
        </Card>
      </div>
    </main>
  );
}

function Thumb({ id }: { id: string }) {
  const art = productArtUrl(id);
  // eslint-disable-next-line @next/next/no-img-element
  return art ? <img src={art} alt="" className="size-12 shrink-0 rounded-lg object-cover" /> : <div className="size-12 shrink-0 rounded-lg bg-surface-2" />;
}

export default function CartPage() {
  return (
    <React.Suspense fallback={null}>
      <CartInner />
    </React.Suspense>
  );
}
