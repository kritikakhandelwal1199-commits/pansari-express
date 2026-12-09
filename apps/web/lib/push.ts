/**
 * Browser push (Firebase Cloud Messaging) — live site only, and only when a web-push key is set
 * (NEXT_PUBLIC_FCM_VAPID_KEY, from Firebase console → Project settings → Cloud Messaging → Web Push
 * certificates). Without it the bell inbox still works; the phone app has its own push.
 */
const BASE = process.env.NEXT_PUBLIC_BASE_PATH || '';
const TOKEN_KEY = 'px-push-token';

export function webPushAvailable(): boolean {
  return process.env.NEXT_PUBLIC_DATA_MODE === 'firebase' && !!process.env.NEXT_PUBLIC_FCM_VAPID_KEY && typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;
}

export function webPushState(): 'on' | 'off' | 'blocked' | 'unavailable' {
  if (!webPushAvailable()) return 'unavailable';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && savedPushToken() ? 'on' : 'off';
}

export function savedPushToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Asks permission (must run from a tap) and returns this browser's push token, or null. */
export async function enableWebPush(): Promise<string | null> {
  if (!webPushAvailable()) return null;
  const { getApps } = await import('firebase/app');
  const app = getApps().find((a) => a.name === '[DEFAULT]');
  if (!app) return null;
  const { getMessaging, getToken, isSupported, onMessage } = await import('firebase/messaging');
  if (!(await isSupported())) return null;
  if ((await Notification.requestPermission()) !== 'granted') return null;
  const o = app.options;
  const cfg = encodeURIComponent(JSON.stringify({ apiKey: o.apiKey, projectId: o.projectId, messagingSenderId: o.messagingSenderId, appId: o.appId }));
  const reg = await navigator.serviceWorker.register(`${BASE}/firebase-messaging-sw.js?c=${cfg}`, { scope: `${BASE}/` });
  const messaging = getMessaging(app);
  const token = await getToken(messaging, { vapidKey: process.env.NEXT_PUBLIC_FCM_VAPID_KEY, serviceWorkerRegistration: reg });
  // While the site is open, show a small in-page toast instead of a system notification.
  onMessage(messaging, (m) => window.dispatchEvent(new CustomEvent('px-push', { detail: { title: m.notification?.title, body: m.notification?.body, link: m.data?.link } })));
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {}
  return token;
}
