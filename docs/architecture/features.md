# Liberty Feature Map

> North-star intent: [personal-superspace.md](../intent/personal-superspace.md)
> Memory architecture: [memory.md](./memory.md)
> UI & aesthetic intent: [ui.md](./ui.md)

Liberty is organized into **8 practical pillars**—each solving a real daily failure mode rather than performative productivity busywork.

---

## 1. Today (Daily Command Center)
- **Energy-Aware Check-In:** Quick state input (*Full Send* / *Normal* / *Low Battery*) so Liber builds a realistic **1–3 priority plan** with zero guilt-inducing overdue walls.
- **Live Day Timeline:** Real schedule that Liber can smoothly reshuffle when you wake up late or lose part of the day.
- **"While You Wait" Micro-Queue:** Built for the 2–5 minute gap while coding agents run—hit `Alt+Space` for a quick 2-minute win (client reply, bug check, stretch/water, or a Mastery drill) instead of drifting onto X.

## 2. Spaces (Zitemaker, Minecraft Plugins, Startup, Life + Custom)
- **Isolated Business & Life Rooms:** Hard mental boundaries between ventures so mixing 3 businesses never causes overwhelm.
- **Tasks, Projects & Roadmaps:** Real boards/lists and multi-step plans built directly through strategy talks with Liber.
- **Living Notes, Decisions & People:** Editable, visible records for clients, collaborators, projects, and key decisions—never buried in chat history.
- **Customizable Atmosphere & Widgets:** Each Space lets you customize its visual mood and snap in business-specific widgets (GitHub PRs/issues, Zitemaker dashboard status, plugin release checklists, etc.).

## 3. Life, Habits & Self-Improvement
- **Good Habits & Breaking Bad Loops:** Calm rhythm tracking for positive habits (sleep, gym, deep work) and breaking bad loops (late-night gaming, X scrolling, porn)—no childish RPG XP.
- **Mood, Energy & Private Journal:** 1-click check-ins + voice/text rambling with instant atomic **"Forget this"** erasure.
- **Honest Weekly Reviews:** SQL-backed numbers connecting sleep, PC activity, mood, and real output so you see what actually helps vs. what derails you.

## 4. Learn (Real Mastery Engine — Math Academy Way × Socratic Tutor)
Built for genuine mastery rather than passive "feeling like you're learning," combining *The Math Academy Way* (engine & scheduling) with Jane Street's `socratic-tutor` protocol (teaching loop):
- **Hard Cap (1–2 Active Skill Tracks):** Prevents scattered dabbling; everything else goes to a Curiosity Parking Lot.
- **Prerequisite Knowledge Graph & Fast Diagnostic:** Each Skill Track is stored as a directed prerequisite graph of 4–10+ concrete subskills. Before teaching anything, Liber runs a 3–5 question diagnostic to map your baseline so you skip what you already know and start at your exact knowledge frontier.
- **Strict Socratic Teaching Loop (Zero Lectures):**
  - Asks **one sharp question per turn**—no textbook walls of text.
  - Refuses to spoil answers: on a wrong answer, Liber asks a narrower follow-up question to expose the flaw in your reasoning, withholding direct explanations until 2–3 genuine attempts.
  - Reading counts for zero; subskills advance only through teach-back (text or 20s voice note) or solving real applied scenarios.
- **0–5 Visual Skill Map + FIRe (Fractional Implicit Repetition):**
  - Tracks every subskill on a **0–5 mastery scale** (unaware → handles edge cases cold), rendered as an interactive visual skill graph in Liberty's UI.
  - Uses **FSRS + FIRe (Fractional Implicit Repetition)**: solving an advanced problem automatically propagates fractional review credit down to its prerequisite subskills ("knocking down dominoes") so you never drown in Anki-style flashcard chores.
- **Integrative Final Assessment & Real-World Proof:** Completing a Skill Track requires passing an integrative final check plus small real-world reps applied to Zitemaker, Minecraft, or your Startup.
- **Waiting-Gap Socratic Drills & No-Graveyard Capture:** During coding-agent wait times (`Alt+Space`), Liber serves one high-leverage frontier question that simultaneously refreshes older prerequisites via FIRe. Dropping articles/videos/papers extracts core concepts directly into your graph instead of a dead bookmarks folder.

## 5. Liber (Proactive Friend + `Alt+Space` Global Bar)
- **Continuous Per-Space & Daily Chats:** Text + push-to-talk voice rambling with inline 1-click Undo receipts, Accept/Dismiss proposals, and max 1 `"Remember this?"` chip per turn.
- **Proactive Windows Watcher:** Local redacted activity + coding-agent awareness—taps you like a real friend when a coding agent finishes or when you've drifted onto X/games for 20+ minutes.
- **Anti-Paralysis Breakdown:** Turns scary vague goals into one stupid-small 5-minute starting step.

## 6. Lockdown Mode (Nuclear Focus Shield)
- **Local OS-Level Blocking:** Hard-blocks blacklisted websites (X, porn, etc.) and apps/games on Windows using a **local signed policy snapshot**—enforced even offline or if the LLM is down.
- **Humiliating Unlock Gauntlet:** Trying to quit early triggers escalating friction + Liber personally roasting you all the way through until you close the screen and return to work.
- **Timed & Scheduled Locks:** Quick 45m / 2h / bedtime locks triggered from `Alt+Space` or the Lockdown room.

## 7. Unified Signal Inbox (Safe Mirror Cards)
- Aggregates high-signal updates from **Gmail, Discord, GitHub, Zitemaker's internal dashboard, and coding agents** into one calm feed of inert **Display Cards** with rule-based urgency—eliminating 6-tab checking while enforcing strict prompt-injection isolation.

## 8. Hackable Superspace Core (`modules/`)
- **Live Config Customization:** Layouts, widgets, filters, trackers, and Space atmospheres editable by you or by Liber (with 1-click Undo).
- **Developer Plugin System (`modules/`):** Drop in new pages, custom widgets, visual effects/shaders, slash commands, triggers, and connectors without modifying Liberty's core engine.
