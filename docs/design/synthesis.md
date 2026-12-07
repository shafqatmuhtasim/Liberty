# Liberty — Brand & Design System Synthesis Sheet

> Grounded in:
> - [personal-superspace.md](../intent/personal-superspace.md)
> - [ui.md](../architecture/ui.md)
> - Structural discipline reference: `E:\Development\Zitemaker\Design System` (concentric radii, spacing rhythm, contrast floors — breaking away from its cool navy-grey B2B agency sterility)
> - Measured reference canvases: `taste/zinc-minimal/`, `taste/tactile-craft/`, `taste/arden-obsidian/`

---

## 1. The One-Line Aesthetic Thesis

**Apple + OpenAI + Neo-SF soft, clean minimalism paired with expressive, textury, atmospheric craft — keeping the interface calm and uncluttered while letting surface feel, light, grain, and tactile softness give it real soul.**

Liberty should feel like a quiet, sun-lit studio instrument you genuinely enjoy living inside for 10 hours a day — never a blue banking app, never a generic white-cards-on-grey Tailwind dashboard, and never loud AI slop.

---

## 2. Reference Triage (Every Inspiration Has ONE Job)

| Inspiration | Role (What We Borrow) | What We Explicitly Leave Behind |
|---|---|---|
| **Ref A — Zinc-25 Ladder & Alpaca Blueprint** (`taste/zinc-minimal/`) | 3-step airy neutral surface ladder (`#FAFAFA` rail → `#FCFCFC` canvas → `#FFFFFF` active card/composer), 3-tier neutral charcoal ink, tight `12 / 13 / 14 / 24px` sans scale, 2 weights (`400` + `500`), crisp `1px` hairlines (`rgba(0,0,0,0.07)`), `8px` nav / `12–16px` cards. | Pure flat sterility with zero warmth or emotional anchor; low-contrast `#9E9E9E` tertiary text (darkened to pass WCAG AA + APCA). |
| **Ref B — Tactile Expressive Minimal** (`taste/tactile-craft/`) | Subtly beveled dark charcoal primary pills (`#1B1B1B` with crisp top inner highlight), tactile segmented hardware meters (warm terracotta `#D9795A`), softly feathered illustrated/atmospheric banner art that dissolves cleanly into the surface instead of hard dark-framed boxes, crisp dual-rail / hairline KPI strip density. | Marketing promo cards inside inbox rows; bright SaaS blue verified badges scattered across prose. |
| **Ref C — Arden & Obsidian Dither** (`taste/arden-obsidian/`) | **Lockdown Mode** obsidian surface ladder (`#0F0F11` shell → `#161618` canvas → `#20272F` atmospheric mist + `#28292D` frosted panels), fine film grain + 1-bit dither texture, floating pill composer, hover timestamp/action pill on chat bubbles, and organic atmospheric **Space orbs** instead of flat letter boxes. | Dark mode as the default daylight app theme (Liberty stays airy light mode by default; obsidian is strictly Lockdown Mode). |
| **Apple & OpenAI Design DNA** | Concentric nested radii, whisper-quiet hierarchy, translucent floating pills with specular top edges, critically damped tactile spring physics, zero unnecessary chrome. | Heavy frosted glass everywhere (strict GPU budget: max 2 small real `backdrop-filter` overlays ≤8% viewport). |
| **Neo-SF Logo Refs** (`ea` mind-carve, `hi` modular monogram, `Perch` open bloom) | Geometric purity in 1-bit monochrome first; effortless 16px legibility; luminous iridescent/sky-grain aura reserved strictly for app icon tiles, Space orbs, and Liber presence. | Multi-color rainbow gradients bleeding into UI buttons, chat bubbles, or text. |

---

## 3. Explicit Anti-References (Hard Rejection Filter)

Liberty must **never** look like:
1. **The old Cobalt Riso screen (`board-today.png`)** — electric cobalt `#0d47ff` text, cobalt rings, cobalt shadows, and bright blue iMessage chat bubbles fighting a dark-boxed stock waterfall photo.
2. **Dingy beige / sepia "paper" apps** — `#F4F0E7` yellow-grey surfaces that feel heavy and dusty instead of airy `zinc-25` (`#FCFCFC`).
3. **Generic AI slop / SaaS dashboards** — neon purple glows, screaming red "OVERDUE" pills, giant floating shadows around every row, or 14-widget clutter.
4. **Frankenstein references** — mixing 3 different border-radius systems or 2 competing neutral temperatures on the same screen.

---

## 4. Conflict-Resolution Synthesis Matrix (One House Rule per Dimension)

| Dimension | Conflict Across Refs | Winning Liberty House Rule |
|---|---|---|
| **Daylight Surfaces** | Pure `#FFFFFF` (Alpaca) vs. `zinc-25` (`#FCFCFC`) vs. warm cream (`ui.md` old draft) | **3-step whisper-clean neutral ladder** (barely-perceptible neutral-warm poise, never yellow/dingy): Rail `#FAFAFA` (`zinc-50`), Canvas `#FCFCFC` (`zinc-25`), Focused Card/Composer `#FFFFFF`. |
| **Primary CTA & Chat Bubble** | Cobalt `#0d47ff` (old Liberty) vs. near-black charcoal `#1B1B1B` (all 5 light refs) | **Tactile near-black charcoal (`#1B1B1B`)** with a subtle `1px` specular top highlight (`inset 0 1px 0 rgb(255 255 255 / 0.18)`) for primary actions. User chat bubbles use calm soft tinted-neutral charcoal or soft stone — **never** screaming electric blue. |
| **Elevation vs. Hairlines** | Shadow-only floating cards (old Riso) vs. `1px` crisp hairlines (Alpaca / Ref B / Image 5) | **Hairline-first architecture** (`1px solid rgb(0 0 0 / 0.065)` resting, `0.12` hover) with ultra-light ambient lift (`0 1px 2px rgb(0 0 0 / 0.03)`) reserved only for active/floating surfaces (Composer, Popover, CommandBar). |
| **Radii** | `20px–26px` chunky pills (old Riso) vs. `8–12px` tight corners (Rico) vs. `16px` cards + pill CTAs (Alpaca/Ref B) | **Concentric Neo-SF scale:** `8px` nav items & compact chips · `12px` inner rows & inputs · `16px` cards & panels · `22px` outer inset frame & drawer · `9999px` primary CTAs, floating composer & status pills. |
| **Typography** | Pure clean sans (SF Pro / Inter) across every inspiration vs. older serif/mono drafts | **Strictly pure humanist sans ONLY (`Inter` / SF-Pro discipline, `400` + `500`, tight tracking, `font-variant-numeric: tabular-nums` for times/counts).** **STRICTLY PROHIBITED:** serif text anywhere, and monospace (`mono`) text anywhere (no tech-bro vibe). |
| **Chroma Budget (Expressiveness)** | Pure monochrome minimalism vs. warm expressiveness (`ui.md`) | **≥82% quiet neutral canvas/cards, ≤13% charcoal ink & subtle tints, ≤5% earned color.** Expressive color appears *only* in: (1) tactile hardware instruments (terracotta `#D9795A` / `#C25638` meters, calm emerald live/done sparks), (2) Space orbs & brand icon tiles (luminous iridescent/grainy aura), (3) softly feathered atmospheric header art (zero hard dark frames), and (4) urgent attention dots. |
| **Lockdown Mode** | Deep cobalt + fluoro pink (old Riso) vs. Obsidian + dither (Ref C) | **Obsidian & 1-bit dither takeover (`[data-mode="lockdown"]`):** `#0F0F11` shell → `#161618` canvas → `#20272F` subtle atmospheric mist + fine grain/dither, `#28292D` frosted cards with `1px rgb(255 255 255 / 0.08)` hairlines, `#F4F4F4` primary ink, warm ember/terracotta `#E06D4A` surgical alert accent. |

---

## 5. Brand & Logo Brief (`Liberty` OS + `Liber` Companion)

Both marks must be designed **as one sibling geometric pair in 1-bit black & white SVG first** before any color, gradient, or app-icon tile is added:

- **Real slots every mark must survive (from `assets/brand/README.md`):**
  - `16px` Windows system tray & `.ico`
  - `24px` circular Liber chat avatar & presence pill
  - `32px` browser favicon
  - `38px` left-rail app mark
  - `128px` / `512px` macOS/Windows squircle app icon (where the crisp monochrome glyph can float over a signature Neo-SF luminous grainy aura)
  - Light (`#FFFFFF`, `#FCFCFC`), Dark Lockdown (`#0F0F11`), and Windows Light/Dark taskbars.
- **Pass criteria:**
  1. Razor-sharp silhouette at `16px` with zero collapsing hairlines or muddy polygons.
  2. `Liberty` and `Liber` unmistakably share the exact same geometric DNA, yet can never be confused at `24px`.
  3. Zero generic 4-point AI sparkles or faceted polygons.
