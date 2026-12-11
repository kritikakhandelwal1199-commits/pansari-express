import * as React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/text';
import { router } from 'expo-router';
import type { DeviceInfo } from '@pansari/client';
import { Badge, Button, Card } from '@/components/ui';
import { fmtTime } from '@/components/role';
import { errMsg, useData, useResource } from '@/lib/data';
import { routeFor, useNotifications } from '@/lib/engage';

export default function Notifications() {
  const n = useNotifications();
  const { client, user, storage } = useData();
  const devices = useResource(() => (user ? client.listDevices() : Promise.resolve([] as DeviceInfo[])), [client, user?.uid]);
  const [msg, setMsg] = React.useState<string | null>(null);
  const me = storage.getItem('px-device');
  React.useEffect(() => () => n.markAll(), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}>
      {n.list.length ? (
        n.list.map((x) => (
          <Pressable key={x.notifId} onPress={() => x.link && router.push(routeFor(x.link) as never)} className={`rounded-2xl border p-3 ${x.atMs > n.seen ? 'border-haldi bg-[#fff8e5]' : 'border-line bg-surface'}`}>
            <Text className="font-bold text-ink">{x.title}</Text>
            <Text className="text-[13px] text-muted">{x.body}</Text>
            <Text className="mt-0.5 text-[11px] text-muted">{fmtTime(x.atMs)}</Text>
          </Pressable>
        ))
      ) : (
        <Text className="py-8 text-center text-muted">Nothing here yet. Order updates and offers will show up here.</Text>
      )}

      <Card className="mt-4 gap-2">
        <Text className="text-[16px] font-bold text-ink">Signed-in devices</Text>
        {(devices.data ?? []).map((d) => (
          <View key={d.deviceId} className="flex-row items-center justify-between gap-2">
            <View className="flex-1">
              <Text className="font-semibold text-ink">{d.label}</Text>
              <Text className="text-xs text-muted">Last used {fmtTime(d.lastActiveMs)}</Text>
            </View>
            {d.deviceId === me ? (
              <Badge label="This phone" tone="good" />
            ) : (
              <Pressable onPress={() => void client.signOutDevice(d.deviceId).then(devices.reload).catch((e) => setMsg(errMsg(e)))}>
                <Text className="font-bold text-danger">Sign out</Text>
              </Pressable>
            )}
          </View>
        ))}
        {msg ? <Text className="text-sm text-danger">{msg}</Text> : null}
        <Button variant="danger" title="Sign out of all devices" onPress={() => void client.signOutEverywhere().then(() => router.replace('/login')).catch((e) => setMsg(errMsg(e)))} />
      </Card>
    </ScrollView>
  );
}
