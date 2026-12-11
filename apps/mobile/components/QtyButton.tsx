import * as React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/text';
import { Bell, BellRing, Heart } from 'lucide-react-native';
import { BRAND, featureOn, suggestSubstitutes } from '@pansari/shared';
import type { InventoryRow } from '@pansari/client';
import { Sheet } from '@/components/role';
import { rs } from '@/components/ui';
import { useShop } from '@/lib/shop';

export function QtyButton({ row }: { row: InventoryRow }) {
  const { cart, setQty } = useShop();
  const n = cart[row.productId] ?? 0;
  if (row.onHand <= 0) return <OutOfStock row={row} />;
  if (!n)
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`Add ${row.product.name}`} onPress={() => setQty(row.productId, 1)} className="h-9 items-center justify-center rounded-xl border border-leaf bg-surface px-4">
        <Text className="font-extrabold text-leaf">ADD</Text>
      </Pressable>
    );
  return (
    <View className="h-9 flex-row items-center overflow-hidden rounded-xl bg-leaf">
      <Pressable accessibilityLabel="One less" onPress={() => setQty(row.productId, n - 1)} className="h-9 w-9 items-center justify-center">
        <Text className="text-lg font-bold text-white">−</Text>
      </Pressable>
      <Text className="min-w-6 text-center font-bold text-white">{n}</Text>
      <Pressable accessibilityLabel="One more" disabled={n >= Math.floor(row.onHand)} onPress={() => setQty(row.productId, n + 1)} className="h-9 w-9 items-center justify-center">
        <Text className="text-lg font-bold text-white">+</Text>
      </Pressable>
    </View>
  );
}

export function WishHeart({ productId }: { productId: string }) {
  const { wish, toggleWish } = useShop();
  if (!featureOn('wishlist')) return null;
  const on = wish.has(productId);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={on ? 'Remove from saved items' : 'Save item'} accessibilityState={{ selected: on }} onPress={() => toggleWish(productId)} className="absolute right-1.5 top-1.5 h-8 w-8 items-center justify-center rounded-full bg-white/85">
      <Heart size={16} color={on ? BRAND.colors.primary : '#23140b'} fill={on ? BRAND.colors.primary : 'transparent'} />
    </Pressable>
  );
}

function OutOfStock({ row }: { row: InventoryRow }) {
  const { alerts, toggleAlert, catalog } = useShop();
  const [open, setOpen] = React.useState(false);
  const on = alerts.has(row.productId);
  const toCand = (r: InventoryRow) => ({ productId: r.productId, name: r.product.name, category: r.product.category, price: r.salePrice ?? r.shelfPrice, inStock: r.onHand > 0 });
  const subs = suggestSubstitutes(toCand(row), catalog.map(toCand), 4);
  return (
    <View className="items-end gap-1">
      <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => toggleAlert(row.productId)} className={`h-8 flex-row items-center gap-1 rounded-lg border px-2 ${on ? 'border-leaf' : 'border-line'}`}>
        {on ? <BellRing size={13} color="#2f7a35" /> : <Bell size={13} color="#23140b" />}
        <Text className={`text-[12px] font-bold ${on ? 'text-leaf' : 'text-ink'}`}>{on ? "We'll tell you" : 'Notify me'}</Text>
      </Pressable>
      {subs.length ? (
        <Pressable onPress={() => setOpen(true)}>
          <Text className="text-[12px] font-semibold text-kum">Similar items</Text>
        </Pressable>
      ) : null}
      <Sheet open={open} title="Similar items in stock" onClose={() => setOpen(false)}>
        <View className="gap-2">
          <Text className="text-[13px] text-muted">{row.product.name} is out of stock right now.</Text>
          {subs.map((c) => {
            const r = catalog.find((x) => x.productId === c.productId)!;
            return (
              <View key={c.productId} className="flex-row items-center justify-between gap-3 rounded-xl border border-line p-2.5">
                <View className="flex-1">
                  <Text numberOfLines={1} className="font-bold text-ink">{r.product.name}</Text>
                  <Text className="text-[13px] text-muted">{r.product.netQuantity} · {rs(c.price)}</Text>
                </View>
                <QtyButton row={r} />
              </View>
            );
          })}
        </View>
      </Sheet>
    </View>
  );
}
