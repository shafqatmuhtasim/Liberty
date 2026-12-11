# Liber Operator — Confirmed Intent & Roadmap

Saved: 2026-12-12  
Status: **Confirmed intent (not yet built)**

## Confirmed Intent

- **Outcome:** Upgrade Liber from a sandboxed database chatbot into an always-on business operator on the AWS VPS with real hands (web search, headless browser, sandboxed shell/files, pluggable MCP servers, real outbound connector actions) and real proactive background jobs/monitors — followed by a dedicated full-width **Liber** threads & monitors page.
- **User:** Single owner running agency work (sales pipeline, client/prospect research, strategic plans), Zitemaker, Minecraft plugins, and daily execution from PC and phone.
- **Why now:** The UI, typography, and sync layer are solid; the bottleneck is that Liber can only read/write Liberty's own Postgres items and cannot research the web, run background work while the phone is closed, execute triggers/monitors, or send real external actions.
- **Success:** Message Liber from the phone, close the app, and it researches prospects/competitors on live web pages or runs scripts in its VPS sandbox, saves clean plans/briefs into Spaces, runs recurring monitors that wake Liber up and push the phone only when something triggers, and executes real Gmail/Discord/GitHub/MCP actions after one-tap Approve (or per-tool Always Allow).
- **Constraint:** Single AWS VPS (~1 GB free RAM — keep browser/sandbox lightweight), free `agy` quota (explicit schedules/events and triggered async jobs, not wasteful hourly polling), strictly confined to a dedicated VPS workspace folder (never touches Windows PC files), and approval-gated for external writes unless explicitly marked Always Allow.
- **Out of scope:** Multi-bot rosters (one unified Liber), self-hosted `@liber` email server, consumer errands (shopping, restaurant bookings, phone calls), and running commands on the Windows PC.

## Phased Architecture (When Ready to Build)

### Phase 1 — Operator Core (VPS Hands + Proactive Engine + Real Outbound)
1. **Sandboxed VPS Workspace & Web Tools:**
   - `web_search` + `web_fetch` / lightweight headless browser for live research, competitor checks, and sites without APIs.
   - Confined workspace directory on the VPS (`fs` read/write + bounded shell/script execution) strictly jailed away from system/host secrets and never touching the Windows PC.
   - Pluggable external MCP server support configurable from Settings → Connectors.
2. **Real Proactive Runner & Async Background Jobs:**
   - Turn the existing `triggers` table into a real scheduler/monitor engine that wakes Liber up on explicit schedules or events, runs research/checks in the background, and sends Web Push notifications only when something actually triggers or completes.
   - Async turn/job execution so long research or agency pipeline runs finish even after closing the phone/laptop.
3. **Real Outbound Delivery & Approval Controls:**
   - Deliver confirmed `outbox` actions to Gmail, Discord, GitHub, Zitemaker, and mutating MCP tools.
   - One-tap **Allow once / Deny / Always allow** per tool/connector (Grok Bot / Duet style) for anything leaving the VPS sandbox.

### Phase 2 — Dedicated Full-Width Liber Page (Threads & Monitors)
- Full-width **Liber** room powered by the existing `StreamRef` (`thread`) type in `@liberty/domain`:
  - Separate threads for agency research, sales pipeline, Zitemaker, etc.
  - Live view of running async jobs and active proactive monitors/schedules.
  - `Ctrl+L` remains available as the quick side drawer from any room.
