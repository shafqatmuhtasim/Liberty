import { browserDevice } from "@liberty/client";
import type { ActionResult, DecisionScope, DecisionWire, GrantChoice, GrantWire, OfferedAccount, ProposeBody } from "./types";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface ErrorBody {
  readonly error?: string;
  readonly issues?: readonly string[];
  readonly decision?: DecisionWire | null;
}

export interface DecisionsApi {
  list(scope: DecisionScope): Promise<readonly DecisionWire[]>;
  /** One decision by id, or null when the server has none. Throws when it could not be asked. */
  get(id: string): Promise<DecisionWire | null>;
  offered(): Promise<readonly OfferedAccount[]>;
  grants(): Promise<readonly GrantWire[]>;
  propose(body: ProposeBody): Promise<ActionResult<DecisionWire>>;
  approve(id: string, hash: string, grant?: GrantChoice): Promise<ActionResult<DecisionWire>>;
  edit(id: string, hash: string, changes: Readonly<Record<string, string>>): Promise<ActionResult<DecisionWire>>;
  deny(id: string, hash: string): Promise<ActionResult<DecisionWire>>;
  retry(id: string): Promise<ActionResult<DecisionWire>>;
  verify(id: string): Promise<ActionResult<DecisionWire>>;
  revokeGrant(id: string): Promise<ActionResult<GrantWire>>;
}

const BASE = "/api/v1";

const noteOf = (result: unknown): "done" | "already" | null => (result === "already" || result === "done" ? result : null);

/** Anything the screen cannot make sense of is a refusal with words, never a thrown error or a guessed success. */
const unreadable = { ok: false, error: "unavailable", issues: ["The server's answer could not be read."], decision: null } as const;

export function createDecisionsApi(doFetch: FetchLike = (input, init) => fetch(input, init)): DecisionsApi {
  async function send(path: string, init?: RequestInit): Promise<Response> {
    return doFetch(`${BASE}${path}`, {
      ...init,
      headers: { "x-liberty-device": browserDevice(), accept: "application/json", ...(init?.body === undefined ? {} : { "content-type": "application/json" }) },
      cache: "no-store",
    });
  }

  async function read<T>(path: string, pick: (body: Record<string, unknown>) => T): Promise<T> {
    const res = await send(path);
    if (!res.ok) throw new Error(`Request failed (${String(res.status)})`);
    return pick((await res.json()) as Record<string, unknown>);
  }

  async function act<T>(path: string, body: unknown, pick: (b: Record<string, unknown>) => T | undefined): Promise<ActionResult<T>> {
    const res = await send(path, { method: "POST", body: JSON.stringify(body ?? {}) }).catch(() => null);
    if (res === null) return { ok: false, error: "unavailable", issues: ["The server could not be reached."], decision: null };
    const json = (await res.json().catch(() => null)) as (Record<string, unknown> & ErrorBody) | null;
    if (json === null) return unreadable;
    if (!res.ok) return { ok: false, error: json.error ?? "unavailable", issues: json.issues ?? [], decision: json.decision ?? null };
    const value = pick(json);
    return value === undefined ? unreadable : { ok: true, value, note: noteOf(json["result"]) };
  }

  const decisionOf = (b: Record<string, unknown>) => b["decision"] as DecisionWire | undefined;
  const post = (id: string, verb: string, body: unknown = {}) => act(`/decisions/${encodeURIComponent(id)}/${verb}`, body, decisionOf);

  return {
    list: (scope) => read(`/decisions?scope=${scope}&limit=100`, (b) => (b["decisions"] as DecisionWire[] | undefined) ?? []),
    async get(id) {
      const res = await send(`/decisions/${encodeURIComponent(id)}`);
      if (res.status === 404) return null;
      const body = res.ok ? ((await res.json().catch(() => null)) as { readonly decision?: DecisionWire } | null) : null;
      if (!body?.decision) throw new Error(`Request failed (${String(res.status)})`);
      return body.decision;
    },
    offered: () => read("/decisions/offered", (b) => (b["accounts"] as OfferedAccount[] | undefined) ?? []),
    grants: () => read("/decision-grants", (b) => (b["grants"] as GrantWire[] | undefined) ?? []),
    propose: (body) => act("/decisions", body, decisionOf),
    approve: (id, hash, grant) => post(id, "approve", { hash, ...(grant === undefined ? {} : { grant }) }),
    edit: (id, hash, changes) => post(id, "edit", { hash, changes }),
    deny: (id, hash) => post(id, "deny", { hash }),
    retry: (id) => post(id, "retry"),
    verify: (id) => post(id, "verify"),
    revokeGrant: (id) => act(`/decision-grants/${encodeURIComponent(id)}/revoke`, {}, (b) => b["grant"] as GrantWire | undefined),
  };
}
