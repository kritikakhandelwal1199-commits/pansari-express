import { Tabs } from 'expo-router';
import { ClipboardCheck, PackageCheck, PackagePlus, SprayCan } from 'lucide-react-native';
import { RoleGate, SignOutButton, StoreProvider } from '@/components/role';
import { BRAND } from '@pansari/shared';
import { useT } from '@/lib/lang';

const tab = { tabBarActiveTintColor: BRAND.colors.primary, tabBarInactiveTintColor: '#7a6352', headerStyle: { backgroundColor: BRAND.colors.background }, headerTintColor: '#23140b', sceneStyle: { backgroundColor: BRAND.colors.background }, headerRight: () => <SignOutButton /> };

export default function StaffLayout() {
  const t = useT();
  return (
    <RoleGate roles={['staff', 'seller']}>
      <StoreProvider>
        <Tabs screenOptions={tab}>
          <Tabs.Screen name="index" options={{ title: t('Pick & pack'), tabBarIcon: ({ color, size }) => <PackageCheck color={color} size={size} /> }} />
          <Tabs.Screen name="receive" options={{ title: t('Receive stock'), tabBarIcon: ({ color, size }) => <PackagePlus color={color} size={size} /> }} />
          <Tabs.Screen name="count" options={{ title: t('Shelf count'), tabBarIcon: ({ color, size }) => <ClipboardCheck color={color} size={size} /> }} />
          <Tabs.Screen name="hygiene" options={{ title: t('Hygiene'), tabBarIcon: ({ color, size }) => <SprayCan color={color} size={size} /> }} />
        </Tabs>
      </StoreProvider>
    </RoleGate>
  );
}
