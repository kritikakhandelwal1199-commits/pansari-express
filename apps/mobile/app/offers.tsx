import * as React from 'react';
import { Alert, Pressable, ScrollView, Switch, View } from 'react-native';
import { Text } from '@/components/text';
import { couponTerms, FESTIVAL_THEME_IDS, FESTIVAL_THEMES, istDayKey, istDayStartMs, promoState, type FestivalTheme } from '@pansari/shared';
import type { PromoKind } from '@pansari/client';
import { RoleGate } from '@/components/role';
import { Badge, Card } from '@/components/ui';
import { errMsg, useData, useResource } from '@/lib/data';
import { BannerTile } from '@/lib/engage';

const DAY = 86_400_000;
const STATE = { LIVE: { label: 'Showing now', tone: 'good' }, SCHEDULED: { label: 'Starts later', tone: 'warn' }, ENDED: { label: 'Ended', tone: 'neutral' }, OFF: { label: 'Switched off', tone: 'bad' } } as const;
const dates = (a: number, b: number) => {
  const f = (ms: number) => new Date(ms + 330 * 60_000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${f(a)} – ${f(b - 1)}`;
};

function Offers() {
  const { client } = useData();
  const p = useResource(() => client.listPromos(), [client]);
  const [busy, setBusy] = React.useState<string | null>(null);
  const now = Date.now();
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
      p.reload();
    } catch (e) {
      Alert.alert('Could not save', errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  const toggle = (kind: PromoKind, id: string, on: boolean) => run(`${kind}:${id}`, () => client.setPromoActive(kind, id, on));
  const remove = (kind: PromoKind, id: string, what: string) =>
    Alert.alert(`Delete ${what}?`, 'You can switch it off instead to keep it for next year.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void run(`${kind}:${id}`, () => client.deletePromo(kind, id)) },
    ]);
  const quick = (t: FestivalTheme) => {
    const th = FESTIVAL_THEMES[t];
    const start = istDayStartMs(istDayKey(now));
    void run('new', () => client.saveBanner({ placement: 'HOME', theme: t, title: th.title, subtitle: th.subtitle, startsMs: start, endsMs: start + 7 * DAY, sort: 10 }));
  };
  const Row = ({ kind, id, active, children, what }: { kind: PromoKind; id: string; active: boolean; children: React.ReactNode; what: string }) => (
    <View className="flex-row items-center justify-between gap-3">
      <View className="flex-1">{children}</View>
      <Switch value={active} disabled={busy === `${kind}:${id}`} onValueChange={(v) => void toggle(kind, id, v)} trackColor={{ true: '#2f7a35' }} accessibilityLabel={`${what} on or off`} />
      <Pressable onPress={() => remove(kind, id, what)} hitSlop={8}>
        <Text className="font-bold text-danger">Delete</Text>
      </Pressable>
    </View>
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
      <Card className="gap-2">
        <Text className="text-[16px] font-bold text-ink">Start a festival banner (7 days)</Text>
        <View className="flex-row flex-wrap gap-2">
          {FESTIVAL_THEME_IDS.map((t) => (
            <Pressable key={t} disabled={busy === 'new'} onPress={() => quick(t)} className="rounded-xl px-3 py-2" style={{ backgroundColor: FESTIVAL_THEMES[t].bg }}>
              <Text className="text-[12px] font-bold" style={{ color: FESTIVAL_THEMES[t].fg }}>
                {FESTIVAL_THEMES[t].label}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text className="text-xs text-muted">Change words, dates, popups, sale prices and coupons on the website: Seller portal → Offers & festivals.</Text>
      </Card>

      <Text className="text-[15px] font-extrabold text-ink">Banners & popup</Text>
      {(p.data?.banners ?? []).map((b) => {
        const st = STATE[promoState(b, now)];
        return (
          <Card key={b.bannerId} className="gap-2">
            <BannerTile b={{ ...b, ctaLabel: null }} />
            <Row kind="banner" id={b.bannerId} active={b.active} what={`“${b.title}”`}>
              <Badge label={st.label} tone={st.tone} />
              <Text className="mt-1 text-xs text-muted">{b.placement === 'POPUP' ? 'Popup, once a day' : 'Home banner'} · {dates(b.startsMs, b.endsMs)}</Text>
            </Row>
          </Card>
        );
      })}

      <Text className="text-[15px] font-extrabold text-ink">Sale prices</Text>
      {(p.data?.sales ?? []).map((x) => (
        <Card key={x.saleId}>
          <Row kind="sale" id={x.saleId} active={x.active} what={x.name}>
            <Text className="font-bold text-ink">{x.percentOff}% off · {x.name}</Text>
            <Text className="text-xs text-muted">{STATE[promoState(x, now)].label} · {dates(x.startsMs, x.endsMs)}</Text>
          </Row>
        </Card>
      ))}

      <Text className="text-[15px] font-extrabold text-ink">Coupons</Text>
      {(p.data?.coupons ?? []).map((c) => (
        <Card key={c.code}>
          <Row kind="coupon" id={c.code} active={c.active} what={`code ${c.code}`}>
            <Text className="font-bold text-ink">{c.code} · {c.title}</Text>
            <Text className="text-xs text-muted">{couponTerms(c)} · used {c.usedCount} · {STATE[promoState(c, now)].label}</Text>
          </Row>
        </Card>
      ))}
    </ScrollView>
  );
}

export default function OffersScreen() {
  return (
    <RoleGate roles={['seller']}>
      <Offers />
    </RoleGate>
  );
}
