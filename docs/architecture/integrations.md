# Liberty Integrations Architecture

> North-star intent: [personal-superspace.md](../intent/personal-superspace.md)
> Security & taint rules: [memory.md](./memory.md)

Every external integration follows one rule: external connectors write only to `mirror_raw` (TTL) and produce inert, rule-scored `mirror_cards`. External data never directly mutates user `items`, `policy`, `triggers`, or `lockdown`.

---

## 1. Discord (Owned Servers — 100% Official)
- **Mechanism:** Private official Discord Bot connected via Discord Gateway / REST API to your owned servers (Minecraft support/community, agency/client servers). Zero ToS risk; no self-bots.
- **What syncs:** Selected channels, support tickets, bug reports, and `@mentions` → normalized into `mirror_cards` scoped to the matching Space (e.g., *Minecraft Plugins* or *Zitemaker*).
- **Urgency rules (deterministic):** Direct `@mention`, ticket/support channel tag, VIP/client role, or keywords like `crash`/`down`/`payment` (never LLM-scored).
- **Outbound:** Draft replies only; sending a real Discord message always requires explicit user confirmation via `outbox`.

## 2. Coding Agents (Claude Code, Antigravity, T3 Code, Codex, ChatGPT)
Designed specifically to eliminate the **agent-waiting → X-scrolling** drift loop:
- **Native Fail-Open Hooks (`liberty-hook.exe`):** Lightweight pure-Go console binary (p95 ≤ 60ms, always prints `{}` and exits `0` even if Liberty is closed) wired to:
  - **Claude Code** (standalone + inside T3 Code): `UserPromptSubmit` → `working`, `Notification` → `needs_input`, `Stop` → `completed`.
  - **Antigravity:** `~/.gemini/config/hooks.json` (`PreInvocation` → `working`, `Stop` → `completed`, `"timeout": 2`).
  - **Codex:** `notify` (`agent-turn-complete` → `completed`).
  - Delivers sanitized `AgentEvent` (agent, phase, hashed session run key—zero prompt text or file paths) over `\\.\pipe\liberty-agents` to `liberty-shell.exe`.
- **Transcript-Folder Fallback:** `ReadDirectoryChangesW` watcher in `liberty-shell.exe` when hooks are missing, deduplicated on `(agent, run, phase)`.
- **Optional Local Liberty MCP Server:** Lets coding agents query tasks/context or notify Liberty directly when explicitly enabled.
- **ChatGPT (Web/Desktop):** Consumer ChatGPT has no live webhook API; tracked only via lightweight local window state (`SetWinEventHook`, redacted) plus quick `Alt+Space` capture for saving insights into Liberty's Learn/Space notes.
- **Waiting-Room Behavior:** When an agent transitions to `working`, Liberty's `Alt+Space` bar and ambient pill offer 2-minute micro-tasks or Learn/Mastery drills; the instant `completed` or `needs_input` fires, Liberty taps you right back.

## 3. GitHub (100% Official)
- **Mechanism:** Official GitHub Personal Access Token / GitHub App with webhooks (or 60s cursor polling) across your Zitemaker, Minecraft, and Startup repos.
- **What syncs:** Open PRs, review requests, new issues/bug reports, failed CI checks, and release tags → mapped by repo to each Space's widgets and `mirror_cards`.

## 4. Gmail & Google Calendar (100% Official)
- **Mechanism:** Personal Google Cloud OAuth app (testing/personal mode—no public verification audit required) using Gmail API + Calendar API with history cursors.
- **What syncs:**
  - *Gmail:* High-signal threads (client allowlist, replies, invoices, deadlines) distilled by the quarantined tool-less summarizer into inert `mirror_cards`.
  - *Google Calendar:* Events synced into `Today`'s timeline (treated as `system_of_record` mirror rows; titles remain untrusted external text and never enter `system`).

## 5. Zitemaker Internal Dashboard (First-Party)
- **Mechanism:** Read-only API token / webhook endpoint (or read-only DB view) exposed from your own Zitemaker backend.
- **What syncs:** Active client projects, launch deadlines, open client requests, and status snapshots directly into the **Zitemaker Space** widgets and `mirror_cards`.

## 6. Modular Connector Interface (`modules/connectors/`)
Every connector implements one tiny contract (`sync(cursor) -> normalized_deltas`, `webhook?`, `urgency_rules`, `space_mapping`), so adding future integrations (Stripe, Modrinth/Spigot sales, Linear, Apple Health, etc.) drops in without touching Liberty's core.
