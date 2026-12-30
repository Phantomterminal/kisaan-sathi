// Reminders that reach the farmer outside the app.
// - Android app: real OS notifications scheduled ahead with Capacitor
//   LocalNotifications, so they fire even when the app is closed.
// - Web/PWA: the page hands the schedule to the service worker (public/sw.js),
//   which shows due reminders when the app opens and, for an installed PWA,
//   on Chrome's periodic background sync.
import { Capacitor } from "@capacitor/core";
import { readStore, writeStore } from "./format";

export type Reminder = { id: string; title: string; body: string; at: number; route?: string };

const SHOWN_KEY = "kisaansathi:notified";
const SCHEDULE_CACHE = "kisaansathi-reminders";
const SCHEDULE_URL = "/__reminders.json";
const native = Capacitor.isNativePlatform();

export type NotifyPermission = "granted" | "denied" | "default" | "unsupported";

export async function notifyPermission(): Promise<NotifyPermission> {
  if (native) {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const { display } = await LocalNotifications.checkPermissions();
    return display === "granted" ? "granted" : display === "denied" ? "denied" : "default";
  }
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}

export async function requestNotifyPermission(): Promise<NotifyPermission> {
  if (native) {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const { display } = await LocalNotifications.requestPermissions();
    return display === "granted" ? "granted" : "denied";
  }
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.requestPermission();
}

/** Stable 31-bit id for Android's notification API. */
function numericId(id: string) {
  let hash = 7;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return Math.abs(hash) % 2147483647;
}

async function scheduleNative(reminders: Reminder[]) {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map(({ id }) => ({ id })) });
  const now = Date.now();
  // Android caps pending alarms per app; the next 50 reminders are plenty.
  const future = reminders.filter((reminder) => reminder.at > now).sort((a, b) => a.at - b.at).slice(0, 50);
  if (!future.length) return;
  await LocalNotifications.schedule({
    notifications: future.map((reminder) => ({
      id: numericId(reminder.id),
      title: reminder.title,
      body: reminder.body,
      schedule: { at: new Date(reminder.at), allowWhileIdle: true },
      extra: { route: reminder.route ?? "today" },
    })),
  });
}

async function showWeb(reminder: Reminder) {
  const options: NotificationOptions = { body: reminder.body, icon: "/icon-192.png", badge: "/icon-192.png", tag: reminder.id, data: { route: reminder.route ?? "today" } };
  const registration = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
  if (registration) await registration.showNotification(reminder.title, options);
  else new Notification(reminder.title, options);
}

/** Hands the schedule to the service worker for background delivery (installed PWA). */
async function storeForWorker(reminders: Reminder[]) {
  if (!("caches" in window)) return;
  const cache = await caches.open(SCHEDULE_CACHE);
  await cache.put(SCHEDULE_URL, new Response(JSON.stringify(reminders), { headers: { "Content-Type": "application/json" } }));
  const registration = await navigator.serviceWorker?.getRegistration();
  const periodic = (registration as (ServiceWorkerRegistration & { periodicSync?: { register: (tag: string, options: { minInterval: number }) => Promise<void> } }) | undefined)?.periodicSync;
  await periodic?.register("kisaansathi-reminders", { minInterval: 6 * 60 * 60 * 1000 }).catch(() => undefined);
}

/**
 * Keeps OS notifications in step with the farm's reminders. Shows web
 * reminders that are due now (once each) and schedules the rest.
 */
export async function syncReminders(reminders: Reminder[]) {
  if ((await notifyPermission()) !== "granted") return;
  if (native) {
    await scheduleNative(reminders);
    return;
  }
  const shown = readStore<Record<string, number>>(SHOWN_KEY, {});
  const now = Date.now();
  const due = reminders.filter((reminder) => reminder.at <= now && now - reminder.at < 36 * 3600000 && !shown[reminder.id]);
  for (const reminder of due.slice(0, 3)) {
    await showWeb(reminder).catch(() => undefined);
    shown[reminder.id] = now;
  }
  // Forget entries older than 60 days so storage stays small.
  for (const [id, at] of Object.entries(shown)) if (now - at > 60 * 86400000) delete shown[id];
  writeStore(SHOWN_KEY, shown);
  await storeForWorker(reminders.filter((reminder) => reminder.at > now - 36 * 3600000)).catch(() => undefined);
}

export async function testNotification(title: string, body: string) {
  if (native) {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    await LocalNotifications.schedule({ notifications: [{ id: numericId(`test-${Date.now()}`), title, body, schedule: { at: new Date(Date.now() + 2000) } }] });
    return;
  }
  await showWeb({ id: `test-${Date.now()}`, title, body, at: Date.now() });
}
