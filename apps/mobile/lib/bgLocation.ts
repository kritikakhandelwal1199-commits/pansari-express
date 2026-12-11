/**
 * Stage 6 — rider location in the background. While a rider carries orders the phone keeps sending its position
 * (Android shows a "sharing your location" notice; iOS shows the blue location pill), even with the app in the
 * background or the screen off. It stops as soon as nothing is being carried or the rider goes off shift.
 * The task must be defined when the app's JS loads, so this module is imported from the root layout.
 */
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { BRAND, RIDER_PING_INTERVAL_MS } from '@pansari/shared';

export const RIDER_LOCATION_TASK = 'pansari-rider-location';
type Sender = (p: { lat: number; lng: number }) => Promise<unknown>;
let sender: Sender | null = null;
let lastSent = 0;

export function setRiderLocationSender(fn: Sender | null) {
  sender = fn;
}

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(RIDER_LOCATION_TASK)) {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(RIDER_LOCATION_TASK, async ({ data, error }) => {
    if (error || !sender || !data?.locations?.length) return;
    if (Date.now() - lastSent < RIDER_PING_INTERVAL_MS * 0.6) return;
    const l = data.locations[data.locations.length - 1]!;
    lastSent = Date.now();
    await sender({ lat: l.coords.latitude, lng: l.coords.longitude }).catch(() => undefined);
  });
}

/** 'ok' = background sharing on; 'foreground' = only while the app is open (permission not given / web). */
export async function startRiderBackground(): Promise<'ok' | 'foreground'> {
  if (Platform.OS === 'web') return 'foreground';
  try {
    const fg = await Location.requestForegroundPermissionsAsync();
    if (!fg.granted) return 'foreground';
    const bg = await Location.requestBackgroundPermissionsAsync();
    if (!bg.granted) return 'foreground';
    if (await Location.hasStartedLocationUpdatesAsync(RIDER_LOCATION_TASK)) return 'ok';
    await Location.startLocationUpdatesAsync(RIDER_LOCATION_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: RIDER_PING_INTERVAL_MS,
      distanceInterval: 40,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      activityType: Location.ActivityType.AutomotiveNavigation,
      foregroundService: { notificationTitle: `${BRAND.shortName}: sharing your location`, notificationBody: 'The customer sees where their order is while you carry it.', notificationColor: BRAND.colors.primary, killServiceOnDestroy: true },
    });
    return 'ok';
  } catch {
    return 'foreground';
  }
}

export async function stopRiderBackground() {
  if (Platform.OS === 'web') return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(RIDER_LOCATION_TASK)) await Location.stopLocationUpdatesAsync(RIDER_LOCATION_TASK);
  } catch {
    /* not running */
  }
}
