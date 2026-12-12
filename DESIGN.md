# Liberty design

Liberty is an instrument, not a dashboard. It should feel like a well-made tool on a clean desk: calm, off-white, exact, and quietly physical when you touch it. This file is the law. `packages/ds/src/styles/tokens.css` holds every value; `docs/design-system/spec.md` holds the engineering detail; `ICONS.md` holds the icon rules. When this file and the code disagree, fix the wrong one in the same change.

## 1. North star

**A calm off-white instrument.** Minimal, with tactile craft where your hand lands: a press that gives, a well that is recessed, a switch with mass. Everything else is quiet.

- **Two seconds.** Anyone should know what a screen is for and what to do next within two seconds of seeing it.
- **One decision per screen.** One primary action, in charcoal. Everything else is secondary, ghost or words.
- **Colour is earned.** The screen is zinc and charcoal. Colour appears only where it means something.
- **Real over decorative.** Real data, real states, real empty states. A screen with nothing in it says so and offers the first step.

## 2. Anti-slop laws

Each of these is a rejected change, not a matter of taste.

1. No cards inside cards. No card for one line of text.
2. No gradient backgrounds, glows, neon, glassmorphism for its own sake, or blurred colour blobs. Colour and warmth come from the scenery pictures and from materials.
3. No eyebrows (small uppercase labels above headings), no 01/02/03 numbering, no decorative badges, no edge stripes, no arrows that go nowhere.
4. No decorative icons. An icon earns its place by being faster to read than the word, or by marking a place you return to (a room, a Space). Never put an icon where plain words are clearer.
5. No serif, no monospace, no italics. Inter, upright, for every word and figure, including times, code and shortcuts.
6. No fake placeholder data, no lorem ipsum, no "John Doe". Onboarding and empty states use the person's real situation or say plainly that there is nothing yet.
7. No copy that explains the UI to itself ("Here you can…", "Welcome to your dashboard"). Say the thing.
8. No spinners. Waiting is Liber's bloom, a shimmering line, or dots that lag each other.

## 3. Typography

**Inter only.** Self-hosted, variable, upright, `calt` on, `font-synthesis: none`.

| Token | Size / line | Use |
| --- | --- | --- |
| `text-micro` | 11 / 1.45 | Counts in tiny pills, meta under a tile |
| `text-caption` | 12 / 1.45 | Captions, timestamps, secondary meta |
| `text-label` | 13 / 1.45 | Control labels, table headers |
| `text-body-sm` | 14 / 1.45 | Dense rows, sidebar |
| `text-body` | 15 / 1.45 | Default reading size |
| `text-body-lg`, `text-lead` | 16, 17 | Intros, Liber's longer lines |
| `text-subtitle`, `text-heading` | 20, 24 | Section and page headings |
| `text-title-sm` … `text-hero` | 23 → 56 | Room titles, set in Medium with tight tracking |
| `text-counter-xl` | 136, weight 200 | The Lockdown clock, and nothing else |

- **Weight discipline.** Regular 400 for reading. Medium 500 for controls, labels, links and every room title. Strong 550 for emphasis inside a line and Space letters. Bold 600 for group labels and doc headings. Extralight 200 is the clock alone. No other weights.
- **Tracking tightens with size**: 0 at 11–13, about −1% at body, −2% to −3.4% for titles and display. The tokens carry it; never set `letter-spacing` by hand.
- **Tabular figures** (`tabular-nums`) wherever a number changes or lines up: counters, times, durations, counts, tables.
- Sentence case everywhere. Titles are short nouns or plain statements, never slogans.

## 4. Colour and surfaces

All colour is OKLCH, in three tiers: primitives (`zinc`, `terra`, `emerald`, `red`, `obsidian`, `ember`, plus 8 semantic pastel hues) carry no meaning; semantic tokens say what a surface or ink is for; component tokens style one part of one control. Product code uses semantic and component tokens only.

**The surface ladder** (warm chrome framing a crisp inset sheet):

| Token | Value | Is |
| --- | --- | --- |
| `rail` | Warm chrome (`oklch(0.962 0.003 85)`) | The outer window chrome, expanded sidebar, and collapsed icon rail |
| `canvas` / `raised` | Pure white (`oklch(1 0 0)`) | The inset rounded room pane, lifted cards, active rail squircle, popovers, composer input |
| `sunken` | Soft neutral well (`oklch(0.975 0.002 85)`) | Borderless filled inputs, composer outer well, user message bubbles, inset grouped panels |
| `sunken-active` | Deeper chrome hover/press (`oklch(0.925 0.004 85)`) | Active sidebar row, pressed subtle controls |

**Inset browser-window frame & single-expanded-nav rule.** Warm chrome fills the window; the active room sits inside a rounded white inset sheet (`rounded-pane`, `shadow-card`, `8px` gutter top/right/bottom on desktop). Multi-pane rooms (`Liber`, `Settings`) automatically fold the outer sidebar to a 56px icon rail while the inset sheet carries its own contextual sidebar, so there are never two full sidebars side by side.

**Ink** is charcoal, never black: `ink` (zinc-900) for primary text, `ink-2` for secondary, `ink-3` (`oklch(0.50 0.012 285.9)`) for muted text that passes 4.5:1 on every surface including hover/selected chrome, `ink-4` for decorative strokes only, never text. `line` and `line-2` are quiet hairlines (7.5% and 12% charcoal). `control-line` outlines a resting control at 3:1.

**Semantic colour, earned — never grayscale wireframe.**
- **8 semantic pastel tones** (`blue`, `violet`, `pink`, `teal`, `amber`, `terra`, `emerald`, `red` via `ToneTag`) give instant visual parsing to categories, statuses, connectors, skills, and inline `@`/`/` tokens (soft pastel fill + deep readable hue ink, all passing WCAG AA & APCA).
- **Jewel identity tiles** (`JewelTile`) mark Spaces, Operator rooms, and file deliverables with crisp 20–28px rounded gradient tiles carrying white filled icons (muted cleanly in Lockdown).
- **Terracotta** (`accent`, terra-700) remains Liber's primary accent; **emerald** (`positive`, `live`) means live/ready/done; **red** (`danger`) means blocked, urgent count badges, or irreversible confirmation.

**Lockdown is night, not a theme.** `[data-mode="lockdown"]` on a room re-binds every semantic token: an obsidian ladder (obsidian-950 chrome → 850 pane → 800 raised card → 700 sunken well), muted pastel tags, pale obsidian ink, and ember as the sole warm light. Components never ask which mode they are in; there are no `dark:` classes.

## 5. Materials, elevation, radii

**Tonal layering + subtle elevation rings — no wireframe borders.** Surfaces separate primarily through surface tone (warm chrome → pure white pane → soft sunken well) and a refined 5% hairline ring plus soft contact drop (`shadow-card`: `0 0 0 1px rgb(0 0 0 / 0.05), 0 1px 2px rgb(0 0 0 / 0.05)`) owned strictly inside `@liberty/ds` primitives. Floating overlays (`shadow-floating`) add one clean ambient lift. Surfaces never spam raw `border border-line` boxes; groups sit inside `Card` or soft `sunken` wells with quiet internal hairline dividers (`divide-y divide-line`).

**Materials are where touch lives.** Texture exists only inside a material, never as a page overlay.

- `material-charcoal`: the crisp primary control. Near-black fill, subtle top edge, crisp press squeeze (`scale(0.97)`).
- `material-well`: a recessed cup for a meter, a segmented track, a clock.
- Hardware: the dot-matrix display, the slide switch (knurled knob in a machined slot with ember lamp), the meter's dot-screen cells and needle.

**Rhea radii & density.** Controls use crisp rounded rectangles (`10px` radius, `32px` compact default height) rather than all-pills; concentric radii pair outer and inner containers cleanly (`pane 12px`, `card 14px`, `control 10px`, `row 8px`, `tag 6px`, `menu 14px`, `composer 18px`).

## 6. Motion

Animate `transform` and `opacity` (plus `clip-path` and `filter` where a component says so). Never `transition: all`, never `ease-in` on a surface that answers you, never from `scale(0)`, and never animate layout `width` on drawers. Exits are shorter than entrances: a popover grows from its trigger (Radix's transform origin) in 150–180ms and leaves in 110ms. A surface opened from the keyboard (Spotlight, `/`, `@` composer menus) appears at once. Hover effects sit behind `hover-fine`, and every pressable thing has a `:active` detent (`scale(0.97)`). Every motion has a `prefers-reduced-motion` answer. Motion comes in four materials:

1. **Tactile detent.** A press, a hover, a tick. Crisp, critically damped, 140ms at most, never a bounce. Press squeezes to `scale(0.97)`.
2. **Weighted hardware.** Things with mass: the meter fills cell after cell, the knob follows your hand one to one and resists past its ends, the hold is a ten-second clock that snaps back in 160ms.
3. **Interruptible spatial transitions.** A panel arrives from where it lives (the drawer from the side via composited `transform`, a popover from its trigger) on a transition that retargets from wherever it is if you change your mind mid-flight.
4. **Quiet ambient presence.** A live ping, Liber breathing. Scale, rotate or opacity only, slow, and still under reduced motion.

## 7. Iconography and brand marks

- **Logo B1**, the tight woven bloom: six petals for Liberty (the app), three for Liber (the companion). Drawn inline in the colour of the text, never a file, never recoloured with the accent except Liber's working bloom.
- **Uniform Phosphor iconography** (`@phosphor-icons/react`): every UI icon renders through `@liberty/ds` named icon components on a consistent 20px grid (`regular` stroke at rest, `fill` weight when active or inside a `JewelTile`). Never mix hand-drawn custom SVGs into controls.
- **Collapsed rail:** bare 20px muted icons in 36px hit targets; ONLY the active room sits inside a lifted white rounded-square (`bg-raised shadow-card`) with a filled icon. No outlined square monogram boxes.
- **Third-party marks** (GitHub, Discord, Google, Anthropic, OpenAI, mail providers) use their official marks.

## 8. Layout and component craft

- **Alignment is the design.** Everything sits on one left edge per column. Icons align to the first line of text, not the block. Numbers right-align in tables.
- **Spacing rhythm** is Tailwind's 4px scale, used in steps that mean something: 4 inside a control, 8–12 between related things, 16–24 between groups, 48 between page sections. Never an odd value to make something fit.
- **One primary per view.** If two things look primary, one of them is wrong.
- **Density follows the task.** The sidebar and inbox are dense (32–34px rows). Lists everywhere read at 13px with 12px meta. Today and Learn breathe in the space between groups, not in the rows.
- **The chat reads like a document.** Your message is a pale hairline box at the end edge. Liber's words are plain prose with no bubble. Thinking is a quiet line over a hairline. A widget is one white hairline container. Follow-ups and choices are bare hairline pills on the canvas: no card around them, no icons, no subtitles.
- **Copy is short and plain.** Buttons are verbs ("Start", "Add to today"). Errors say what happened and what to do. No exclamation marks.
- **Empty states and onboarding are real.** Say what this place is for in one line, offer the one first action, and show nothing invented. A demo row that looks like data is a lie the person has to delete.
- **Every control** has a visible `:focus-visible` ring, is reachable and operable by keyboard, and has at least a 40px hit area on touch, grown with a pseudo-element rather than padding that moves layout.
- **Phones** (640px and below) get a bottom dock, bottom sheets and one column. Nothing scrolls sideways at 360px.

## 9. Proof

A change to the look is done when `pnpm lint` reports 0 problems (no raw colours, lengths or timings outside `tokens.css`, no lint-disable comments), `pnpm -r typecheck` is clean, `pnpm contrast` passes every pair at WCAG 2.1 AA and APCA, and the Playwright suite's screenshots changed only where the change meant them to. Look at every new image before accepting it.
