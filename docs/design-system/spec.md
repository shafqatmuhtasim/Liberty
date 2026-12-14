# Liberty Design System: Spec

For whoever builds next in `packages/ds` and `apps/playground`. `packages/ds/src/styles/tokens.css` is the source of truth for every colour, shadow, radius, size, easing and duration. This spec says what the system is for and the rules around it. When the two disagree, fix the one that is wrong in the same change.

The look is **Study 1 v2, the Instrument**: a calm zinc ladder (rail, canvas, card), crisp 1px hairlines, near-black bevelled charcoal pills, one terracotta accent, and real materials (a recessed well, a dot-screen meter, a knurled knob). The type is **Suisse Int'l**, for every word and figure. The mark is **Logo B1**, the tight woven bloom. Lockdown is the same room after dark. The canonical implementation of the look is `docs/design/studies/study-1-v2/index.html`; the playground reproduces it in live React from the primitives.

## 0. Non-negotiables

- **Suisse Int'l for everything.** No serif, no monospace, no pixel face. Times, counters, durations, shortcuts and code are Suisse Int'l with tabular figures (`tabular-nums`). Do not add a family, and do not reach for `font-serif`, `font-mono` or `font-pixel`: none of them exists. `pre`, `code`, `kbd`, `samp` and form controls take the page's face in `base.css`. Tests read the fonts Chrome actually rendered and fail on any other.
- **No italics.** No italic font files, `font-synthesis: none`, `em`, `i`, `cite` and the rest reset to normal.
- **No gradient backgrounds in scenery.** Colour and warmth come from real places: the painted ridgeline at dawn, golden hour and night, three photographs, and a clean sheet of paper. The `mesh-*` gradients and the blue `halftone-*` pictures are gone.
- **Light first, dark on purpose.** Daylight is the default. Lockdown is a state under `[data-mode="lockdown"]`, not a theme: put it on a room and every semantic token re-binds (an obsidian ladder, with ember as its one warm light). No `dark:` classes.
- **Colour is earned.** Ink is charcoal, never black. Terracotta (`accent`) is a live fill, a meter, a mirror dot; `accent-text` and `attention-text`, a darker terracotta, carry words. Emerald means live or done. The deep red is for the last confirm of something that cannot be undone. A count, a nav row, a card carries no colour.
- **Texture only inside a material.** Film grain, the dot screen and the knurl live inside a pill, a well or a knob. Never a page overlay. (The Paper scene is the one banner-sized grain, feathered out before the cards.)
- **`packages/ds` imports nothing from app code.** It knows nothing about tasks, spaces or Liber's data. Pieces shaped by the domain (plan row, Mirror Card, gauntlet) live in `apps/playground/src/today`, built from ds primitives only.
- **No raw colours, lengths or timings outside `tokens.css`.** `pnpm lint` (oxlint with `outtrue/configs/all.json`) reports 0 problems and the repo holds no lint-disable comments of any kind. A needed exception is a named, commented entry in `.oxlintrc.json`.
- **Motion has four materials** (section 6). Animate `transform` and `opacity` (plus `clip-path` and `filter` where a component says so). Never `transition: all`. Press squeezes to `scale(0.97)`. A surface opened from the keyboard appears at once. Exits are shorter than entrances. Every motion has a `prefers-reduced-motion` fallback. Hover effects sit behind `hover-fine`.
- **Mirror Cards are pure.** A card that copies something from outside (GitHub, Discord, mail) holds only what the outside said, with its own actions (Pull into chat, Done). Liber's commentary never goes inside it: it stays in Liber's chat, with a chip that links back to the card.
- **Accessibility.** Every control is reachable and operable by keyboard, has a visible `:focus-visible` ring and, if it is an icon alone, a label. axe reports 0 violations on Today, Lockdown and every catalogue page. `contrast.mjs` holds WCAG 2.1 AA and APCA Lc for every text token.

## 1. Repo

```
packages/ds/
  src/
    assets/fonts/        Suisse Int'l (static WOFF2 weights 200, 300, 400, 500, 600)
    assets/brand/        the Logo B1 marks as files, for the app icon and favicon
    styles/
      index.css          entry: tailwindcss, fonts, tokens, base, utilities
      fonts.css          @font-face, upright only, font-display: block
      tokens.css         @theme static: every token, and the Lockdown re-binding
      base.css           resets, reduced-motion, increased contrast, body pins for modal dialogs
      utilities.css      materials, the four motion groups, the scenery feather
    lib/                 cn, spring, project, rubberband, trackPointer, useReducedMotion, useSheet
    components/          one file per primitive, kebab-case (36)
    index.ts             re-exports every component and hook
  INDEX.md               one line per component, kept in sync by oxlint
  scripts/contrast.mjs   WCAG 2.1 AA and APCA Lc table over the tokens
apps/playground/
  src/
    main.tsx, app.tsx    hash router: #/ (docs), #/component/<name>, #/today
    shell/, foundations/ the docs site
    catalogue/           one page per ds component, every state shown
    today/               the Today app: sidebar, rooms, Liber drawer, Lockdown
    scenery/             Dawn, Golden hour, Night, three photographs, Paper: pictures, blurred copies, metadata
  tests/                 Playwright: today, catalogue, docs, parity, type and a11y, scenery contrast, frames
docs/design-system/      this spec
docs/design/             the studies the look came from, and the final screenshots of the live app
```

Stack: React 19.3 with the React Compiler, Vite 8, Tailwind v4, Radix (`radix-ui`) for behaviour, Motion for springs where CSS cannot, custom drawn Liberty icons (`ICONS.md`, 55 icons + 16 solid twins exported from `@liberty/ds`), cmdk for the command bar, TypeScript 7 strict. Versions are pinned. Say why when you add a dependency.

## 2. Tokens

Read `tokens.css`. Rules that hold across it:

- `@theme static`, with every stock palette, size, radius, easing and weight reset first, so nothing leaks in. Every `--color-*` stays on one line because `contrast.mjs` parses the file.
- Three tiers: primitives (`zinc`, `terra`, `emerald`, `obsidian`, `ember`, OKLCH, no meaning), semantic (`ink`, `raised`, `accent`, `line`: what a surface or ink is for) and component (`primary-*`, `meter-*`, `knob-*`, `shadow-*`).
- Surfaces are a ladder: `rail` (the sidebar and the page behind the frame, `#FAFAFA`), `canvas` (the framed page, `#FCFCFC`, also `surface`), `raised` (white card), `sunken` (pale inset), `drawer`. Ink steps are `ink`, `ink-2`, `ink-3` (muted, must pass 4.5:1 on every surface it sits on), `ink-4` (decorative strokes only, never text), `ink-art` (words over a painted scene) and `ink-photo` (white type over a light-ink photograph, fixed so Lockdown never darkens it). `control-line` outlines a resting control at 3:1.
- Elevation is a hairline first and a whisper of lift second: `shadow-raised`, `-lifted`, `-floating`, `-frame`, with named shapes for controls (`-primary`, `-well`, `-knob`, `-slot`). Nothing blurs wider than 30px. In Lockdown a lift is an outline and a tight black drop, never a glow.
- Radii are concentric: outer radius is inner radius plus the padding between. 6 a key, 8 a nav row, 12 a row or field, 14 a proposal, 16 a card, 18 a bubble or composer, 22 a drawer or sheet, 28 the frame. Buttons, pills, checks and thumbs are round.
- Type scale is tokens: `text-micro` 11 to `text-lead` 17, the headings, the room titles (`text-title-sm` to `text-hero`, in Suisse Int'l at 500) and the counters (`text-counter` 13, `text-counter-xl` 136 at weight 200). Spacing is Tailwind's 4px scale. The monogram sizes are `--size-monogram-*`.
- Easing: `ease-out`, `ease-detent`, `ease-in-out`, `ease-drawer`, `ease-standard`, `ease-settle`. Every duration is a token and all are under 300ms except the ambient material, the hold and the Lockdown curtain.
- The phone breakpoint is 640px and below (`max-sheet`, `SHEET_QUERY`, `useSheet()`).

`base.css` pins `pointer-events` and `--removed-body-scroll-bar-size` on `body`. A modal dialog writes both and both inherit, which restyled the whole page on every open and close. Do not remove the pins.

## 3. Scenery

Colour comes from places. `Scenery` takes a picture, a blurred copy, a vertical `position`, a `focus` and `zoom` for a narrow banner, and an **ink**. Dark ink: the picture runs out into the canvas through a feathered mask, with a breath of canvas where the reading starts, and the type is dark. Light ink: a crisp rounded window with a soft dark floor and white type.

Seven scenes in three sets, in `apps/playground/src/scenery/images.ts`:

- **Atmosphere**: Dawn and Golden hour (dark ink, the default Today is Dawn), Night (light ink; the ground of Lockdown, which always keeps it).
- **Natural**: Cabin, Falls, Oasis (light ink, photographs).
- **Paper**: no picture. The canvas itself, with a fine film grain feathered out before the cards.

Each room has a current scene. The scenery popover changes it, per room or for a whole set. The pictures are licensed: never publish them. Text over every picture reaches WCAG in `scenery-contrast.spec.ts`, on desktop and on a phone.

## 4. Brand and identity

- **Mark** is Logo B1 in the colour of the text: six petals for Liberty (the app, at the head of the sidebar), three for Liber (the companion, under each of its lines). It is drawn inline, so it has no file to load.
- **SpaceOrb** is a space as a small luminous sphere: a built-in space by name or any hue. The space you are in lights up; in Lockdown a space you are not working in drains and dims. `Monogram` and `RailItem` take an `orb`.
- **Monogram** is the tile that stands for a space or a place: its letter, an icon or its orb, charcoal when current.
- **Presence** is Liber's avatar: the three-petal bloom on a quiet squircle with a terracotta lamp. It shows idle, thinking, listening, watching or done. It never spins like a spinner: while thinking its three petals swell and brighten one after another as it turns gently, listening it breathes, and with reduced motion it holds still.
- **Thought** is what Liber is doing or did: a pill with that avatar, shimmering "Thinking" while it works and then "Thought for 4s · 3 steps", that opens onto the steps on a hairline rail. TextShimmer is the light on those words; it is plain text under reduced motion.

## 5. Docs site

The playground is the design system's documentation, light mode, Suisse Int'l. Foundations are Introduction, Colors, Typography, Font, Materials, Motion and Scenery.

- Fixed left sidebar (236px), grouped *Foundations*, *Components* (alphabetical, 36) and *Screens* (Today). Active item is a soft filled row.
- Top bar with the mark, "Liberty Design System" and a search field showing `Ctrl K` that opens a command bar over every page.
- Content column inside a bordered frame: page title, one muted line, sections separated by hairlines, each with an h2 and a short note.
- Component pages: title, note, each example in a bordered preview with a code block and copy button under it, then a props table. Every state is shown.
- Footer: Previous and Next links.

## 6. Primitives

`packages/ds/INDEX.md` lists every component with its file. Each has typed props with closed `variant` and `size` unions, forwards `className` for layout only (there is no class merging, so a caller adds layout, not a second opinion about a look), and shows every state on its catalogue page. Behaviour a builder could miss:

- **The four materials of motion.** (1) *Tactile detent*: a press, a hover, a tick; crisp, critically damped, 140ms at most, never a bounce. (2) *Weighted hardware*: the meter fills a cell after the next, the knob follows your hand and has mass, the hold is a clock. (3) *Interruptible spatial transitions*: a panel arrives from where it lives on a transition that retargets from wherever it is. (4) *Quiet ambient presence*: a live ping, Liber breathing, a scene fading in; a scale, a rotate or an opacity only, plus the light crossing a shimmering line.
- **CommandBar** is cmdk in a Radix Dialog. Ctrl K and Alt+Space open it at once; a click fades it in over 40ms. Arrow keys move, Enter chooses, Escape closes and focus returns. `trailing` adds one choice at the end whenever the field holds text (in Today, "Tell Liber: …"). It ranks below every match, so Enter still runs the best match.
- **Drawer** is the Liber panel, `inert` when closed. On a wide window it slides 24px and fades in 280ms. At 640px and below it is a bottom sheet with a grab handle, dragged with velocity projection and a spring, over a scrim that follows it and closes it on a tap. Escape closes it from inside.
- **Meter** is a recessed well of cells that fade up one after the next; a needle marks now. **DotMatrix** is a canvas of dots, paused under reduced motion and while the tab is hidden.
- **SlideSwitch** is a real switch (`role="switch"`, Space, Enter and the arrows). The knob follows the hand one to one, resists past either end and goes where its speed carries it.
- **HoldButton** fills over ten seconds (`holdMs` shortens it for tests) and snaps back in 160ms on release. The fill is the motion itself, so it keeps running under reduced motion.
- **Message** is Suisse Int'l: Liber plain under its bloom, with a `cite` line that links back to what it is about; you in a pale bubble.
- **Counter** is Suisse Int'l with tabular figures; the Lockdown clock is the same face at 136px, weight 200.

## 7. Today

`#/today` is the whole app, full window, built from ds primitives in `apps/playground/src/today`. State is one reducer behind `TodayProvider`. An interaction that re-renders the whole screen (energy, the drawer) runs as a React transition so frames between its slices stay on time.

Desktop: a 236px sidebar on the rail tone (the Liberty mark, search, Today, Inbox, Learn, Lockdown, the four Spaces as orbs, Settings), then a 28px-radius frame on the canvas holding the room and the 376px Liber drawer. A floating "Liber" pill shows while the drawer is shut. Phone (640px and below): the sidebar becomes a bottom dock, Liber's last receipt and a bar that opens the sheet above a row of tabs; the drawer is a sheet over a scrim, the plan is one column, and nothing scrolls sideways at 360px.

**Today**: the room's scene feathered into the canvas, the date, "Good morning.", a line that follows your energy, a segmented energy switch, last night's sleep as a recessed Meter, then *Three things* (a cupped Check, the space as an orb, a beveled Start pill) and a pair of cards: *While Claude Code works* (a DotMatrix, a live counter, two small things for the gaps) and a pure GitHub Mirror Card with the next outside item beneath it. Liber's drawer carries the conversation: a receipt with Undo, chips, a cite that links to the Mirror Card, and a proposal that folds into a receipt.

**Lockdown**: the same ridgeline after dark behind the whole app (`night`, darkened where you read). A SlideSwitch throws the lock; a 136px light clock with its seconds quieter; a session Meter with a Now needle; a Held strip (what waits at the door); and the unlock gauntlet: four stations (Cool down, Confess, Liber's turn, Hold for 10 seconds), a typed sentence with paste off, and a HoldButton that needs ten seconds. *Never mind, stay locked in* is the biggest thing on every station. Held rooms do not open while locked. Liber's drawer shows This week and a relay from Claude Code.

## 8. Proof

- `pnpm lint`: 0 errors, 0 disable comments.
- `pnpm -r typecheck`: clean.
- `pnpm contrast` (`node packages/ds/scripts/contrast.mjs`): every text token over every surface it can sit on, WCAG 2.1 AA (4.5:1 body, 3:1 large and controls) and APCA Lc, 0 failures.
- `pnpm test`: Playwright. `suite` is today, parity, catalogue states (`toHaveScreenshot` per page), docs, axe on Today, Lockdown and Catalogue, the rendered fonts (all Inter), motion interruptibility and reduced motion, and text contrast over the real pixels of every picture. `frames` runs alone after it.

A screenshot baseline changes only with the change that meant it to. Look at the new image before you accept it.

## 9. Parity suite

`tests/parity.spec.ts` drives `#/today` through the checks of the original prototype: energy, check, timer, agents popover and Escape, proposal add, send, thinking, reply and the composer clearing, voice ramble, receipt and undo, space boards (drag a card to Done, press to advance), Life "Forget this", Learn (pick a node, two tries unlock Reveal, park an idea), Inbox (Done and Undo, filter, pull into chat), Ctrl K jump to Lockdown, the switch throwing the lock, the whole gauntlet with a short hold, then the phone checks at 390 and 360.

## 10. Frame budget

`tests/frames.spec.ts` runs on the production build with the CPU slowed 4x through the DevTools protocol. It records `requestAnimationFrame` intervals through scroll, close and open the drawer, open the command bar, switch energy, switch scenery and open a popover, three runs each. A frame is on time within 1.5 frames of 60Hz (25ms). All together keep 99%. Each interaction keeps 99% on its own (`FLOOR` in the spec). Profile before you change anything: at 4x the work that costs frames is usually style recalculation caused by an inherited property changing high in the tree, or a whole-screen render in one task.
