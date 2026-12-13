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

// A notice is words from our own server, but it is still data: only plain strings of a sane length are shown, and
// a tap can only open Liberty itself, on a room and the ids a deep link names. Anything else lands on the home page.
// The ids are the objects a notice can point at: a job, an output, a reminder, a responsibility, a briefing, a review item.
const TITLE_MAX = 120;
const BODY_MAX = 400;
const TAG_MAX = 100;
const LINK_KEYS = ["room", "panel", "job", "thread", "artifact", "reminder", "responsibility", "briefing", "decision", "item", "spotlight"];
// How long a page that is already open has to say it moved to the link by itself.
const HANDOVER_MS = 1500;
const LINK_VALUE = /^[A-Za-z0-9_-]{1,80}$/;

const clip = (value, max) => (typeof value === "string" ? value.slice(0, max) : "");

/** Same-origin, path "/", and only the deep-link parameters with plain values. The rest is dropped. */
function safeTarget(raw) {
  const home = new URL("/", self.location.origin);
  try {
    const url = new URL(typeof raw === "string" ? raw : "/", self.location.origin);
    if (url.origin !== home.origin) return home.href;
    for (const key of LINK_KEYS) {
      const value = url.searchParams.get(key);
      if (value !== null && LINK_VALUE.test(value)) home.searchParams.set(key, value);
    }
  } catch {
    // An unreadable address is the home page.
  }
  return home.href;
}

function readNotice(event) {
  let sent = {};
  try {
    const json = event.data?.json();
    if (json && typeof json === "object" && !Array.isArray(json)) sent = json;
  } catch {
    sent = { body: event.data?.text() };
  }
  return {
    title: clip(sent.title, TITLE_MAX) || "Liberty",
    body: clip(sent.body, BODY_MAX),
    tag: clip(sent.tag, TAG_MAX) || undefined,
    url: safeTarget(sent.url),
  };
}

// Notifications from your server: a brief, a finished background job or a test. Tapping one opens Liberty there.
// A notification carries a tag, and one with the same tag replaces the last instead of stacking, so a job that is
// announced twice (say, by two server processes) is still one banner.
self.addEventListener("push", (event) => {
  const notice = readNotice(event);
  event.waitUntil(
    self.registration.showNotification(notice.title, {
      body: notice.body,
      tag: notice.tag,
      renotify: false,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: notice.url },
    }),
  );
});

/**
 * Hands the link to a page that is already open, so it moves in place and keeps its conversation, draft and scroll.
 * Resolves true only when the page answers that it did; a page too old to listen, or one that is busy, stays silent.
 */
function handOver(client, url) {
  if (typeof client.postMessage !== "function" || typeof MessageChannel !== "function") return Promise.resolve(false);
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const finish = (moved) => {
      clearTimeout(timer);
      port1.close();
      resolve(moved);
    };
    const timer = setTimeout(() => finish(false), HANDOVER_MS);
    port1.onmessage = (reply) => finish(reply.data?.ok === true);
    try {
      client.postMessage({ type: "liberty:open", url }, [port2]);
    } catch {
      finish(false);
    }
  });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = safeTarget(event.notification.data?.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (!open) return self.clients.openWindow(target);
      const focused = (await open.focus()) ?? open;
      // The page keeps its place when it can take the link itself. Only a page that cannot is navigated, which reloads it.
      if (await handOver(focused, target)) return undefined;
      return focused.navigate(target);
    }),
  );
});
