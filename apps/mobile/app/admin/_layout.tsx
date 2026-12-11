import { Tabs } from 'expo-router';
import { FileCheck2, History, LayoutGrid, Map, Percent, Users } from 'lucide-react-native';
import { RoleGate, SignOutButton } from '@/components/role';
import { BRAND } from '@pansari/shared';
import { useT } from '@/lib/lang';

const tab = { tabBarActiveTintColor: BRAND.colors.primary, tabBarInactiveTintColor: '#7a6352', headerStyle: { backgroundColor: BRAND.colors.background }, headerTintColor: '#23140b', sceneStyle: { backgroundColor: BRAND.colors.background }, headerRight: () => <SignOutButton />, tabBarLabelStyle: { fontSize: 10 } };

export default function AdminLayout() {
  const t = useT();
  return (
    <RoleGate roles={['super_admin']}>
      <Tabs screenOptions={tab}>
        <Tabs.Screen name="index" options={{ title: t('Overview'), tabBarIcon: ({ color, size }) => <LayoutGrid color={color} size={size} /> }} />
        <Tabs.Screen name="users" options={{ title: t('People'), tabBarIcon: ({ color, size }) => <Users color={color} size={size} /> }} />
        <Tabs.Screen name="zones" options={{ title: t('Zones'), tabBarIcon: ({ color, size }) => <Map color={color} size={size} /> }} />
        <Tabs.Screen name="hsn" options={{ title: t('GST master'), tabBarIcon: ({ color, size }) => <Percent color={color} size={size} /> }} />
        <Tabs.Screen name="review" options={{ title: t('Listings'), tabBarIcon: ({ color, size }) => <FileCheck2 color={color} size={size} /> }} />
        <Tabs.Screen name="audit" options={{ title: t('Audit'), tabBarIcon: ({ color, size }) => <History color={color} size={size} /> }} />
      </Tabs>
    </RoleGate>
  );
}
