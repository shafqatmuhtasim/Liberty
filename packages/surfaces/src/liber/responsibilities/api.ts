import { browserDevice } from "@liberty/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@liberty/ds";

/** The server's own words for a refusal: its `error`, then what was wrong, when it said. */
function describe(text: string, status: number): string {
  try {
    const parsed = JSON.parse(text) as { error?: unknown; issues?: unknown };
    const issues = Array.isArray(parsed.issues) ? parsed.issues.filter((i): i is string => typeof i === "string") : [];
    if (typeof parsed.error === "string") return issues.length > 0 ? `${parsed.error}: ${issues.join("; ")}` : parsed.error;
  } catch {
    // Not JSON: fall through to the status.
  }
  return text || `Request failed (${String(status)})`;
}

export async function request<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { "x-liberty-device": browserDevice(), accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(describe(await res.text().catch(() => ""), res.status));
  return (await res.json()) as T;
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Loads now and then on a slow interval, so a change made elsewhere shows up without a refresh. */
export function usePolled<T>(load: () => Promise<T>, ms = 15_000) {
  const [state, setState] = useState<{ readonly data: T | null; readonly error: string | null }>({ data: null, error: null });
  const latest = useRef(load);
  latest.current = load;
  const reload = useCallback(async () => {
    try {
      setState({ data: await latest.current(), error: null });
    } catch (error) {
      setState((s) => ({ data: s.data, error: messageOf(error) }));
    }
  }, []);
  useEffect(() => {
    void reload();
    const timer = setInterval(() => void reload(), ms);
    return () => clearInterval(timer);
  }, [reload, ms]);
  return { ...state, reload };
}

/** Runs one owner action, shows the server's refusal if there is one, and refreshes either way. */
export function useAction(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (work: () => Promise<unknown>, done?: string): Promise<boolean> => {
      setBusy(true);
      try {
        await work();
        if (done) toast(done);
        return true;
      } catch (error) {
        toast(messageOf(error));
        return false;
      } finally {
        setBusy(false);
        await reload();
      }
    },
    [reload],
  );
  return { busy, run };
}
