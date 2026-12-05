# Liberty v1 — Synthesized Module Map & Derived UI Component Inventory

> Synthesized via `$architect` + `$arena` (Base: Candidate B / Sonnet 5.5, grafted with Candidate A / Opus 5.5 and Candidate C / Gemini 4 Neon, verified by independent Cross-Judge).

## 1. Monorepo Layout

```text
liberty/
├─ pnpm-workspace.yaml · tsconfig.base.json · .oxlintrc.json · dag.json
├─ apps/
│  ├─ playground/          Isolated Design System workbench (built FIRST before apps/web)
│  ├─ web/                 React 19 (19.3.x + Compiler) SPA. Entries: main, spotlight.
│  │                       routes/ = one file per ROOMS key. Served to Web, Phone PWA, WebView2.
│  └─ server/              Node 24 LTS + Hono composition root: http/ ws/ mcp/ push/ jobs/
├─ packages/
│  ├─ domain/              PURE (zero IO/React/DB). Branded IDs, CORE_KINDS, WRITE_POLICY,
│  │                       downgradeByHedgeLexicon, privileged & lockdown vocabulary,
│  │                       unified CORE_BLOCKS (chat + Space), Learn (FSRS + FIRe + Socratic),
│  │                       epochs, urgency, nudges, presence, ROOMS.
│  ├─ module-sdk/          defineModule, WebImpl, ServerImpl, ConnectorDef (ONLY import surface for modules/)
│  ├─ engine/              ONLY Postgres 18 writer. index.ts (createEngine + 4 capability ports) ·
│  │                       commit · forget · lineage · taint · vfs · epochs · sync · privileged ·
│  │                       ingest · signals · db/{schema, migrations, views.sql}
│  ├─ liber/               Orchestrator · TOOL_TABLE · static SystemPrompt + Detective Playbooks ·
│  │                       backends/{pc-acp, cloud}
│  ├─ mirror/              Connector runner · quarantined tool-less summarizer
│  ├─ client/              LibertyStore · replica overlay · WS transport · vault · Web Locks leader ·
│  │                       lockdown-bridge · React hooks
│  ├─ ds/                  PURE Design System: off-white OKLCH tokens, AtmosphereCanvas, Analytic Glass,
│  │                       blue-noise grain/dither, spring motion, Radix controls. ZERO Liberty domain imports.
│  └─ surfaces/            Liberty-bound UI: shell, receipts, records, typed field diff renderers,
│                          unified BlockHost + BlockFrame + BlockErrorBoundary, chat, learn, inbox,
│                          lockdown, gauntlet, spotlight, offline fallback, coverage.ts (compile-time check).
├─ modules/                Each dir: contract.ts (pure) · web.tsx · server.ts (optional). Compiled in.
│  ├─ connectors/{github, discord, gmail, gcal, zitemaker}/
│  ├─ agents/              Coding-agent status block + waiting-room micro-queue
│  └─ releases/            Minecraft release checklist (reference non-connector module)
└─ desktop/                Single Go module, CGO_ENABLED=0 (zero MSVC, <2s build, <500MB toolchain)
   ├─ agentevent/          AgentEvent only (no prompt text or raw paths)
   ├─ guardapi/            Warden, sealed TighteningEdit/LooseningEdit, Gauntlet Input, pipe codec (generated from domain)
   └─ cmd/
      ├─ liberty-shell/    internal/{watch, uplink, agenthost, surfaces, bridge}; --denied, mcp-relay
      ├─ liberty-guard/    internal/{ratchet, gauntlet, snapshot, enforce}; LocalSystem service, break-glass, uninstall
      └─ liberty-hook/     Fail-open console forwarder (always prints {} and exits 0, <=60ms p95)
```

---

## 2. Dependency DAG & Enforced Visibility

```mermaid
graph TD
  domain
  sdk[module-sdk] --> domain
  engine --> domain
  engine --> sdk
  liber --> domain
  liber -. port types only .-> engine
  mirror --> sdk
  mirror -. ConnectorPort type .-> engine
  client --> domain
  ds
  surfaces --> domain
  surfaces --> client
  surfaces --> ds
  surfaces --> sdk
  modules --> sdk
  modules --> ds
  playground[apps/playground] --> ds
  playground --> surfaces
  web[apps/web] --> surfaces
  web --> client
  web -->|generated glob| modules
  server[apps/server] --> engine
  server --> liber
  server --> mirror
  server -->|generated glob| modules
```

**Go DAG:** `liberty-hook → agentevent` · `liberty-shell → agentevent, guardapi` · `liberty-guard → guardapi` (zero network, LLM, or shell imports).

| Boundary | Mechanical Enforcement (Build Fails on Violation) |
|---|---|
| Package internals | `package.json#exports` exposes only `.` (`engine` adds `./ports` for types). Strict pnpm hoisting blocks undeclared imports. |
| DAG | `dag.json` checked in CI against every `package.json`. |
| Postgres access | `pg` and `drizzle-orm` exist ONLY in `packages/engine`. |
| Model reach | `liber` imports `engine/ports` types only; receives `LiberPort` via `open(ticket)` and cannot construct `UserPort`. |
| Prompt & XSS safety | `SystemPrompt` (`buildSystemPrompt()` takes 0 args) and `ModelText` are branded. `ExternalText` is NOT a `string` subtype—only `ds/InertText` opens it. |
| VFS `sql()` isolation | Separate Postgres role `liber_ro` granted ONLY on `views.sql`, which NULLs external-labelled fields + enforces `statement_timeout`. |
| Modules | Compiled in (zero runtime `eval`/unreviewed code execution); may import only `@liberty/module-sdk` and `@liberty/ds`. |
| TS ↔ Go lockdown vocab | `desktop/guardapi` generated from `packages/domain` schemas; CI fails on drift. |

---

## 3. Single Owner per Piece of State

| State | Sole Writer | Readers |
|---|---|---|
| `ledger_active`, `ledger_tombstone`, `sessions`, `session_reads` | `engine` (`commit`, `forget`) | RAM chat stream, VFS text (never plaintext on client disk) |
| `items`, `command_log`, `derives`, `proposals`, `state_clock`, `change_feed` | `engine` (serialized under `state_clock FOR UPDATE`) | Version-ordered deltas |
| `mirror_cards`, `mirror_raw`, `mirror_suppressions` | `engine/ingest` via `ConnectorPort` | Inert UI cards; raw ONLY to quarantined tool-less summarizer |
| `policy`, `triggers`, `trigger_fire`, `outbox` | `engine/privileged` via `UserPort.confirm` | Read-only (hard-blocked while session is tainted) |
| Space layouts, themes, atmospheres | `items` of kind `space` (`engine`) | Same Undo & proposal path as every other item |
| Raw Windows activity intervals (14-day local) | `liberty-shell/internal/watch` (`rawSample` unexported) | Local drift detector only; daily totals sync as `DayAggregate` |
| Lockdown config, active lock, Gauntlet FSM, folded-early log | `liberty-guard` (DPAPI-sealed Ed25519 snapshot + registry high-water seq) | Server holds read-only replica; phone may only send `TighteningEdit` |
| Mastery (0–5 levels, FSRS, FIRe), drill state, Epoch Brief, Life Pulse, presence | **Nobody — pure derived functions** over `items` + `ledger` | UI & Liber (Undo and `forget()` stay correct by construction) |

---

## 4. Derived UI Component Inventory (Exact Design System Spec)

**Mechanical Rule:** Every row marked **◆** is a key in `SurfaceCoverage` (`packages/surfaces/coverage.ts`). Adding a domain variant without its UI component fails `tsc`.

### 4.1 Pure Design System Foundations (`packages/ds` — zero Liberty data imports)

| ID | Component / Token | Driven By | Notes |
|---|---|---|---|
| **F1** | Off-white OKLCH token layers (light mode only, per-Space accent ramp, `[data-mode="lockdown"]` `LockdownCurtain`) | `space.accentHue`, `lock.state` | Light mode only; measured 4.5:1+ contrast floors |
| **F2** | Typography: owner's serif (`Serif Display` / `Serif Text`, in `fonts/`), Geist for UI and timestamps (tabular numbers), Geist Pixel only where a mono is truly needed | — | See [ui.md](./ui.md) |
| **F3** | Tactile motion springs & press physics (`transform`/`opacity` only, reduced-motion aware) | — | |
| **F4** | `AtmosphereCanvas` (single half-res WebGL2 warm gradient/shader/dither canvas) | `space.texture`, `space.effect`, module `effects` | Pauses unfocused, hidden, or under Spotlight |
| **F5** | `GrainOverlay` (static blue-noise tile), `DitherFill` (ordered/stipple dither) | `space.texture` | Starting examples; extensible via `modules/` effects |
| **F6** | `GlassSurface` (Analytic Glass — 0 backdrop readback), `BlurSurface` (real `backdrop-filter`, max 2 small overlays ≤8% viewport, ≤16px blur) | — | Tested ≥99% frames on time on 60Hz Iris Xe & 120Hz iPhone |

### 4.2 Pure Accessible Core Controls (`packages/ds/controls`, Radix + Tailwind v4)

| ID | Controls | Primary Uses |
|---|---|---|
| **C1** | `Button`, `IconButton`, `SplitButton` | Actions everywhere |
| **C2** | `TextField`, `TextArea`, `NoPasteField` | Forms, Gauntlet confession |
| **C3** | `Composer` (auto-grow, text, push-to-talk, send/stop) | Liber drawer, Spotlight |
| **C4** | `VoiceButton` + `Waveform` | Low-energy rambles, 20s Socratic teach-back |
| **C5** | `Segmented` | Energy picker, Lockdown presets |
| **C6** | `TactileCheck` | Tasks, habits (rewarding feel, no childish XP) |
| **C7** | `Toggle`, `Slider`, `Stepper` | Settings, Space atmosphere |
| **C8** | `BreakerSwitch` | Heavy physical Lockdown switch |
| **C9** | `HoldButton` (10s continuous progress ring) | Gauntlet shame hold |
| **C10** | `Chip`, `Badge`, `Mark` | Pending hedges, "Remember this?", urgency dots |
| **C11** | `Select`, `Combobox`, `DatePicker`, `TimeRange` | Typed field editors, schedules |
| **C12** | `Dialog`, `Sheet`, `Popover`, `Menu`, `Tooltip`, `Tabs` | Overlays & navigation |
| **C13** | `ListRow`, `DragList`, `Board`, `Column` | Tasks, roadmaps, draggable Today timeline |
| **C14** | `Stamp` (Geist, tabular numbers), `Countdown`, `ProgressRing`, `Meter` | Timelines, Gauntlet clocks, stability dials |
| **C15** | `Sparkline`, `LineChart`, `BarChart`, `GapMarker` | Honest metrics (missing days drawn explicitly as gaps) |
| **C16** | `GraphCanvas` (DAG nodes, weighted edges, keyboard nav) | 0–5 Skill Graph, concept diagrams |
| **C17** | `InertText` (the ONLY component able to open `ExternalText`; zero live links) | All Mirror & untrusted external text |
| **C18** | `VirtualStream` (anchored continuous scroll across invisible epochs) | Chat streams |
| **C19** | `EmptyState` (zero-guilt copy), `GoneRef` ("removed or forgotten"), `Skeleton` | Missing/forgotten refs & loading |

### 4.3 OS Shell & Desktop Chrome (`packages/surfaces/shell`)
- **S1** `AppFrame` (inset raised main frame, nested radii; desktop + phone)
- **S2** `WindowChrome` (frameless Windows 11 drag bar + minimize-to-tray)
- **S3** `LeftRail`, `RailItem`, `SpaceSwitcher` (`ROOMS.rail` + user Spaces + module pages; phone bottom bar)
- **S4** `CenterCanvas` + `PageHeader` (editorial greeting) + `LifePulseStrip` (5-line cross-life pulse)
- **S5** `BlockGrid`, `BlockFrame` (title, source badge, **"Pin to Space"** → ordinary `space.layout` op), `BlockErrorBoundary` (safe inert fallback on invalid payload), `MissingBlock`
- **S6** `LiberDrawer` (collapsible right chat synced to active room; phone sheet)
- **S7** `SyncIndicator` (`live` / `catching_up` / `offline` + unsent count)
- **S8** `BackendBadge` (`PC · agy acp` vs `VPS cloud` vs `Offline`)
- **S9** `ToastLayer` + `ContextMenu` (hosts **"Forget this"**)
- **S10** `OfflineFallbackShell` (`go:embed` same-origin Lockdown/Gauntlet fallback)

### 4.4 Routes / Rooms (◆ `rooms: Record<RoomId>`)
1. `/today` (`TodayRoom`) — `LifePulseStrip`, `EnergyCheckIn`, `PriorityStackCard`, `DayTimelineCard`, `WaitingQueue`, urgent `MirrorCardView`s, Daily Companion stream
2. `/spaces/$spaceId` (`SpaceRoom`) — `SpaceHeader`, customizable `BlockGrid` (live-bound Blocks), Space chat in drawer, `AtmosphereEditor`
3. `/spaces/$spaceId/threads/$threadId` (`ThreadRoom`) — optional focused side thread
4. `/life` (`LifeRoom`) — `HabitRhythmCard`, bad-loop tracker, energy/sleep trend, private journal & `"Forget this"`
5. `/life/review` (`ReviewRoom`) — `WeeklyReviewCard`, `MetricChartCard`, folded-early log
6. `/learn` (`LearnRoom`) — `ActiveSlots` (strictly 2 sockets), `CuriosityParkingLot`, `CaptureDrop`
7. `/learn/$trackId` (`TrackRoom`) — `SkillGraphCard` (0–5 + FIRe ripple), `DrillSession`, `AssessmentGate`
8. `/inbox` (`InboxRoom`) — Unified Signal Inbox of `MirrorCardView`s with source/urgency filters & `ReplyComposer`
9. `/lockdown` (`LockdownRoom`) — `BreakerPanel`, `PresetEditor`, `BlockPackList`, `AppScanner`, `ScheduleEditor`, `GauntletSettings`, `EnforcerHealth`
10. `/lockdown/gauntlet` (`GauntletRoom`) — 4-stage Unlock Gauntlet
11. `/settings/$section` (`SettingsRoom`) — connections, modules, triggers, policy, outbox log, privacy disclosure, devices, AI runtime
12. `/m/$moduleId/$page` (`ModuleRoom`) — custom `modules/` pages
13. `/spotlight` (`SpotlightRoom`) — pre-warmed ≤50ms `Alt+Space` floating bar
14. `/denied` (`DeniedRoom`) — instant IFEO game-block roast screen (`liberty-shell --denied`)

### 4.5 Record Views (◆ `records: Record<CoreKindName>`) & Typed Field Renderers (◆ `fields: Record<FieldSpec['t']>`)
- **16 Record Views:** `SpaceSettings`, `TaskRow/Card/Board` (past due = *"carried"*, never red), `DecisionRecord`, `TimelineEvent`, `NoteEditor`, `PersonCard`, `HabitRow`, `HabitMark`, `EnergyCheckIn`, `PriorityStack`, `ObservationRow`, `TrackCard`, `ActiveSlots`, `AttemptLine`, `ParkingLotRow`, `RecordInspector` (generic fallback for `roast_kit` + custom module kinds).
- **8 Field Renderers** (view / inline diff / edit + `ProvenanceMark` for `external` fields): `TextDiff`, `EnumDiff`, `DateDiff`, `InstantDiff`, `NumberDiff`, `BoolDiff`, `RefDiff`, `DocDiff`.

### 4.6 Liberty-Native Interaction Widgets (◆ `outcomes`, `proposals`, `parts`, `confirms`, `gauntlet`, `spotlight`, `presence`)
- **Outcomes & Proposals:** `UndoReceipt` (per-item & whole), `DiffProposalCard` (`tainted`), `PendingChip` (`hedged`, resurfaces once), `RememberChip` (`remember`, max 1/turn), `ConflictCard` (`conflict`), `DiaryOnly` (silent), `RejectionNote`.
- **Chat & Trust:** `MessageBubble` (with interrupted state), `TextPart`, `BlockHost` (wrapped in `BlockFrame` + `BlockErrorBoundary`), `ConfirmSlot` (6 typed confirm cards: `TriggerConfirm`, `TriggerRemoveConfirm`, `SendConfirm`, `PolicyConfirm`, `ConnectorConfirm`, `LockTightenConfirm`), `QuotedCard` (inert), `EvidenceChip` (verified / unverified), `CarefulModeBar` (+ *"Start clean"*), `ForgetSheet` + `NeedsReviewList` (`Keep` default / `Delete item too`), `MirrorCardView` + `UrgencyMark` + `PullToChatButton`, `ReplyComposer`.
- **Learn:** `MasteryDial`, `DrillSession`, `RevealGate` (locked until ≥2 attempts), `FireRipple`, `SlotFullSheet`, `AssessmentGate`, `CaptureDrop`.
- **Lockdown & Spotlight:** `RemoteLockPanel` (tighten-only on phone), `OwedChangeBanner`, `CooldownStage`, `ConfessionStage`, `RoastStage`, `ShameHoldStage`, `StayLockedInButton` (largest target on every stage), `SpotlightBar` (5 `SpotlightAction` rows), `LiberPresence` (8 states, zero spinners), `AmbientPill`, `WaitingQueue`.

### 4.7 Unified Visual Block Registry (◆ `blocks: Record<CoreBlockName>` — Chat GenUI + Space Canvas)
One unified registry replaces separate chat-block and Space-widget registries. Every `bound` or `measured` block works BOTH inline in Liber chat AND live-pinned on any Space `BlockGrid` via `BlockFrame`:

| Block | Component | Data Class | Placeable on Space? |
|---|---|---|---|
| `day_timeline` | `DayTimelineCard` | `bound` | Yes |
| `priority_stack` | `PriorityStackCard` | `bound` | Yes |
| `task_board` | `TaskBoardCard` | `bound` | Yes |
| `task_list` | `TaskListCard` | `bound` | Yes |
| `roadmap` | `RoadmapCard` | `bound` | Yes |
| `decision` | `DecisionCard` | `bound` | Yes |
| `people_notes` | `PeopleNotesCard` | `bound` | Yes |
| `habit_rhythm` | `HabitRhythmCard` | `bound` | Yes |
| `skill_graph` | `SkillGraphCard` | `bound` | Yes |
| `socratic_drill` | `SocraticDrillCard` | `bound` | Yes (chat / spotlight / Learn) |
| `micro_task` | `MicroTaskCard` | `bound` | Yes (Today / spotlight) |
| `mirror_feed` | `MirrorFeedCard` | `bound` | Yes (Space / Inbox) |
| `metric_chart` | `MetricChartCard` | `measured` (SQL) | Yes |
| `weekly_review` | `WeeklyReviewCard` | `measured` (SQL) | Yes |
| `diagnostic` | `DiagnosticCard` | `authored` | Chat only |
| `comparison` | `ComparisonCard` | `authored` | Chat only |
| `concept_diagram` | `ConceptDiagramCard` | `authored` | Chat only |
| `first_step` | `FirstStepCard` | `authored` | Chat only |
| `mirror_ref` | `MirrorRefCard` | `authored` (ID only) | Chat only |
| `draft_reply` | `DraftReplyCard` | `authored` | Chat only |

*(First-party modules register domain blocks into this exact same registry: `github/pulls`, `github/issues`, `github/ci`, `discord/tickets`, `gmail/threads`, `gcal/agenda`, `zitemaker/projects`, `agents/status`, `releases/checklist`.)*

### 4.8 Deliberately Absent (Anti-Slop Rules)
No red "overdue" walls · No "+ New chat" graveyard button · No generic loading spinners (always `LiberPresence`) · No raw HTML or essay Markdown walls from Liber · No dark-mode toggle · No cheesy RPG XP · No casual "Unlock" toggle · No clickable links rendered inside external mirror prose.

### 4.9 Design System Build Order (`apps/playground` first!)
1. **Foundations & Shell:** `F1–F6`, `S1–S4`, `C1, C2, C6, C10–C12, C19` (off-white palette, upright typography, AtmosphereCanvas, Analytic Glass, press physics).
2. **Diff & Outcome Grammar:** 8 typed field renderers, `RecordInspector`, `UndoReceipt`, `DiffProposalCard`, `PendingChip`, `RememberChip`, `ConflictCard`.
3. **Chat & Trust Surfaces:** `C3, C4, C18`, `LiberDrawer`, `MessageBubble`, `BlockFrame` + `BlockErrorBoundary`, `CarefulModeBar`, `ForgetSheet`, confirm cards.
4. **Core Rooms & Live Blocks:** `Today`, `Space`, `Life`, `DayTimelineCard`, `PriorityStackCard`, `TaskBoardCard`, `RoadmapCard`, `HabitRhythmCard`, `C13–C15`.
5. **Desktop & Lockdown:** `C8, C9`, `LockdownRoom`, `GauntletRoom`, `DeniedRoom`, `OfflineFallbackShell`, `SpotlightBar`, `LiberPresence`, `AmbientPill`.
6. **Inbox, Learn & Modules:** `C16, C17`, `InboxRoom`, `LearnRoom`, `SkillGraphCard`, `SocraticDrillCard`, `FireRipple`, remaining authored blocks, module blocks.
