// Kisaan Sathi service worker: offline app shell, reminder notifications.
const SHELL_CACHE = "kisaansathi-shell-v3";
const REMINDER_CACHE = "kisaansathi-reminders";
const SCHEDULE_URL = "/__reminders.json";
const SHOWN_URL = "/__reminders-shown.json";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(["/", "/manifest.webmanifest", "/icon-192.png"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("kisaansathi-shell-") && key !== SHELL_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Only the app's own files; live data (weather, mandi, AI) must stay fresh.
  // The admin console is never cached: it must always be live, and it must not replace the app shell.
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/__") || url.pathname.startsWith("/admin")) return;
  if (request.mode === "navigate") {
    // Network first so updates arrive; the cached shell keeps the app opening offline.
    event.respondWith(
      // The server sends index.html with Cache-Control: no-cache, so this always gets the current page.
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put("/", copy));
          return response;
        })
        .catch(() => caches.match("/")),
    );
    return;
  }
  // Model info files must stay fresh: they name the classes and version the model URLs.
  if (url.pathname.startsWith("/models/") && url.pathname.endsWith(".json")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(url.pathname, copy));
          }
          return response;
        })
        .catch(() => caches.match(url.pathname)),
    );
    return;
  }
  // Hashed build files, the versioned model (?v=…), the ONNX engine and theme.js never change at a given URL,
  // so cache first: this is what makes Crop Scan's own model work offline.
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/models/") || url.pathname.startsWith("/ort/") || url.pathname === "/theme.js" || /\.(png|svg|webmanifest|woff2?)$/.test(url.pathname)) {
    // Hashed build files never change, so cache first.
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })),
    );
  }
});

async function readJson(cache, url, fallback) {
  const response = await cache.match(url);
  if (!response) return fallback;
  try {
    return await response.json();
  } catch {
    return fallback;
  }
}

/** Shows reminders that fell due while the app was closed (installed PWA, periodic sync). */
async function showDueReminders() {
  const cache = await caches.open(REMINDER_CACHE);
  const reminders = await readJson(cache, SCHEDULE_URL, []);
  const shown = await readJson(cache, SHOWN_URL, {});
  const now = Date.now();
  const due = reminders.filter((reminder) => reminder.at <= now && now - reminder.at < 36 * 3600000 && !shown[reminder.id]);
  for (const reminder of due.slice(0, 3)) {
    await self.registration.showNotification(reminder.title, { body: reminder.body, icon: "/icon-192.png", badge: "/icon-192.png", tag: reminder.id, data: { route: reminder.route || "today" } });
    shown[reminder.id] = now;
  }
  await cache.put(SHOWN_URL, new Response(JSON.stringify(shown), { headers: { "Content-Type": "application/json" } }));
}

self.addEventListener("periodicsync", (event) => {
  if (event.tag === "kisaansathi-reminders") event.waitUntil(showDueReminders());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const route = (event.notification.data && event.notification.data.route) || "today";
  const target = `/#/${route}`;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) {
        open.navigate(target).catch(() => undefined);
        return open.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
