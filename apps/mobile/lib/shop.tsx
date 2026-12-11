/** Customer shop state on the phone: address → serving store → catalogue → cart. */
import * as React from 'react';
import { Alert } from 'react-native';
import { deliveryFee, featureOn, MIN_ORDER_VALUE, roundHalfUp } from '@pansari/shared';
import type { Address, CustomerProfile, DeliveryCheck, InventoryRow, ShopPromos } from '@pansari/client';
import { errMsg, useData, useResource } from './data';

interface Cart { storeId: string; items: Record<string, number> }

export interface ShopState {
  isCustomer: boolean;
  profile: CustomerProfile | null;
  reloadProfile: () => void;
  address: Address | null;
  chooseAddress: (id: string) => void;
  check: DeliveryCheck | null;
  storeId: string | null;
  catalog: InventoryRow[];
  catalogLoading: boolean;
  reloadCatalog: () => void;
  cart: Record<string, number>;
  setQty: (productId: string, qty: number) => void;
  clearCart: () => void;
  lines: { row: InventoryRow; qty: number }[];
  count: number;
  itemsTotal: number;
  fee: number;
  total: number;
  /** Paise added or removed by rounding to the rupee (as on the bill). */
  roundOff: number;
  minOrderShort: number;
  promos: ShopPromos | null;
  wish: Set<string>;
  toggleWish: (productId: string) => void;
  alerts: Set<string>;
  toggleAlert: (productId: string) => void;
}

const Ctx = React.createContext<ShopState | null>(null);
export const useShop = () => {
  const c = React.useContext(Ctx);
  if (!c) throw new Error('useShop outside ShopProvider');
  return c;
};

export function ShopProvider({ children }: { children: React.ReactNode }) {
  const { client, user, storage } = useData();
  const isCustomer = user?.role === 'customer';
  const prof = useResource(() => (isCustomer ? client.myProfile() : Promise.resolve(null)), [client, user?.uid, isCustomer]);
  const [addrId, setAddrId] = React.useState(() => storage.getItem('px-addr') ?? '');
  const [cart, setCart] = React.useState<Cart>(() => {
    try {
      return JSON.parse(storage.getItem('px-cart') ?? '') as Cart;
    } catch {
      return { storeId: '', items: {} };
    }
  });
  const address = prof.data?.addresses.find((a) => a.id === addrId) ?? prof.data?.addresses[0] ?? null;
  const check = useResource(() => client.checkDelivery(address ? { pincode: address.pincode, location: address.location } : { pincode: '302003' }), [client, address?.id, address?.pincode]);
  const storeId = check.data?.storeId ?? 'S1';
  const catalog = useResource(() => client.shopCatalog(storeId), [client, storeId]);
  const promos = useResource(() => client.shopPromos(storeId), [client, storeId]);
  const wishRes = useResource(() => (isCustomer && featureOn('wishlist') ? client.listWishlist() : Promise.resolve([] as string[])), [client, user?.uid, isCustomer]);
  const alertRes = useResource(() => (isCustomer ? client.listStockAlerts(storeId) : Promise.resolve([] as string[])), [client, user?.uid, isCustomer, storeId]);
  const [wish, setWish] = React.useState<Set<string>>(new Set());
  const [alerts, setAlerts] = React.useState<Set<string>>(new Set());
  React.useEffect(() => setWish(new Set(wishRes.data ?? [])), [wishRes.data]);
  React.useEffect(() => setAlerts(new Set(alertRes.data ?? [])), [alertRes.data]);
  const flip = (set: Set<string>, id: string, on: boolean) => {
    const n = new Set(set);
    if (on) n.add(id);
    else n.delete(id);
    return n;
  };
  const toggle = (which: 'wish' | 'alert', productId: string) => {
    if (!isCustomer) return Alert.alert('Sign in first', which === 'wish' ? 'Sign in to save items.' : 'Sign in and we will tell you when it is back.');
    const set = which === 'wish' ? setWish : setAlerts;
    const on = !(which === 'wish' ? wish : alerts).has(productId);
    set((x) => flip(x, productId, on));
    (which === 'wish' ? client.setWishlist(productId, on) : client.setStockAlert(storeId, productId, on)).catch((e) => {
      set((x) => flip(x, productId, !on));
      Alert.alert('Could not save', errMsg(e));
    });
  };

  const save = (c: Cart) => {
    storage.setItem('px-cart', JSON.stringify(c));
    return c;
  };
  React.useEffect(() => {
    setCart((c) => (c.storeId === storeId ? c : save({ storeId, items: {} })));
  }, [storeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const byId = new Map((catalog.data ?? []).map((r) => [r.productId, r]));
  const lines = Object.entries(cart.items).map(([id, qty]) => ({ row: byId.get(id)!, qty })).filter((l) => l.row);
  const itemsTotal = lines.reduce((a, l) => a + roundHalfUp((l.row.salePrice ?? l.row.shelfPrice) * l.qty), 0);
  const fee = check.data?.serviceable && itemsTotal > 0 ? deliveryFee(itemsTotal, check.data) : 0;

  const value: ShopState = {
    isCustomer,
    profile: prof.data,
    reloadProfile: prof.reload,
    address,
    chooseAddress: (id) => {
      setAddrId(id);
      storage.setItem('px-addr', id);
    },
    check: check.data,
    storeId,
    catalog: catalog.data ?? [],
    catalogLoading: catalog.loading,
    reloadCatalog: catalog.reload,
    cart: cart.items,
    setQty: (productId, qty) =>
      setCart((c) => {
        const items = { ...c.items };
        if (qty <= 0) delete items[productId];
        else items[productId] = qty;
        return save({ storeId, items });
      }),
    clearCart: () => setCart(save({ storeId, items: {} })),
    lines,
    count: lines.reduce((a, l) => a + l.qty, 0),
    itemsTotal,
    fee,
    // The GST bill rounds the grand total to the nearest rupee — show the same figure here.
    total: roundHalfUp((itemsTotal + fee) / 100) * 100,
    roundOff: roundHalfUp((itemsTotal + fee) / 100) * 100 - (itemsTotal + fee),
    minOrderShort: itemsTotal > 0 && itemsTotal < MIN_ORDER_VALUE ? MIN_ORDER_VALUE - itemsTotal : 0,
    promos: promos.data,
    wish,
    toggleWish: (id) => toggle('wish', id),
    alerts,
    toggleAlert: (id) => toggle('alert', id),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
