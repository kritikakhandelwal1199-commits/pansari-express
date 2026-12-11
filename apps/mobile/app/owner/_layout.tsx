import { Tabs } from 'expo-router';
import { BadgeCheck, Bike, BookOpen, Boxes, LayoutGrid, Users } from 'lucide-react-native';
import { RoleGate, SignOutButton, StoreProvider } from '@/components/role';
import { featureOn } from '@pansari/shared';
import { BRAND } from '@pansari/shared';

const tab = { tabBarActiveTintColor: BRAND.colors.primary, tabBarInactiveTintColor: '#7a6352', headerStyle: { backgroundColor: BRAND.colors.background }, headerTintColor: '#23140b', sceneStyle: { backgroundColor: BRAND.colors.background }, headerRight: () => <SignOutButton /> };

export default function OwnerLayout() {
  return (
    <RoleGate roles={['seller']}>
      <StoreProvider>
        <Tabs screenOptions={tab}>
          <Tabs.Screen name="today" options={{ title: 'Today', tabBarIcon: ({ color, size }) => <LayoutGrid color={color} size={size} /> }} />
          <Tabs.Screen name="index" options={{ href: featureOn('delivery') ? undefined : null, title: 'Orders', tabBarIcon: ({ color, size }) => <Bike color={color} size={size} /> }} />
          <Tabs.Screen name="khata" options={{ href: featureOn('khata') ? undefined : null, title: 'Khata', tabBarIcon: ({ color, size }) => <BookOpen color={color} size={size} /> }} />
          <Tabs.Screen name="riders" options={{ href: featureOn('riders') ? undefined : null, title: 'Riders', tabBarIcon: ({ color, size }) => <Users color={color} size={size} /> }} />
          <Tabs.Screen name="stock" options={{ title: 'Stock', tabBarIcon: ({ color, size }) => <Boxes color={color} size={size} /> }} />
          <Tabs.Screen name="returns" options={{ href: null, title: 'Returns' }} />
          <Tabs.Screen name="kyc" options={{ title: 'KYC', tabBarIcon: ({ color, size }) => <BadgeCheck color={color} size={size} /> }} />
        </Tabs>
      </StoreProvider>
    </RoleGate>
  );
}
