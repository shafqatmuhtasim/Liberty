// Liberty's service worker: the app shell, network first, so a phone opens Liberty without a signal.
// It caches only same-origin static files. Nothing under /api/ ever enters CacheStorage: sealed outside words and
// every other private answer stay between the server and the page.

const CACHE = "liberty-shell-v1";
const SHELL = ["/", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"];

const isApi = (url) => url.pathname === "/api" || url.pathname.startsWith("/api/");

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

/** Only a whole, same-origin, storable answer is kept. */
function storable(response) {
  if (!response.ok || response.type !== "basic") return false;
  const control = response.headers.get("cache-control") ?? "";
  return !/no-store|private/i.test(control);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Not ours, or private: the browser fetches it as if this worker were not here.
  if (url.origin !== self.location.origin || isApi(url)) return;
  if (request.headers.get("accept")?.includes("text/event-stream")) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (storable(response)) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const shell = await caches.match("/");
          if (shell) return shell;
        }
        return Response.error();
      }),
  );
});

// Notifications from your server: a brief or a test. Tapping one opens Liberty on that room.
self.addEventListener("push", (event) => {
  let notice = { title: "Liberty", body: "", url: "/", tag: undefined };
  try {
    notice = { ...notice, ...event.data?.json() };
  } catch {
    notice.body = event.data?.text() ?? "";
  }
  event.waitUntil(
    self.registration.showNotification(notice.title, {
      body: notice.body,
      tag: notice.tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: notice.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url ?? "/", self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.focus().then((w) => w?.navigate(target.href));
      return self.clients.openWindow(target.href);
    }),
  );
});
