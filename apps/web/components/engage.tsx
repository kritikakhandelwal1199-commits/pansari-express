'use client';
/**
 * Phase 6 building blocks shared by the shop and the staff portals:
 * festival banners + the once-a-day popup, sale price tags, the bell inbox (with browser push),
 * the session guard (device registration, signed-out-elsewhere, idle sign-out for staff),
 * signed-in devices, sign-in history, and order rating.
 */
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, BellRing, Check, ChevronRight, Laptop, Loader2, LogOut, Smartphone, Star, Ticket } from 'lucide-react';
import {
  BAD_TAGS,
  dailyPopup,
  deviceLabel,
  FESTIVAL_THEMES,
  GOOD_TAGS,
  idleSignOutApplies,
  nextSetupStep,
  idleState,
  markPopupSeen,
  newDeviceId,
  STAFF_IDLE_MINUTES,
  unreadCount,
  type Banner,
  type PopupSeen,
} from '@pansari/shared';
import { useToast } from '@/components/common';
import { Badge, Button, Card, CardTitle, Dialog, DialogContent, Table, Td, Th, Textarea } from '@/components/ui';
import { useData, useResource, useStaff } from '@/lib/data/provider';
import type { AppUser, DeviceInfo, InventoryRow, Notif, OrderRow } from '@/lib/data/types';
import { enableWebPush, savedPushToken, webPushState } from '@/lib/push';
import { cn, errMsg, fmtTime, rs } from '@/lib/utils';

const lsGet = <T,>(k: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const lsSet = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {}
};

/* ------------------------------------------------------------------ banners */

/** Where a banner's button goes (category filter, a product, or the cart with a code). */
export function bannerHref(b: Banner): string | null {
  const t = b.target;
  if (!t) return null;
  if (t.kind === 'category') return `/shop?cat=${encodeURIComponent(t.category)}`;
  if (t.kind === 'product') return `/shop?q=&p=${encodeURIComponent(t.productId)}`;
  return `/shop/cart?code=${encodeURIComponent(t.code)}`;
}

export function BannerCard({ b, className, onOpen }: { b: Banner; className?: string; onOpen?: (b: Banner) => void }) {
  const th = FESTIVAL_THEMES[b.theme] ?? FESTIVAL_THEMES.sale;
  const href = bannerHref(b);
  const body = (
    <div className={cn('relative flex h-full min-h-[132px] flex-col justify-between overflow-hidden rounded-3xl p-4 sm:p-5', className)} style={{ background: th.bg, color: th.fg }}>
      <svg aria-hidden className="pointer-events-none absolute -right-6 -top-6 size-40 opacity-25" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="46" fill="none" stroke={th.accent} strokeWidth="2" />
        <circle cx="50" cy="50" r="32" fill="none" stroke={th.accent} strokeWidth="2" strokeDasharray="4 5" />
        <circle cx="50" cy="50" r="16" fill={th.accent} />
      </svg>
      <div className="relative">
        <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: th.accent }}>
          {th.label}
        </div>
        <div className="mt-0.5 text-[clamp(20px,3vw,28px)] font-extrabold leading-tight">{b.title}</div>
        {b.subtitle ? <p className="mt-1 max-w-md text-[14px] opacity-90">{b.subtitle}</p> : null}
      </div>
      {b.ctaLabel && href ? (
        <span className="relative mt-3 inline-flex w-fit items-center gap-1 rounded-full px-3.5 py-1.5 text-[13px] font-bold" style={{ background: th.accent, color: th.bg }}>
          {b.ctaLabel} <ChevronRight className="size-4" />
        </span>
      ) : null}
    </div>
  );
  if (!href) return body;
  return (
    <Link href={href} onClick={() => onOpen?.(b)} className="block h-full">
      {body}
    </Link>
  );
}

/** Swipeable row of festival banners; moves on by itself every 5 s. */
export function BannerCarousel({ banners }: { banners: Banner[] }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [i, setI] = React.useState(0);
  React.useEffect(() => {
    if (banners.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % banners.length), 5000);
    return () => clearInterval(t);
  }, [banners.length]);
  React.useEffect(() => {
    const el = ref.current;
    const card = el?.children[i] as HTMLElement | undefined;
    if (el && card) el.scrollTo({ left: card.offsetLeft - el.offsetLeft, behavior: 'smooth' });
  }, [i]);
  if (!banners.length) return null;
  return (
    <section aria-label="Offers" className="relative mb-4">
      <div ref={ref} className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" onScroll={(e) => {
        const el = e.currentTarget;
        const w = (el.children[0] as HTMLElement | undefined)?.offsetWidth ?? 1;
        const n = Math.round(el.scrollLeft / (w + 12));
        if (n !== i && Math.abs(el.scrollLeft - n * (w + 12)) < 8) setI(n);
      }}>
        {banners.map((b) => (
          <div key={b.bannerId} className="w-[88%] shrink-0 snap-start sm:w-[calc(50%-6px)]">
            <BannerCard b={b} />
          </div>
        ))}
      </div>
      {banners.length > 1 ? (
        <div className="mt-2 flex justify-center gap-1.5" role="tablist" aria-label="Choose offer">
          {banners.map((b, k) => (
            <button key={b.bannerId} role="tab" aria-selected={k === i} aria-label={b.title} onClick={() => setI(k)} className={cn('h-1.5 rounded-full transition-all', k === i ? 'w-5 bg-kum' : 'w-1.5 bg-line')} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

const POPUP_KEY = 'px-popup-seen';

/** The festival popup — at most once per day on this device, per popup. */
export function DailyPopup({ popups, storeId }: { popups: Banner[]; storeId: string | null }) {
  const [b, setB] = React.useState<Banner | null>(null);
  const toast = useToast();
  const router = useRouter();
  React.useEffect(() => {
    if (!popups.length) return;
    const show = dailyPopup(popups, lsGet<PopupSeen>(POPUP_KEY, {}), Date.now(), storeId);
    if (!show) return;
    const t = setTimeout(() => {
      setB(show);
      lsSet(POPUP_KEY, markPopupSeen(lsGet<PopupSeen>(POPUP_KEY, {}), show.bannerId, Date.now()));
    }, 900);
    return () => clearTimeout(t);
  }, [popups, storeId]);
  if (!b) return null;
  const th = FESTIVAL_THEMES[b.theme] ?? FESTIVAL_THEMES.sale;
  const code = b.target?.kind === 'coupon' ? b.target.code : null;
  const href = bannerHref(b);
  return (
    <Dialog open onOpenChange={(o) => !o && setB(null)}>
      <DialogContent title={b.title} description={b.subtitle ?? th.label} className="overflow-hidden">
        <BannerCard b={{ ...b, ctaLabel: null }} />
        <div className="flex flex-wrap gap-2">
          {code ? (
            <Button
              variant="haldi"
              onClick={async () => {
                try {
                  await navigator.clipboard?.writeText(code);
                } catch {}
                toast({ tone: 'good', text: `Code ${code} copied — it is added in your cart` });
                lsSet('px-cart-code', code);
                setB(null);
              }}
            >
              <Ticket className="size-4" /> Use code {code}
            </Button>
          ) : null}
          {href && !code ? (
            <Button
              onClick={() => {
                setB(null);
                router.push(href);
              }}
            >
              {b.ctaLabel ?? 'Shop now'}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => setB(null)}>
            Not now
          </Button>
        </div>
        <p className="text-[12px] text-muted">You will see this once a day.</p>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ prices */

/** Unit price the customer pays now (festival sale price when one is live). */
export const unitPrice = (r: InventoryRow) => r.salePrice ?? r.shelfPrice;

export function PriceTag({ r, size = 'md' }: { r: InventoryRow; size?: 'sm' | 'md' }) {
  const strike = r.salePrice ? r.shelfPrice : r.mrp > r.shelfPrice ? r.mrp : 0;
  return (
    <div className="leading-tight">
      <div className={cn('num font-extrabold', size === 'sm' ? 'text-[14px]' : 'text-[15px]', r.salePrice && 'text-leaf')}>{rs(unitPrice(r))}</div>
      {strike ? <div className="num text-[12px] text-muted line-through">{rs(strike)}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ notifications */

const seenKey = (uid: string) => `px-seen-${uid}`;

export function useNotifications(user: AppUser | null) {
  const data = useData();
  const [list, setList] = React.useState<Notif[]>([]);
  const [seen, setSeen] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const load = React.useCallback(async () => {
    if (!user || user.isAnonymous) return;
    setLoading(true);
    try {
      setList(await data.listNotifications(50));
    } catch {
      /* offline or no access — keep the last list */
    } finally {
      setLoading(false);
    }
  }, [data, user]);
  React.useEffect(() => {
    if (!user) {
      setList([]);
      return;
    }
    setSeen(lsGet<number>(seenKey(user.uid), 0));
    void load();
    const t = setInterval(() => void load(), 45_000);
    const onPush = () => void load();
    window.addEventListener('px-push', onPush);
    window.addEventListener('focus', onPush);
    return () => {
      clearInterval(t);
      window.removeEventListener('px-push', onPush);
      window.removeEventListener('focus', onPush);
    };
  }, [user, load]);
  const markAll = React.useCallback(() => {
    if (!user) return;
    const top = Math.max(Date.now(), ...list.map((n) => n.atMs));
    lsSet(seenKey(user.uid), top);
    setSeen(top);
  }, [user, list]);
  return { list, unread: unreadCount(list, seen), seen, markAll, reload: load, loading };
}

const KIND_TONE: Record<string, string> = { ORDER: 'bg-leaf/15 text-leaf', OFFER: 'bg-haldi/25 text-warn', RIDER: 'bg-kum/15 text-kum', KYC: 'bg-surface-2 text-ink', SUPPORT: 'bg-surface-2 text-ink', STOCK: 'bg-danger/10 text-danger', KHATA: 'bg-surface-2 text-ink', SYSTEM: 'bg-surface-2 text-ink' };

function PushToggle() {
  const data = useData();
  const toast = useToast();
  const [state, setState] = React.useState(() => webPushState());
  const [busy, setBusy] = React.useState(false);
  if (state === 'unavailable') return null;
  if (state === 'on') return <p className="flex items-center gap-1.5 text-[13px] text-leaf"><Check className="size-4" /> Alerts are on for this browser.</p>;
  if (state === 'blocked') return <p className="text-[13px] text-muted">Alerts are blocked for this site. Allow notifications in the browser settings to get them.</p>;
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const token = await enableWebPush();
          if (!token) throw new Error('Alerts were not allowed');
          await data.registerDevice({ deviceId: deviceId(), label: deviceLabel(navigator.userAgent), platform: 'web', pushToken: token });
          setState('on');
          toast({ tone: 'good', text: 'You will get alerts on this browser' });
        } catch (e) {
          toast({ tone: 'bad', text: errMsg(e) });
          setState(webPushState());
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : <BellRing className="size-4" />} Turn on alerts on this browser
    </Button>
  );
}

/** Bell with an unread count; opens the inbox. Shows nothing for signed-out visitors. */
export function NotificationBell({ className, tone = 'plain' }: { className?: string; tone?: 'plain' | 'onBrand' }) {
  const { user } = useStaff();
  const n = useNotifications(user);
  const [open, setOpen] = React.useState(false);
  const [devices, setDevices] = React.useState(false);
  if (!user || user.isAnonymous) return null;
  return (
    <>
      <button
        onClick={() => {
          setOpen(true);
          void n.reload();
        }}
        className={cn('relative grid size-10 shrink-0 place-items-center rounded-xl', tone === 'onBrand' ? 'bg-white/10 text-white' : 'hover:bg-surface-2', className)}
        aria-label={n.unread ? `Notifications, ${n.unread} new` : 'Notifications'}
      >
        <Bell className="size-5" />
        {n.unread ? <span className="num absolute -right-0.5 -top-0.5 grid min-w-[18px] place-items-center rounded-full bg-danger px-1 text-[11px] font-bold text-white">{n.unread > 9 ? '9+' : n.unread}</span> : null}
      </button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) n.markAll();
        }}
      >
        <DialogContent title="Notifications" description={n.unread ? `${n.unread} new` : 'You are all caught up'}>
          <PushToggle />
          {n.list.length ? (
            <ul className="grid gap-2">
              {n.list.map((x) => {
                const fresh = x.atMs > n.seen;
                const inner = (
                  <div className={cn('flex gap-3 rounded-2xl border p-3', fresh ? 'border-haldi bg-haldi/10' : 'border-line')}>
                    <span className={cn('mt-0.5 h-fit shrink-0 rounded-lg px-1.5 py-0.5 text-[10px] font-bold', KIND_TONE[x.kind])}>{x.kind === 'OFFER' ? 'Offer' : x.kind === 'RIDER' ? 'Delivery' : x.kind === 'KYC' ? 'KYC' : 'Order'}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold leading-snug">{x.title}</span>
                      <span className="block text-[13px] text-muted">{x.body}</span>
                      <span className="mt-0.5 block text-[11px] text-muted">{fmtTime(x.atMs)}</span>
                    </span>
                  </div>
                );
                return (
                  <li key={x.notifId}>
                    {x.link ? (
                      <Link href={x.link} onClick={() => setOpen(false)} className="block">
                        {inner}
                      </Link>
                    ) : (
                      inner
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted">{n.loading ? 'Loading…' : 'Nothing here yet. Order updates and offers will show up here.'}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <button className="text-sm font-semibold text-muted underline" onClick={() => setDevices(true)}>
              Signed-in devices
            </button>
            {n.unread ? (
              <Button variant="ghost" size="sm" onClick={n.markAll}>
                <Check className="size-4" /> Mark all read
              </Button>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={devices} onOpenChange={setDevices}>
        <DialogContent title="Signed-in devices" description="Sign out a phone or browser you no longer use.">
          <DevicesList />
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ------------------------------------------------------------------ session guard */

const DEVICE_KEY = 'px-device';
const JUST_LOGGED_IN = 'px-just-logged-in';
const ACTIVE_KEY = 'px-active-until';

export function deviceId(): string {
  let id = lsGet<string>(DEVICE_KEY, '');
  if (!/^[a-f0-9]{24}$/.test(id)) {
    id = newDeviceId();
    lsSet(DEVICE_KEY, id);
  }
  return id;
}

/** Call right after a successful OTP sign-in so the next device registration is recorded as a login. */
export function markJustLoggedIn() {
  try {
    sessionStorage.setItem(JUST_LOGGED_IN, '1');
  } catch {}
}

/**
 * Mounted once for the whole app:
 *  - registers this browser as a device (and records the sign-in) and re-checks every 5 min — if the
 *    person signed this device out from another one, it signs out here;
 *  - staff screens sign out after 30 min without use, with a one-minute warning;
 *  - shows browser push messages that arrive while the site is open.
 */
export function SessionGuard() {
  const data = useData();
  const { user } = useStaff();
  const toast = useToast();
  const [warn, setWarn] = React.useState<number | null>(null);
  const last = React.useRef(Date.now());
  const router = useRouter();
  const path = usePathname() ?? '/';
  const onAuthPage = path.startsWith('/login') || path.startsWith('/auth');
  const here = () => `${window.location.pathname.replace(process.env.NEXT_PUBLIC_BASE_PATH || '', '')}${window.location.search}`;

  /** Lock = sign out on this device; the login screen opens again with the PIN (no SMS). */
  const lock = React.useCallback(
    async (why: string) => {
      setWarn(null);
      await data.signOut();
      toast({ tone: 'info', text: why });
      router.replace(`/login?next=${encodeURIComponent(here())}`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, router, toast],
  );

  // Accounts that still need an email or a PIN finish setting up first.
  React.useEffect(() => {
    if (!user || user.isAnonymous || onAuthPage) return;
    let alive = true;
    void data
      .securityStatus(deviceId())
      .then((s) => {
        if (alive && nextSetupStep(s)) router.replace(`/login?setup=1&next=${encodeURIComponent(here())}`);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, user?.uid, onAuthPage]);

  // Staff screens opened again after a long break (browser closed, next morning) ask for the PIN first.
  React.useEffect(() => {
    if (!user || !idleSignOutApplies(user.role) || onAuthPage) return;
    const until = lsGet<number>(ACTIVE_KEY, 0);
    lsSet(ACTIVE_KEY, Date.now() + STAFF_IDLE_MINUTES * 60_000);
    if (until && until < Date.now()) {
      // Only when this person can open again with a PIN here (never strand someone without one).
      void data.trustedProfiles().then((l) => {
        if (l.some((p) => p.uid === user.uid)) void lock('Locked — enter your PIN to continue');
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  React.useEffect(() => {
    if (!user || user.isAnonymous) return;
    let alive = true;
    const check = async (first: boolean) => {
      let isLogin = false;
      try {
        isLogin = first && sessionStorage.getItem(JUST_LOGGED_IN) === '1';
        if (isLogin) sessionStorage.removeItem(JUST_LOGGED_IN);
      } catch {}
      try {
        const r = await data.registerDevice({ deviceId: deviceId(), label: deviceLabel(navigator.userAgent), platform: 'web', pushToken: savedPushToken(), isLogin });
        if (alive && r.revoked) {
          await data.signOut();
          toast({ tone: 'bad', text: 'This device was signed out from another device. Sign in again.' });
        }
      } catch {
        /* offline — try again later */
      }
    };
    void check(true);
    const t = setInterval(() => void check(false), 5 * 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [data, user, toast]);

  React.useEffect(() => {
    if (!user || !idleSignOutApplies(user.role)) return;
    last.current = Date.now();
    let lastMark = 0;
    const bump = () => {
      const now = Date.now();
      if (now - lastMark > 1000) {
        lastMark = now;
        last.current = now;
        lsSet(ACTIVE_KEY, now + STAFF_IDLE_MINUTES * 60_000);
        setWarn(null);
      }
    };
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'wheel'] as const;
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => {
      const s = idleState(last.current, Date.now());
      if (s.expired) void lock(`Locked after ${STAFF_IDLE_MINUTES} minutes without use — enter your PIN`);
      else setWarn(s.warn ? s.secondsLeft : null);
    }, 1000);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(t);
    };
  }, [data, user, toast, lock]);

  React.useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ title?: string; body?: string }>).detail;
      if (d?.title) toast({ tone: 'info', text: d.body ? `${d.title} — ${d.body}` : d.title });
    };
    window.addEventListener('px-push', on);
    return () => window.removeEventListener('px-push', on);
  }, [toast]);

  if (warn === null) return null;
  return (
    <Dialog open onOpenChange={() => (last.current = Date.now(), setWarn(null))}>
      <DialogContent title="Still there?" description={`For safety, staff screens lock after ${STAFF_IDLE_MINUTES} minutes without use. Your PIN opens them again.`}>
        <p className="num text-lg font-bold">Locking in {warn} s</p>
        <div className="flex gap-2">
          <Button onClick={() => ((last.current = Date.now()), setWarn(null))}>Keep working</Button>
          <Button variant="outline" onClick={() => void lock('Locked')}>
            <LogOut className="size-4" /> Lock now
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ devices + sign-ins */

export function DevicesList() {
  const data = useData();
  const toast = useToast();
  const list = useResource(() => data.listDevices(), [data]);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [confirmAll, setConfirmAll] = React.useState(false);
  const me = typeof window !== 'undefined' ? deviceId() : '';
  const rows: DeviceInfo[] = list.data ?? [];
  return (
    <div className="grid gap-2">
      {list.loading && !rows.length ? <p className="text-sm text-muted">Loading…</p> : null}
      {rows.map((d) => (
        <div key={d.deviceId} className="flex items-center gap-3 rounded-2xl border border-line p-3">
          {d.platform === 'web' ? <Laptop className="size-5 text-muted" /> : <Smartphone className="size-5 text-muted" />}
          <div className="min-w-0 flex-1">
            <div className="font-bold">
              {d.label} {d.deviceId === me ? <Badge tone="good">This device</Badge> : null}
            </div>
            <div className="text-[12px] text-muted">Last used {fmtTime(d.lastActiveMs)}</div>
          </div>
          {d.deviceId !== me ? (
            <Button
              variant="outline"
              size="sm"
              disabled={busy === d.deviceId}
              onClick={async () => {
                setBusy(d.deviceId);
                try {
                  await data.signOutDevice(d.deviceId);
                  toast({ tone: 'good', text: `${d.label} will be signed out` });
                  list.reload();
                } catch (e) {
                  toast({ tone: 'bad', text: errMsg(e) });
                } finally {
                  setBusy(null);
                }
              }}
            >
              Sign out
            </Button>
          ) : null}
        </div>
      ))}
      {!list.loading && !rows.length ? <p className="text-sm text-muted">Only this device is signed in.</p> : null}
      {confirmAll ? (
        <div className="grid gap-2 rounded-2xl border border-danger/40 bg-danger/5 p-3 text-sm">
          <p>This signs you out on every phone and browser, including this one. You will need an OTP to sign in again.</p>
          <div className="flex gap-2">
            <Button variant="destructive" size="sm" onClick={() => void data.signOutEverywhere().catch((e) => toast({ tone: 'bad', text: errMsg(e) }))}>
              Sign out everywhere
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmAll(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <button className="mt-1 w-fit text-sm font-semibold text-danger underline" onClick={() => setConfirmAll(true)}>
          Sign out of all devices…
        </button>
      )}
    </div>
  );
}

export function LoginHistory({ max = 100 }: { max?: number }) {
  const data = useData();
  const list = useResource(() => data.listLogins(max), [data, max]);
  return (
    <Card className="grid gap-3">
      <CardTitle>Sign-ins</CardTitle>
      <p className="-mt-2 text-sm text-muted">Who signed in to the shop&apos;s apps, newest first.</p>
      {list.error ? <p className="text-sm text-danger">{list.error}</p> : null}
      <div className="overflow-x-auto">
        <Table>
          <thead>
            <tr>
              <Th>When</Th>
              <Th>Person</Th>
              <Th>Role</Th>
              <Th>Device</Th>
            </tr>
          </thead>
          <tbody>
            {(list.data ?? []).map((l, i) => (
              <tr key={`${l.uid}-${l.atMs}-${i}`}>
                <Td className="num whitespace-nowrap">{fmtTime(l.atMs)}</Td>
                <Td>{l.name ?? '—'}</Td>
                <Td className="capitalize">{l.role.replace('_', ' ')}</Td>
                <Td>{l.device}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      {!list.loading && !(list.data ?? []).length ? <p className="text-sm text-muted">No sign-ins recorded yet.</p> : null}
    </Card>
  );
}

/* ------------------------------------------------------------------ rating */

export function Stars({ value, onChange, size = 'md', label }: { value: number; onChange?: (n: number) => void; size?: 'sm' | 'md'; label: string }) {
  return (
    <div className="flex gap-1" role={onChange ? 'radiogroup' : 'img'} aria-label={onChange ? label : `${label}: ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const s = <Star className={cn(size === 'sm' ? 'size-4' : 'size-8', n <= value ? 'fill-haldi text-haldi' : 'text-line')} />;
        return onChange ? (
          <button key={n} type="button" role="radio" aria-checked={n === value} aria-label={`${n} star${n === 1 ? '' : 's'}`} onClick={() => onChange(n)}>
            {s}
          </button>
        ) : (
          <span key={n}>{s}</span>
        );
      })}
    </div>
  );
}

export function RatingCard({ order, onDone }: { order: OrderRow; onDone: () => void }) {
  const data = useData();
  const toast = useToast();
  const [stars, setStars] = React.useState(0);
  const [riderStars, setRiderStars] = React.useState(0);
  const [tags, setTags] = React.useState<string[]>([]);
  const [comment, setComment] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  if (order.status !== 'DELIVERED') return null;
  if (order.rating) {
    return (
      <Card className="grid gap-1">
        <CardTitle>Your rating</CardTitle>
        <Stars value={order.rating.stars} size="sm" label="Order rating" />
        {order.rating.comment ? <p className="text-sm text-muted">“{order.rating.comment}”</p> : null}
        <p className="text-[12px] text-muted">Thank you — the shop reads every rating.</p>
      </Card>
    );
  }
  const tagList = stars && stars <= 3 ? BAD_TAGS : GOOD_TAGS;
  return (
    <Card className="grid gap-3">
      <CardTitle>How was your order?</CardTitle>
      <Stars value={stars} onChange={setStars} label="Rate the order" />
      {stars ? (
        <>
          <div className="flex flex-wrap gap-2">
            {tagList.map((t) => (
              <button key={t} type="button" onClick={() => setTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]))} className={cn('h-8 rounded-full border px-3 text-[13px] font-semibold', tags.includes(t) ? 'border-kum bg-kum text-kum-ink' : 'border-line')}>
                {t}
              </button>
            ))}
          </div>
          {order.riderName ? (
            <div className="grid gap-1">
              <span className="text-sm font-semibold">Rate {order.riderName} (delivery)</span>
              <Stars value={riderStars} onChange={setRiderStars} label="Rate the rider" />
            </div>
          ) : null}
          <Textarea placeholder="Anything to tell the shop? (optional)" maxLength={300} value={comment} onChange={(e) => setComment(e.target.value)} rows={2} />
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await data.rateOrder({ orderId: order.orderId, stars, riderStars: riderStars || null, tags: tags.filter((t) => (tagList as readonly string[]).includes(t)), comment });
                toast({ tone: 'good', text: 'Thanks for rating!' });
                onDone();
              } catch (e) {
                toast({ tone: 'bad', text: errMsg(e) });
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Submit rating
          </Button>
        </>
      ) : null}
    </Card>
  );
}

