import type { DeviceId } from '@liberty/domain';

const key = 'liberty.device';
let current: DeviceId | undefined;

/** A read cursor belongs to this browser installation. This ID is not a credential. */
export function browserDevice(): DeviceId {
  if (current) return current;
  if (typeof window === 'undefined') return 'web-local' as DeviceId;
  const id = ('web-' + crypto.randomUUID()) as DeviceId;
  try {
    const saved = window.localStorage.getItem(key);
    if (saved && /^web-[a-f0-9-]{36}$/.test(saved)) return current = saved as DeviceId;
    window.localStorage.setItem(key, id);
  } catch {
    // When storage is unavailable, keep the same cursor for the life of this page.
  }
  current = id;
  return id;
}
