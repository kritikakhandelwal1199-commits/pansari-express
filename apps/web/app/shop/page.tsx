'use client';
import * as React from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { Bike, Clock, Flower2, History, Gem, Heart, Home as HomeIcon, Nut, Search, ShoppingBag, Sparkles, Ticket, TriangleAlert, X } from 'lucide-react';
import { buyAgainList, CATEGORY_LABELS, couponTerms, hoursLabel, pushRecentSearch, searchItems, storeOpenAt } from '@pansari/shared';
import { useSearchParams } from 'next/navigation';
import { BannerCarousel, DailyPopup, PriceTag, unitPrice } from '@/components/engage';
import { QtyButton, useShop, WishHeart } from '@/components/shop';
import { Input, Skeleton } from '@/components/ui';
import { useData, useResource } from '@/lib/data/provider';
import { productArtUrl, type InventoryRow } from '@/lib/data/types';
import { cn, rs } from '@/lib/utils';

const CAT_STYLE: Record<string, { icon: React.ComponentType<{ className?: string }>; tile: string }> = {
  preg: { icon: Heart, tile: 'bg-[#fde7ea] text-[#a3122b] dark:bg-[#3a1418] dark:text-[#ff9aa8]' },
  pooja: { icon: Flower2, tile: 'bg-[#fff1cc] text-[#8a5a00] dark:bg-[#3a2a08] dark:text-[#ffd36b]' },
  shaadi: { icon: Gem, tile: 'bg-[#fbe3d3] text-[#9a3b0c] dark:bg-[#3a1d0e] dark:text-[#ffb07a]' },
  dry: { icon: Nut, tile: 'bg-[#efe3d3] text-[#6b4320] dark:bg-[#2f2116] dark:text-[#e2bf96]' },
  home: { icon: HomeIcon, tile: 'bg-[#e3f1df] text-[#2f7a35] dark:bg-[#15291a] dark:text-[#8fd18a]' },
};

function ProductCard({ r }: { r: InventoryRow }) {
  const s = CAT_STYLE[r.product.category] ?? CAT_STYLE.home!;
  const off = r.salePercent ?? (r.mrp > r.shelfPrice ? Math.round(((r.mrp - r.shelfPrice) / r.mrp) * 100) : 0);
  const art = productArtUrl(r.productId);
  return (
    <li className="flex flex-col rounded-2xl border border-line bg-surface p-2.5">
      <div className={cn('relative grid aspect-[4/3] place-items-center overflow-hidden rounded-xl', s.tile)}>
        {art ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={art} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" />
        ) : (
          <s.icon className="size-9 opacity-80" />
        )}
        <span className="absolute bottom-1.5 left-1.5 rounded-md bg-white/80 px-1.5 py-0.5 text-[11px] font-bold text-[#23140b]">{r.product.netQuantity}</span>
        {off >= 5 ? <span className={cn('absolute left-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-[11px] font-extrabold text-white', r.salePercent ? 'bg-leaf' : 'bg-[#2f6fd6]')}>{off}% OFF</span> : null}
        <WishHeart productId={r.productId} className="absolute right-1.5 top-1.5" />
        {r.saleName ? <span className="absolute left-1.5 top-7 max-w-[80%] truncate rounded-md bg-haldi px-1.5 py-0.5 text-[10px] font-bold text-[#3a1d05]">{r.saleName}</span> : null}
      </div>
      <div className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-muted">
        <Bike className="size-3" /> {r.onHand > 0 ? (r.onHand <= 5 ? `Only ${r.onHand} left` : 'In stock') : 'Out of stock'}
      </div>
      <div className="mt-0.5 line-clamp-2 min-h-[2.6em] text-[14px] font-bold leading-snug">{r.product.name}</div>
      {r.product.nameHi ? (
        <div className="truncate text-[12px] text-muted" lang="hi">
          {r.product.nameHi}
        </div>
      ) : (
        <div className="h-[18px]" />
      )}
      <div className="mt-auto flex items-end justify-between gap-2 pt-2">
        <PriceTag r={r} />
        <QtyButton row={r} compact />
      </div>
    </li>
  );
}

/** Things this customer bought before that the chosen store has in stock now. */
function BuyAgain() {
  const shop = useShop();
  const data = useData();
  const orders = useResource(() => (shop.isCustomer ? data.myOrders() : Promise.resolve([])), [data, shop.isCustomer, shop.user?.uid]);
  const byId = new Map(shop.catalog.map((r) => [r.productId, r]));
  const rows = buyAgainList((orders.data ?? []).map((o) => ({ status: o.status, createdMs: o.placedMs, lines: o.lines })), 12)
    .map((b) => byId.get(b.productId))
    .filter((r): r is InventoryRow => !!r && r.onHand > 0)
    .slice(0, 8);
  if (!rows.length) return null;
  return (
    <section className="mt-3" aria-label="Buy again">
      <h2 className="flex items-center gap-1.5 text-[15px] font-extrabold">
        <History className="size-4 text-kum" /> Buy again
      </h2>
      <ul className="-mx-4 mt-2 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {rows.map((r) => {
          const art = productArtUrl(r.productId);
          return (
            <li key={r.productId} className="flex w-[150px] shrink-0 flex-col rounded-2xl border border-line bg-surface p-2">
              {art ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={art} alt="" className="aspect-[4/3] w-full rounded-xl object-cover" loading="lazy" />
              ) : null}
              <div className="mt-1.5 line-clamp-2 min-h-[2.5em] text-[13px] font-bold leading-snug">{r.product.name}</div>
              <div className="mt-auto flex items-center justify-between gap-1 pt-1">
                <PriceTag r={r} size="sm" />
                <QtyButton row={r} compact />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const RECENT_KEY = 'px-recent-search';
const POPULAR = ['kaju', 'kesar', 'kapur', 'dhoop', 'mehndi', 'gond', 'chai'];

function ShopInner() {
  const shop = useShop();
  const params = useSearchParams();
  const [q, setQ] = React.useState('');
  const [cat, setCat] = React.useState('');
  const [focus, setFocus] = React.useState(false);
  const [recent, setRecent] = React.useState<string[]>([]);
  React.useEffect(() => {
    const c = params.get('cat');
    if (c !== null) setCat(c);
    try {
      setRecent(JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]);
    } catch {}
  }, [params]);
  React.useEffect(() => {
    const pid = params.get('p');
    const row = pid ? shop.catalog.find((r) => r.productId === pid) : null;
    if (row) setQ(row.product.name);
  }, [params, shop.catalog]);
  const remember = (t: string) => {
    const next = pushRecentSearch(recent, t);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {}
  };
  const inCat = shop.catalog.filter((r) => (cat === 'saved' ? shop.wish.has(r.productId) : !cat || r.product.category === cat));
  const list = searchItems(inCat, q, (r) => ({ name: r.product.name, nameHi: r.product.nameHi, brand: r.product.brand, categoryLabel: CATEGORY_LABELS[r.product.category as keyof typeof CATEGORY_LABELS] ?? null }));
  const suggestions = q.trim() ? searchItems(shop.catalog, q, (r) => ({ name: r.product.name, nameHi: r.product.nameHi, brand: r.product.brand })).slice(0, 5) : [];
  const cats = Object.entries(CATEGORY_LABELS).filter(([k]) => shop.catalog.some((r) => r.product.category === k));
  const notServed = shop.check && !shop.check.serviceable;
  const deals = shop.catalog.filter((r) => r.salePrice && r.onHand > 0).slice(0, 10);
  const promos = shop.promos;
  const hours = promos?.hours ?? null;
  const closed = hours && !storeOpenAt(hours, Date.now());

  return (
    <main className="mx-auto max-w-6xl px-4 pt-4 sm:px-6">
      {promos ? <DailyPopup popups={promos.popups} storeId={shop.storeId} /> : null}
      {notServed ? (
        <div className="mb-4 flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger/5 p-4">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" />
          <div className="text-sm">
            <div className="font-bold">We don&apos;t deliver to this location yet</div>
            <p className="text-muted">You can still browse. Change the address, or visit a store and scan its QR.</p>
            <button onClick={shop.openLocation} className="mt-1 font-bold text-kum underline">
              Change location
            </button>
          </div>
        </div>
      ) : promos?.banners.length ? (
        <BannerCarousel banners={promos.banners} />
      ) : (
        <div className="mb-4 grid gap-3 rounded-3xl bg-kum p-4 text-kum-ink sm:grid-cols-[1fr_auto] sm:items-center sm:p-6">
          <div>
            <div className="font-brand text-[clamp(24px,3.4vw,34px)] leading-tight text-haldi">Pooja to pantry, at your door.</div>
            <p className="mt-1 text-[14px] text-white/85">
              Jadibuti, pooja and shaadi samagri, dry fruits and daily kirana from {shop.check?.storeName ?? 'your nearest store'}.
              {shop.check?.freeDeliveryAbove ? ` Free delivery above ${rs(shop.check.freeDeliveryAbove)}.` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-2xl bg-white/10 px-4 py-3">
            <Bike className="size-6 text-haldi" />
            <div>
              <div className="num text-2xl font-extrabold leading-none">{shop.check?.etaMinutes ?? '—'} min</div>
              <div className="text-[12px] text-white/80">estimated delivery</div>
            </div>
          </div>
        </div>
      )}

      {closed ? (
        <div className="mb-3 flex items-center gap-2 rounded-2xl bg-haldi/20 px-3 py-2 text-[13px] font-semibold">
          <Clock className="size-4 shrink-0" /> {hoursLabel(hours, Date.now())}. You can still order now for a delivery slot.
        </div>
      ) : null}

      {promos?.coupons.length ? (
        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0" aria-label="Offer codes">
          {promos.coupons.map((c) => (
            <Link key={c.code} href={`/shop/cart?code=${c.code}`} className="flex shrink-0 items-center gap-2 rounded-2xl border border-dashed border-kum/50 bg-kum/5 px-3 py-2">
              <Ticket className="size-4 text-kum" />
              <span>
                <span className="block text-[13px] font-extrabold">{c.title}</span>
                <span className="block text-[11px] text-muted">
                  Code <b className="text-ink">{c.code}</b> · {couponTerms(c)}
                </span>
              </span>
            </Link>
          ))}
        </div>
      ) : null}

      <div className="sticky top-[61px] z-20 -mx-4 bg-bg/95 px-4 pb-2 pt-1 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted" />
          <Input
            className="pl-9 pr-9"
            placeholder="Search kesar, kaju, almond, kapur, mehndi…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onFocus={() => setFocus(true)}
            onBlur={() => setTimeout(() => setFocus(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                remember(q);
                (e.target as HTMLInputElement).blur();
              }
            }}
            aria-label="Search products"
          />
          {q ? (
            <button className="absolute right-2 top-2.5 grid size-6 place-items-center rounded-full bg-surface-2" aria-label="Clear search" onClick={() => setQ('')}>
              <X className="size-3.5" />
            </button>
          ) : null}
          {focus ? (
            <div className="absolute inset-x-0 top-12 z-30 grid gap-1 rounded-2xl border border-line bg-surface p-2 shadow-xl">
              {suggestions.length ? (
                suggestions.map((r) => (
                  <button key={r.productId} onMouseDown={() => (setQ(r.product.name), remember(r.product.name))} className="flex items-center justify-between rounded-xl px-2 py-1.5 text-left text-sm hover:bg-surface-2">
                    <span className="truncate font-semibold">{r.product.name}</span>
                    <span className="num text-muted">{rs(unitPrice(r))}</span>
                  </button>
                ))
              ) : (
                <>
                  <div className="px-2 pt-1 text-[11px] font-bold uppercase text-muted">{recent.length ? 'Recent' : 'Popular'}</div>
                  <div className="flex flex-wrap gap-1.5 px-1 pb-1">
                    {(recent.length ? recent : POPULAR).map((t) => (
                      <button key={t} onMouseDown={() => setQ(t)} className="h-8 rounded-full border border-line px-3 text-[13px] font-semibold hover:border-haldi">
                        {t}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : null}
        </div>
        <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {[['', 'All'], ...(shop.wish.size ? [['saved', `♥ Saved (${shop.wish.size})`]] : []), ...cats].map(([k, v]) => (
            <button key={k} onClick={() => setCat(k!)} className={cn('h-9 shrink-0 rounded-full border px-3.5 text-[13px] font-semibold', cat === k ? 'border-kum bg-kum text-kum-ink' : 'border-line bg-surface')}>
              {v}
            </button>
          ))}
        </div>
      </div>

      {!q && !cat ? <BuyAgain /> : null}

      {!q && !cat && deals.length ? (
        <section className="mt-3" aria-label="Festival deals">
          <h2 className="flex items-center gap-1.5 text-[15px] font-extrabold">
            <Sparkles className="size-4 text-haldi" /> Festival deals
          </h2>
          <ul className="-mx-4 mt-2 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
            {deals.map((r) => {
              const art = productArtUrl(r.productId);
              return (
                <li key={r.productId} className="flex w-[150px] shrink-0 flex-col rounded-2xl border border-leaf/40 bg-surface p-2">
                  <div className="relative">
                    {art ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={art} alt="" className="aspect-[4/3] w-full rounded-xl object-cover" loading="lazy" />
                    ) : null}
                    <span className="absolute left-1 top-1 rounded-md bg-leaf px-1.5 py-0.5 text-[10px] font-extrabold text-white">{r.salePercent}% OFF</span>
                  </div>
                  <div className="mt-1.5 line-clamp-2 min-h-[2.5em] text-[13px] font-bold leading-snug">{r.product.name}</div>
                  <div className="mt-auto flex items-center justify-between gap-1 pt-1">
                    <PriceTag r={r} size="sm" />
                    <QtyButton row={r} compact />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {cat === 'preg' ? <p className="mt-2 rounded-xl bg-haldi/20 px-3 py-2 text-[13px]">Pregnancy and post-delivery herbs — use as advised by your doctor or vaidya.</p> : null}

      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {shop.catalogLoading && !shop.catalog.length ? Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="h-64 rounded-2xl" />) : null}
        {list.map((r) => (
          <ProductCard key={r.productId} r={r} />
        ))}
      </ul>
      {!shop.catalogLoading && !list.length ? <p className="py-10 text-center text-muted">No items match. Try another word.</p> : null}

      <AnimatePresence>
        {shop.count > 0 ? (
          <motion.div initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} className="fixed inset-x-3 bottom-[72px] z-30 mx-auto max-w-xl sm:bottom-6">
            <Link href="/shop/cart" className="flex items-center justify-between rounded-2xl bg-leaf px-4 py-3 text-white shadow-2xl">
              <span className="flex items-center gap-2 font-bold">
                <ShoppingBag className="size-5" />
                <span>
                  {shop.count} item{shop.count === 1 ? '' : 's'} · <span className="num">{rs(shop.itemsTotal)}</span>
                  {shop.check?.freeDeliveryAbove && shop.itemsTotal < shop.check.freeDeliveryAbove ? <span className="block text-[12px] font-semibold text-white/85">Add {rs(shop.check.freeDeliveryAbove - shop.itemsTotal)} for free delivery</span> : null}
                </span>
              </span>
              <span className="font-extrabold">View cart ›</span>
            </Link>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </main>
  );
}

export default function ShopPage() {
  return (
    <React.Suspense fallback={null}>
      <ShopInner />
    </React.Suspense>
  );
}
