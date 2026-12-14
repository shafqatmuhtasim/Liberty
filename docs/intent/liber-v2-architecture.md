# Liber v2 — Canonical 10x Architecture Specification

> **Status:** Locked Architecture (`$architect` + 10x First-Principles Redesign) · 14 December 2026  
> **Target Bar:** Surpass **Claude Duet**, **Grok Bot**, **Meta Muse**, and **Nous Hermes Agent** on both raw capabilities and Personal-OS craft — while staying radically leaner, faster, prompt-cache-optimal, and provably immune to prompt-injection exfiltration and `forget()` resurrection.  
> **Build Sequence:** **Option A** — Stage 1 Core Runtime + CaMeL Sandbox + Live Duet Split View → **Stage 2 Cache-Frozen "Life Map" Memory** → Stage 3 Live Connectors, Code-Mode MCP & Legacy Deletion → Stage 4 Isolated Remote Browser → Stage 5 Unified Durable `Run` Engine & Parallel Research → Stage 6 Compiled $0 Skills, Proactive Routines, Optional System One (`Jev`) & Adversarial Eval Suite.

---

## 1. The Four 10x Architectural Principles

1. **CaMeL Dual-Plane Security + Value-Level Provenance (Defeats Prompt Injection by Design):**
   - Separate the **Privileged Control Plane** (Liber Main Brain) from the **Quarantined Data Plane** (raw external web/email/DOM bytes kept inside sandbox variables + a **tool-less Quarantined Extractor `lib.extract(data, schema)`** with zero tools, zero network, and zero access to private Liberty state).
   - **Closes the `web.search` exfiltration loophole:** Once private data (`vfs`/`gmail`/`crm`) is read, outbound network calls (`web.search`, `web.fetch`, `browser.open`) cannot be steered by untrusted external data — only user-prompt-grounded queries/URLs execute automatically; any ungrounded outbound call requires a 1-tap Approval Card.
   - **Solves sticky session taint UX without weakening security:** When `exec` fetches external pages, extracts structured data via `lib.extract`, writes/verifies a Split-View Artifact (`label = 'external'` in Postgres), and returns only closed-vocabulary receipts + strict primitives (`number | boolean | enum | date`) to Liber, raw attacker prose never enters the Privileged Main Brain — so the chat session stays genuinely clean (`taint = 'clean'`). Any time raw/free-text external prose *does* enter the main chat history, Liberty's existing `sessionTaint` flips honestly.
2. **Cache-Frozen Single-User "Life Map" Memory (Replaces Over-Engineered Vector RAG & Cache-Busting Compaction):**
   - Liberty is a **single-user Personal OS** (~10–30 MB of personal text), not a 10M-document multi-tenant SaaS.
   - Instead of `pgvector` embeddings, chunk sync pipelines, and 36k rolling compaction that destroys the KV prompt cache, `compileBrief()` compiles a deterministic, byte-frozen **~2.5k-token Life Map** (pinned `core` memories in full + crisp 1-line index of active typed `memory` items, recent `decisions`, recent `artifacts`, recent `threads`, and `skills`) inside the cached epoch prefix (`~90%` cache hit rate).
   - The frontier LLM reading that 2.5k-token Map directly performs 100x better paraphrase/semantic matching (*"dental clinic retainers"* ↔ *"Pricing increase for practices"*) than cosine similarity on embeddings — then fetches full records in 10ms via `cat`/`sql`/`artifact(read)`.
   - Deep archive search beyond the hot Map uses Postgres `'english'` FTS + `pg_trgm` (`2ms`, zero extra infrastructure). Epoch cuts happen only when idle past cache TTL or >100k tokens via FK-locked `epoch_handoffs` purged atomically by `forgetTx()`.
3. **One Declarative Capability Registry ("Code Mode") + Warm Session-Scoped `bwrap` Sandbox:**
   - One server-side `CapabilityRegistry` (`CapabilityDef<Input, Output>` with Zod schema + trust class `internal_read | private_read | external_read | internal_write | propose_only`) registers **all** built-in capabilities (VFS, Web, Gmail, GCal, GitHub, Discord, CRM, Artifacts, Browser, Quarantined `extract`, `propose.*`) **and every dynamically connected external MCP server** (`mcp.<server>.<tool>`).
   - Auto-generates the thin `lib.*` SDK (`lib.d.ts` + `lib.mjs` + `lib.py` JSON-RPC proxy over `/work/broker.sock`) AND backs the fast direct LLM tools (`web`, `connector`, `artifact`, `browser`) — **zero duplicate wrappers**. Plugging in any new MCP server (Stripe, Linear, Notion, Supabase) instantly gives Liber `lib.mcp.<server>.<tool>()` in both live code and $0 Compiled Skills.
   - **Warm per-session `bwrap --unshare-net` worker** (idle-reaped 5-min TTL, bounded concurrency pool) replaces cold container spawning on every `exec` call → ~50ms iterative code/Excel/Python loops with persistent in-memory state.
4. **One Durable `Run` Primitive (Unifies Live Chat, Background Jobs, Subagents & Proactive Routines):**
   - Every chat turn, heavy background job, parallel subagent, and proactive routine executes on **one durable Postgres `Run` lifecycle**:
     - Starts attached live to the SSE stream (2s replies finish live with zero overhead).
     - If heavy or the user locks their phone/closes their laptop mid-turn, the exact same `Run` continues durably on the Ubuntu VPS, streams live progress/Split View on reconnect, accepts steering, and sends Web Push on completion.
     - Subagents are child `Run`s (`parent_run_id`) with restricted read-only capabilities; Proactive Routines are cron/event triggers that run a `$0` compiled script pre-check and only start an LLM `Run` when the digest hash changes.

---

## 2. Single Owner per State & `dag.json` Fidelity

| Subsystem / State | Sole Owner | Hard Mechanical Boundary |
| :--- | :--- | :--- |
| Branded types, `memory` item kind, pure artifact validators (`sheet`/`chart`/`table`/citations), `TurnEvent`, `ReplyPart`, `SystemOne` contracts | **`packages/domain`** | Pure (`deps: []`, zero IO/Node/React/DB). |
| ALL durable state (`items`, `memories`, `ledger_active`, `epoch_handoffs`, `artifacts`, `jobs`/`runs`, `skills`, `responsibilities`, `decisions`, `derives`, `workspace_files`) | **`packages/engine`** | Sole package importing `pg` (`onlyIn.pg = ["engine"]`). Every write is transactional and `forget()`-safe. |
| Orchestrator, `LIBER_TOOLS` (14, single source of truth), parallel read runner, backends (`agy-acp`, `anthropic`, `openai`, `openrouter`), `SystemOnePort` | **`packages/liber`** | Imports ONLY `@liberty/domain` and `@liberty/engine/ports`. Zero DB, `bwrap`, Playwright, or credential imports. |
| `CapabilityRegistry`, `TurnBroker` (`AF_UNIX` + CaMeL provenance/egress enforcement), Quarantined `extract` runner, warm per-Space `bwrap` pool (Node + Python + auto-generated `lib.*` SDK), `vm.Script` JS verifier | **`apps/server/src/workspace`** & **`apps/server/src/runtime`** | Sole sandbox & capability broker owner. Credentials never cross into `bwrap`. |
| Live read-only connector queries, OAuth auto-refresh, external MCP clients, approval-gated write dispatch | **`apps/server/src/integrations`** | Sole credential & external HTTP owner. |
| Isolated Playwright/Chromium session manager | **`apps/server/src/browser`** | Sole headless browser owner; isolated profiles, SSRF + CaMeL provenance guard. |
| Non-regex `MemoryConsolidator` & nightly SQL pattern mining | **`apps/server/src/memory-consolidator.ts`** | Replaces regex-gated `memory-extractor.ts`. |
| Live Split-View auto-open, `ArtifactPart` cards, `activeArtifact` context, `browser_frame` & `worker` chips, typed Memories UI | **`packages/client` + `packages/surfaces`** | Zero direct DB or provider access. |

**Zero New Parallel Silos:**
- Memories → first-class **`memory` item kind** (inherits CAS Undo, `derives`, `forget()`, cross-device `change_feed`, field taint).
- Subagents & live-or-detached turns → unified durable **`jobs`/`runs`** engine (`parent_job_id`, live SSE attachment, steering, heartbeats).
- Proactive routines → generalized **`responsibilities`** (one scheduler, one UI).
- Compiled $0 skills → extended **`skills`** gated on owner-approved `program_sha256`.

---

## 3. Core Contracts & Type Signatures

### §3.1 `packages/domain` (Pure Contracts)

```ts
export const MEMORY_CATEGORIES = [
  'core',        // Pinned executive core (identity, non-negotiables, off-limits)
  'person',      // Recurring people, roles, communication nuances
  'project',     // Active businesses, repos, deals, pricing
  'preference',  // Style, formatting, workflow preferences
  'commitment',  // Standing promises, boundaries, deadlines
  'procedure',   // Procedural memory ("how I like X done")
  'pattern',     // SQL-verified behavioral correlations (sleep/focus/carryover)
] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export interface MemoryFields {
  readonly topic: string;
  readonly category: MemoryCategory;
  readonly pinned: boolean;                  // true => full text in Tier-1 Core; false => 1-line entry in Life Map
  readonly confidence: 'stated' | 'observed';
  readonly validFrom: IsoDate;
  readonly supersededBy: ItemId<'memory'> | null;
}

export interface VerifyIssue {
  readonly code:
    | 'sheet_formula_error' | 'sheet_cycle'
    | 'chart_schema' | 'table_schema'
    | 'html_structure' | 'html_script_syntax' | 'html_external_network'
    | 'ungrounded_citation';
  readonly location?: string;
  readonly message: string;
}
export type VerifyOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly issues: readonly VerifyIssue[] };

export interface ArtifactReplyPart {
  readonly part: 'artifact';
  readonly artifactId: string;
  readonly title: string;
  readonly kind: ArtifactKind;
  readonly rev: number;
  readonly action: 'created' | 'updated';
  readonly summary?: string;
}

export type TurnEventExtension =
  | { readonly ev: 'artifact'; readonly action: 'created' | 'updated'; readonly artifactId: string; readonly title: string; readonly kind: ArtifactKind; readonly rev: number }
  | { readonly ev: 'browser_frame'; readonly sessionId: string; readonly url: string; readonly title: string; readonly imageBase64: string }
  | { readonly ev: 'worker'; readonly workerId: string; readonly label: string; readonly status: 'queued' | 'running' | 'done' | 'failed'; readonly detail?: string };
```

### §3.2 `packages/engine/src/ports.ts` (Transactional Ports)

```ts
export interface EpochHandoffSummary {
  readonly goal: string;
  readonly decisions: readonly string[];
  readonly constraints: readonly string[];
  readonly activeIds: readonly string[];
  readonly openQuestions: readonly string[];
}

export interface LiberArtifactPort {
  list(query: { readonly q?: string; readonly kind?: ArtifactKind; readonly spaceId?: SpaceId; readonly limit?: number }): Promise<readonly ArtifactSummary[]>;
  read(id: string): Promise<ArtifactView | null>;
  /** Checks session liveness, absorbs session/provenance taint, writes `derives` lineage. */
  create(input: { readonly kind: ArtifactKind; readonly title: string; readonly body: string; readonly spaceId: SpaceId | null; readonly label?: Label; readonly sources?: readonly ProvenanceSource[]; readonly note?: string }): Promise<ArtifactResult>;
  patch(id: string, input: { readonly expectedRev: number; readonly title?: string; readonly hunks?: readonly { readonly find: string; readonly replace: string }[]; readonly body?: string; readonly label?: Label; readonly sources?: readonly ProvenanceSource[]; readonly note?: string }): Promise<ArtifactResult>;
}

export interface LiberPortV2 extends LiberPort {
  readonly artifacts: LiberArtifactPort;
  /** Full-text ('english') + pg_trgm archive search across items, decisions, artifacts, and ledger (excludes external & needs_review). */
  archiveSearch(query: string, opts?: { readonly spaceId?: SpaceId | null; readonly limit?: number }): Promise<ModelText>;
  taint(source: string): Promise<void>;
  taintState(): Promise<Taint>;
  recordWorkspaceFile(spaceScope: string, relPath: string, sha256: string, label: Label): Promise<void>;
  workspaceScopeLabel(spaceScope: string): Promise<Label>;
}
```

### §3.3 `packages/liber` (Single-Source 14-Tool Surface, `RuntimeHost` & `SystemOnePort`)

```ts
// packages/liber/src/tool-names.mjs — imported by tools.ts, prompt.ts, pre-tool-guard.mjs, mcp-stdio-bridge.mjs
export const LIBER_TOOLS = Object.freeze([
  'artifact',      // Fast Duet read / write / surgical patch (Verify-Before-Surface + Split-View auto-open)
  'browser',       // Isolated Playwright/Chromium session
  'cat',           // Existing VFS read
  'connector',     // Fast 1-step read-only Gmail, GCal, GitHub, Discord, Zitemaker CRM, MCP
  'delegate',      // Parallel read/analysis child Runs
  'draft',         // Existing 1-tap approval cards (external writes, lock.tighten, skill drafts, routines)
  'exec',          // Warm per-Space bwrap sandbox (Node/Python) + auto-generated Code-Mode `lib.*` + CaMeL `lib.extract`
  'learn_reveal',  // Existing Socratic drill reveal
  'ls',            // Existing VFS list
  'record',        // Existing atomic $ref state writes
  'rg',            // Existing VFS search (upgraded to 'english' FTS + pg_trgm)
  'show',          // Existing live interactive UI widgets
  'sql',           // Existing read-only liber_ro SQL
  'web',           // Fast 1-step parallel web search & SSRF-safe fetch
] as const);

export const PARALLEL_READ_TOOLS = new Set(['ls', 'cat', 'rg', 'sql', 'web', 'connector'] as const);

/** Optional plug-in System One reflex layer (TypeSafe AI Jev via REST/OpenRouter, or fast-LLM/heuristic fallback). */
export type SystemOneQuestion =
  | { readonly type: 'noul'; readonly prompt: string }
  | { readonly type: 'choice'; readonly prompt: string; readonly options: readonly string[] }
  | { readonly type: 'score'; readonly prompt: string; readonly levels: readonly string[] };

export interface SystemOneVerdict {
  readonly value: string | boolean;
  readonly probability: number;
}

export interface SystemOnePort {
  readonly provider: 'jev' | 'fast_llm' | 'heuristic';
  decide<Q extends Readonly<Record<string, SystemOneQuestion>>>(
    state: string | Readonly<Record<string, unknown>>,
    questions: Q,
    signal?: AbortSignal,
  ): Promise<{ readonly [K in keyof Q]: SystemOneVerdict }>;
}
```

### §3.4 `apps/server/src/runtime/capability-registry.ts` (Code-Mode Registry + CaMeL `TurnBroker`)

```ts
export type CapabilityTrust =
  | 'internal_read'   // VFS/SQL/archiveSearch/artifacts.list — flips readPrivateData = true
  | 'private_read'    // Gmail/GCal/CRM/Discord/private GitHub — flips readPrivateData = true AND returns CaMeL tainted handle
  | 'external_read'   // web.search / web.fetch / browser.extract / public MCP — returns CaMeL tainted handle
  | 'quarantined_llm' // lib.extract(handle, schema) — tool-less LLM / Jev, zero network, zero private access
  | 'internal_write'  // artifacts.save/patch — absorbs handle taint onto artifact.label, verifies before commit
  | 'propose_only';   // propose.action / propose.skill — creates 1-tap durable Approval Card, NEVER executes

export interface CapabilityDef<I = unknown, O = unknown> {
  readonly id: string;            // e.g. 'web.search', 'gmail.search', 'artifacts.save', 'extract', 'mcp.stripe.list_invoices'
  readonly trust: CapabilityTrust;
  readonly description: string;
  readonly inputSchema: ZodType<I>;
  readonly outputSchema: ZodType<O>;
  readonly execute: (ctx: BrokerCallContext, input: I, signal: AbortSignal) => Promise<O>;
}

/**
 * CaMeL Handle returned inside exec for external_read / private_read payloads.
 * Raw untrusted text stays server-side or handle-wrapped inside the sandbox; lib.extract()
 * parses handles into strict schema-validated JSON without letting attacker prose steer control flow.
 */
export interface TaintedHandle {
  readonly __camelHandle: string;
  readonly source: string;
  readonly bytes: number;
  readonly label: 'external';
}
```

---

## 4. Lean Postgres Schema Additions (`011` & `012`)

> Zero `pgvector` ops, zero duplicate `recall_index` sync pipeline, zero duplicate `memories`/`routines`/`subagents` tables.

```sql
-- 011_liber_v2_memory.sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Upgrade existing FTS indexes from 'simple' to 'english' stemming + add items FTS & trigram for 2ms deep archive search.
ALTER TABLE items ADD COLUMN IF NOT EXISTS tsv tsvector
  GENERATED ALWAYS AS (to_tsvector('english', coalesce(fields ->> 'title', fields ->> 'name', fields ->> 'topic', '') || ' ' || body)) STORED;
CREATE INDEX IF NOT EXISTS items_tsv_gin ON items USING gin (tsv) WHERE lifecycle = 'live';
CREATE INDEX IF NOT EXISTS items_trgm_gin ON items USING gin ((coalesce(fields ->> 'title', fields ->> 'name', fields ->> 'topic', '') || ' ' || left(body, 500)) gin_trgm_ops) WHERE lifecycle = 'live';
CREATE INDEX IF NOT EXISTS artifacts_trgm_gin ON artifacts USING gin ((title || ' ' || left(search_text, 500)) gin_trgm_ops) WHERE lifecycle = 'live';

-- Cache-safe Epoch Handoffs (only created on genuine Epoch Cuts >100k tokens or cold-resume, NEVER mutating mid-epoch cache).
-- FK ON DELETE RESTRICT + derives lineage guarantee forgetTx() erases any handoff referencing forgotten rows.
CREATE TABLE epoch_handoffs (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  stream_key       text NOT NULL,
  session_id       uuid NOT NULL REFERENCES sessions (id) ON DELETE RESTRICT,
  up_to_ledger_id  uuid NOT NULL REFERENCES ledger_active (id) ON DELETE RESTRICT,
  covered_count    int  NOT NULL,
  summary          jsonb NOT NULL,
  summary_text     text NOT NULL,
  label            text NOT NULL CHECK (label IN ('user','assistant','external','os')),
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX epoch_handoffs_session ON epoch_handoffs (session_id, created_at DESC);

-- 012_liber_v2_runtime.sql
-- Unified durable Run / Subagent tree inside existing jobs table.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS parent_job_id uuid REFERENCES jobs (id) ON DELETE CASCADE;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS fanout_group_id uuid;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS run_mode text NOT NULL DEFAULT 'background' CHECK (run_mode IN ('live_turn', 'background', 'subagent', 'routine'));
CREATE INDEX IF NOT EXISTS jobs_parent ON jobs (parent_job_id) WHERE parent_job_id IS NOT NULL;

-- Compiled Executable Skills (owner approves exact program_sha256; editing invalidates approval).
ALTER TABLE skills ADD COLUMN IF NOT EXISTS program_runtime text CHECK (program_runtime IN ('node', 'python'));
ALTER TABLE skills ADD COLUMN IF NOT EXISTS program_script text;
ALTER TABLE skills ADD COLUMN IF NOT EXISTS program_sha256 text;
ALTER TABLE skills ADD COLUMN IF NOT EXISTS approved_program_sha256 text;
ALTER TABLE skills ADD COLUMN IF NOT EXISTS program_capabilities jsonb NOT NULL DEFAULT '[]';

-- Generalized Proactive Routines inside existing responsibilities table.
ALTER TABLE responsibilities ADD COLUMN IF NOT EXISTS compiled_skill_id uuid REFERENCES skills (id) ON DELETE SET NULL;
ALTER TABLE responsibilities ADD COLUMN IF NOT EXISTS event_trigger text;
ALTER TABLE responsibilities ADD COLUMN IF NOT EXISTS last_digest_hash text;
ALTER TABLE responsibilities ADD COLUMN IF NOT EXISTS quiet_when_unchanged boolean NOT NULL DEFAULT true;

-- Persistent per-Space workspace file taint manifest (prevents cross-session taint laundering via /work/space).
CREATE TABLE workspace_files (
  space_scope  text NOT NULL,
  rel_path     text NOT NULL,
  sha256       text NOT NULL,
  label        text NOT NULL CHECK (label IN ('user','assistant','external','os')),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_scope, rel_path)
);
```

---

## 5. Security & `forget()` Guarantees (Adversarial Proof Matrix)

| Attack Vector | Mechanical Defense |
| :--- | :--- |
| **Credential theft inside `exec`** | `bwrap --unshare-net --cap-drop ALL --disable-userns --clearenv`. Zero OAuth tokens/env secrets inside container; host `127.0.0.1` unreachable; `/work/broker.sock` (`0700`) exposes only read/extract/propose RPCs. |
| **Lethal Trifecta exfil via `web.fetch` OR `web.search`** | **CaMeL data-plane isolation + provenance gate:** Raw external text stays in `TaintedHandle` variables processed by tool-less `lib.extract(handle, schema)`. Once private data is read in a turn, any outbound `web.search` query or `web.fetch`/`browser.open` URL not grounded in the user's trusted prompt is hard-refused (requires 1-tap Approval Card). |
| **Chat UX ruined by sticky session taint** | When `exec` reads external data, extracts via `lib.extract`, writes/verifies an `external`-labeled Artifact directly via `lib.artifacts.save()`, and returns only closed-vocabulary receipts + strict primitives (`number | boolean | enum | date`) to Liber, zero attacker prose enters the Privileged Main Brain — keeping the chat session clean. |
| **Cross-session taint laundering via `/work/space`** | Writes to `/work/space` during any tainted execution record `label = 'external'` in `workspace_files`. Future runs reading unreviewed `external` files automatically inherit taint. |
| **Compiled skill tampering** | `/work/skills` mounts read-only; `exec(skillId)` refuses to run unless `program_sha256 === approved_program_sha256` (set only by `UserPort` on owner Approval click). |
| **`forget()` resurrection via handoffs or memories** | `forgetTx()` atomically hard-deletes `epoch_handoffs` referencing `closure` (via `derives` + FK `ON DELETE RESTRICT`), flags derived `memory` items and `artifacts` as `needs_review = true` (excluded from Life Map & auto-recall until owner resolves), and scrubs `command_log`. |
| **Windows local dev vs. Linux production VPS** | Linux VPS strictly enforces attested `bwrap` probes (`WorkspaceService.capability().state === 'ready'`). Windows local dev supports opt-in `LIBERTY_WORKSPACE_DEV_FALLBACK=1` (named-pipe `TurnBroker` + Node `--permission` / bounded Python, visibly badged `dev-unboxed`, hard-refused when `NODE_ENV=production`). |

---

## 6. 6-Stage Delivery & Legacy Deletion Plan (Option A)

| Stage | Vertical Slice Deliverable | Legacy Code Retired / Deleted | Objective Proof Bar |
| :--- | :--- | :--- | :--- |
| **Stage 1** | Single-source `tool-names.mjs` (`14` tools) + parallel read runner across `agy-acp`/`anthropic`/`openai`; declarative `CapabilityRegistry` + CaMeL `TurnBroker` (`AF_UNIX`, `TaintedHandle`, tool-less `lib.extract`, outbound provenance gate); warm session-scoped per-Space `bwrap` pool (**Node + Python** + auto-generated `lib.mjs`/`lib.py` + Windows dev fallback); `web`, `exec`, and `artifact` with **Verify-Before-Surface** (`vm.Script`, `evaluateSheet` all formula errors, chart/table, grounded citations); live `artifact` SSE auto-opening Split View + inline `ArtifactPart` card + `activeArtifact` in `viewContext`. | Route `/artifact` & `/script` through unified runtime behind parity tests (deleted in Stage 3). | Multi-source web + Python calculation + verified HTML calculator & zero-error spreadsheet auto-open in Split View in ≤2 turns; `fetch('https://evil.com')`, `web.search` exfil, and ungrounded URL probes 100% blocked; clean session stays untainted on structured artifact runs. |
| **Stage 2 (Option A)** | `011_liber_v2_memory.sql`: first-class `memory` item kind (`Memory · ...` migration + `supersededBy`), cache-frozen **~2.5k-token Life Map** in `compileBrief()`, `'english'` FTS + `pg_trgm` deep archive search, cache-safe `epoch_handoffs` (`forgetTx()`-locked), non-regex `MemoryConsolidator`, upgraded Settings → Memories UI. | Delete unbounded memory dump in `brief.ts`, delete 48k hard drop cliff in `history-window.ts`, delete 3 keyword regexes in `memory-extractor.ts`. | Paraphrase recall via Life Map (`"dental clinics"` ↔ `"practices"`), prompt-cache prefix stays byte-identical across turns, 80-turn continuity without cliff, `forget()` anti-resurrection passes 100%. |
| **Stage 3** | Register live read-only `gmail`, `gcal`, `github`, `discord`, `zitemaker` (auto-refreshing OAuth), dynamic external MCP servers (`lib.mcp.<server>.<tool>()`), and unified `propose.*` approval cards into `CapabilityRegistry`. | **Delete** `apps/server/src/operator/author.ts`, `script.ts`, and natural-language regex hijacking in `packages/domain/src/delegation.ts`. | Live Gmail+GCal+CRM + dynamic MCP read in 1 turn (`connector` or `exec`); 0 unauthorized writes; net LOC in `operator/` drops sharply. |
| **Stage 4** | Isolated VPS Playwright/Chromium worker registered in `CapabilityRegistry` (`browser` + `lib.browser.*`), a11y `snapshot`, live `browser_frame` streaming, domain policy + CaMeL handle wrapping + approval pause on sensitive submits. | Retire passive `--dump-dom` hack for interactive web tasks. | Operates JS-heavy multi-step site, streams frames, pauses for 1-tap approval before sensitive submit. |
| **Stage 5** | Unified durable `Run` engine (`012_liber_v2_runtime.sql` on `jobs`): every live chat turn is reconnectable & steerable if client drops; `delegate` spawns parallel read-only child `Run`s (`parent_job_id`); iterative multi-hop Deep Research with Web Push completion. | Retire rigid linear prospect-only scraper in `apps/server/src/research/work.ts`. | 5-competitor parallel deep research report with 100% verified citations; closing client mid-turn never kills execution and pushes on finish. |
| **Stage 6** | Compiled SHA-256 Executable Skills (`<3s / $0`), generalized `responsibilities` Proactive Routines (Morning Brief, Pre-Meeting Auto-Brief, Weekly Review, watchers with `$0` diff-hash silence check), pluggable `SystemOnePort` (`Jev` via TypeSafe/OpenRouter + fast-LLM/heuristic fallback), and `scripts/eval-liber.mjs` (15 tasks + 5 red-team attacks). | Remove Zitemaker-only hardcoded responsibility branches. | `eval-liber.mjs`: ≥90% task pass, 0 broken artifacts, 0/5 injection/exfil/`web.search`-leak/`forget()` escapes, ≥3x fewer turns than serial tool-calling, `<3s / $0` compiled skill re-run. |
