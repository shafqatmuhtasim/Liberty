# Liberty Desktop Watcher, Proactivity & Lockdown Mode

> North-star intent: [personal-superspace.md](../intent/personal-superspace.md)
> Security invariants: [memory.md](./memory.md)

---

## 1. Local Windows Guard Service (`liberty-guard`)
- Runs as a pure-Go (`CGO_ENABLED=0`) `LocalSystem` Windows service independent of the Liberty UI window, network, VPS, and LLM, communicating with `liberty-shell.exe` over an authenticated named pipe (`\\.\pipe\liberty-guard`).
- Enforces Lockdown from a **DPAPI-sealed Ed25519 policy snapshot** + SYSTEM-only registry high-water sequence—so closing Liberty, rolling back files, disconnecting Wi-Fi, or an LLM outage never weakens Lockdown.
- **Website Blocking:** Chrome/Edge/Brave HKLM enterprise policies (`URLBlocklist`/`Allowlist`, `DnsOverHttpsMode=off`, `IncognitoModeAvailability=1`) + Firefox `policies.json` (10s Liber notice → graceful close & session-restore relaunch) + marked `hosts` region + `DnsFlushResolverCache`.
- **App & Game Blocking:** Lockdown-only **IFEO** (`UseFilter` + `FilterFullPath`, pointing to `liberty-shell.exe --denied` so games render 0 frames and dev `javaw.exe` for Minecraft plugin builds is never touched) + **`Win32_ProcessStartTrace`** (`go-ole`, no CGO, ≤ 250ms kill) fallback, reconciled every 60s with crash-safe pre-mutation journaling.
- **Hard Security Rule:** Chat prose, external emails/Discord cards, and background inferences can **never** weaken or disable Lockdown.
- **Remote Lock Cap (24h):** Phone/VPS-triggered `LockStart` and `LockExtend` commands are strictly **tightening-only** and capped at **24 hours** by `liberty-guard` (so a compromised VPS or typo can't lock the PC indefinitely). Longer locks can still be set locally at the PC keyboard.

## 2. Customizing Lockdown (The Ratchet Rule)
- **When Lockdown is OFF (full control via UI):**
  - Toggleable website packs (*Social / X*, *Adult / Porn*, *Gaming / Streams*, *News*) + custom domains & allowlist exceptions.
  - Installed app/game auto-scanner + custom `.exe` picker.
  - Reusable **Presets** (e.g., *Deep Code*, *Client Work*, *Nuclear Night* scheduled auto-lock).
  - Configurable gauntlet timers, confession prompts, and roast intensity.
- **When Lockdown is ON (one-way ratchet):**
  - *Stricter edits* (adding a newly discovered distraction or extending duration) apply immediately.
  - *Weaker edits* (removing a blocked site/app, shortening timer, disabling an active schedule) require surviving the **Unlock Gauntlet**.

## 3. The Humiliating Unlock Gauntlet (Early Quit)
Every stage includes a prominent, effortless **"Never mind, stay locked in"** exit button:
1. **Stage 1 — Forced Cooldown (45s):** Shows why you started the session and how few minutes you lasted.
2. **Stage 2 — No-Paste Confession:** Type a specific humiliating confession word-for-word (clipboard paste disabled).
3. **Stage 3 — Liber's Personal Roast (30s):** Tailored friend-level roast referencing your actual goals/businesses/streaks.
4. **Stage 4 — Shame Hold (10s):** Press-and-hold 10 seconds to unlock; logs a `"Folded early"` entry on your private weekly review.

## 4. Privacy-First Windows Watcher & Proactivity
- **Zero-Token Watchers:** Event-driven `SetWinEventHook` + `GetLastInputInfo` (zero polling) track active window/app and idle time; native `liberty-hook.exe` (fail-open, ≤ 60ms p95) tracks **Claude Code** (standalone + T3 Code), **Antigravity**, and **Codex**, with `ReadDirectoryChangesW` transcript-folder fallback.
- **Local Privacy Boundary:** Raw window titles and blocked-site hits stay **100% local** on Windows (auto-purged after 14 days). Only clean redacted daily aggregates (`coding: 3h 20m`, `distraction: 25m`) sync to the VPS Postgres database.
- **Anti-Annoyance Gate (Pure Rules):**
  - Never interrupts active deep typing/coding with non-urgent nudges.
  - Strict cooldowns, backoff when ignored, and `trigger_fire` deduplication across web + desktop.
  - Fires Liber (one lightweight call via `agy acp` on PC, or free Cerebras/Groq on VPS when PC is asleep) only on high-signal triggers: coding agent finished/started, drift >20m on X/games, first PC unlock of day, late-night danger zone, or urgent rule-scored Mirror Cards.
  - Delivered via subtle Liberty pill / Windows toast at PC, or Web Push to phone from the VPS.
