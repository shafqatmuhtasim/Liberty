# Liberty v1 Architecture — Synthesized Rationale

## Problem
Liberty is a synced Web, Phone PWA, and Windows Desktop OS for one founder managing three businesses (Zitemaker, Minecraft Plugins, upcoming Startup), daily habits/mental health, and genuine skill mastery (**Learn**), with a proactive AI companion (**Liber**) running at $0/month over unmodified `agy acp`. Several strict invariants cross every single feature: exact per-item Undo, atomic anti-resurrection `"Forget this"`, un-launderable prompt-injection taint, 0ms local-first multi-device sync without a heavy sync server, offline-proof Windows Lockdown, Visual-First Generative UI, and hackable `modules/`. Designing the full types and module boundaries first ensures the Design System we build next derives mechanically from real domain contracts instead of guesswork.

## Usage (caller's view)
> **Liberty in four rules:**
> 1. Read items from the store; change them by submitting typed ops; render the returned `Outcome`.
> 2. Never pass `principal` or `tainted`—the **port** you hold defines who you are, and the server computes trust inside the commit transaction.
> 3. Anything computable from items and the diary (Mastery, FIRe credit, Epoch Brief, Life Pulse, presence) is derived, never stored as truth.
> 4. Lockdown has one verb: `Apply`. Tightening happens immediately; loosening must be earned from the guard's own Gauntlet.

```ts
// 1. UI row on Today (0ms optimistic, offline-safe, 1-click Undo)
const store = useLiberty();
const task = useItem(id);
if (!task) return <GoneRef />; // forgotten or deleted
const { commandId, settled } = store.submit(edit(task, { state: "done" }));
const outcome = await settled;
if (outcome.kind === "committed") store.undo(commandId);

// 2. Liber moving a deadline (identical call in clean & tainted sessions; server decides)
const task = await port.item(id);
const outcome = await port.submit({
  toolCallId,
  stance: "reversal",
  cites: [{ kind: "ledger", id: said }],
  ops: [edit(task, { due })],
});
// Clean -> 'committed' (Undo receipt); Tainted -> 'proposed' (inline diff card).
// port.forget() and lock-loosening drafts do not even exist on LiberPort.

// 3. "Forget this" (atomic wipe; co-mentioned deadlines survive as needsReview)
const report = await store.forget({ kind: "ledger", id });
for (const item of report.needsReview) await store.resolveReview(item, "keep");

// 4. Unified Block + Hackable Module (chat card & Space widget share ONE registry)
export const contract = defineModule({
  id: "releases",
  version: "1",
  blocks: { checklist: bound({ spaceId: f.ref("space") }, selectChecklist) },
});
export const web: WebImpl<typeof contract> = { blocks: { checklist: ReleaseChecklist } };
```

## Shape
- **Four Capability Ports, One Postgres Writer (`packages/engine`):** Only `engine` touches PostgreSQL 18. Callers receive `UserPort`, `LiberPort` (requires a `TurnTicket` minted only by a durable user turn or gated signal), `ConnectorPort`, or `DevicePort` (`per encode-lessons-in-structure` and `boundary-discipline`). No caller passes `{ principal, tainted }`.
- **One Typed Record Primitive (`CORE_KINDS`):** Spaces, tasks, decisions, events, notes, people, habits, logs, check-ins, day plans, observations, skill tracks, the 2-slot `learn_slots` singleton, append-only `attempt` records, curiosities, and `roast_kit` all live as `Item<K>` in one registry (`per model-the-domain`). Undo, taint, root-resolved lineage, `forget()`, sync deltas, VFS rendering, and field-level diff UI are written once. Privileged state (`policy`, `triggers`, `outbox`, `lockdown`) is deliberately NOT an item kind.
- **One Serialized Write Lock + Monotone Taint + Hedge Override:** Every write transaction locks `state_clock FOR UPDATE` first—making version order equal commit order and eliminating lock-order deadlocks (`per separate-before-serializing-shared-state`). Inside `commit()`, `downgradeByHedgeLexicon` can only push `stance` toward caution (`clear` → `hedged`/`vent`), and `WRITE_POLICY[stance][taint]` decides commit vs. proposal atomically against the latest session taint. `ExternalText` is a non-string opaque interface openable only by `ds/InertText`; `SystemPrompt` (`buildSystemPrompt()` takes 0 args) and `ModelText` are branded.
- **Unified Visual Block Registry (`bound` / `measured` / `authored`):** Chat Generative UI cards and Space canvas widgets are the **same** registry (`CORE_BLOCKS` + module blocks). `bound` blocks read live items (cannot invent events), `measured` blocks read server SQL metrics (cannot invent numbers), and `authored` blocks live inside forgettable ledger rows. Every block renders inside `BlockFrame` (with `"Pin to Space"` as an ordinary Undo-able `space.layout` op) + `BlockErrorBoundary`.
- **Derived Mastery (Math Academy Graph + FIRe + Socratic):** Mastery levels (0–5), FSRS stability, and FIRe fractional prerequisite credit are a pure fold over append-only `attempt` items (`deriveMastery`). Undo and `forget()` need zero mastery repair code. Socratic reveals require a branded `RevealPermit` obtainable only after ≥2 genuine attempts.
- **Guard-Owned Lockdown (`desktop/`):** `liberty-guard` (pure Go, `CGO_ENABLED=0`, zero network imports) owns active lock state, its DPAPI-sealed Ed25519 snapshot + registry high-water sequence, the monotonic sleep-excluding Gauntlet clock, and level-triggered `converge(want, lease)` enforcers with a pre-mutation `journal`. Sealed Go interfaces (`TighteningEdit` vs `LooseningEdit`, with `GauntletTune` split into `GauntletTighten` / `GauntletLoosen`) guarantee phone/VPS paths can never decode a loosening edit.
- **Pure `packages/ds` vs `packages/surfaces` + `apps/playground`:** Pure visual primitives and Radix controls (`ds`) import zero Liberty domain state, allowing us to build and 60Hz/120Hz stress-test the Design System in `apps/playground` first while `SurfaceCoverage` enforces 100% compile-time UI coverage across every domain union.

## Synthesis decision
- **Runners:** 4 launched (`Opus 5.5`, `Fable 5.2`, `Sonnet 5.5`, `Haiku 5.5`). `Fable 5.2` dropped out (usage credits required); `Haiku 5.5` was cancelled per user request and replaced with an independent **Gemini 4 Neon** candidate (`candidate-gemini`).
- **Cross-Judge Verdict (independent read-only Opus 5.5):** Unanimously matched my own Phase D reading — **Candidate B (`candidate-3`, Sonnet 5.5)** won cleanly (**23/25** vs. Candidate A `20/25` and Candidate C `9/25`) on compile-time invariant depth, verified `tsc --strict` + `@ts-expect-error` proofs + `go vet`, capability ports, level-triggered guard reconciliation, and honest surfacing of doc contradictions.
- **Grafts applied into Candidate B:**
  1. *From Candidate A (`Opus 5.5`):* Unified chat + Space **Block Registry** (`BlockInstance.data: { static } | { live }`, `BlockFrame` with `"Pin to Space"`, `BlockErrorBoundary`), deleting the duplicate `ModuleContract.widgets` / `WidgetGrid` split.
  2. *From Candidate A (`Opus 5.5`):* Deterministic **`downgradeByHedgeLexicon`** inside `engine/commit` so an injected or overconfident model cannot misclassify a hedged remark as `clear`.
  3. *From Candidate C (`Gemini 4 Neon`):* **`apps/playground`** Design System workbench built before `apps/web`, explicit `OfflineFallbackShell` / `LockdownCurtain` / `LifePulseStrip` inventory entries, and the exact `FilterFullPath` test invariant protecting Minecraft dev `javaw.exe`.
  4. *Direct synthesis cleanups on Candidate B:* Removed `_internals` / `_Internal` exports; split `GauntletTune` into `GauntletTighten` + `GauntletLoosen`; clarified `UserPort.undo(commandId, undoCommandId, onlyItemId?)`.
- **Explicitly rejected:** Candidate A's string `Request.Origin`, all-optional Go `Edit`, 300ms hook deadline, client-counted keystrokes, and `fields: object`; Candidate C's caller-side `if (session.taint)` branching, 6 co-writing server domains, VPS-signed loosening, stored mastery tables, and untyped `unknown` stream events.

## Tradeoffs accepted
- **We accept** one serialized `state_clock` write lock **in exchange for** commit-ordered sync versions and zero lock-order deadlocks (single-user scale; would shard per-user if multi-tenant later).
- **We accept** recomputing Learn mastery on read **in exchange for** Undo and `forget()` being automatically exact with zero compensation code.
- **We accept** Lockdown loosening being PC-keyboard-only (phone can only arm/tighten) **in exchange for** one zero-network Lockdown owner with zero remote unlock attack surface.
- **We accept** plain IndexedDB storage for `Persistable` items & card metadata (never raw chat or diary, which stay strictly RAM-only) **in exchange for** instant cold-boot offline phone reading; `"Forget this"` deletes matching records from IndexedDB on sync and wipes RAM immediately.
- **We accept** a **24-hour cap on remote (phone/VPS) locks** enforced inside `liberty-guard` **in exchange for** bounding the blast radius of a compromised VPS or typo (longer locks remain available locally at the PC keyboard).
- **We accept** compile-time `modules/` registration **in exchange for** structural proof that Liber can never auto-execute unreviewed code.

## Alternatives considered
1. **Per-feature services & SQL tables (`tasks`, `habits`, `learn`, `spaces`):** Splits ownership of Undo, taint, lineage, and `forget()` across 6 writers; one forgotten check breaks safety globally.
2. **Single `execute({ actor, taint, op })` gate:** Clean, but forces callers to pass trust/principal arguments and rely on runtime conventions instead of making illegal calls unrepresentable on the port.
3. **Separate `WidgetRegistry` (Spaces) + `BlockRegistry` (chat):** Duplicates visual surfaces and forces every module to register the same card twice.

## Implementation reconciliation
*Phase 3 (Agree) signed off. Ready for Phase 4 — Design System first (`packages/domain`, `packages/ds`, `apps/playground`).*

## Signed-off decisions
1. **Stale doc cleanup:** Synced [integrations.md](./integrations.md), [desktop-lockdown.md](./desktop-lockdown.md), and [ui.md](./ui.md) to match [tech-stack.md](./tech-stack.md).
2. **Left rail rooms:** **Learn** is a top-level room in the left rail (5 rooms: *Today, Spaces, Learn, Inbox, Lockdown*).
3. **Offline phone reading (Option B):** `Persistable` items and safe card metadata stay readable offline in IndexedDB (even after cold phone reboot); raw chat and diary stay strictly RAM-only, and `"Forget this"` purges deleted items from IndexedDB on sync.
4. **Remote lock cap (24h):** `liberty-guard` caps remote phone/VPS-triggered `LockStart`/`LockExtend` edits at 24 hours (`MaxRemoteLockDuration`). Longer locks remain available locally at the PC keyboard.

## Remaining Day-1 verification spikes (before wiring core app)
- **ACP external transcript check (Day-1 Spike #2):** Verify whether `agy acp` writes any transcripts outside its sandbox folder even with `HOME` redirected so `agentHost.Destroy()` guarantees clean PC-side erasure on `forget()`.
- **Voice transcription:** Defer audio transcription provider choice (no-training only, ephemeral audio never stored) until wiring Liber.

## Next implementation step
Scaffold the `pnpm` workspace (`packages/domain`, `packages/ds`, `apps/playground`) and build **Liberty's warm, expressive Design System** against the derived Component Inventory in [module-map.md](./module-map.md).
