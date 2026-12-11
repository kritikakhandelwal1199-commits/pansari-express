import { Tabs } from 'expo-router';
import { House, Package, ShoppingBag, User } from 'lucide-react-native';
import { useShop } from '@/lib/shop';
import { BRAND } from '@pansari/shared';

export default function TabsLayout() {
  const { count } = useShop();
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: BRAND.colors.primary, tabBarInactiveTintColor: '#7a6352', headerStyle: { backgroundColor: BRAND.colors.background }, headerTintColor: '#23140b', sceneStyle: { backgroundColor: BRAND.colors.background } }}>
      <Tabs.Screen name="index" options={{ title: 'Shop', headerShown: false, tabBarIcon: ({ color, size }) => <House color={color} size={size} /> }} />
      <Tabs.Screen name="cart" options={{ title: 'Cart', tabBarBadge: count || undefined, tabBarBadgeStyle: { backgroundColor: '#2f7a35' }, tabBarIcon: ({ color, size }) => <ShoppingBag color={color} size={size} /> }} />
      <Tabs.Screen name="orders" options={{ title: 'Orders', tabBarIcon: ({ color, size }) => <Package color={color} size={size} /> }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarIcon: ({ color, size }) => <User color={color} size={size} /> }} />
    </Tabs>
  );
}
