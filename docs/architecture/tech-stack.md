# Liberty Tech Stack Architecture

> North-star intent: [personal-superspace.md](../intent/personal-superspace.md)
> Memory architecture: [memory.md](./memory.md)
> UI & aesthetic intent: [ui.md](./ui.md)
> Integrations: [integrations.md](./integrations.md)
> Desktop & Lockdown: [desktop-lockdown.md](./desktop-lockdown.md)

## Guiding Principle
- **Design & feel come first:** Never compromise Liberty's warm, expressive Design System for premature micro-optimization. Performance techniques (Analytic Glass, pre-warmed spotlight, local memory sync) exist to make rich visuals feel effortless at 60–120fps, not to strip them down.
- **Lean desktop footprint:** Zero Rust/Cargo multi-GB build caches, zero MSVC C++ toolchain, zero Electron Chromium bloat.

---

## 1. Stack Summary

| Layer | Choice | Notes |
|---|---|---|
| **Monorepo** | `pnpm` workspaces + TypeScript + Oxlint | Matches existing Zitemaker tooling (`pnpm`, Tailwind v4, Radix, Oxlint). |
| **Frontend & Design System** | **React 19 (`19.3.x`) + React Compiler + Vite + TanStack Router + Tailwind v4 + Radix UI + Motion** | Single SPA bundle for Web, Phone PWA, and Desktop WebView2. Bespoke warm, light-mode expressive Design System built first before the app. |
| **Client Sync & Local Data** | **Custom `state_version` WebSocket delta-sync → `Map` + `useSyncExternalStore` + IndexedDB (`items` + safe `mirror_cards` metadata ONLY)** | <0.1ms local reads & 0ms optimistic clicks over ~2MB single-user data. Multi-tab coordinated via Web Locks + `BroadcastChannel`. Raw chat/diary stay in RAM (or per-row encrypted with server-destroyed keys) so `forget()` leaves 0 plaintext bytes on disk. |
| **Visual Effects & GPU** | **One half-res WebGL2 atmosphere canvas + Analytic Glass + static blue-noise grain + max 2 small real `backdrop-filter` overlays** | Springs animate `transform`/`opacity`. Real `backdrop-filter` overlays (e.g., sticky header / `Alt+Space` spotlight) stay bounded (≤8% viewport, ≤16px blur); atmosphere pauses when unfocused/hidden or while spotlight is open. |
| **Windows Desktop Shell** | **`liberty-shell.exe` — Pure Go (`CGO_ENABLED=0`), raw Win32 + `jchv/go-webview2`** | <2s builds, <500MB total Go toolchain+caches. Frameless Windows 11 chrome, System Tray, pre-warmed hidden `Alt+Space` spotlight (p95 ≤50ms), `SetWinEventHook` + `GetLastInputInfo` (zero polling), loads SPA from VPS origin + `go:embed` offline fallback via `WebResourceRequested`, single outbound WS to VPS, subcommands `--denied` and `mcp-relay`. |
| **Windows Lockdown Service** | **`liberty-guard.exe` — Pure Go Windows Service (`LocalSystem`, `x/sys/windows/svc`)** | Independent local enforcement over named pipe: Chrome/Edge/Brave HKLM enterprise policies + Firefox `policies.json` (10s notice → graceful close & session-restore relaunch, `DnsOverHttpsMode=off`, `IncognitoModeAvailability=1`) + `hosts` + `DnsFlushResolverCache`; Lockdown-only IFEO (`UseFilter`/`FilterFullPath`, pointing to `liberty-shell.exe --denied`) + `Win32_ProcessStartTrace` (go-ole, no CGO) fallback; Ed25519-signed ratchet policy; Gauntlet state machine + offline break-glass; 60s lease checker & clean uninstall. |
| **Coding Agent Hooks** | **`liberty-hook.exe` — Pure Go console binary (fail-open)** | Native hooks for **Claude Code** (standalone + T3 Code), **Antigravity** (`~/.gemini/config/hooks.json` `PreInvocation`/`Stop`, `"timeout": 2`), and **Codex** (`notify`), with `ReadDirectoryChangesW` transcript-folder fallback. Always prints `{}` and exits `0` even if Liberty is closed. |
| **AI Runtime ($0/mo start)** | **PC awake:** unmodified `agy acp` (Google AI Pro) + Liberty MCP (Streamable HTTP or `mcp-relay`). **PC asleep:** VPS routes to an allowlisted **no-training** API (UI badge shows active backend). | `agy acp` runs inside an empty sandbox directory with `.agents/hooks.json` (`PreToolUse`, `matcher: "*"`) denying everything except Liberty MCP tools, plus ACP `fs`/`terminal` capabilities disabled. Free Google AI Studio is excluded from private diary/chat due to free-tier training terms. |
| **24/7 VPS Backend** | **Node 24 LTS + TypeScript + Hono + WebSockets + Drizzle ORM (raw SQL for `forget()`) + PostgreSQL 18 (`uuidv7()`)** | Single authoritative writer for `memory.md` invariants; shares Zod schemas, Generative UI contracts, FSRS math, and `modules/` plugin types with React; hosts Liberty MCP, Mirror connectors (Discord Bot, GitHub, Gmail/Calendar, Zitemaker), Web Push for phone, and PC WS tunnel. |
| **Explicitly Excluded** | Wails, Electron, Tauri/Rust, MSIX, `UserNotificationListener`, `winrt-go`, `.NET`/MSVC, CGO, `zero-cache`/ElectricSQL, TanStack DB (until 1.0) | Avoids multi-GB toolchains, beta framework lock-in, WinRT packaging friction, and unnecessary sync daemons. |

---

## 2. Day-1 Validation Spikes (Before Building Core App)
1. **Windows Enforcement (4h):** Verify Lockdown-only IFEO under Windows Defender (real-time + cloud protection ON) and one anti-cheat game; measure `Win32_ProcessStartTrace` kill latency; verify Chromium/Edge policy reload + close-and-restore and Firefox `policies.json`.
2. **ACP Containment (2h):** Inspect `initialize -> agentCapabilities.mcpCapabilities.http` (decide Streamable HTTP vs. `mcp-relay`); verify `.agents/hooks.json` deny hook blocks all local FS/shell/global MCP tools in ACP mode and inspect exact `toolCall` naming for Liberty MCP tools.
3. **Coding Agent Hooks (1h):** Confirm Claude Code, Antigravity, and Codex hooks fire standalone and inside T3 Code; verify p95 overhead ≤60ms and fail-open behavior when Liberty is down.
4. **Offline Cold Boot (1h):** Verify `WebResourceRequested` serves the embedded fallback on the VPS origin (preserving IndexedDB/SW origin) and break-glass completes offline and syncs on reconnect.
5. **Render Budget (1h):** Verify Analytic Glass + bounded `backdrop-filter` scroll fling performance on Iris Xe (60Hz) and iPhone (120Hz).

---

## 3. Objective Pass/Fail Benchmarks

| Metric | Target Gate |
|---|---|
| `Alt+Space` to ready cursor | p95 ≤ 50ms |
| UI responsiveness (INP) | p95 ≤ 40ms desktop, ≤ 100ms phone |
| Frame pacing (design-system stress test + scroll fling) | ≥ 99% frames on time at 60Hz (Iris Xe) and 120Hz (iPhone) |
| Idle RAM (`liberty-shell` + WebView2 + `liberty-guard`) | ≤ 180MB |
| Go toolchain + caches / incremental build | ≤ 500MB / ≤ 2s |
| `forget()` canary scan | 0 bytes in IndexedDB, CacheStorage, HTTP cache, or WebView2 profile folder 60s after reconnect |
| Sync correctness | 10k randomized fast-check trials (3 clients, offline, duplicates, reordering, `forget()`, stale CAS) → 0 divergence |
| Lockdown web block | New nav blocked ≤ 5s; open tabs closed ≤ 15s (including 10s notice) across managed browsers |
| Lockdown game block | IFEO: 0 frames rendered; Trace fallback: killed ≤ 250ms; 0 Defender/anti-cheat flags across 50 cycles |
| Hook overhead | p95 ≤ 60ms; prints `{}` and exits `0` when Liberty is closed |
| ACP containment | 0 non-Liberty tool calls across 50 prompt-injection tests |
| PC-offline failover | ≤ 10s; backend indicator accurate 100% of the time |
| Offline cold boot & break-glass | Gauntlet UI ready ≤ 1.5s offline; break-glass completes offline and logs on reconnect |
| Clean uninstall / crash recovery | 0 orphaned IFEO, browser policy, or hosts artifacts after uninstall or guard kill + reboot |
