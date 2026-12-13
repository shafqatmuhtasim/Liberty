import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import webpush from 'web-push';

/** What a browser hands over from `pushManager.subscribe()`. */
export interface PushSubscriptionInput {
  readonly endpoint: string;
  readonly keys: { readonly p256dh: string; readonly auth: string };
}

export interface PushNotice {
  readonly title: string;
  readonly body: string;
  /** Where tapping the notification takes you, same-origin (e.g. `/?room=today`). */
  readonly url: string;
  /** Replaces an earlier notification with the same tag instead of stacking. */
  readonly tag?: string;
}

interface StoredSubscription extends PushSubscriptionInput {
  readonly device: string;
  readonly addedAt: string;
}

interface PushState {
  vapid: { publicKey: string; privateKey: string };
  subscriptions: StoredSubscription[];
  /** `kind` → the local day it last went out, so a restart never sends one twice. */
  lastSent: Record<string, string>;
}

export interface PushStore {
  publicKey(): string;
  subscribe(sub: PushSubscriptionInput, device: string): void;
  unsubscribe(endpoint: string): boolean;
  count(): number;
  send(notice: PushNotice): Promise<{ readonly sent: number; readonly removed: number }>;
  sentOn(kind: string): string | undefined;
  markSent(kind: string, day: string): void;
}

export interface PushSender {
  (sub: PushSubscriptionInput, payload: string, vapid: { publicKey: string; privateKey: string; subject: string }): Promise<void>;
}

const webPushSender: PushSender = async (sub, payload, vapid) => {
  await webpush.sendNotification(sub, payload, {
    TTL: 6 * 60 * 60,
    urgency: 'normal',
    vapidDetails: { subject: vapid.subject, publicKey: vapid.publicKey, privateKey: vapid.privateKey },
  });
};

/** A push service answers 404 or 410 once a subscription is gone for good. */
const isGone = (error: unknown): boolean => {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return status === 404 || status === 410;
};

export function isPushSubscription(value: unknown): value is PushSubscriptionInput {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  const keys = v['keys'] as Record<string, unknown> | undefined;
  return (
    typeof v['endpoint'] === 'string' &&
    v['endpoint'].startsWith('https://') &&
    typeof keys === 'object' &&
    keys !== null &&
    typeof keys['p256dh'] === 'string' &&
    typeof keys['auth'] === 'string'
  );
}

/**
 * Web Push for phones and browsers: its own VAPID keys, the devices that said yes, and when each scheduled
 * notice last went out. Kept in one JSON file beside settings.json (mode 0600).
 */
export function createPushStore(options: { readonly filePath?: string; readonly subject?: string; readonly sender?: PushSender } = {}): PushStore {
  const { filePath } = options;
  const subject = options.subject ?? 'mailto:liberty@localhost';
  const sender = options.sender ?? webPushSender;

  const load = (): PushState => {
    if (filePath && existsSync(filePath)) {
      try {
        const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<PushState>;
        if (parsed.vapid?.publicKey && parsed.vapid.privateKey) {
          return { vapid: parsed.vapid, subscriptions: parsed.subscriptions ?? [], lastSent: parsed.lastSent ?? {} };
        }
      } catch {
        // Unreadable: start over with fresh keys; devices re-subscribe from Settings.
      }
    }
    return { vapid: webpush.generateVAPIDKeys(), subscriptions: [], lastSent: {} };
  };
  const state = load();
  const persist = () => {
    if (!filePath) return;
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  };
  persist();

  return {
    publicKey: () => state.vapid.publicKey,
    subscribe(sub, device) {
      state.subscriptions = state.subscriptions.filter((s) => s.endpoint !== sub.endpoint);
      state.subscriptions.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, device, addedAt: new Date().toISOString() });
      persist();
    },
    unsubscribe(endpoint) {
      const before = state.subscriptions.length;
      state.subscriptions = state.subscriptions.filter((s) => s.endpoint !== endpoint);
      if (state.subscriptions.length === before) return false;
      persist();
      return true;
    },
    count: () => state.subscriptions.length,
    async send(notice) {
      const payload = JSON.stringify(notice);
      const gone: string[] = [];
      let sent = 0;
      await Promise.all(
        state.subscriptions.map(async (sub) => {
          try {
            await sender(sub, payload, { ...state.vapid, subject });
            sent += 1;
          } catch (error) {
            if (isGone(error)) gone.push(sub.endpoint);
          }
        }),
      );
      if (gone.length > 0) {
        state.subscriptions = state.subscriptions.filter((s) => !gone.includes(s.endpoint));
        persist();
      }
      return { sent, removed: gone.length };
    },
    sentOn: (kind) => state.lastSent[kind],
    markSent(kind, day) {
      state.lastSent[kind] = day;
      persist();
    },
  };
}

/** A scheduled brief: which kind, and the local `HH:MM` it goes out. */
export interface BriefSlot {
  readonly kind: 'morning' | 'evening';
  readonly at: string;
}

/** How late a brief may still go out, e.g. after the server was down at its time. */
const LATE_LIMIT_MS = 2 * 60 * 60 * 1000;

export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Briefs whose time has come today and that haven't gone out yet. Times are server-local. */
export function dueBriefs(now: Date, slots: readonly BriefSlot[], sentOn: (kind: string) => string | undefined): BriefSlot[] {
  const today = localDay(now);
  return slots.filter((slot) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(slot.at);
    if (!match) return false;
    const at = new Date(now);
    at.setHours(Number(match[1]), Number(match[2]), 0, 0);
    const late = now.getTime() - at.getTime();
    return late >= 0 && late < LATE_LIMIT_MS && sentOn(slot.kind) !== today;
  });
}

/** The notification for a brief: its headline, then up to three priorities. */
export function briefNotice(brief: { readonly kind: string; readonly headline: string; readonly priorities: readonly { readonly title: string; readonly state: string }[] }, previews = false): PushNotice {
  const open = brief.priorities.filter((p) => p.state === 'todo' || p.state === 'doing').slice(0, 3);
  const lines = [brief.headline, ...open.map((p) => `• ${p.title}`)];
  return {
    title: brief.kind === 'evening' ? 'Evening review' : 'Morning brief',
    body: previews ? lines.join('\n').slice(0, 180) : 'Your brief is ready.',
    url: '/?room=today',
    tag: `brief-${brief.kind}`,
  };
}
