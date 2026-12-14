# Liberty design

Liberty is an instrument, not a dashboard. It should feel like a well-made tool on a clean desk: calm, off-white, exact, and quietly physical when you touch it. This file is the law. `packages/ds/src/styles/tokens.css` holds every value; `docs/design-system/spec.md` holds the engineering detail; `ICONS.md` holds the icon rules. When this file and the code disagree, fix the wrong one in the same change.

## 1. North star

**A calm off-white instrument.** Minimal, with tactile craft where your hand lands: a press that gives, a well that is recessed, a switch with mass. Everything else is quiet.

- **Two seconds.** Anyone should know what a screen is for and what to do next within two seconds of seeing it.
- **One decision per screen.** One primary action, in blue. Everything else is secondary, ghost or words.
- **Colour is earned.** The screen is neutral grey and ink with one blue accent. Any other colour appears only where it means something.
- **Real over decorative.** Real data, real states, real empty states. A screen with nothing in it says so and offers the first step.

## 2. Anti-slop laws

Each of these is a rejected change, not a matter of taste.

1. No cards inside cards. No card for one line of text.
2. No gradient backgrounds on surfaces, glows, neon, glassmorphism for its own sake, or blurred colour blobs. Colour comes from the scenery pictures, from materials, and from identity tiles: the one place a gradient is right is the mesh behind a Space's tile (section 4), never a panel, button or page.
3. No eyebrows (small uppercase labels above headings), no 01/02/03 numbering, no decorative badges, no edge stripes, no arrows that go nowhere.
4. No decorative icons. An icon earns its place by being faster to read than the word, or by marking a place you return to (a room, a Space). Never put an icon where plain words are clearer.
5. No serif, no monospace, no italics. Suisse Int'l, upright, for every word and figure, including times, code and shortcuts.
6. No fake placeholder data, no lorem ipsum, no "John Doe". Onboarding and empty states use the person's real situation or say plainly that there is nothing yet.
7. No copy that explains the UI to itself ("Here you can…", "Welcome to your dashboard"). Say the thing.
8. No spinners. Waiting is Liber's bloom, a shimmering line, or dots that lag each other.

## 3. Typography

**Suisse Int'l only.** Self-hosted WOFF2 static weights (`200`, `300`, `400`, `500`, `600`), upright, `font-kerning: normal`, `font-synthesis: none`.

| Token | Size / line | Use |
| --- | --- | --- |
| `text-micro` | 11 / 1.45, +0.012em | Counts in tiny pills, meta under a tile |
| `text-caption` | 12 / 1.45, +0.004em | Captions, timestamps, secondary meta |
| `text-label` | 13 / 1.45, 0em | Control labels, table headers |
| `text-body-sm` | 14 / 1.5, 0em | Dense reading rows |
| `text-nav` | 14 / 1.43, Medium, −0.004em | Sidebar and rail rows, menu items |
| `text-control` | 14 / 1.4, Medium, −0.004em | Buttons, chips, segmented, tabs, field-trigger labels |
| `text-control-sm` | 13 / 1.4, Medium, 0em | Small buttons and chips |
| `text-group` | 13 / 1.5, Medium, 0em | Group labels (Spaces, Recent), in `ink-3` |
| `text-badge` | 12 / 1, Medium, +0.005em | Counts in badges |
| `text-body` | 15 / 1.55, 0em | Default reading size |
| `text-body-lg`, `text-lead` | 16, 16 / 1.4 | Intros, Liber's longer lines |
| `text-subtitle`, `text-heading` | 18, 24 | Section and page headings |
| `text-title-sm` … `text-hero` | 20 → 56 | Room titles, set in Medium with tight tracking |
| `text-counter-xl` | 136, weight 200 | The Lockdown clock, and nothing else |

- **Weight lives in the text token, never on a surface.** Menu rows, the rail, buttons, chips, segmented controls and field-trigger labels are 14px Medium 500 (`text-nav`, `text-control`); reading text is Regular 400; group labels are 13px Medium in `ink-3`. Room titles are Medium with tight tracking, Space letters use the same Medium. Light 300 (`text-counter-phone`) and Thin/Extralight 200 (`text-counter-xl`) are for the Lockdown clocks alone. No `font-medium` or `font-bold` classes in surfaces (`pnpm check:style` enforces it). Phone tab labels stay `text-micro`.
- **Tracking tightens with size**: +0.004em to +0.012em at 11–12, neutral 0em on reading copy (13–15px), subtle −0.004em to −0.005em on 14px UI controls and section titles, and −0.8% to −3.0% from 16px up to display. The tokens carry it; never set `letter-spacing` by hand.
- **Tabular figures** (`tabular-nums`) wherever a number changes or lines up: counters, times, durations, counts, tables.
- Sentence case everywhere. Titles are short nouns or plain statements, never slogans.

## 4. Colour and surfaces

All colour is OKLCH, in three tiers: primitives (`zinc`, `terra`, `emerald`, `red`, `obsidian`, `ember`, plus 8 semantic pastel hues) carry no meaning; semantic tokens say what a surface or ink is for; component tokens style one part of one control. Product code uses semantic and component tokens only.

**The surface ladder** (neutral grey chrome framing a crisp inset sheet; chroma is 0 in daylight, so nothing is warm or tinted):

| Token | Value | Is |
| --- | --- | --- |
| `rail` | Chrome `#fafafa` (`oklch(0.985 0 0)`) | The outer window chrome, expanded sidebar, and collapsed icon rail |
| `canvas` / `raised` | Pure white (`oklch(1 0 0)`) | The inset rounded room pane, lifted cards, active rail squircle, popovers, composer input |
| `sunken` | Soft neutral well, about `#f5f5f5` (`oklch(0.970 0 0)`) | Borderless filled inputs, file chips, table headers, inset grouped panels |
| `sunken-active` | Selected grey `#ededed` (`oklch(0.946 0 0)`) | The current sidebar row and rail square (flat, no lift or shadow), pressed subtle controls. Hover on chrome is `#f3f3f3` |

**Inset browser-window frame & single-expanded-nav rule.** Neutral chrome fills the window; the active room sits inside a rounded white inset sheet (`rounded-pane`, `shadow-card`, `8px` gutter top/right/bottom on desktop). Multi-pane rooms (`Liber`, `Settings`) automatically fold the outer sidebar to a 56px icon rail while the inset sheet carries its own contextual sidebar, so there are never two full sidebars side by side.

**Ink** uses the cool-slate ladder in daylight: `ink` `#1E1E2E` (`oklch(0.243 0.030 284)`) for primary headlines and ink, `ink-2` `#434356` (`oklch(0.391 0.025 283)`) for default body and UI text, `ink-3` `#838693` (`oklch(0.618 0.019 273)`) for subtle/muted text and icons (explicitly chosen by the owner at a 3.0:1 subtle floor rather than 4.5:1), and `ink-4` for decorative strokes only, never text. `line` and `hairline` (`rgb(15 23 42 / 0.05)`) match `#F3F4F6` cool hairline lightness on white while remaining visible on sunken wells, and `line-2` (`rgb(15 23 42 / 0.1)`) handles stronger structural dividers. `control-line` outlines a resting control at 3:1. `pnpm contrast` verifies primary ink, `ink-2`, semantic tones, buttons and graphics at WCAG 2.1 AA / APCA and reports `ink-3` in its subtle-floor section.

**Semantic colour, earned — never grayscale wireframe.**
- **8 semantic pastel tones** (`blue`, `violet`, `pink`, `teal`, `amber`, `terra`, `emerald`, `red` via `ToneTag`) give instant visual parsing to categories, statuses, connectors, skills, and inline `@`/`/` tokens (24px height, 5px `rounded-tag` radius, soft pastel fill + crisp vivid hue ink such as `#FDF2F8` / `#d60072`, all passing WCAG AA & APCA).
- **Mesh tiles** (`JewelTile`, `SpaceMark`) mark Spaces, Liber's operator tools and deliverables: three or four soft radial glows of neighbouring hues over a base, a pale inner light edge, no dark border. A built-in Space (Life, Minecraft, Startup, Zitemaker, and Liber's Activity, Library, Responsibilities, Automations, Skills) carries a translucent glass pictograph (`GlassGlyph`: white gradient fading to about 62%, overlapping shapes at different opacities, a tiny drop shadow). A custom Space gets a mesh built from its hue (glows at hue +45, -40, +90 and a lighter one) and its letter, or the icon its owner picked, in near-white. Lockdown re-binds the mesh tokens to deep, muted versions. The mesh colours live in `tokens.css` as `--color-mesh-*`; the `mesh-*` utilities paint them.
- **Alert red** (`alert`, `#dc3235`) is the flat square count on Inbox, white 12px Medium text on it. **Blue** (`accent`, blue-600, `#2563eb`) is the one accent: the logo tile, primary buttons and send, the icon of the current place, ticks, habits, links, the current hour, your bubble (`accent-soft`) and Liber's mark in a conversation. It never colours headings, borders or large grounds, and never means a warning. **Orange** (`attention`) is something due today or waiting on you; **emerald** (`positive`, `live`) means live/ready/done; **red** (`danger`, `danger-text`) means blocked, urgent count badges, negative deltas, or irreversible confirmation. Score meters (`score-high`, `score-mid`, `score-low`) and micro file-kind badges (`file-doc`, `file-sheet`, `file-violet`) use calibrated OKLCH tokens verified at >= 3:1 in both daylight and Lockdown.

**Lockdown is night, not a theme.** `[data-mode="lockdown"]` on a room re-binds every semantic token: an obsidian ladder (obsidian-950 chrome → 850 pane → 800 raised card → 700 sunken well), muted pastel tags, pale obsidian ink, and ember as the sole warm light. Components never ask which mode they are in; there are no `dark:` classes.

## 5. Materials, elevation, radii

**Tonal layering + subtle elevation rings — no wireframe borders.** Surfaces separate primarily through surface tone (grey chrome → pure white pane → soft sunken well) and a refined 5% hairline ring plus soft contact drop (`shadow-card`: `0 0 0 1px rgb(0 0 0 / 0.05), 0 1px 2px rgb(0 0 0 / 0.05)`) owned strictly inside `@liberty/ds` primitives. Floating overlays (`shadow-floating`) add one clean ambient lift. Surfaces never spam raw `border border-line` boxes; a real object (a proposal, a receipt, a meter) sits in a `Card`; a plain list of things is not an object, so it is `Rows`/`Row` instead: 44px rows with a hairline between them, no box, a leading slot, a title, a meta slot, and actions that are invisible at rest and fade in over about 120ms on row hover or focus-within (on a coarse pointer, one More button that opens a Popover with the same actions).

**Materials are where touch lives.** Texture exists only inside a material, never as a page overlay.

- `material-charcoal`: the primary control (the name is historical). Flat blue fill, pale in Lockdown, crisp press squeeze (`scale(0.97)`).
- `material-well`: a recessed cup for a meter, a segmented track, a clock.
- Hardware: the dot-matrix display, the slide switch (knurled knob in a machined slot with ember lamp), the meter's dot-screen cells and needle.

**Rhea radii & density.** Controls use crisp 6px rounded rectangles (`6px` radius, `32px` compact default height across `Button` `sm`/`md`, `Select`, `Field`, and `IconButton`); sidebar rows (`NavItem`) are `30px` high (`h-7.5`) at `6px` (`radius-nav`) with `16px` icons, the Today and Inbox pills `17px` (`radius-nav-pill`), the collapsed rail square `38px` at `11px` (`radius-rail`); concentric radii pair outer and inner containers cleanly (`pane 12px`, `card 14px`, `control 6px`, `row 6px`, `tag 5px`, `menu 14px`, `composer 20px`).

## 6. Motion

Animate `transform` and `opacity` (plus `clip-path` and `filter` where a component says so). Never `transition: all`, never `ease-in` on a surface that answers you, never from `scale(0)`, and never animate layout `width` on drawers. Exits are shorter than entrances: a popover grows from its trigger (Radix's transform origin) in 150–180ms and leaves in 110ms. A surface opened from the keyboard (Spotlight, `/`, `@` composer menus) appears at once. Hover effects sit behind `hover-fine`, and every pressable thing has a `:active` detent (`scale(0.97)`). Every motion has a `prefers-reduced-motion` answer. Motion comes in four materials:

1. **Tactile detent.** A press, a hover, a tick. Crisp, critically damped, 140ms at most, never a bounce. Press squeezes to `scale(0.97)`.
2. **Weighted hardware.** Things with mass: the meter fills cell after cell, the knob follows your hand one to one and resists past its ends, the hold is a ten-second clock that snaps back in 160ms.
3. **Interruptible spatial transitions.** A panel arrives from where it lives (the drawer from the side via composited `transform`, a popover from its trigger) on a transition that retargets from wherever it is if you change your mind mid-flight.
4. **Quiet ambient presence.** A live ping, Liber breathing. Scale, rotate or opacity only, slow, and still under reduced motion.

## 7. Iconography and brand marks

- **Logo B1**, the tight woven bloom: six petals for Liberty (the app), three for Liber (the companion). Drawn inline in the colour of the text, never a file, never recoloured with the accent except Liber's working bloom.
- **Uniform Hugeicons iconography** (`@hugeicons/core-free-icons`, one import per icon): every UI icon renders through `@liberty/ds` named icon components on a 24 grid at stroke 1.75 with round caps and joins. `filled` keeps the same outline, except for the few solid shapes (heart, pin, play, star, stop). Never mix hand-drawn custom SVGs into controls. `ICONS.md` says how to add one.
- **Collapsed rail:** 60px wide. The Liberty logo (it opens the Liberty menu, whose first row is Expand sidebar), a short divider, Today, Inbox, Liber, Spaces, Learn, Lockdown, and Search and Settings at the bottom. No Space tiles. Bare 19px muted icons in 38px targets; the active room is a flat `#ededed` rounded square with no lift or shadow.
- **Third-party marks** (GitHub, Discord, Google, Anthropic, OpenAI, mail providers) use their official marks.

## 8. Layout and component craft

- **Alignment is the design.** Everything sits on one left edge per column. Icons align to the first line of text, not the block. Numbers right-align in tables.
- **Spacing rhythm** is Tailwind's 4px scale, used in steps that mean something: 4 inside a control, 8–12 between related things, 16–24 between groups, 48 between page sections. Never an odd value to make something fit.
- **One primary per view.** If two things look primary, one of them is wrong.
- **Density follows the task.** The sidebar rows are dense (30px) and inbox rows stay compact (32–44px). Lists everywhere read at 13px with 12px meta. Today and Learn breathe in the space between groups, not in the rows.
- **The chat reads like a document.** Your message is a pale bubble (radius 18) at the end edge. Liber's words are plain prose with no bubble, in a column no wider than 720px (`liber-chat`, shifting to a `liber-split-chat` 42% / min-420px column beside a Split View pane above the 761px `liber-split` breakpoint, with `liber-page` 1040px and `permission` 560px layout containers and `widget-two` / `widget-three` container thresholds). Thinking is one quiet line with Liber's bare mark. The composer is one white box with a plus menu, the model name and a send key; modes and the rest of the chat's actions live in menus. A widget is one white hairline container. Ordinary choice pills and onboarding chips stay iconless bare hairline pills on the canvas; the one approved `liber-v4` exception is conversational follow-up suggestions in chat (`ChipButton variant="follow-up"` with a leading `ReplyArrowIcon`) so they read as suggested replies rather than choice buttons.
- **Copy is short and plain.** Buttons are verbs ("Start", "Add to today"). Errors say what happened and what to do. No exclamation marks.
- **Empty states and onboarding are real.** Say what this place is for in one line, offer the one first action, and show nothing invented. A demo row that looks like data is a lie the person has to delete.
- **Every control** has a visible `:focus-visible` ring, is reachable and operable by keyboard, and has at least a 40px hit area on touch, grown with a pseudo-element rather than padding that moves layout.
- **Phones** (640px and below) get a bottom dock, bottom sheets and one column. Nothing scrolls sideways at 360px.

## 9. Proof

A change to the look is done when `pnpm lint` reports 0 problems (no raw colours, lengths or timings outside `tokens.css`, no lint-disable comments), `pnpm -r typecheck` is clean, `pnpm contrast` passes every gated pair at WCAG 2.1 AA and APCA (with `ink-3` checked against the 3.0:1 subtle slate floor), and the Playwright suite's screenshots changed only where the change meant them to. Look at every new image before accepting it.
