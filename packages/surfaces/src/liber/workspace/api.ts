import { browserDevice } from "@liberty/client";
import { failureOf } from "./model";
import type { RunFailure, RunInput, RunResult, WorkspaceView } from "./model";

export class WorkspaceApiError extends Error {
  constructor(
    readonly status: number,
    readonly failure: RunFailure,
  ) {
    super(failure.message);
  }
}

type Fetch = typeof fetch;

async function call<T>(fetcher: Fetch, path: string, body?: unknown): Promise<T> {
  const res = await fetcher(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-liberty-device": browserDevice(), accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const parsed = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) throw new WorkspaceApiError(res.status, failureOf(res.status, parsed));
  return parsed as T;
}

const BASE = "/api/v1/library/workspace";

/** The four calls the Library makes. Tests pass their own `fetch`; the app passes none. */
export function workspaceApi(fetcher: Fetch = (...args) => fetch(...args)) {
  return {
    status: () => call<WorkspaceView>(fetcher, BASE),
    refresh: () => call<WorkspaceView>(fetcher, `${BASE}/refresh`, {}),
    run: async (requestId: string, script: string, inputs: readonly RunInput[]): Promise<RunResult> => (await call<{ result: RunResult }>(fetcher, `${BASE}/script`, { requestId, script, inputs })).result,
    cancel: (requestId: string) => call<{ cancelled: true }>(fetcher, `${BASE}/script/${encodeURIComponent(requestId)}/cancel`, {}),
  };
}

export type WorkspaceApi = ReturnType<typeof workspaceApi>;
