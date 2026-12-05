# Liberty Design System: Spec

For whoever builds next in `packages/ds` and `apps/playground`. `packages/ds/src/styles/tokens.css` is the source of truth for every colour, shadow, radius, size, easing and duration. This spec says what the system is for and the rules around it. When the two disagree, fix the one that is wrong in the same change.

The look is **Riso, Soft**: two inks, cobalt and fluoro pink, on paper. Shape comes from white, tint and soft cobalt shadows, not outlines. The type is **Inter**.

## 0. Non-negotiables

- **Light mode only.** No dark mode, no `dark:` classes. Lockdown's dark takeover is a state under `[data-mode="lockdown"]`, not a theme.
- **No black.** Ink is a deep cobalt (`ink`, `#0a1a5c`), never black. Pink (`attention`) is a dot or a fill with ink type on it. Words in pink use `attention-text`.
- **Type.** Inter everywhere. The serif (`font-serif`) is for the room greeting and room titles in the banner, and nowhere else: not buttons, labels, tables, section headings or Liber's lines. Geist Pixel (`font-pixel`) is for live counters only (agent elapsed, focus timer, Lockdown clock).
- **No italics.** No italic font files, `font-synthesis: none`, `em` and `i` reset to normal.
- **No grain, no global texture.** Colour and warmth come from scenery pictures.
- **`packages/ds` imports nothing from app code.** It knows nothing about tasks, spaces or Liber's data. Pieces shaped by the domain (plan row, signal card) live in `apps/playground/src/today`, built from ds primitives only.
- **No raw colours, lengths or timings outside `tokens.css`.** `pnpm lint` (oxlint with `outtrue/configs/all.json`) reports 0 problems and the repo holds 0 `oxlint-disable` or `eslint-disable` comments. A needed exception is a named, commented entry in `.oxlintrc.json`.
- **Motion.** Animate `transform` and `opacity` (plus `clip-path` and `filter` where a component says so). Never `transition: all`. Press shrinks to `scale(0.96)`. A surface opened from the keyboard appears at once. Exits are shorter than entrances. Every motion has a `prefers-reduced-motion` fallback (a short fade, or nothing). Hover effects sit behind `hover-fine`. Under reduced motion a transition keeps its opacity fade in the short reduced time.
- **Accessibility.** Every control is reachable and operable by keyboard, has a visible `:focus-visible` ring and, if it is an icon alone, a label. axe reports 0 violations on `#/`, `#/today` and every catalogue page.

## 1. Repo

```
packages/ds/
  src/
    assets/fonts/        Inter (variable, OFL), the serif display, Geist Pixel
    assets/brand/        the faceted Liberty mark
    styles/
      index.css          entry: tailwindcss, fonts, tokens, base, utilities
      fonts.css          @font-face, upright only, font-display: block
      tokens.css         @theme static: every token
      base.css           resets, reduced-motion, increased contrast, body pins for modal dialogs
      utilities.css      shared motion and scenery utilities (drawer-motion, scrim-motion, scenery-melt…)
    lib/                 cn, spring, project, rubberband, trackPointer, useReducedMotion, useSheet
    components/          one file per primitive, kebab-case
    index.ts             re-exports every component and hook
  INDEX.md               one line per component, kept in sync by oxlint
  scripts/contrast.mjs   token contrast table
apps/playground/
  src/
    main.tsx, app.tsx    hash router: #/ (docs), #/component/<name>, #/today
    shell/, foundations/ the docs site
    catalogue/           one page per ds component, every state shown
    today/               the Today app, from ds primitives only
    scenery/             the ten pictures, their blurred copies and their metadata
  tests/                 Playwright: parity, catalogue states, axe, contrast over pictures, frames
docs/design-system/      this spec
prototypes/layouts/      rejected layout explorations, kept as an archive
```

Stack: React 19.3 with the React Compiler, Vite 8, Tailwind v4, Radix (`radix-ui`) for behaviour, Motion for springs where CSS cannot, Phosphor icons (regular weight, fill for the current item), cmdk for the command bar, TypeScript 7 strict. Versions are pinned. Say why when you add a dependency.

## 2. Tokens

Read `tokens.css`. Rules that hold across it:

- `@theme static`, with every stock palette, size, radius, easing and weight reset first, so nothing leaks in. Every `--color-*` stays on one line because `contrast.mjs` parses the file.
- Names are semantic: `bg-surface text-ink-3 shadow-raised`. Components never name a hue.
- Surfaces are paper: `canvas` (the table), `surface` (the page), `raised` (white card), `sunken` (pale well), `drawer`. Ink steps are `ink`, `ink-2`, `ink-3` (muted, must pass 4.5:1 on every surface it sits on) and `ink-4` (decorative strokes only, never text). `control-line` outlines a resting control at 3:1.
- `accent` (cobalt) is the brand ink and also means done. `scrim`, `glass`, `floor-*` and `lock-*` are the translucent and Lockdown sets.
- Elevation is `shadow-raised`, `-lifted`, `-floating`, with named shapes for controls. No 1px rings except `shadow-edge` around a picture.
- Radii are concentric: outer radius is inner radius plus the padding between. Buttons and pills are full.
- Type scale is tokens (`text-micro` to `text-lead`, `text-title`, `text-display`, the serif `text-hero` and `text-headline`). Spacing is Tailwind's 4px scale.
- Easing: `ease-out`, `ease-in-out`, `ease-drawer`, `ease-standard`, `ease-settle`. Every duration is a token and all are under 300ms except the staged page entrance and the Lockdown curtain.
- The phone breakpoint is 640px and below (`max-sheet`, `SHEET_QUERY`, `useSheet()`).

`base.css` pins `pointer-events` and `--removed-body-scroll-bar-size` on `body`. A modal dialog writes both and both inherit, which restyled the whole page on every open and close. Do not remove the pins.

## 3. Scenery

Colour comes from pictures. `Scenery` takes a picture, a blurred copy, a vertical `position`, a `focus` and `zoom` for a narrow banner, and an **ink**. Dark ink: the picture runs out into the surface and the type is dark. Light ink: a crisp rounded window with a soft dark floor and white type.

On a banner narrower than the picture, `focus` holds the picture from side to side and `zoom` enlarges it, so a subject that lives at the foot of a halftone picture is lifted out from under the title and its fade. Every picture declares both in `apps/playground/src/scenery/images.ts`. Wide banners ignore them.

There are ten pictures in three sets: Natural (Falls, Cabin, Oasis), Halftone (Peak, Needle, Tower), Gradient (Moss, Ember, Night, Sky). Each room has a current picture. The scenery popover changes it, per room or for a whole set. The pictures are licensed: never publish them. Text over every picture reaches WCAG in `scenery-contrast.spec.ts`, on desktop and on a phone.

## 4. Brand and identity

- **Mark** is the brand mark in the colour of the text: Liberty's, or Liber's. `Mark brand="liberty" faceted` is the app mark.
- **Monogram** is the tile that stands for a space: its letter, or an icon the owner picked, solid cobalt when current. 38px in the rail, 32px in the phone bottom bar (`--size-mono-bar`).
- **Icon picker.** A space shows its letter until its owner picks an icon from the twelve in `space-icons.ts`. Every place that shows the space (rail, banner, rows) follows the choice.
- **Presence** is Liber's avatar: a white circle holding the cobalt mark. It shows Liber idle, thinking, listening or done. It never spins.

## 5. Docs site

The playground is the design system's documentation, light mode, Inter. The serif appears only inside specimens of the greeting.

- Fixed left sidebar (about 250px), grouped *Foundations*, *Components* (alphabetical) and *Screens* (Today). Active item is a soft filled row.
- Top bar with the mark, "Liberty Design System" and a search field showing `Ctrl K` that opens a command bar over every page.
- Content column inside a bordered frame: page title, one muted line, sections separated by hairlines, each with an h2 and a short note.
- Component pages: title, note, each example in a bordered preview with a code block and copy button under it, then a props table. Every state is shown.
- Footer: Previous and Next links.

## 6. Primitives

`packages/ds/INDEX.md` lists every component with its file. Each has typed props with closed `variant` and `size` unions, forwards `className` for layout only, and shows every state on its catalogue page. Behaviour a builder could miss:

- **CommandBar** is cmdk in a Radix Dialog. Ctrl K and Alt+Space open it at once; a click lifts it in over 180ms. Arrow keys move, Enter chooses, Escape closes and focus returns. `trailing` adds one choice at the end whenever the field holds text (in Today, "Tell Liber: …"). It ranks below every match, so Enter still runs the best match.
- **Drawer** is the Liber panel, `inert` when closed. On a wide window it slides 24px and fades in 240ms. At 640px and below it is a bottom sheet with a grab handle, dragged with velocity projection and a spring, over a scrim that follows it and closes it on a tap. Escape closes it from inside.
- **RailItem** is a 44px button holding a tile, with a tooltip, current state and a badge. At 640px and below the rail is a bottom bar and each item shares the width.
- **Message** is Inter: Liber in a pale bubble, you in a cobalt one.
- **Counter** is Geist Pixel with tabular figures.
- **HoldButton** fills over five seconds and cancels on release.

## 7. Today

`#/today` is the whole app, full window, built from ds primitives in `apps/playground/src/today`. State is one reducer behind `TodayProvider`. An interaction that re-renders the whole screen (energy, the drawer) runs as a React transition so frames between its slices stay on time.

It does: energy switch reshapes the plan; check, shrink, start; focus timer with stop; agents popover; scenery popover; navigation across Today, the spaces (a board each for three, a journal for Life), Learn, Inbox and Lockdown; Liber drawer (send, thinking, reply, voice ramble and its receipt with Undo, proposals, chips, pull-into-chat from a signal); signals with Done and a toast Undo; the Ctrl K bar; the Lockdown room, takeover and the quit-early gauntlet (cool-off, typed sentence with no paste, roast, five-second hold).

Desktop: rail 68px, the page, the drawer 360px, and a floating "Liber" pill while the drawer is shut. Phone (640px and below): the rail is a bottom bar ending in a Liber item (the mark, named "Liber", opening the sheet), there is no floating pill, the drawer is a sheet over a scrim, the plan is one column, and nothing scrolls sideways at 360px. Typing in the command bar and choosing "Tell Liber: …" opens the drawer (the sheet on a phone) and sends the text, and Liber replies as from the composer.

## 8. Proof

- `pnpm lint`: 0 problems, 0 disable comments.
- `pnpm -r typecheck`: clean.
- `pnpm --filter @liberty/ds contrast`: every text token over every surface it can sit on, at 4.5:1 for body text and 3:1 for large text and controls.
- `pnpm test`: Playwright. `suite` is parity, catalogue states (`toHaveScreenshot` per page), axe, and text contrast over the real pixels of every picture. `frames` runs alone after it.

A screenshot baseline changes only with the change that meant it to. Look at the new image before you accept it.

## 9. Parity suite

`tests/parity.spec.ts` drives `#/today` through the checks the original Today prototype made: energy, shrink, check, timer, agents popover and Escape, proposal add, send, thinking, reply and the composer clearing, voice ramble, receipt and undo, space boards (drag a card to Done, press to advance), Life "Forget this", Learn (pick a node, two tries unlock Reveal, park an idea), Inbox (Done and Undo, filter, pull into chat), Ctrl K jump to Lockdown, the breaker drag, the full gauntlet, then the phone checks at 390 and 360.

## 10. Frame budget

`tests/frames.spec.ts` runs on the production build with the CPU slowed 4x through the DevTools protocol. It records `requestAnimationFrame` intervals through scroll, close and open the drawer, open the command bar, switch energy, switch scenery and open a popover, three runs each. A frame is on time within 1.5 frames of 60Hz (25ms). All together keep 99%. Each interaction keeps its own floor, `FLOOR` in the spec. Profile before you change anything: at 4x the work that costs frames is usually style recalculation caused by an inherited property changing high in the tree, or a whole-screen render in one task.
