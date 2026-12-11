import { Tabs } from 'expo-router';
import { FileCheck2, History, IdCard, SprayCan, Undo2 } from 'lucide-react-native';
import { RoleGate, SignOutButton } from '@/components/role';
import { BRAND } from '@pansari/shared';
import { useT } from '@/lib/lang';

const tab = { tabBarActiveTintColor: BRAND.colors.primary, tabBarInactiveTintColor: '#7a6352', headerStyle: { backgroundColor: BRAND.colors.background }, headerTintColor: '#23140b', sceneStyle: { backgroundColor: BRAND.colors.background }, headerRight: () => <SignOutButton /> };

export default function ComplianceLayout() {
  const t = useT();
  return (
    <RoleGate roles={['compliance', 'super_admin']}>
      <Tabs screenOptions={tab}>
        <Tabs.Screen name="index" options={{ title: t('KYC review'), tabBarIcon: ({ color, size }) => <IdCard color={color} size={size} /> }} />
        <Tabs.Screen name="listings" options={{ title: t('Listings'), tabBarIcon: ({ color, size }) => <FileCheck2 color={color} size={size} /> }} />
        <Tabs.Screen name="recalls" options={{ title: t('Recalls'), tabBarIcon: ({ color, size }) => <Undo2 color={color} size={size} /> }} />
        <Tabs.Screen name="hygiene" options={{ title: t('Hygiene'), tabBarIcon: ({ color, size }) => <SprayCan color={color} size={size} /> }} />
        <Tabs.Screen name="audit" options={{ title: t('Audit log'), tabBarIcon: ({ color, size }) => <History color={color} size={size} /> }} />
      </Tabs>
    </RoleGate>
  );
}
