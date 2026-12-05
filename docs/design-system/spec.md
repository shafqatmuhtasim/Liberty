# Liberty Design System: Build Spec (steps 1–4)

The source of truth for anyone building `packages/ds` and `apps/playground`. The approved look is **Horizon** from the prototype in `prototypes/today/` (open `prototypes/today/index.html?v=1`; sources in `prototypes/today/src/`). When this spec and the prototype disagree, this spec wins. When this spec is silent, match the prototype exactly.

## 0. Non-negotiables

- **Off-white, light mode only.** No dark mode, no `dark:` classes, no cream or linen. Warmth and colour come from scenery.
- **No italics anywhere.** No italic font files, `font-synthesis: none`, `em`/`i` reset to normal.
- **Type:** **Geist** is the default everywhere. The owner's serif is used sparingly in the app only: the room greeting/title in the Horizon banner, the World-style focus title, and Liber's spoken lines (`Serif Text`). Never in buttons, labels, tables, section headings, or anywhere on the design-system docs site. **Geist Pixel Square** only for live counters (agent elapsed, focus timer, Lockdown clock).
- **No grain overlay.** There is no global noise layer. Texture comes only from the scenery images themselves.
- **Light mode chrome only.** Lockdown's dark takeover is a state, not a theme.
- **`packages/ds` imports nothing from Liberty app code.** It knows nothing about tasks, Spaces or Liber's data. Domain-shaped pieces (plan row, signal card) live in the playground, built only from ds primitives.
- **No hardcoded colours, lengths or timings outside token files.** Outtrue `all` (23 rules) on oxlint must pass with 0 violations and **0 disable comments**. Exceptions go in `.oxlintrc.json` as named, commented entries, at most 5 in total.
- **Motion:** `transform`/`opacity` only (plus `clip-path` and `filter` where stated). Never `transition: all`. Press shrink is `scale(0.96)`. Keyboard-opened surfaces (Ctrl K bar) appear instantly. Exits are shorter than entrances. Every motion has a `prefers-reduced-motion` fallback (opacity or nothing). Hover effects gated by `@media (hover: hover) and (pointer: fine)`.
- **Accessibility:** every control reachable and operable by keyboard, visible `:focus-visible` ring, icon-only buttons labelled, axe 0 violations.

## 1. Layout of the repo

```
packages/ds/
  src/
    assets/fonts/          woff2 files (already copied)
    styles/
      index.css            entry: @import tailwindcss, fonts, tokens, base, utilities
      fonts.css            @font-face (upright only, font-display: block)
      tokens.css           @theme: every colour, shadow, radius, ease, duration, font
      base.css             resets, grain overlay, reduced-motion
    lib/                   cn(), spring(), project(), rubberband(), useReducedMotion…
    components/            one file per primitive, kebab-case (button.tsx, segmented.tsx…)
    index.ts               re-exports every component
  INDEX.md                 one line per component (Outtrue index-in-sync)
  scripts/contrast.mjs     contrast table (see §6)
apps/playground/
  src/
    main.tsx, app.tsx      hash router: #/ (catalogue), #/component/<name>, #/today
    catalogue/             one page per ds component showing every state
    today/                 Horizon Today screen, built from ds primitives only
    scenery/               the 10 owner backgrounds (+ .blur.jpg) — licensed, never publish
  tests/                   Playwright: parity, states, axe, perf
```

Tooling: React 19.3 + React Compiler (`babel-plugin-react-compiler`), Vite 8, Tailwind v4 (`@tailwindcss/vite`), Radix (`radix-ui` package) for behaviour, Motion for springs only where CSS can't do it, Phosphor icons (`@phosphor-icons/react`, regular weight default, fill for active), cmdk for the command bar. TypeScript 7 strict. All versions are pinned in the package.json files; do not add dependencies without saying why in the report.

## 2. Tokens (from `prototypes/today/src/styles.css` `:root`)

Name them semantically in Tailwind `@theme` so classes read like `bg-surface text-ink-muted shadow-raised`:

| Token | Value | Role |
|---|---|---|
| ink | `#131315` | primary text, primary button |
| ink-2 | `#47484d` | secondary text |
| ink-3 | `#686a70` | muted text, icons (must pass 4.5:1 on every surface it sits on) |
| ink-4 | `#a7a8ad` | decorative strokes only, never text |
| canvas | `#ebebea` | app background behind the frame |
| surface | `#f8f8f7` | main page panel |
| raised | `#ffffff` | cards, popovers |
| sunken | `#efefed` | wells, segmented track, columns |
| line / line-2 | `rgb(0 0 0/.07)` / `rgb(0 0 0/.13)` | hairlines |
| accent / accent-soft | `#1767c2` / `#e5f0fb` | "now", focus, progress |
| positive | `#1d7c46` | receipts, done |
| attention | `#e08a00` dot only; text uses `#a45f00` | urgency |
| danger | `#b23250` | destructive, hold-to-unlock |
| shadow-raised / -lifted / -floating | the three `--shadow-1/2/3` stacks | elevation |
| radius | 8, 10, 12, 14, 16, 20, 28, full | concentric: outer = inner + padding |
| ease-out / ease-in-out / ease-drawer | `cubic-bezier(.23,1,.32,1)` / `(.77,0,.175,1)` / `(.32,.72,0,1)` | |
| durations | press 150ms, hover 130ms, popover 190ms in / 130ms out, toast 260/180, drawer 240ms | all < 300ms except the staged page entrance |

Lockdown uses its own small token set (`lock-ink #f3f4f7`, `lock-ink-2 #c3c9da`, `lock-ink-3 #aab2c8`) scoped under `[data-mode="lockdown"]`.

Spacing is Tailwind's 4px scale. Type scale (Geist unless noted): 11, 12, 12.5, 13, 13.5, 14, 15, 16.5; serif display 23, 26, 34, 46, 56 (tracking −0.01 to −0.022em, line-height 1–1.15); serif text 15.5–19 at 1.45–1.52. Define these as tokens, not arbitrary values.

## 3. Scenery model

Scenery is a design-system feature. `ds` exports a `Scenery` banner component that takes an image URL, a pre-blurred URL, a vertical position and an **ink** (`"dark"` = the image melts into the surface with dark text over it; `"light"` = a crisp rounded window with a soft dark floor and white text). It also exports `Orb` (a circular crop of an image at a focus point and zoom, with inset light/shadow) and `Presence` (an Orb that shows Liber thinking: slight scale-up plus 8 orbiting dots, never a spinner). The playground owns the catalogue of the 10 images and their metadata — copy it from `IMAGES` in `prototypes/today/src/data.js` (focus, zoom, banner position, ink). Each room has a current image; a Scenery popover (thumbnails grouped Natural / Halftone / Gradient, plus "Use on every room") changes it.


## 3b. Design-system docs site (the playground)

The playground is the design-system documentation and must look like Vercel's Geist design system docs (vercel.com/geist), in **light mode only**, **Geist only** (no serif, no grain):

- Fixed left sidebar (~240px) with grouped nav: *Foundations* (Introduction, Colors, Typography, Font, Materials, Motion, Scenery) and *Components* (one entry per primitive, alphabetical), plus *Screens* (Today). Active item is a soft filled row. Sidebar scrolls independently.
- Top bar with the product mark + "Liberty Design System", a "Search" field with a `Ctrl K` hint that opens the CommandBar to jump to any page.
- Content column (max ~960px) inside a bordered frame: page title ~48px Geist semibold, tight tracking, a one-line muted subtitle, then sections separated by full-width hairlines, each with an h2 (~24px semibold) and a short description.
- Introduction: a 2×2 grid of hairline-divided cards (Scenery, Components, Colors, Typeface) each with a live visual and a title + one line.
- Colors: one row per scale or token group with swatches; right-click/click copies the value; a toast confirms.
- Typography: a table with columns *Example*, *Class name* (mono-like small Geist), *Usage*.
- Component pages: title, description, then examples each in a bordered preview box with a code block beneath (copy button), then a props table.
- Footer: "Next ›" link to the next page.

## 4. Primitives to build (step 3)

Each one: typed props with closed `variant`/`size` unions, forwards `className` for layout only, every state below demonstrated on its catalogue page.

| Primitive | Notes | States |
|---|---|---|
| `Button` | variants primary / secondary / ghost / danger / light / quiet; sizes xs 28, sm 32, md 36, lg 44, xl 56; optional leading icon | rest, hover, pressed, focus, disabled, loading |
| `IconButton` | required `label`; 34px; `pressed` via aria-pressed | + pressed |
| `Segmented` | Radix ToggleGroup single; one thumb that slides (240ms ease-in-out) | each option, focus, reduced motion |
| `Check` | round tactile check; tick scales from 0.25 with blur 4px → 0, no bounce | off, on, hover, pressed, focus, disabled |
| `Popover` | Radix; scales from its trigger (`transform-origin` from Radix var), 0.96 → 1 | closed, open, Escape, focus return |
| `Tooltip` | Radix; 260ms delay first time, instant for neighbours, appears beside the trigger | |
| `Toast` | top-centre, optional Undo action, auto-dismiss 4.2s, paused while hovered or tab hidden | single, with action, replaced |
| `CommandBar` | cmdk in a Radix Dialog; Ctrl K and Alt+Space; instant when opened by keyboard, 180ms lift when clicked; arrow keys, Enter, Escape | empty query, filtered, no results |
| `Composer` | text input + voice toggle + send; voice state shows a live waveform; Enter sends | empty, typing, listening, disabled |
| `Orb`, `Presence`, `Scenery` | see §3 | idle, thinking |
| `Pill` | the glass/solid pills in the banner top bar (date, Scenery, agents) | |
| `Ring` | small conic progress ring | 0, 62, 100 |
| `Counter` | Geist Pixel live number, `tabular-nums` | |
| `Card` | raised surface with `shadow-raised`, radius 16; `inset` variant for wells | |
| `Timeline` | vertical day list with a "now" row | past, now, future |
| `Kbd`, `Badge`, `Dot` | small text helpers | |
| `RailItem` | 44px rail button with tooltip label and active state; badge slot | rest, hover, active, focus |
| `Drawer` | right-side Liber panel that slides 24px + fades (240ms ease-drawer), `inert` when closed | open, closed |
| `Message`, `Receipt`, `ProposalCard`, `ChipButton` | chat pieces (Liber serif voice, user bubble, undo receipt, accept/dismiss card, reply chips) | receipt done/undone, proposal open/added/dismissed |

## 5. Horizon Today (step 4)

Rebuild `vHorizon()` + `horizonToday()` from the prototype as React in `apps/playground/src/today/`, using only ds primitives. Everything the prototype does on Horizon must work: energy switch reshapes the plan, check/shrink/start, focus timer with stop, agents popover, scenery popover (per room and set-wide), rail navigation to the other rooms (they can be honest placeholders with the scenery banner and a one-line "Built in step 6" note — **except** the parts the parity tests touch, see §7), Liber drawer (open/close, send → thinking → reply, voice → "Cut today to two small things" receipt with Undo, proposal accept/undo, chips, pull-into-chat from a signal), signals with Done + toast Undo, Ctrl K bar that can jump rooms, and the Lockdown room + takeover + quit-early gauntlet (cooldown, typed sentence with no paste, roast, 5-second hold).

Responsive: desktop as in the prototype (rail 68px, page, drawer 360px). Phone (≤ 640px): rail becomes a bottom bar, drawer becomes a bottom sheet with a grab handle (drag to dismiss using velocity projection and a spring), the plan stacks to one column, no sideways scroll at 360px.

## 6. Proof the build must produce

- `pnpm lint`: oxlint with `outtrue/configs/all.json`, 0 errors, 0 warnings, `grep -r "oxlint-disable\|eslint-disable"` empty.
- `pnpm typecheck`: 0 errors.
- `pnpm contrast`: prints every text-token × surface-token pair with its WCAG ratio, plus white and ink text over each scenery image's banner text zone (sample the actual pixels of the region behind the title after the banner's overlay). Fails below 4.5:1 for body text, 3:1 for ≥ 24px text.
- Playwright (`pnpm test`): parity suite (§7), a state-screenshot test per catalogue page (`toHaveScreenshot`), axe on `#/` and `#/today` with 0 violations, and a frame-timing test (§8).

## 7. Parity suite

Port `C:\Users\Radif\AppData\Local\Temp\claude\7d3ef2eff962f1aa\4563e37d-e84f-4758-ae55-0fd738670b6a\scratchpad\scripts\interact.mjs` (Horizon parts, variant 1) to `apps/playground/tests/parity.spec.ts` against `#/today`. It checks: energy, shrink, check, timer, agents popover + Escape, proposal add, send + thinking + reply + composer clears, voice ramble + receipt + undo, Space boards (drag a card to Done, press to advance), Life "Forget this", Learn (pick a node, two tries unlock Reveal, park an idea), Inbox (Done + Undo, filter, pull into chat), Ctrl K jump to Lockdown, breaker drag engages, the full gauntlet, picker-free. Count assertions; the target is every one the prototype passes for Horizon. Rooms the suite touches (Spaces boards, Life journal, Learn drill, Inbox, Lockdown) must therefore work, in simple form, in step 4.

## 8. Frame budget

Measure with Chrome DevTools Protocol at 4× CPU throttle on a production build (`vite build && vite preview`): scroll the page, open/close the drawer, open the command bar, switch energy, switch scenery, open a popover. Record frame intervals with `requestAnimationFrame` during each; report % of frames ≤ 16.7ms × 1.5. Target ≥ 99%.
