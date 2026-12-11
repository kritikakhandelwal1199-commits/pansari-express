/** Stage 6 — clock in / out on the phone (staff + riders). Location is checked against the store. */
import * as React from 'react';
import { View } from 'react-native';
import * as Location from 'expo-location';
import { ATTENDANCE_RADIUS_M, featureOn, hoursText } from '@pansari/shared';
import { Text } from '@/components/text';
import { fmtTime } from '@/components/role';
import { Button, Card, ErrorText } from '@/components/ui';
import { errMsg, useData, useResource } from '@/lib/data';

async function here() {
  try {
    const p = await Location.requestForegroundPermissionsAsync();
    if (!p.granted) return null;
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch {
    return null;
  }
}

export function AttendanceBox({ storeId }: { storeId: string | null | undefined }) {
  const { client } = useData();
  const me = useResource(() => client.myAttendance(), [client]);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  if (!featureOn('attendance')) return null;
  const open = me.data?.open ?? null;
  async function go() {
    setBusy(true);
    setErr(null);
    try {
      const location = await here();
      const r = open ? await client.clockOut({ location }) : await client.clockIn({ storeId: storeId ?? '', location });
      setNote(open ? `Clocked out · ${hoursText(((r.outMs ?? Date.now()) - r.inMs) / 3_600_000)}` : r.flagged ? 'Clocked in — you seem far from the store; the owner will see that.' : 'Clocked in');
      me.reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="gap-2">
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-1">
          <Text className="font-bold text-ink">{open ? `On duty since ${fmtTime(open.inMs)}` : 'Not clocked in'}</Text>
          <Text className="text-xs text-muted">Be within {ATTENDANCE_RADIUS_M} m of the store.</Text>
        </View>
        <Button variant={open ? 'outline' : 'leaf'} title={open ? 'Clock out' : 'Clock in'} busy={busy} disabled={!open && !storeId} onPress={() => void go()} />
      </View>
      {note ? <Text className="text-sm text-leaf">{note}</Text> : null}
      {err ? <ErrorText>{err}</ErrorText> : null}
    </Card>
  );
}
