import '@/lib/polyfills';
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

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <DataProvider
        fallback={
          <View className="flex-1 items-center justify-center bg-bg">
            <ActivityIndicator color="#a3122b" />
          </View>
        }
      >
        <ShopProvider>
          <View style={{ flex: 1 }} onTouchStart={touchedNow}>
          <Stack screenOptions={{ headerTintColor: '#a3122b', headerStyle: { backgroundColor: '#fbf6ee' }, contentStyle: { backgroundColor: '#fbf6ee' } }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="order/[id]" options={{ title: 'Order' }} />
            <Stack.Screen name="login" options={{ title: 'Sign in', presentation: 'modal' }} />
            <Stack.Screen name="address" options={{ title: 'Delivery address', presentation: 'modal' }} />
            <Stack.Screen name="help" options={{ title: 'Pansari help', presentation: 'modal' }} />
            <Stack.Screen name="owner" options={{ headerShown: false }} />
            <Stack.Screen name="staff" options={{ headerShown: false }} />
            <Stack.Screen name="rider" options={{ headerShown: false }} />
            <Stack.Screen name="compliance" options={{ headerShown: false }} />
            <Stack.Screen name="admin" options={{ headerShown: false }} />
            <Stack.Screen name="pick/[id]" options={{ title: 'Pick order' }} />
            <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
            <Stack.Screen name="offers" options={{ title: 'Offers & festivals' }} />
          </Stack>
          </View>
          <SessionGuard />
          <RecaptchaHost />
        </ShopProvider>
      </DataProvider>
    </SafeAreaProvider>
  );
}
