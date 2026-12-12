/**
 * Phase 6 on the phone: push notifications, the session guard (device registration, signed out from
 * another device, idle sign-out for staff), the bell, festival banners + once-a-day popup, sale prices
 * and rating. Same rules as the website (packages/shared).
 */
import * as React from 'react';
import { AppState, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/text';
import { router, usePathname } from 'expo-router';
import { Bell, Star, X } from 'lucide-react-native';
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
import type { InventoryRow, Notif, OrderRow } from '@pansari/client';
import { Button, Card, rs } from '@/components/ui';
import { errMsg, useData } from './data';
import { BRAND } from '@pansari/shared';

/* ------------------------------------------------------------------ links */

/** Notification links are website paths; map them to phone screens. */
export function routeFor(link: string | null | undefined): string {
  if (!link) return '/';
  const id = /[?&]id=([^&]+)/.exec(link)?.[1];
  if (link.startsWith('/shop/orders/view') && id) return `/order/${id}`;
  if (link.startsWith('/staff/pick') && id) return `/pick/${id}`;
  if (link.startsWith('/shop/cart')) return '/cart';
  if (link.startsWith('/shop/account')) return '/account';
  if (link.startsWith('/shop')) return '/';
  if (link.startsWith('/seller')) return '/owner';
  if (link.startsWith('/rider')) return '/rider';
  if (link.startsWith('/compliance')) return '/compliance';
  if (link.startsWith('/staff')) return '/staff';
  return '/';
}

/* ------------------------------------------------------------------ push */

let pushToken: string | null = null;

/** Asks for notification permission and returns this phone's push token (FCM on Android). */
export async function registerPush(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  try {
    const N = await import('expo-notifications');
    if (Platform.OS === 'android') {
      await N.setNotificationChannelAsync('orders', { name: 'Orders and deliveries', importance: N.AndroidImportance.HIGH, sound: 'default' });
      await N.setNotificationChannelAsync('offers', { name: 'Offers and festivals', importance: N.AndroidImportance.DEFAULT });
    }
    let perm = await N.getPermissionsAsync();
    if (!perm.granted) perm = await N.requestPermissionsAsync();
    if (!perm.granted) return null;
    N.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
    N.addNotificationResponseReceivedListener((r) => {
      const link = (r.notification.request.content.data as { link?: string } | undefined)?.link;
      router.push(routeFor(link) as never);
    });
    const t = await N.getDevicePushTokenAsync();
    pushToken = typeof t.data === 'string' ? t.data : null;
    return pushToken;
  } catch {
    // No Firebase config in this build (demo APK) or no Play services: the bell inbox still works.
    return null;
  }
}

/* ------------------------------------------------------------------ session guard */

let justLoggedIn = false;
/** Call right after a successful OTP sign-in (records the login on the server). */
export function markJustLoggedIn() {
  justLoggedIn = true;
}

const lastActivity = { at: Date.now() };
/** Touch handler for the root view: any tap counts as activity for the idle sign-out. */
export const touchedNow = () => {
  lastActivity.at = Date.now();
};

/** This phone's device id (kept in app storage). */
export function deviceIdFrom(storage: Storage): string {
  let id = storage.getItem('px-device') ?? '';
  if (!/^[a-f0-9]{24}$/.test(id)) {
    id = newDeviceId();
    storage.setItem('px-device', id);
  }
  return id;
}
export const appPlatform = (): 'web' | 'android' | 'ios' => (Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web');
export const appDeviceLabel = () => (appPlatform() === 'web' ? deviceLabel(typeof navigator !== 'undefined' ? navigator.userAgent : '') : deviceLabel('', appPlatform() as 'android' | 'ios'));
const ACTIVE_KEY = 'px-active-until';

export function SessionGuard() {
  const { client, user, storage } = useData();
  const [warn, setWarn] = React.useState<number | null>(null);

  React.useEffect(() => {
    if (!user || user.isAnonymous) return;
    let alive = true;
    const id = deviceIdFrom(storage);
    const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
    const check = async (first: boolean) => {
      const isLogin = first && justLoggedIn;
      if (isLogin) justLoggedIn = false;
      const token = first ? await registerPush() : pushToken;
      try {
        const r = await client.registerDevice({ deviceId: id, label: platform === 'web' ? deviceLabel(typeof navigator !== 'undefined' ? navigator.userAgent : '') : deviceLabel('', platform), platform, pushToken: token, isLogin });
        if (alive && r.revoked) {
          await client.signOut();
          router.replace('/login');
        }
      } catch {
        /* offline */
      }
    };
    void check(true);
    const t = setInterval(() => void check(false), 5 * 60_000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void check(false));
    return () => {
      alive = false;
      clearInterval(t);
      sub.remove();
    };
  }, [client, user, storage]);

  // Accounts that still need an email or a PIN finish setting up first.
  const path = usePathname();
  const onLogin = path.startsWith('/login');
  React.useEffect(() => {
    if (!user || user.isAnonymous || onLogin) return;
    let alive = true;
    void client
      .securityStatus(deviceIdFrom(storage))
      .then((s) => alive && nextSetupStep(s) && router.push('/login?setup=1'))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [client, user?.uid, storage, onLogin]);

  /** Lock = sign out here; the sign-in screen opens with the PIN (no SMS). */
  const lock = React.useCallback(async () => {
    setWarn(null);
    await client.signOut();
    router.replace('/login');
  }, [client]);

  React.useEffect(() => {
    if (!user || !idleSignOutApplies(user.role)) return;
    lastActivity.at = Date.now();
    // Opened again after a long break: ask for the PIN first (only if this person has one here).
    const until = Number(storage.getItem(ACTIVE_KEY) ?? 0);
    if (until && until < Date.now()) void client.trustedProfiles().then((l) => l.some((p) => p.uid === user.uid) && void lock());
    const t = setInterval(() => {
      storage.setItem(ACTIVE_KEY, String(lastActivity.at + STAFF_IDLE_MINUTES * 60_000));
      const s = idleState(lastActivity.at, Date.now());
      if (s.expired) void lock();
      else setWarn(s.warn ? s.secondsLeft : null);
    }, 1000);
    return () => clearInterval(t);
  }, [client, user, storage, lock]);

  if (warn === null) return null;
  return (
    <Modal transparent animationType="fade" onRequestClose={() => (touchedNow(), setWarn(null))}>
      <View className="flex-1 items-center justify-center bg-black/50 p-6">
        <Card className="w-full gap-3">
          <Text className="text-lg font-bold text-ink">Still there?</Text>
          <Text className="text-sm text-muted">Staff screens lock after {STAFF_IDLE_MINUTES} minutes without use; your PIN opens them again. Locking in {warn} s.</Text>
          <Button title="Keep working" onPress={() => (touchedNow(), setWarn(null))} />
        </Card>
      </View>
    </Modal>
  );
}

/* ------------------------------------------------------------------ notifications */

export function useNotifications() {
  const { client, user, storage } = useData();
  const [list, setList] = React.useState<Notif[]>([]);
  const [seen, setSeen] = React.useState(0);
  const key = user ? `px-seen-${user.uid}` : '';
  const load = React.useCallback(async () => {
    if (!user || user.isAnonymous) return;
    try {
      setList(await client.listNotifications(50));
    } catch {}
  }, [client, user]);
  React.useEffect(() => {
    if (!user) return setList([]);
    setSeen(Number(storage.getItem(key) ?? 0));
    void load();
    const t = setInterval(() => void load(), 45_000);
    return () => clearInterval(t);
  }, [user, key, load, storage]);
  const markAll = () => {
    const top = Math.max(Date.now(), ...list.map((n) => n.atMs));
    storage.setItem(key, String(top));
    setSeen(top);
  };
  return { list, seen, unread: unreadCount(list, seen), markAll, reload: load };
}

/** Header bell: opens the notifications screen. */
export function BellButton() {
  const { user } = useData();
  const n = useNotifications();
  if (!user || user.isAnonymous) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={n.unread ? `Notifications, ${n.unread} new` : 'Notifications'} hitSlop={8} className="h-10 w-10 items-center justify-center" onPress={() => router.push('/notifications')}>
      <Bell color="#7a6352" size={20} />
      {n.unread ? (
        <View className="absolute right-0.5 top-0.5 min-w-[16px] items-center rounded-full bg-danger px-1">
          <Text className="text-[10px] font-bold text-white">{n.unread > 9 ? '9+' : n.unread}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/* ------------------------------------------------------------------ banners + popup */

export function BannerTile({ b, onPress }: { b: Banner; onPress?: () => void }) {
  const th = FESTIVAL_THEMES[b.theme] ?? FESTIVAL_THEMES.sale;
  return (
    <Pressable onPress={onPress} className="min-h-[120px] justify-between rounded-3xl p-4" style={{ backgroundColor: th.bg }}>
      <View>
        <Text className="text-[10px] font-bold uppercase" style={{ color: th.accent }}>
          {th.label}
        </Text>
        <Text className="mt-0.5 text-xl font-extrabold" style={{ color: th.fg }}>
          {b.title}
        </Text>
        {b.subtitle ? (
          <Text className="mt-1 text-[13px]" style={{ color: th.fg, opacity: 0.9 }}>
            {b.subtitle}
          </Text>
        ) : null}
      </View>
      {b.ctaLabel ? (
        <Text className="mt-3 self-start overflow-hidden rounded-full px-3 py-1 text-[12px] font-bold" style={{ backgroundColor: th.accent, color: th.bg }}>
          {b.ctaLabel} ›
        </Text>
      ) : null}
    </Pressable>
  );
}

export function BannerStrip({ banners, onOpen }: { banners: Banner[]; onOpen: (b: Banner) => void }) {
  if (!banners.length) return null;
  return (
    <ScrollView horizontal pagingEnabled={false} snapToInterval={300} decelerationRate="fast" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
      {banners.map((b) => (
        <View key={b.bannerId} style={{ width: 290 }}>
          <BannerTile b={b} onPress={() => onOpen(b)} />
        </View>
      ))}
    </ScrollView>
  );
}

export function DailyPopupModal({ popups, storeId, onOpen }: { popups: Banner[]; storeId: string | null; onOpen: (b: Banner) => void }) {
  const { storage } = useData();
  const [b, setB] = React.useState<Banner | null>(null);
  React.useEffect(() => {
    let seen: PopupSeen = {};
    try {
      seen = JSON.parse(storage.getItem('px-popup-seen') ?? '{}') as PopupSeen;
    } catch {}
    const show = dailyPopup(popups, seen, Date.now(), storeId);
    if (!show) return;
    const t = setTimeout(() => {
      setB(show);
      storage.setItem('px-popup-seen', JSON.stringify(markPopupSeen(seen, show.bannerId, Date.now())));
    }, 900);
    return () => clearTimeout(t);
  }, [popups, storeId, storage]);
  if (!b) return null;
  return (
    <Modal transparent animationType="fade" onRequestClose={() => setB(null)}>
      <View className="flex-1 justify-center bg-black/50 p-5">
        <View className="gap-3 rounded-3xl bg-surface p-4">
          <Pressable accessibilityLabel="Close" onPress={() => setB(null)} className="self-end p-1">
            <X color="#7a6352" size={20} />
          </Pressable>
          <BannerTile b={b} onPress={() => (setB(null), onOpen(b))} />
          <Button title={b.target?.kind === 'coupon' ? `Use code ${b.target.code}` : b.ctaLabel ?? 'Shop now'} onPress={() => (setB(null), onOpen(b))} />
          <Text className="text-center text-xs text-muted">You will see this once a day.</Text>
        </View>
      </View>
    </Modal>
  );
}

/* ------------------------------------------------------------------ prices + rating */

export const unitPrice = (r: InventoryRow) => r.salePrice ?? r.shelfPrice;

export function PriceText({ r }: { r: InventoryRow }) {
  const strike = r.salePrice ? r.shelfPrice : r.mrp > r.shelfPrice ? r.mrp : 0;
  return (
    <View>
      <Text className={`text-[15px] font-extrabold ${r.salePrice ? 'text-leaf' : 'text-ink'}`}>{rs(unitPrice(r))}</Text>
      {strike ? <Text className="text-xs text-muted line-through">{rs(strike)}</Text> : null}
    </View>
  );
}

function StarRow({ value, onChange, label }: { value: number; onChange?: (n: number) => void; label: string }) {
  return (
    <View className="flex-row gap-1" accessibilityLabel={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} disabled={!onChange} onPress={() => onChange?.(n)} accessibilityLabel={`${n} star${n === 1 ? '' : 's'}`} hitSlop={4}>
          <Star size={onChange ? 30 : 16} color={n <= value ? BRAND.colors.accent : '#e2d6c8'} fill={n <= value ? BRAND.colors.accent : 'transparent'} />
        </Pressable>
      ))}
    </View>
  );
}

export function RatingBox({ order, onDone }: { order: OrderRow; onDone: () => void }) {
  const { client } = useData();
  const [stars, setStars] = React.useState(0);
  const [riderStars, setRiderStars] = React.useState(0);
  const [tags, setTags] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  if (order.status !== 'DELIVERED') return null;
  if (order.rating)
    return (
      <Card className="gap-1">
        <Text className="font-bold text-ink">Your rating</Text>
        <StarRow value={order.rating.stars} label="Your rating" />
      </Card>
    );
  const list = stars && stars <= 3 ? BAD_TAGS : GOOD_TAGS;
  return (
    <Card className="gap-3">
      <Text className="text-[16px] font-bold text-ink">How was your order?</Text>
      <StarRow value={stars} onChange={setStars} label="Rate the order" />
      {stars ? (
        <>
          <View className="flex-row flex-wrap gap-2">
            {list.map((t) => (
              <Pressable key={t} onPress={() => setTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]))} className={`h-8 justify-center rounded-full border px-3 ${tags.includes(t) ? 'border-kum bg-kum' : 'border-line'}`}>
                <Text className={`text-[13px] font-semibold ${tags.includes(t) ? 'text-white' : 'text-ink'}`}>{t}</Text>
              </Pressable>
            ))}
          </View>
          {order.riderName ? (
            <View className="gap-1">
              <Text className="text-sm font-semibold text-ink">Rate {order.riderName}</Text>
              <StarRow value={riderStars} onChange={setRiderStars} label="Rate the rider" />
            </View>
          ) : null}
          {err ? <Text className="text-sm text-danger">{err}</Text> : null}
          <Button
            title="Submit rating"
            busy={busy}
            onPress={async () => {
              setBusy(true);
              setErr(null);
              try {
                await client.rateOrder({ orderId: order.orderId, stars, riderStars: riderStars || null, tags: tags.filter((t) => (list as readonly string[]).includes(t)) });
                onDone();
              } catch (e) {
                setErr(errMsg(e));
              } finally {
                setBusy(false);
              }
            }}
          />
        </>
      ) : null}
    </Card>
  );
}
