import '@/lib/polyfills';
import '@/lib/bgLocation';
import '../global.css';
import * as React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DataProvider } from '@/lib/data';
import { ShopProvider } from '@/lib/shop';
import { RecaptchaHost } from '@/lib/live';
import { SessionGuard, touchedNow } from '@/lib/engage';
import { BRAND } from '@pansari/shared';
import { LangProvider, useT } from '@/lib/lang';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <DataProvider
        fallback={
          <View className="flex-1 items-center justify-center bg-bg">
            <ActivityIndicator color={BRAND.colors.primary} />
          </View>
        }
      >
        <LangProvider>
        <ShopProvider>
          <View style={{ flex: 1 }} onTouchStart={touchedNow}>
            <RootStack />
          </View>
          <SessionGuard />
          <RecaptchaHost />
        </ShopProvider>
        </LangProvider>
      </DataProvider>
    </SafeAreaProvider>
  );
}

function RootStack() {
  const t = useT();
  return (
          <Stack screenOptions={{ headerTintColor: BRAND.colors.primary, headerStyle: { backgroundColor: BRAND.colors.background }, contentStyle: { backgroundColor: BRAND.colors.background } }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="order/[id]" options={{ title: t('Order') }} />
            <Stack.Screen name="login" options={{ title: t('Sign in'), presentation: 'modal' }} />
            <Stack.Screen name="address" options={{ title: t('Delivery address'), presentation: 'modal' }} />
            <Stack.Screen name="help" options={{ title: `${BRAND.shortName} help`, presentation: 'modal' }} />
            <Stack.Screen name="owner" options={{ headerShown: false }} />
            <Stack.Screen name="staff" options={{ headerShown: false }} />
            <Stack.Screen name="rider" options={{ headerShown: false }} />
            <Stack.Screen name="compliance" options={{ headerShown: false }} />
            <Stack.Screen name="admin" options={{ headerShown: false }} />
            <Stack.Screen name="pick/[id]" options={{ title: t('Pick order') }} />
            <Stack.Screen name="notifications" options={{ title: t('Notifications') }} />
            <Stack.Screen name="offers" options={{ title: t('Offers & festivals') }} />
            <Stack.Screen name="pay/[session]" options={{ title: t('Payment'), headerBackVisible: false }} />
          </Stack>
  );
}
