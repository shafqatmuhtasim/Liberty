# Liber Operator — Remaining Backend & Engine Specification

**Target branch:** `feat/tactile-workbench`  
**Scope:** Backend, Domain, Engine, Client, Liber, and Server packages ONLY. **Do NOT modify UI files** (`packages/surfaces/**`, `packages/ds/**`, `apps/web/src/**`, `apps/playground/**`).  
**Companion docs in repo:**
- [docs/intent/liber-operator.md](liber-operator.md) (F1–F9 product specification)
- [docs/intent/liber-verification.md](liber-verification.md) (implemented behavior & release limits)
- [tasks/todo.md](../../tasks/todo.md) (milestone checklist M1–M8)
- [deploy/workspace/README.md](../../deploy/workspace/README.md) (Linux isolated workspace setup)

---

## 1. Repository Architecture & Hard Constraints

Liberty is a pnpm monorepo with strict package DAG boundaries enforced by `pnpm check:dag` (`scripts/check-dag.mjs`):

| Package | Role | Key paths |
| --- | --- | --- |
| `@liberty/domain` | Pure types, validators, artifact parsers/exporters, delegation classifier, policies | `packages/domain/src/` |
| `@liberty/engine` | PostgreSQL persistence, migrations (`001`–`009`), jobs, responsibilities, decisions, artifacts, skills, sessions | `packages/engine/src/` |
| `@liberty/client` | Typed HTTP/SSE client and local store (`@liberty/domain` only) | `packages/client/src/` |
| `@liberty/liber` | Chat turn runner, tool definitions (`tools.ts`), static system prompt (`prompt.ts`), ACP/Anthropic/OpenAI/local model adapters | `packages/liber/src/` |
| `@liberty/mirror` | Quarantined external card summarizer | `packages/mirror/src/` |
| `@liberty/server` | Hono HTTP API, runners (jobs, responsibilities, decisions, lockdown), research, integrations, workspace, push, settings | `apps/server/src/` |

### Non-Negotiable Security & Engineering Invariants
1. **Strict DAG**: Run `pnpm check:dag` after any import changes. Never invert package dependencies.
2. **No UI edits**: Leave `packages/surfaces/**`, `packages/ds/**`, `apps/web/src/**`, and `apps/playground/**` untouched. Expose all new capabilities via typed `@liberty/domain` schemas, `@liberty/client` methods, and `/api/v1/*` routes so UI wiring later is purely mechanical.
3. **Untrusted content isolation**: Web pages, search snippets, external cards, and uploaded files are untrusted data. They must NEVER trigger assignments, modify grants/memories/skills, or execute inside the privileged chat tool surface.
4. **Authority stays server-owned**: Models can only *propose* external actions or agreements (`requireReview: true`). Account binding, target revision checks, idempotency keys, standing grant verification, and dispatch happen strictly in `@liberty/engine` + `apps/server/src/decisions` + `apps/server/src/integrations`.
5. **No silent paid failover**: Unattended background model work (`OperatorCapacity`) only uses the owner's selected Antigravity ACP profile and never silently falls over to a paid API or expired trial.
6. **Fail closed**: If workspace isolation is disabled/untested, script execution and page rendering refuse with typed errors. If CRM lookup fails or truncates, never claim a prospect is "new" — mark it `unknown`.
7. **Database migrations**: Latest migration is `packages/engine/src/db/009_liber_v4.sql`. Any new schema change MUST be `010_<name>.sql` registered in `packages/engine/src/db/migrate.ts` and be strictly idempotent / backward-readable.

---

## 2. Existing Implementation Inventory (Do NOT Rebuild)

Before writing code, note what is **already implemented and passing tests**:

- **External effect adapters (`apps/server/src/integrations/`)**:
  - `effects.ts`: `createEffectDispatcher` (allowlist check, account re-binding, `dispatch`, `reconcile`).
  - `zitemaker-effects.ts`: `add_lead` and `add_draft` (idempotency keys, duplicate detection, reconcile).
  - `gmail.ts`: `send_message` and `create_draft` (allowed-recipient enforcement, `X-Liberty-Operation` SHA marker + Sent/Drafts reconcile).
  - `discord.ts`, `github.ts`, `mcp-adapter.ts`: all registered in `integrations/index.ts`.
- **Decision engine (`packages/engine/src/decisions/` & `apps/server/src/decisions/`)**:
  - `operations.ts` already defines specs for `zitemaker.add_draft`, `zitemaker.add_lead`, `github.comment_issue`, `github.create_issue`, `gmail.send_message`, `discord.post_message`, and dynamic `mcp` tools. **Gap:** `gmail.create_draft` is missing from `operations.ts` even though `gmail.ts` implements it; `packages/liber/src/prompt.ts` omits `zitemaker.add_lead`, `gmail.create_draft`, and configured `mcp` tools.
  - `chat-proposal.ts`: `createChatProposer` turns model `external_action` drafts into pending reviewable decisions.
- **Research (`apps/server/src/research/`)**:
  - `search.ts`: `openStreetMapProvider` (Photon + Overpass) and `braveSearchProvider` (`LIBERTY_BRAVE_SEARCH_KEY`).
  - `work.ts`: `runDiscovery`, `readItem`, CRM deduplication.
  - `render.ts`: `researchFetcher(workspace)` already wraps `createPublicFetcher()` with `WorkspaceService.renderPage`.
- **Workspace isolation (`apps/server/src/workspace/`)**:
  - `service.ts`: `WorkspaceService` (`capability`, `refresh`, `selfTest`, `runScript`, `renderPage`) with Linux `bwrap` + attestation checks.
  - `routes.ts`: `POST /api/v1/workspace/run` and self-test routes mounted in `apps/server/src/app.ts`.
- **Artifacts (`packages/domain/src/artifacts/` & `apps/server/src/operator/author.ts`)**:
  - Six kinds already defined: `'document' | 'table' | 'sheet' | 'slides' | 'chart' | 'prototype'`.
  - `exportArtifact()` already exports `md`, `txt`, `html`, `csv`, `xlsx`, `json`, `svg`.
  - `authorOutput()` already prompts for all six kinds and validates bodies via `validateBody()`.
- **Responsibilities (`packages/engine/src/responsibilities/` & `apps/server/src/responsibilities/`)**:
  - Agreement lifecycle (`propose`, `accept`, `customize`, `decline`, `pause`, `resume`, `end`), snapshot diffing, quiet hours, daily budgets, standalone reminders, and briefings are implemented.
- **Web Push (`apps/server/src/push.ts`, `apps/web/public/sw.js`)**:
  - VAPID store, subscription routes, service worker deep-link whitelist (`LINK_KEYS`), and handoff timeout are implemented.

---

## 3. Workstreams to Implement

### WS1 — Multi-Provider Search (`SearXNG`, `Tavily`, `Serper Web & Places`), Failover & Settings Persistence
*Closes checklist items `#13` and `#16` (code side).*

#### 1.1 Providers in `apps/server/src/research/search.ts`
Add three `SearchProvider` implementations alongside `braveSearchProvider` and `openStreetMapProvider`, using the existing `request()`, `jsonOf()`, `normalizeWebsite()`, and `DiscoveryError` helpers:

1. **`searxngSearchProvider(options: SearxngOptions)`**
   - `SearxngOptions = ProviderOptions & { readonly baseUrl: string }`
   - Endpoint: `${baseUrl.replace(/\/+$/, '')}/search?q=${encodeURIComponent(text)}&format=json&safesearch=1`
   - `GET` with `accept: application/json`, default timeout `15_000` ms.
   - Parse `body.results[]`: map `{ title, url }` -> `Discovered { name, website: new URL(url).origin + '/', address: null, brand: null, sourceUrl: url }`.
   - Reject non-`http:`/`https:` URLs, deduplicate by `sourceUrl`, cap to `query.limit`, set `truncated: unique.length > query.limit`.
   - Metadata: `providerId: 'searxng'`, `providerLabel: 'SearXNG'`, `sourceLabel: 'SearXNG result'`, `attribution: 'Results from SearXNG'`.

2. **`tavilySearchProvider(options: TavilyOptions)`**
   - `TavilyOptions = ProviderOptions & { readonly apiKey: string }`
   - Endpoint: `POST https://api.tavily.com/search`
   - Headers: `accept: application/json`, `content-type: application/json`, `authorization: Bearer ${options.apiKey}`.
   - Body: `{ query: text, max_results: Math.min(20, Math.max(1, query.limit)), search_depth: 'basic' }`.
   - Parse `body.results[]`: map `{ title, url }` -> `Discovered` (deduplicated, capped to `query.limit`).
   - Metadata: `providerId: 'tavily'`, `providerLabel: 'Tavily'`, `sourceLabel: 'Tavily result'`, `attribution: 'Results from Tavily Search API'`.

3. **`serperSearchProvider(options: SerperOptions)`**
   - `SerperOptions = ProviderOptions & { readonly apiKey: string }`
   - Headers: `accept: application/json`, `content-type: application/json`, `x-api-key: options.apiKey`.
   - **Dual-mode routing:**
     - If `query.category && query.place` (local business prospecting, e.g., `"dental practices in Manchester"`):
       - `POST https://google.serper.dev/places` with `{ q: text, num: Math.min(20, Math.max(1, query.limit)) }`.
       - Parse `body.places[]`: extract `title`, `website` (via `normalizeWebsite`), `address`, `cid`.
       - `sourceUrl`: use `website` when present; otherwise `https://www.google.com/maps?cid=${encodeURIComponent(cid)}` when `cid` exists; otherwise `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${address ?? ''}`.trim())}`.
       - Sort places with a `website` ahead of places without one.
       - `sourceLabel: 'Google Maps listing (Serper)'`.
     - Otherwise (general web search):
       - `POST https://google.serper.dev/search` with `{ q: text, num: Math.min(20, Math.max(1, query.limit)) }`.
       - Parse `body.organic[]`: map `{ title, link }` -> `Discovered`.
       - `sourceLabel: 'Google Search result (Serper)'`.
   - Metadata: `providerId: 'serper'`, `providerLabel: 'Serper'`, `attribution: 'Results from Serper API'`.

Export all three factories and option types from `apps/server/src/research/index.ts`.

#### 1.2 Multi-Provider Failover in `apps/server/src/research/work.ts`
Update `runDiscovery()`:
- Currently, a `DiscoveryError('capacity', ...)` immediately returns `{ kind: 'capacity', note }` and stops checking subsequent providers.
- Change `runDiscovery()` to **continue trying remaining configured providers** on both `'unavailable'` and `'capacity'` errors.
- If **any** provider succeeds, return `{ kind: 'found', result }`.
- If **all** providers fail, return `{ kind: 'capacity', note }` if at least one failed with `'capacity'`; otherwise return `{ kind: 'unavailable', note }`.
- Never swallow `AbortSignal` cancellations (non-`DiscoveryError` errors still rethrow immediately).

#### 1.3 Server Settings, Env Wiring & Provider Order
In `apps/server/src/settings.ts`:
- Add a `search` section to stored settings (with masked secret output in public settings views, matching how `ai.anthropic.apiKey` / `ai.gemini.apiKey` are masked and updated without clobbering existing keys when masked/blank-unchanged):
  ```ts
  export interface StoredSearchSettings {
    readonly searxngUrl: string;
    readonly tavilyApiKey: string;
    readonly serperApiKey: string;
    readonly braveApiKey: string;
    readonly overpassUrl: string;
  }
  ```
- Support environment variable defaults when settings fields are empty:
  - `LIBERTY_SEARXNG_URL`
  - `LIBERTY_TAVILY_API_KEY`
  - `LIBERTY_SERPER_API_KEY`
  - `LIBERTY_BRAVE_SEARCH_KEY`
  - `LIBERTY_OVERPASS_URL`
- Read search config dynamically per research run (via a getter passed to `operatorSteps()` in `apps/server/src/index.ts` and `apps/server/src/operator/steps.ts`) so updating search keys in Settings takes effect immediately without restarting the server.
- **Provider priority order:**
  - For **local business prospecting** (`category && place`):
    1. `serper` (Google Places — highest website coverage)
    2. `searxng` (free self-hosted)
    3. `tavily`
    4. `brave`
    5. `openstreetmap` (zero-config fallback)
  - For **general web queries** (`category === null`):
    1. `searxng` (free self-hosted, preserves paid/limited credits)
    2. `tavily` (1,000 free/month)
    3. `serper` (Google Web)
    4. `brave`
    5. `openstreetmap` (skipped via `supports()`)
  - *(Implementation note: either construct the ordered list based on `plan.category && plan.place` inside `createResearchStep` / `operatorSteps`, or pass a resolver `(query: DiscoveryQuery) => readonly SearchProvider[]`.)*
- Add `POST /api/v1/research/search/test` (authenticated, owner-only) accepting `{ provider: 'searxng' | 'tavily' | 'serper' | 'brave' | 'openstreetmap' }` that runs a benign synthetic probe query (`"example domain"`) and returns `{ ok, provider, latencyMs, hitCount, message }` without ever leaking API keys in errors. Expose a typed helper in `@liberty/client`.

#### 1.4 Acceptance Tests (WS1)
- Unit tests in `apps/server/src/__tests__/research.test.ts`:
  - `searxngSearchProvider`: URL encoding, trailing-slash normalization, deduping, scheme filtering (`javascript:`, `file:`).
  - `tavilySearchProvider`: POST payload, Bearer auth header, response mapping, HTTP 429 -> `capacity`, HTTP 401 -> `unavailable`.
  - `serperSearchProvider`: local `category + place` -> `/places` with website-first sorting + Google Maps fallback `sourceUrl`; general query -> `/search` mapping `organic`.
  - `runDiscovery`: SearXNG 429 fails over to Tavily; all-capacity returns `capacity`; all-unavailable returns `unavailable`.
  - Local vs general ordering test in `apps/server/src/__tests__/operator-steps.test.ts`: verifies Serper runs first for local prospecting while SearXNG runs first for general web queries, and dynamic settings updates take effect without restart.
  - Settings persistence & key-masking test in `apps/server/src/__tests__/server.pg.test.ts`.

---

### WS2 — Complete External Write Operations & Chat-to-Decision Coverage
*Closes checklist item `#32`.*

#### 2.1 Register `gmail.create_draft` in Decision Engine
- In `packages/engine/src/decisions/operations.ts`, add `gmail.create_draft` alongside `gmail.send_message`:
  - Same strict schema as `send_message` (`to` 1–5 emails, single-line `subject`, `body`).
  - `afterApply: 'applied'`, `grantPins: 'recipients'`, `risk: 'standard'`, `revisioned: false`.
  - Preview title: `"Save Gmail draft: <subject>"` (distinct from `"Send email: <subject>"`).
- Verify `apps/server/src/decisions/accounts.ts` surfaces `create_draft` on the verified `gmail` account automatically via `integrations.capabilities()`.

#### 2.2 Complete Liber Tool Prompt & Schema (`packages/liber/src/prompt.ts` & `packages/liber/src/tools.ts`)
- Update the `draft` tool description in `packages/liber/src/prompt.ts` so the model knows the exact payload shapes for ALL supported external operations:
  - `zitemaker`:
    - `add_lead`: `{ business_name, website?, email?, contact_name?, city?, state?, niche?, source?, problem_spotted?, notes?, source_urls? }`
    - `add_draft`: `{ lead_id, kind: "initial"|"follow_up", subject, body }`
  - `gmail`:
    - `send_message`: `{ to: [email], subject, body }`
    - `create_draft`: `{ to: [email], subject, body }`
  - `github`:
    - `create_issue`: `{ repo: "owner/name", title, body? }`
    - `comment_issue`: `{ repo: "owner/name", number, body }`
  - `discord`:
    - `post_message`: `{ channel_id, content }`
  - `mcp`:
    - any owner-configured eligible tool from `MCP_DECISION_TOOLS` (with payload matching its declared `properties`).
- Verify `packages/liber/src/tools.ts` still strips/forbids any model-supplied authority keys (`account`, `origin`, `taint`, `grantId`, `idempotency_key`, `operationKey`, `approved`).

#### 2.3 Full End-to-End Integration & Reconciliation Test Suite
Add comprehensive tests in `apps/server/src/__tests__/decisions.pg.test.ts` (using mock HTTP endpoints via `IntegrationOptions.endpoints` / custom `fetch`, zero real external calls) proving the full lifecycle for EVERY provider:
1. **`zitemaker.add_lead`**:
   - Propose -> approve -> dispatch -> receipt (`applied`).
   - Duplicate response from Zitemaker -> returns existing lead info cleanly without creating a second lead.
   - Ambiguous `unknown` response -> `reconcile` finds existing lead via `find_leads` -> settles cleanly.
   - Revoked grant / missing CRM write scope -> blocked (`denied`).
2. **`gmail.send_message` & `gmail.create_draft`**:
   - Allowed recipient check (`GMAIL_SEND_TO`) blocks unlisted recipients before HTTP call.
   - Approve -> dispatch -> receipt; double-approve produces exactly ONE HTTP call.
   - Simulated timeout after server acceptance -> `Needs verification` (`unknown`) -> `reconcile` finds `X-Liberty-Operation` header -> settles as `applied` without resending.
3. **`discord.post_message`** & **`github.create_issue` / `github.comment_issue`**:
   - Allowlist enforcement (allowed channel / allowed repo).
   - Approval -> dispatch -> receipt; revoked standing grant blocks queued dispatch; `reconcile` recovers ambiguous dispatch.
4. **Configured `mcp` tool**:
   - Unlisted or `eligible: false` tool refused.
   - `risk: 'money' | 'delete' | 'permission'` refuses standing grants and requires fresh human approval every time.

---

### WS3 — Low-Pipeline Auto-Prospecting & "At Capacity" Control
*Closes the F4 gap explicitly noted in [docs/intent/liber-verification.md:26](liber-verification.md#L26).*

#### 3.1 Extend Responsibility Agreement Terms (`packages/engine/src/responsibilities/`)
- In `terms.ts` and `agreement.ts`:
  - Add optional `prospecting` block to `Terms`:
    ```ts
    export interface ProspectingTerms {
      readonly enabled: boolean;
      /** Queue prospect research when active/open leads fall below this threshold (1–50). */
      readonly minActiveLeads: number;
      /** Bounded search instruction, e.g. "Find 5 independent dental practices in Manchester needing a website redesign". */
      readonly query: string;
      /** Max candidates per automated run (1–15). */
      readonly maxProspects: number;
      /** Minimum hours between automated prospecting runs (12–168). */
      readonly cooldownHours: number;
    }
    ```
  - Add `'queue_research'` to allowed responsibility scope actions.
  - Enforce in `scopeIssues()` (`agreement.ts`): if `terms.prospecting?.enabled` is true, `terms.scopes.actions` MUST include `'queue_research'` AND `terms.limits` MUST include `prospectRunsPerWeek` (1–7).
  - Enforce in `consentChanged()` (`terms.ts`): enabling prospecting, raising `minActiveLeads`, raising `maxProspects`, raising `prospectRunsPerWeek`, or lowering `cooldownHours` requires fresh owner consent (bumping `epoch`).

#### 3.2 Deterministic Trigger on Pipeline Checks (`packages/engine/src/responsibilities/checks.ts` & `apps/server/src/responsibilities/runner.ts`)
- Ensure `PipelineRead` / `normalizeSnapshot()` includes `activeLeadCount: number` (read deterministically from Zitemaker MCP in `apps/server/src/responsibilities/pipeline-read.ts`).
- When `completeCheck` succeeds:
  - If `terms.prospecting?.enabled === true` AND responsibility is `active` AND prospecting is NOT paused (`prospecting_paused = false`) AND `snapshot.activeLeadCount < terms.prospecting.minActiveLeads`:
    - Check cooldown (`last_prospect_job_at` older than `cooldownHours`), weekly budget (`spend(..., 'prospect_runs', ...)`), and that no responsibility-owned `research` job is currently queued/running.
    - Record a deterministic trigger intent (e.g., returned from `completeCheck` or queued in a table/outbox row with a stable `occurrence_key` like `prospect:<respId>:<dayKey>`) so the server runner enqueues ONE durable `research` job with `idempotencyKey = occurrence_key` and `responsibilityId` metadata (no model call needed to decide whether to trigger!).
- **Migration `010_operator_completion.sql`**:
  - Add `prospecting_paused BOOLEAN NOT NULL DEFAULT false` and `last_prospect_job_at TIMESTAMPTZ` to `responsibility_state`.
  - Add optional `responsibility_id UUID REFERENCES responsibilities(id) ON DELETE SET NULL` column to `jobs` (indexed) so pausing prospecting or pausing/ending a responsibility cleanly cancels its queued/running prospecting jobs while leaving independent jobs untouched!

#### 3.3 "We're at capacity" Partial Pause (`pauseProspecting` / `resumeProspecting`)
- Add `pauseProspecting(id)` and `resumeProspecting(id)` to `ResponsibilitiesPort` (`packages/engine/src/responsibilities/`), HTTP routes (`POST /api/v1/responsibilities/:id/prospecting/pause` and `/resume`), and `@liberty/client`.
- `pauseProspecting`: sets `prospecting_paused = true`, cancels any queued/running `jobs` owned by that responsibility, keeps follow-up monitoring & briefings active, and emits a clean change summary.
- `resumeProspecting`: sets `prospecting_paused = false` and marks `reconcile_needed = true` so the next check reconciles current lead counts before launching any prospecting.
- Ending or pausing the whole responsibility also cancels any queued/running `jobs` with `responsibility_id = id` while leaving completed history and independent jobs/reminders untouched.

#### 3.4 Acceptance Tests (WS3)
- PG tests in `packages/engine/src/__tests__/responsibilities.pg.test.ts` and `apps/server/src/__tests__/responsibilities.pg.test.ts`:
  - Active leads below threshold triggers exactly ONE research job (idempotent on duplicate check / restart).
  - Cooldown and weekly budget block extra runs.
  - `pauseProspecting` ("We're at capacity") cancels queued prospecting jobs while follow-up checks continue working normally.
  - Pausing/ending responsibility cancels its prospecting jobs without touching independent jobs or reminders.
  - Widening `minActiveLeads` or enabling prospecting requires fresh consent.

---

### WS4 — Sandboxed Script Execution Jobs & Research JS Rendering Hardening
*Closes checklist items `#26` and `#33` (code & test side).*

#### 4.1 Bounded `script` Job Execution in Operator Steps
- Add `'script'` to `DelegationKind` in `packages/domain/src/delegation.ts` (explicit `/script <instruction>` command, plus opt-in server job execution path — never triggered from untrusted text or file contents!).
- Add a `script` runner to `apps/server/src/operator/steps.ts` (receiving `workspace: WorkspaceService` and `artifacts` port):
  1. First check `workspace.capability().script`: if `state !== 'ready'`, return a clear failed/paused message explaining why (`disabled`, `unavailable`, or `untested` — run workspace self-test on Linux host). Never fall back to unsandboxed host execution!
  2. Read approved input files (e.g., uploaded CSV/JSON attachment referenced by the job, bounded by `ARTIFACT_LIMITS.fileBytes`).
  3. Ask `OperatorCapacity.analyze()` (isolated, tool-free) to produce a bounded Node.js script (ESM/CJS) that reads `/work/in/<file>` and writes outputs to `/work/out/` (validating script size & syntax before execution).
  4. Execute via `workspace.runScript({ requestId, script, inputs, limits }, { signal })` — respecting cancellation (`signal`), CPU, memory, duration, file-count/size, and zero-network isolation.
  5. On success: save output artifact(s) (`table`, `sheet`, `chart`, or `document`) via `ArtifactService` with full provenance (`origin: 'job'`, input checksums, script source stored as an artifact file or revision note).
  6. On failure (OOM, timeout, non-zero exit, invalid output): return a clean error with bounded stderr excerpt and **preserve the last good artifact revision** untouched.
- Expose `scripts` job submission & status cleanly in `@liberty/client` and `apps/server/src/app.ts`.

#### 4.2 Hardening JS-Rendered Research (`apps/server/src/research/render.ts`)
- Review `researchFetcher(workspace, reader)` in `apps/server/src/research/render.ts`:
  - Ensure SPA/JS-shell detection cleanly identifies pages that need JS rendering (e.g., tiny visible text with `<div id="root">`, `<div id="app">`, `<div id="__next">`, or `<noscript>` warnings) while skipping static HTML pages to conserve RAM.
  - Enforce a strict per-job render cap (e.g., max 5 rendered pages per research job) so Chromium never starves the VPS.
  - Record in `FetchedPage` metadata whether the page came from static HTTP or headless render (`rendered?: boolean`), and fall back gracefully to raw HTML if `workspace.capability().render.state !== 'ready'` or rendering hits a resource limit.

#### 4.3 Acceptance Tests (WS4)
- Add `apps/server/src/__tests__/workspace-job.pg.test.ts`:
  - Mocked `WorkspaceService` processing an uploaded CSV -> produces a versioned `table` or `document` artifact in Postgres with checksums.
  - Failed script run (timeout / OOM / bad output) preserves the prior good artifact revision untouched.
  - Cancelled job aborts `runScript` signal cleanly.
  - Disabled/untested workspace fails closed with typed reason (zero host execution).
- Expand `apps/server/src/__tests__/research-render.test.ts`:
  - SPA shell triggers `renderPage`; rich static HTML skips `renderPage`; exceeding per-job render cap falls back cleanly to static HTML without failing the job.

---

### WS5 — Artifact Iterative Revision, Conflict Detection & Full 6-Format Backend Verification
*Closes checklist items `#27` and `#34` (backend & verification side).*

#### 5.1 Iterative Revision & Optimistic Concurrency on Artifacts
- Inspect `apps/server/src/artifacts/routes.ts` and `packages/engine/src/artifacts/`:
  - Ensure `PATCH` / revise endpoints and `/artifact` revision jobs accept an optional `expectedRevision` (or `baseRevision`).
  - When a concurrent edit occurred (`current.revision !== expectedRevision`), return HTTP `409 Conflict` with `{ code: 'conflict', currentRevision, currentUpdatedAt, currentBody }` instead of silently overwriting!
  - In `apps/server/src/operator/steps.ts` (`artifactRunner`), support revising an existing artifact (`artifactId` in job payload/checkpoint): load the prior artifact (`title`, `body`, `format`, `revision`), pass `prior` to `authorOutput()`, and save as a new revision (preserving version history and returning a conflict notice if the user edited the artifact while the job ran).

#### 5.2 Export Endpoint Security & 6-Format Coverage
- Verify `GET /api/v1/artifacts/:id/export/:format` (or add it if exports are currently client-only) in `apps/server/src/artifacts/routes.ts`:
  - Uses `exportArtifact()` from `@liberty/domain`.
  - Sets `Content-Type`, `Content-Disposition: attachment; filename="..."`, `X-Content-Type-Options: nosniff`, and for `html` / `svg` exports sets strict sandbox headers (`Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'` for `prototype`, and `script-src 'none'` for non-prototype `document`/`table`/`slides`/`svg`).
  - Returns `400` for unsupported format on a given `ArtifactKind`, `404` for missing/archived/forgotten artifact.
- Add an exhaustive test suite `packages/domain/src/__tests__/artifacts-formats.test.ts` covering all 6 kinds (`document`, `table`, `sheet`, `slides`, `chart`, `prototype`):
  - `table`: CSV round-trip, formula-injection escaping (`=`, `+`, `-`, `@`), valid XLSX binary header (`PK\x03\x04`) and XML worksheet contents.
  - `sheet`: formula evaluation (`=SUM(...)`, `=B2*C2`), circular reference rejection, XLSX + CSV values + JSON formulas exports.
  - `slides`: slide splitting on `---`, speaker notes (`Note:`), rendered HTML.
  - `chart`: bar/line/pie SVG validity, null values, XSS escaping in titles/labels.
  - `prototype`: interactive pricing-calculator HTML sample (e.g., Zitemaker pricing calculator with monthly maintenance + currency selector) passes `validateBody('prototype', ...)`, rejects `<script src="...">`, `fetch(`, `XMLHttpRequest`, `localStorage`, and renders inside `renderDocument('prototype', ...)` with strict CSP.

---

### WS6 — Web Push Privacy, Deep-Link Precision & Read/Resolve Suppression
*Closes checklist item `#12` (code & automated test side).*

- Audit all Web Push emitters (`apps/server/src/jobs/notify.ts`, `apps/server/src/responsibilities/runner.ts`, `apps/server/src/decisions/` pending-approval notices, `apps/server/src/push.ts`, and `apps/web/public/sw.js`):
  1. **Lock-screen privacy by default**: Notification `title` and `body` must never leak raw email bodies, CRM client names/financials, or external untrusted text by default (use clean generic summaries like `"Research brief ready"`, `"1 decision needs your review"`, `"Pipeline check found 2 updates"`). Add a `notifications.showSensitivePreviews` boolean (default `false`) in `apps/server/src/settings.ts` if not already present.
  2. **Exact deep-link routing**: Verify every push `url` uses whitelisted params in `apps/web/public/sw.js` (`LINK_KEYS`):
     - Completed job / brief: `/?room=liber&thread=<threadId>&job=<jobId>&artifact=<artifactId>`
     - Pending decision: `/?room=liber&panel=activity&item=<decisionId>`
     - Responsibility briefing / reminder: `/?room=liber&panel=responsibilities&responsibility=<id>` or `reminder=<id>`
     - Verify `sw.js` preserves `decision` / `item` / `thread` / `job` / `artifact` cleanly in `safeTarget()`.
  3. **Restart-safe deduplication & suppression**:
     - Before calling `push.send()`, re-check whether the target decision is already resolved, the reminder was cancelled, or the thread/job was already read/viewed — if so, mark the notice `suppressed` and send nothing.
     - Persist sent notice tags/keys in Postgres (or durable push state) so restarting the server during or after quiet hours never sends duplicates.
  4. **Tests**: Expand `apps/server/src/__tests__/push.test.ts`, `apps/server/src/__tests__/jobs-notify.test.ts`, and `apps/server/src/__tests__/sw-notification.test.ts` to cover privacy scrubbing, deep-link URL validation, resolved-item suppression, and restart deduplication.

---

### WS7 — Live ACP Quota Resilience, Optional Provider Safety & Host Verification CLI
*Closes checklist items `#05` and `#35` (code + runnable live verification tooling).*

#### 7.1 ACP & Optional Provider Hardening (`apps/server/src/agy-accounts.ts`, `apps/server/src/operator/capacity.ts`, `apps/server/src/settings.ts`)
- Audit `OperatorCapacity.check()` and `backgroundReadiness()`:
  - Confirm that when an optional provider (`anthropic`, `gemini`, `openai_compatible`) is disabled or removed, the Antigravity ACP flow remains cleanly usable with zero errors.
  - Confirm an expired trial or unavailable optional provider NEVER causes unattended background work to silently fall back to a billable API.
  - Confirm unknown/missing Windows/Linux ACP quota telemetry pauses unattended *model reasoning* with a clear actionable message while keeping deterministic work (reminders, pipeline snapshot reads, supplied-URL static fetches) running normally.
- Add unit tests in `apps/server/src/__tests__/operator-capacity.test.ts` and `apps/server/src/__tests__/agy-accounts.test.ts` covering:
  - Missing quota telemetry pauses reasoning while deterministic jobs continue.
  - Removing/disabling optional providers leaves ACP chat + background work intact.
  - Depleted quota pauses research and resumes cleanly once quota returns (unless cancelled/stale).

#### 7.2 Live Host Verification Script (`scripts/verify-operator-live.mjs`)
Create a clean, operator-runnable diagnostic CLI script (`node scripts/verify-operator-live.mjs`) with selective flags (`--acp`, `--search`, `--workspace`, `--push`, `--all`) so the owner can run the remaining real-host acceptance checks on their PC or AWS VPS in one command:
- `--acp` (`#05`): Runs a synthetic isolated ACP probe against the configured profile, verifies confirmed model name, allowed read, denied unrelated tool, and prints quota reading status.
- `--search` (`#13`): Tests each configured search provider (`LIBERTY_SEARXNG_URL`, `LIBERTY_TAVILY_API_KEY`, `LIBERTY_SERPER_API_KEY`, `LIBERTY_BRAVE_SEARCH_KEY`, `OpenStreetMap`) with a synthetic query (zero client data), prints latency, hit count, and failure details.
- `--workspace` (`#26`, `#33`): Runs `workspace.selfTest()`, runs a sample CSV-processing script in `workspace.runScript()`, runs a sample JS page render in `workspace.renderPage()` (if enabled), and reports peak RSS / duration / pass-fail.
- `--push` (`#12`): Reports VAPID key health, active push subscription count, and optionally sends one benign deep-linked test notification when `--send-push` is explicitly passed.
- Prints a clean summary table and exits `0` when all requested checks pass or `1` when any fail. Never prints secret values or API keys.

---

## 4. Documentation Updates Required
Once all tests pass:
1. Update [docs/intent/liber-verification.md](liber-verification.md) to document the new search env vars/settings (`LIBERTY_SEARXNG_URL`, `LIBERTY_TAVILY_API_KEY`, `LIBERTY_SERPER_API_KEY`), low-pipeline auto-prospecting & `We're at capacity` control, bounded `script` jobs, and `scripts/verify-operator-live.mjs`.
2. Update [tasks/todo.md](../../tasks/todo.md) ONLY for items that actually have full automated proof (do NOT check off physical-device/VPS-only items like live phone push receipt or live VPS RAM measurements unless actually executed on that hardware — note clearly what is now code-complete and ready for `scripts/verify-operator-live.mjs`).

---

## 5. Required Verification Gate (Run Before Finishing)

Every single command below MUST pass with zero errors and zero warnings after the final edit:

```bash
pnpm typecheck
pnpm lint
pnpm check:dag
pnpm test:domain
pnpm test:engine
pnpm test:client
pnpm test:liber
pnpm test:mirror
pnpm test:modules
pnpm --filter @liberty/ds test
pnpm --filter @liberty/surfaces test
pnpm test:server
```

*(PostgreSQL integration tests in `test:engine` and `test:server` spin up disposable test databases automatically via the repo's test helpers; if the cloud sandbox lacks `initdb`/PostgreSQL binaries, clearly report which `.pg.test.ts` suites could not run in the cloud environment and verify all non-PG suites + `typecheck` + `lint` + `check:dag` pass 100%.)*
