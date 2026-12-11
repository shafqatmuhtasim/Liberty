import { useCallback, useEffect, useState } from "react";

/**
 * What this device can do about notifications:
 * - `on` / `off`: it can receive them, and is or isn't subscribed;
 * - `denied`: the browser blocked them for Liberty;
 * - `unsupported`: no Web Push here (on iPhone, until Liberty is added to the Home Screen);
 * - `insecure`: plain http, so the browser won't allow them;
 * - `unavailable`: the server has no notifications, or this build has no service worker (dev).
 */
export type PushStatus = "checking" | "on" | "off" | "denied" | "unsupported" | "insecure" | "unavailable";

interface PushInfo {
  readonly available: boolean;
  readonly publicKey: string | null;
  readonly devices: number;
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error((await res.text().catch(() => "")) || `Request failed (${String(res.status)})`);
  return (await res.json()) as T;
}

/** VAPID keys arrive base64url-encoded; `pushManager.subscribe` wants the raw bytes. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  return navigator.serviceWorker.getRegistration();
}

export function usePushNotifications() {
  const [status, setStatus] = useState<PushStatus>("checking");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<PushInfo | null>(null);

  const refresh = useCallback(async () => {
    if (!supported()) return setStatus("unsupported");
    if (!window.isSecureContext) return setStatus("insecure");
    const next = await api<PushInfo>("/api/v1/push").catch(() => null);
    setInfo(next);
    const reg = await registration();
    if (!next?.available || !next.publicKey || !reg) return setStatus("unavailable");
    if (Notification.permission === "denied") return setStatus("denied");
    setStatus((await reg.pushManager.getSubscription()) ? "on" : "off");
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enable = useCallback(async () => {
    if (!info?.publicKey) return;
    setBusy(true);
    try {
      if ((await Notification.requestPermission()) !== "granted") return setStatus("denied");
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(info.publicKey) }));
      await api("/api/v1/push/subscribe", { subscription: sub.toJSON() });
      setStatus("on");
    } finally {
      setBusy(false);
    }
  }, [info]);

  const disable = useCallback(async () => {
    setBusy(true);
    try {
      const sub = await (await registration())?.pushManager.getSubscription();
      if (sub) {
        await api("/api/v1/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => undefined);
        await sub.unsubscribe();
      }
      setStatus("off");
    } finally {
      setBusy(false);
    }
  }, []);

  const test = useCallback(() => api<{ sent: number }>("/api/v1/push/test", {}), []);

  return { status, busy, enable, disable, test };
}
