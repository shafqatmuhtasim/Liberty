# Liberty UI & Aesthetic Intent

> North-star intent: [personal-superspace.md](../intent/personal-superspace.md)
> Structural reference: `E:/Development/Zitemaker/Design System` (keep the structural discipline; break the sterile B2B agency restraint)

## 1. Visual Direction
- **Off-White Light Mode Only:** Calm, near-neutral off-white surfaces (not cream or linen, and not Zitemaker's cool `hue 260` navy-grey). Colour and warmth come from grainy scenery and each Space's atmosphere. No dark mode. **Lockdown Mode** is the one intentional dramatic contrast shift when engaged.
- **Refined, Non-Slop Expressiveness:** Expressive and alive up close, calm and non-distracting while working. Zero generic AI slop (no neon purple gradients, glowing orbs, or cluttered 14-widget dashboards).
- **Open Material & Visual Experimentation:** Effects like **layered frosted glass/blurs and the scenery images** are *starting examples* (no global grain overlay; texture lives in the images), not a closed list—Liberty should have room to experiment with tactile surfaces, subtle shaders, light/shadow depth, and expressive component craft wherever it genuinely elevates the feel.
- **Structural Discipline Kept from Zitemaker:** Inset raised main frame, nested radii, measured OKLCH contrast floors, crisp spacing, and responsive press/spring physics.

## 2. Typography & Expressive Components
- **Pure Sans Typography (Strictly No Serif, No Monospace):**
  - **Sans only:** Clean humanist sans (`Inter` / SF-Pro discipline, `400` and `500` weights, tight optical tracking, `font-variant-numeric: tabular-nums` for times, durations, and counters).
  - **Strictly prohibited:** No serif text anywhere, and no monospace (`mono` / pixel-mono) text anywhere (avoids the tech-bro vibe).
  - **No italics** anywhere.
- **Components with Personality & Weight:**
  - Tactile micro-interactions (habit checks that feel satisfying without childish gamification, crisp inline diff / 1-click Undo chips, a physical breaker-switch feel for Lockdown).
  - Living ambient presence for **Liber** (quiet visual state when thinking or watching a coding agent—never a generic spinner).
  - **Zero-guilt mental-health framing:** No walls of screaming red overdue badges.

## 3. OS Shell & Tailored Pages
Liberty uses one consistent outer frame around purpose-built interfaces for each room:
- **Slim Left Rail:** Switch between **Today**, customizable **Spaces** (*Zitemaker*, *Minecraft*, *Startup*, *Life*, plus any new Spaces), **Learn** (Mastery tracks & Skill Graphs), **Inbox** (safe inert Mirror Cards), and **Lockdown**.
- **Center Canvas (Tailored Per Page):**
  - *Today:* Morning check-in, energy state, 1–3 real priorities, schedule, and high-signal Mirror Cards.
  - *Business Spaces:* Tailored to each venture (projects, tasks/boards, decisions, people/notes, live Mirror Cards).
  - *Life & Habits:* Calm habit rhythm, sleep/energy, and bad-habit tracking.
  - *Lockdown:* High-contrast focused control room + Liber's escalating roast unlock gauntlet.
- **Right Panel (Collapsible Liber Drawer):** Follows you across every page, sees what you're looking at, and surfaces inline diff proposals / Undo receipts directly on the active view.
- **Global Desktop Hotkey Bar (Raycast-style):** Triggered from anywhere on Windows (VS Code, browser, etc.) to quick-ramble to Liber, flip Lockdown, or grab a 2-minute micro-task while a coding agent runs.

## 4. Per-Space Customization
- Every Space lets you customize its own subtle visual atmosphere (accent hue, gradient/texture/surface treatment) and page layout/modules, while keeping Liberty's core shell cohesive and calm.

- **Scenery sources:** the owner's picks from [backgrounds.supply](https://backgrounds.supply/freebies), as real places, not gradients: the **natural** photographs (Cabin, Falls, Oasis). The painted **atmosphere** ridgeline (Dawn, Golden hour and Night, which is Lockdown's ground) lives with the Study 1 v2 art in `docs/design/studies/study-1-v2/art/`, and **Paper** is the clean sheet with no picture. Originals live in [`backgrounds/`](../../backgrounds/). The licence allows use inside apps but not redistributing the files on their own, so keep them out of public repositories.

## 5. Hackability, Modules & Liber-Driven Customization
- **Data-Driven Live Customization (Liber-accessible with Undo):** Space layouts, widgets, custom filtered views, visual atmospheres/themes, custom trackers, and shortcuts live as structured config in Postgres (`items` / workspace config)—never hardcoded. In an untainted session, Liber can adjust layouts, add/remove widgets, or simplify views live with a 1-click Undo receipt (in a tainted session, downgraded to a 1-click inline proposal).
- **Code-Level Module / Plugin System (Developer-hackable):** A clean `modules/` plugin boundary lets you (or Liber drafting code for your explicit review) add new pages, widgets, visual effects/shaders, slash commands, triggers, and Mirror connectors without modifying Liberty's core engine.
- **Hard Safety Boundary ("To an Extent"):** Liber can never auto-execute unreviewed code, alter Lockdown enforcement or security/taint rules, or make live UI mutations from untrusted external content (consistent with [memory.md](./memory.md)).

## 6. Chat Experience
- **Continuous Friend Streams (No "+ New Chat" Graveyard):** One ongoing **Daily Companion** stream on *Today* plus one continuous chat per **Space**, with optional named side threads when you want to isolate a deep brainstorm. All chats share the same underlying Diary and Whiteboard across devices.
- **Seamless Scrolling Over Clean Epochs:** Chats scroll continuously like iMessage/Discord; Liberty handles Epoch Cuts invisibly under the hood with zero "context limit reached" walls.
- **Low-Friction Input:** Supports typing, push-to-talk **voice rambling**, and quick capture from the **`Alt+Space` global hotkey bar** without leaving your editor.
- **Interactive Action Bubbles:** Inline **1-click Undo receipts** for committed changes, **1-click Accept / Dismiss** proposal cards for hedged or tainted edits, max **1 `"Remember this?"` chip** per turn, and right-click **"Forget this"** for atomic erasure.

## 7. Visual-First / Anti-Wall-of-Text (Generative UI)
- **Short Friend Text by Default:** Liber's Constitution enforces short, human-length replies (1–3 sentences) instead of Markdown essays—long prose appears only when explicitly requested.
- **Typed Visual Component Registry:** Plans, schedules, roadmaps, comparisons, habit trends, weekly reviews, and Learn/Mastery concepts render as **native, interactive Liberty UI components** (e.g., `DayTimelineCard`, `RoadmapCard`, `ComparisonCard`, `HabitRhythmCard`, `MetricChartCard`, `ConceptDiagramCard`, `DrillCard`) rather than raw Markdown walls or ugly unstyled HTML.
- **Extensible Visual Blocks:** New custom visual block types can be registered via `modules/`, keeping every generated visual cohesive with Liberty's warm, expressive design system and directly editable/clickable.
