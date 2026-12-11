import * as React from 'react';
import { Button } from '@/components/ui';
import { featureOn } from '@pansari/shared';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Text } from '@/components/text';
import { router, useFocusEffect } from 'expo-router';
import { istDayStart, khataTotals, monthCompare, salesByDay, topItems } from '@pansari/shared';
import { StoreSwitch, useStore } from '@/components/role';
import { Card, ErrorText, rs } from '@/components/ui';
import { useData, useResource } from '@/lib/data';

const DAY_NAME = (ms: number) => new Date(ms + 330 * 60_000).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });

/** Owner's day at a glance: sales, 7-day trend, best sellers, stock to reorder, expiring, khata due. */
export default function Today() {
  const { client } = useData();
  const { storeId } = useStore();
  const from = monthCompare([], Date.now()).lastMonthStartMs;
  const inv = useResource(() => (storeId ? client.listInvoices({ fromMs: from, toMs: Date.now() + 60_000, storeId }) : Promise.resolve([])), [client, storeId]);
  const stock = useResource(() => (storeId ? client.listInventory(storeId) : Promise.resolve([])), [client, storeId]);
  const khata = useResource(() => client.listKhata(), [client]);
  useFocusEffect(React.useCallback(() => (inv.reload(), stock.reload(), khata.reload()), [])); // eslint-disable-line react-hooks/exhaustive-deps

  const now = Date.now();
  const hist = (inv.data ?? []).map((x) => ({ issuedMs: x.issuedMs, grandTotal: x.grandTotal, paymentMethod: x.paymentMethod, tax: x.computation.totals.totalTax, lines: x.computation.lines.map((l) => ({ productId: l.productId, name: l.name, qty: l.qty, total: l.total })) }));
  const todayRows = hist.filter((x) => x.issuedMs >= istDayStart(now));
  const today = todayRows.reduce((s, x) => s + x.grandTotal, 0);
  const cash = todayRows.filter((x) => x.paymentMethod === 'CASH').reduce((s, x) => s + x.grandTotal, 0);
  const week = salesByDay(hist, now, 7);
  const max = Math.max(1, ...week.map((d) => d.total));
  const best = topItems(hist.filter((x) => x.issuedMs >= week[0]!.dayStartMs), 5);
  const month = monthCompare(hist, now);
  const low = (stock.data ?? []).filter((r) => r.isListed && r.lowStock);
  const soon = (stock.data ?? []).filter((r) => r.nearestExpiryMs !== null && r.nearestExpiryMs - now <= 15 * 86_400_000);
  const due = khataTotals(khata.data ?? []);

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={inv.loading} onRefresh={() => (inv.reload(), stock.reload(), khata.reload())} />}>
      {featureOn('expenses') ? <Button variant="outline" title="Money: profit, expenses, suppliers ›" onPress={() => router.push('/owner/money')} /> : null}
      <Pressable onPress={() => router.push('/offers')} className="flex-row items-center justify-between rounded-2xl bg-kum p-4">
        <View className="flex-1">
          <Text className="text-[16px] font-extrabold text-white">Offers & festivals</Text>
          <Text className="text-[13px] text-white/85">Banners, once-a-day popup, sale prices, coupons — switch on or off</Text>
        </View>
        <Text className="text-xl font-bold text-haldi">›</Text>
      </Pressable>
      <StoreSwitch />
      <Card className="gap-1 bg-kum">
        <Text className="text-sm font-semibold text-white/80">Sales today</Text>
        <Text className="text-3xl font-extrabold text-white">{rs(today)}</Text>
        <Text className="text-sm text-white/80">{todayRows.length} bills · cash {rs(cash)} · GST {rs(todayRows.reduce((s, x) => s + x.tax, 0))}</Text>
      </Card>
      <Card className="gap-3">
        <View className="flex-row items-baseline justify-between">
          <Text className="text-[16px] font-bold text-ink">Last 7 days</Text>
          <Text className="text-xs text-muted">Month {rs(month.mtd)}{month.changePct !== null ? ` · ${month.changePct >= 0 ? '▲' : '▼'}${Math.abs(month.changePct)}%` : ''}</Text>
        </View>
        <View className="h-32 flex-row items-end gap-1.5">
          {week.map((d, i) => (
            <View key={d.dayStartMs} className="flex-1 items-center gap-1">
              <View className={`w-full rounded-t-md ${i === 6 ? 'bg-kum' : 'bg-haldi'}`} style={{ height: Math.max(3, (d.total / max) * 96) }} />
              <Text className="text-[10px] text-muted">{i === 6 ? 'Today' : DAY_NAME(d.dayStartMs)}</Text>
            </View>
          ))}
        </View>
      </Card>
      <Card className="gap-2">
        <Text className="text-[16px] font-bold text-ink">Best sellers · 7 days</Text>
        {best.map((b, i) => (
          <View key={b.productId} className="flex-row justify-between gap-2">
            <Text className="flex-1 text-sm text-ink" numberOfLines={1}>{i + 1}. {b.name}</Text>
            <Text className="text-sm font-bold text-ink">{rs(b.value)}</Text>
          </View>
        ))}
        {!inv.loading && !best.length ? <Text className="text-sm text-muted">No sales in the last 7 days.</Text> : null}
      </Card>
      <View className="flex-row gap-3">
        <Card className="flex-1 gap-1">
          <Text className="text-xs text-muted">Running low</Text>
          <Text className={`text-2xl font-extrabold ${low.length ? 'text-warn' : 'text-leaf'}`}>{low.length}</Text>
          {low.slice(0, 3).map((r) => (
            <Text key={r.productId} className="text-xs text-ink" numberOfLines={1}>{r.product.name} · {r.onHand} left</Text>
          ))}
        </Card>
        <Card className="flex-1 gap-1">
          <Text className="text-xs text-muted">Expiring in 15 days</Text>
          <Text className={`text-2xl font-extrabold ${soon.length ? 'text-danger' : 'text-leaf'}`}>{soon.length}</Text>
          {soon.slice(0, 3).map((r) => (
            <Text key={r.productId} className="text-xs text-ink" numberOfLines={1}>{r.product.name}</Text>
          ))}
        </Card>
      </View>
      <Card className="gap-1">
        <Text className="text-xs text-muted">Khata to collect</Text>
        <Text className="text-2xl font-extrabold text-kum" onPress={() => router.push('/owner/khata')}>{rs(due.totalDue)}</Text>
        <Text className="text-xs text-muted">{due.withDue} customers · tap to open</Text>
      </Card>
      {inv.error ? <ErrorText>{inv.error}</ErrorText> : null}
    </ScrollView>
  );
}
