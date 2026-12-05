# Liberty Memory Architecture (v2 — Move 37 Converged)

> North-star intent: [personal-superspace.md](../intent/personal-superspace.md)

## Plain-English Summary

Liberty uses **one PostgreSQL database**—with **zero heavy background AI extraction in v1**—combining five simple ideas:

1. **The Diary (`ledger_active`):** Everything you say is saved word-for-word and searchable immediately. Private vents stay in the diary instead of being forced into fake tasks or decisions.
2. **The Live Whiteboard (`items`):** Your real active world—tasks, decisions, habits, events, notes, and people across Zitemaker, Minecraft Plugins, Startup, and Life—compiled directly into a clean cached brief so Liberty never forgets what's currently true.
3. **Fake Folder Interface (Read-Only VFS):** Postgres handles transactions, Undo, rich Web/Mobile UI, and deletion, while the AI explores your life like a codebase (`/spaces/zitemaker`, `/diary/2026-12-02`, `ls`, `cat`, `rg`, `sql`)—the interface frontier LLMs are strongest at.
4. **Safe Email/Discord Cards (`mirror_cards`):** External messages render directly in your UI as inert Display Cards with rule-based urgency. Just browsing them never taints your chat. If you pull a card into chat to discuss it, Lockdown/policies/outbox stay hard-blocked and edits switch to 1-click inline diff approval.
5. **One Lineage Table (`derives`):** Every derived object points back to its root source messages with Postgres foreign-key locks. That single invariant guarantees airtight **"Forget this"** (no background resurrection, never silently deletes a co-mentioned deadline), exact per-item Undo, and tamper-proof provenance.

---

## 1. Core v1 Schema (Single PostgreSQL Instance)

**Rule for v1:** Every derivative lives inside this same Postgres instance, or it does not exist (no external vector DBs, no separate Git repo, no on-disk plaintext caches).

| Table | Key Columns & Rules |
|---|---|
| `ledger_active` | `id uuidv7 pk, session_id, seq, role, ts, space_id null, content, principal ('user'\|'assistant'\|'external'\|'os'), label, sensitivity, tsv GENERATED` (deleted on `forget()`) |
| `ledger_tombstone` | `id pk, tombstoned_at, reason` (contentless; never holds text or guessable hashes) |
| `sessions` | `id pk, space_id null, started_at, seen_version, taint, cut_at` |
| `session_reads` | `session_id, ledger_id REFERENCES ledger_active(id) ON DELETE RESTRICT` (coarse session taint + force-cut lookup) |
| `items` | `id pk, space_id, kind ('task'\|'decision'\|'habit'\|'event'\|'note'\|'person'), fields jsonb, field_labels jsonb, body, needs_review bool, status, version` (authoritative Whiteboard) |
| `command_log` | `command_id unique, item_id, op, before_json, after_json, actor, principal, expected_version, scrubbed_at, at` (per-item CAS Undo source) |
| `derives` | `child_kind, child_id, source_ledger_id REFERENCES ledger_active(id) ON DELETE RESTRICT, source_card_id REFERENCES mirror_cards(id), start_char, end_char` (stores **root** source IDs resolved at write time) |
| `mirror_cards` | `id pk, source, external_id, revision, sender, subject, summary, urgency (rule-computed), ref, label='external', unique(source, external_id, revision)` |
| `mirror_raw` | `card_id, raw, expires_at` (TTL raw payload; **never readable by Main model**) |
| `mirror_suppressions` | `source, opaque_key pk, suppressed_at` (prevents deleted external items from reimporting) |
| `proposals` | `id pk, session_id, item_id null, diff_json, derived_from jsonb, status ('pending'\|'accepted'\|'rejected')` (inline diff canvas) |
| `policy`, `triggers`, `trigger_fire`, `outbox` | **Privileged tables:** hard-blocked while session is tainted; mutated only via explicit UI confirmation. `trigger_fire(trigger_id, occurrence_key)` guarantees exactly-once firing across web + desktop. |

- **No Brief table:** The Epoch Brief is deterministically compiled on demand from `items` and user-authored `policy`.
- **Commit-ordered versions:** `state_version` is allocated under a per-user lock inside each mutation transaction so cross-device delta reads never skip late-committing writes.

---

## 2. Read Path: Append-Only Cached Epochs + Read-Only VFS

### Wire Format (Prompt-Cache Optimal)
```text
[Frozen sorted tools + Liberty Constitution]           <- system (cache breakpoint 1)
[Compiled Epoch Brief @ state_version=V0, ~4-6k tok]   <- initial user-framed block (cache breakpoint 2)
[Append-only turns, state deltas, triggers, tools]     <- trailing + intermediate breakpoints on tool-heavy turns
```

- **`system` holds Constitution + sorted tools ONLY.** Never place the Brief, calendar titles, mirror text, or any derived/agent-writable text in `system`.
- **Per-Space rendering epochs:** One canonical database; separate cached rendering Epochs per Space (selected by UI) plus a Daily Companion stream for mixed rambles.
- **State deltas:** Subsequent turns stay byte-identical (preserving prompt cache and thinking blocks). Changes after `V0` append as `V0→V1` deltas + newly fired triggers deduped by `(id, version)`.
- **Epoch Cuts:**
  - *Warm cut:* 100–150k tokens (or accumulated deltas > ~2k tokens).
  - *Cold-resume cut:* idle > cache TTL **and** epoch > ~30k tokens.
  - On cut: start fresh Epoch with compiled `Brief @ V_latest` + cited handoff (explicitly preserving rejected options & open questions) + recent verbatim tail (quoted text without thinking blocks). **Clean reset** from a tainted session carries over only committed `items` with their per-field labels—never an LLM summary of tainted external prose.

### Read-Only Virtual Filesystem (VFS) Tools
Project read-only views over `ledger_active`, `items`, and `mirror_cards` so the model uses native coding-agent navigation:
- `ls(path)` — browse `/spaces/{zitemaker,minecraft,startup,life}`, `/diary/`, `/mirrors/`
- `cat(path, range)` — read virtual Markdown views of items, history, or dated diary slices
- `rg(pattern, path, filters)` — full-text + regex search over Postgres `tsv` & text
- `sql(query)` — read-only SQL over allowlisted views (counts, habit/sleep correlations, timelines) with statement timeout

---

## 3. Write Path: Inline Diff Canvas & Field Policy Table

No database transaction spans an LLM call:
1. **Before inference:** `COMMIT` user message + `tsv` FTS index immediately (instant cross-device read-after-write).
2. **During inference (Foreground Commands & Inline Proposals):** Governed by a server-owned policy table, CAS version checks, and `(turn_id, command_ordinal)` idempotency:

| Input / Situation | Untainted Session | Tainted Session (`external` in `session_reads`) |
|---|---|---|
| Clear ordinary change (task, habit log, simple note) | Commit immediately + inline **Undo receipt** rendered *after* commit | Inline diff **proposal** (1-click Accept; provenance kept in `derives`) |
| Hedged change to existing value (*"I think maybe Friday?"*) | Keep old value effective; attach visible non-expiring `pending` chip (resurfaces once when relevant; no chore queue) | Inline diff **proposal** |
| Clear user reversal (*"Move launch to Friday"*) | Supersede with Undo receipt | Inline diff **proposal** |
| Self-reported behavior (*"gamed till 3am"*) | Log observation with approximate time; reconcile with OS intervals without double-counting | Inline diff **proposal** |
| Implied soft nuance (*"John hates serif fonts"*) | Batch at most **1 `"Remember this?"` chip** at end of turn | Inline diff **proposal** |
| Venting / ambiguous thought (*"maybe I'll kill the startup"*) | **Diary (`ledger_active`) only** | **Diary only** |
| Policy, Lockdown, Triggers, External Outbox | **Explicit UI confirmation required.** Prose never weakens Lockdown. | **HARD BLOCKED** (UI-only) |

3. **After inference:** `COMMIT` assistant message (including interrupted state).

---

## 4. Security, Lineage, Evidence & "Forget This"

### UI-Direct Mirror Cards & Field-Level Taint
- **Ingestion:** External connectors (Gmail, Discord, GitHub, Zitemaker dashboard) upsert into `mirror_raw` (TTL) and produce `mirror_cards` via a quarantined tool-less summarizer.
  - `urgency` is computed strictly by **fixed deterministic rules** (sender allowlist, thread state, deadline regex)—never by an LLM reading attacker text.
  - Card prose renders as **inert text** in the UI (no live links, no attacker-generated buttons).
- **Zero-taint browsing:** The UI renders cards directly; the Main session receives only opaque card IDs + safe counts/enums unless the user explicitly pulls a card into chat.
- **No laundering & no label creep on approval:** When the user accepts a proposal from a tainted session:
  - *Structured fields* (dates, status, assignee, fixed-option title) are endorsed by the user (`field_labels = 'user'`).
  - *Free-text fields* copied from the card keep `field_labels = 'external'`.
  - Provenance (`source_card_id`) always remains in `derives`.
- **Lockdown independence:** Windows Lockdown runs off a **local signed policy snapshot**, independent of LLM, retrieval, and network. OS window samples are redacted into intervals locally (14-day local retention; daily aggregates sync).

### Atomic, Anti-Resurrection `forget(ledger_id)`
Because `derives` stores **root** `source_ledger_id`s with `ON DELETE RESTRICT` against `ledger_active(id)`, one lock-ordered transaction eliminates concurrent resurrection races:

```sql
BEGIN; -- READ COMMITTED
SELECT 1 FROM ledger_active WHERE id = $1 FOR UPDATE; -- waits on in-flight FK FOR KEY SHARE writers
-- Statement snapshot now sees all committed derives edges:
-- 1. Hard-delete disposable derivatives (chunks, snapshots, handoffs, proposals referencing $1)
-- 2. Force-cut any active session in session_reads referencing $1
-- 3. For authoritative items in derives: scrub command_log payloads, unlink, flag needs_review=true (default: Keep; UI offers [Delete item too] / [Keep])
DELETE FROM session_reads WHERE ledger_id = $1;
DELETE FROM derives WHERE source_ledger_id = $1;
DELETE FROM ledger_active WHERE id = $1;
INSERT INTO ledger_tombstone (id, tombstoned_at, reason) VALUES ($1, now(), $2);
COMMIT;
```
- **Late writers** starting after `FOR UPDATE` block until `COMMIT`, then fail the FK check against `ledger_active`.
- **N-gram overlap guard:** At command commit, `derives` automatically links the turn's user message, explicit citations, and any prior ledger row with significant n-gram overlap to catch implicit carry-over. Remaining paraphrase leakage across distant turns is disclosed plainly in privacy notes rather than falsely claiming total semantic erasure.

### Mechanical Evidence Contract
- Checked mechanically whenever a VFS recall tool ran or output writes a command, proposal, or notification.
- No repair loop on streaming chat—unresolved refs render visibly as unverified.
- Constitution prohibits fabricating specific dates, counts, quotes, or behavioral accusations everywhere.

---

## 5. Cognitive Use of Memory: Connecting the Dots

Storing memory cleanly only solves half the problem; frontier models still fail if they answer impulsively without checking context or miss cross-domain connections. Liberty adds four lightweight, cache-safe mechanisms on top of the v1 core:

1. **Always-On 5-Line "Life Pulse" (Inside Compiled Epoch Brief):**
   - Even inside a single business Space (e.g., Zitemaker or Minecraft), the compiled Epoch Brief includes a tiny deterministic cross-life header rendered strictly from user `items` and OS daily aggregates (never raw untrusted mirror prose): recent sleep/energy trend, distraction/Lockdown streak, and the #1 priority per Space.
   - Placing cross-domain signals side-by-side lets the model immediately spot collisions (e.g., polishing a low-priority plugin menu while a major startup deadline is 48h away).
2. **Situational "Detective Playbooks" (Static Rules in Frozen `system` Constitution):**
   - Replaces vague instructions (*"use memory wisely"*) with concrete, static procedural checklists (100% prompt-cacheable, never agent-writable):
     - *Stuck / spiraling / avoiding work:* Before giving advice, inspect the last 3 days of habits/sleep (`sql`), open blockers (`cat`), and recent diary vents (`rg`).
     - *New commitment or strategy shift:* Check active `decisions` and workload across all Spaces first to catch contradictions with stated priorities.
     - *Morning check-in / planning:* Cross-check today's agenda, yesterday's unfinished items, energy/sleep state, and safe rule-scored Mirror Card counts before proposing a plan.
3. **Two-Gear Execution (Fast Friend vs. Deep Dot-Connector):**
   - *Fast gear (casual banter):* Single pass with zero extra latency.
   - *Deep gear (morning brief, strategy/decisions, spiraling/drift check-ins):* Runs 2–3 targeted read-only VFS lookups across `ledger_active` and `items` before speaking (never auto-pulling raw untrusted mirror text unless the user explicitly opens a card), surfacing only high-signal connections naturally—never reciting robotic *"according to your note..."* dumps, and never fabricating unsupported dates/counts/accusations.
4. **SQL Finds Long-Term Correlations; the LLM Explains Them:**
   - Multi-week behavioral dot-connecting belongs to deterministic SQL (v1 ad-hoc `sql()` queries over allowlisted views; Phase 2 statistically vetted Weekly Reflection), handing the model verified numbers rather than asking it to eyeball 30 days of raw logs.

---

## 6. Build Order, Phase 2 Ablation Gate & Release Gates

### v1 Build Order
1. `ledger_active` / `ledger_tombstone`, immediate FTS (`tsv`), `items`, deterministic Epoch Brief, Epoch Cuts, `command_log` + Undo receipts.
2. Root-resolved `derives`, lock-ordered `forget()`, `proposals` inline diff canvas, `policy` / `triggers` / `trigger_fire` / local signed Lockdown.
3. Read-only VFS tools (`ls`, `cat`, `rg`, `sql`) + `mirror_cards` / `mirror_raw` + tiered session taint + OS redacted intervals.

### Phase 2 (Strictly Gated Behind the 150-Question Frozen Eval Harness)
None of the following ship in v1; each must prove paired improvement (≥75 paraphrase/personal questions, zero regression in wrong-memory rate) on real Liberty logs before promotion:
- Background Scribe & assertion extraction (must close the implied-nuance gap cleanly)
- Rebuildable Markdown Dossiers
- Opt-in Weekly SQL-backed Reflection Insights (fixed SQL feature library, 2×2 tables, missing-day counts, multiple-testing control, holdout validation)
- Shadow pointer hints (150 ms deadline, ≤3 pointers, gated at ≥80% precision)
- Exact-scan `pgvector` embeddings
- Partial-message forgetting, LLM-scored urgency, or any store outside Postgres

### Mandatory Release Gates (100% Pass Required)
- Delayed prompt-injection & taint-laundering suite (Gmail/Discord/GitHub payloads)
- Concurrent `forget()` anti-resurrection suite (in-flight writers, `session_reads` force-cut, mirror suppression)
- Cross-device race & stale-CAS suite
- Interrupted-turn & thinking-block replay suite
- Lockdown-bypass suite (chat prose, offline, LLM outage)
