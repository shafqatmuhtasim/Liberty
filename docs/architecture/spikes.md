# Liberty Day-1 Platform Validation Spikes — Measured Results

> Date: 2026-12-07 · Host: Windows 11 (`windows/amd64`, non-elevated shell)
> Reference gates: [tech-stack.md](./tech-stack.md) §2–3 · [desktop-contracts.go](./contracts/desktop-contracts.go)

---

## Executive Summary

| Spike | Gate | Measured Result | Verdict |
|---|---|---|---|
| **Spike 1 · `agy acp` Containment & Transport** | Identify MCP transport (`http` vs `mcp-relay`), verify `HOME`/sandbox isolation, verify `.agents/hooks.json` schema | `agy 1.5.24` does **not** advertise `mcpCapabilities.http` → **`liberty-shell.exe mcp-relay` (stdio MCP) is required**. `--app-data-dir` and `--gemini-dir` must be **relative names** (resolving under `%USERPROFILE%\<gemini-dir>\<app-data-dir>\`); **0 files** written outside that directory. Official `PreToolUse` hard-deny schema verified. | **PASS (with 3 concrete contract updates below)** |
| **Spike 2 · `liberty-hook.exe` (Pure Go)** | `CGO_ENABLED=0`, toolchain `≤ 500 MB`, incremental build `≤ 2s`, 100-run `p95 ≤ 60ms`, fail-open `{}` + exit `0` | Toolchain + caches: **337.2 MB** · Incr build: **0.634s** (cold 8.6s) · Binary: **2.89 MB** · `go vet` & `go test` **3/3 pass** · 100-run bench: **100/100 `{}` exit 0**, `p50 = 43.48ms`, **`p95 = 51.40ms`**, `max = 58.08ms` | **PASS** |
| **Spike 3 · Windows Lockdown Enforcement** | Verify installed browsers/policy keys, WMI & IFEO privilege boundary, exact-path canary kill latency `≤ 250ms`, 0 orphans | Chrome & Edge installed (both have existing HKLM `Policies` keys → **merge-only + journal** confirmed mandatory). `Win32_ProcessStartTrace` & HKLM IFEO return `Access denied` for non-admin (confirming **`LocalSystem` service boundary**). Exact-path canary kill latency: **1.59–21.99ms** (`p50 = 2.0ms`), 0 Defender flags, 0 orphans. | **PASS (elevated IFEO live test deferred to `liberty-guard` service install)** |

---

## Spike 1 · `agy acp` Containment, Transport & Transcript Audit

**Installed binary:** `C:\Users\Radif\AppData\Local\agy\bin\agy.exe` (`Antigravity ACP Server 1.5.24`)

### 1.1 Measured `initialize` Capabilities
Running `agy acp --stdio --sandbox --disable-telemetry --include-default-customizations=false` with client `fs: { readTextFile: false, writeTextFile: false }` and `terminal: false` returned:
- `protocolVersion: 1`
- `agentCapabilities.mcpCapabilities`: **absent** (`http` is NOT supported)
- `promptCapabilities`: `{ image: true, audio: false, embeddedContext: true }`
- `sessionCapabilities`: `resume`, `close`, `load`, `list`, `additionalDirectories`, `fork`
- `_meta.antigravity`: `{ tier: true, systemPrompt: { append: true } }`

### 1.2 Architectural Decisions Locked by Spike 1
1. **Use `liberty-shell.exe mcp-relay` (stdio MCP):** Because `agy acp 1.5.24` does not advertise `mcpCapabilities.http`, Liberty passes `liberty-shell.exe mcp-relay` via `session/new -> mcpServers` (stdio transport) forwarding tool calls over HTTPS to the VPS MCP endpoint with the per-turn `ToolToken`.
2. **Relative `--gemini-dir` & `--app-data-dir` (CRITICAL):** Passing an absolute path fails with `must not be absolute`. `agy acp` resolves both flags relative to `%USERPROFILE%`, placing all state strictly inside `%USERPROFILE%\<gemini-dir>\<app-data-dir>\`:
   - Verified files written: `conversation_summaries.db` (`-wal`/`-shm`), `implicit/*.pb`, `jetski_state.pbtxt`, `crashes/*.log`, `config/config.json`, `config/mcp_config.json`.
   - Verified files written outside `<gemini-dir>`: **0** (`OUTSIDE_GEMINI_WRITTEN: []`, `OUTSIDE_APPDATA_WRITTEN: []`).
   - **Auth & `forget()` strategy:** Use a dedicated Liberty `--gemini-dir .liberty-acp` (authenticated once via `agy acp --login`), with per-session `--app-data-dir` or post-`forget()` wipe of `conversation_summaries.db*`, `implicit/`, `brain/`, and `crashes/` inside `.liberty-acp` (plus live-session `Destroy()`).
3. **Exact `.agents/hooks.json` Schema (verified against shipped `agy-customizations/docs/hooks.md`):**
   - Top-level JSON key is a **named hook object** (e.g. `"liberty-containment"`), not `"hooks"`:
     - `PreToolUse`: grouped array `[{ "matcher": "*", "hooks": [{ "type": "command", "command": "..." }] }]`. Stdin receives `{ toolCall: { id, name, args }, stepIdx }`; stdout returns `{ "decision": "deny", "reason": "..." }` for anything outside `spec.Tools`, or `{ "decision": "allow" }` for allowlisted Liberty MCP tools.
     - `PreInvocation` / `Stop` (for user coding-agent tracking): flat array of handler objects `[{ "type": "command", "command": "liberty-hook.exe antigravity PreInvocation", "timeout": 2 }]`.
4. **Live adversarial prompt-injection test note:** A fresh `--gemini-dir .liberty-acp` returned `code: -32000 "Authentication required"` until the user runs `agy acp --login` once. The 50-prompt adversarial containment preflight (`agentHost.Preflight`) will run automatically on first authenticated launch inside `liberty-shell` before exposing `pc_agy_acp` as available.

---

## Spike 2 · `desktop/cmd/liberty-hook` (Pure Go, `CGO_ENABLED=0`)

**Code created & verified:**
- [desktop/go.mod](../../desktop/go.mod) (`module liberty/desktop`, `go 1.24`)
- [desktop/agentevent/event.go](../../desktop/agentevent/event.go) (zero free-text fields; SHA-256 truncated `RunKey`)
- [desktop/cmd/liberty-hook/main.go](../../desktop/cmd/liberty-hook/main.go) + [main_test.go](../../desktop/cmd/liberty-hook/main_test.go)

**Measured benchmarks (`go1.27.4 windows/amd64`, `CGO_ENABLED=0`):**
- `go vet ./...`: **0 issues**
- `go test -v ./...`: **3/3 PASS** (`0.114s`, including 50ms stalled-stdin timeout test and panic fail-open test)
- Total Go toolchain + cache size (`%LOCALAPPDATA%\liberty-dev-tools`): **337.2 MB** (gate `≤ 500 MB`)
- Cold build: **8.63s** · Incremental build: **0.634s** (gate `≤ 2s`) · Binary: **2.89 MB**
- 100 real Windows invocations (Liberty closed / pipe absent, via PowerShell stdin pipe):
  - **100/100** printed `{}` and exited `0`
  - `p50 = 43.48ms`, **`p95 = 51.40ms`**, `max = 58.08ms` (gate `p95 ≤ 60ms` — even `max` passed, including PowerShell pipe overhead)

---

## Spike 3 · Windows Lockdown Enforcement Environment

- **Browsers installed on host:** `chrome.exe` and `msedge.exe` (`brave.exe` and `firefox.exe` not installed).
- **Existing HKLM policies:** Both `HKLM:\SOFTWARE\Policies\Google\Chrome` and `HKLM:\SOFTWARE\Policies\Microsoft\Edge` already exist → confirms `browserPolicy.converge` **must merge** with pre-existing entries and record prior values in `journal` before every write.
- **Privilege boundary verified:** Both `Win32_ProcessStartTrace` (WMI) and `HKLM\...\Image File Execution Options` returned `Access denied` from the standard user shell, confirming that running `liberty-guard.exe` as a `LocalSystem` Windows Service enforces a real OS-level tamper boundary against non-elevated apps/scripts.
- **Exact-path canary kill latency (5 cycles on temp `liberty-canary.exe`, matching full path so dev `javaw.exe` is never touched):** `21.99ms, 2.00ms, 1.83ms, 2.13ms, 1.59ms` (`p50 = 2.00ms`, gate `≤ 250ms`), 0 Windows Defender alerts, 0 leftover files.
- **Remaining elevated check:** Live HKLM IFEO + Defender real-time + `Win32_ProcessStartTrace` 50-cycle test runs when installing `liberty-guard.exe` with UAC elevation during the `desktop/` build stage.

---

## Toolchain Readiness for Next Stage (`packages/engine`)
- **PostgreSQL 18 (`psql.exe`):** Already installed at `C:\Program Files\PostgreSQL\18\bin\psql.exe`!
- **Docker:** Installed at `E:\Docker\resources\bin\docker.exe`.
- **Node 24 + pnpm 10.17 + Go 1.27.4 (`CGO_ENABLED=0`):** All verified and ready.
