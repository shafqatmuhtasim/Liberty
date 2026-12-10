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

All colour is OKLCH, in three tiers: primitives (`zinc`, `terra`, `emerald`, `obsidian`, `ember`, `red`) carry no meaning; semantic tokens say what a surface or ink is for; component tokens style one part of one control. Product code uses semantic and component tokens only.

**The surface ladder** (light to recessed):

| Token | Value | Is |
| --- | --- | --- |
| `rail` | `#FAFAFA` (zinc-50) | The sidebar |
| `canvas` / `surface` / `drawer` | `#FDFDFD` (zinc-25) | The room you work in, and the drawer beside it |
| `raised` | `#FFFFFF` | A card, a popover, the composer, the current nav row |
| `sunken` | `#F4F4F5` (zinc-100) | A pale inset: a well, a track, a hovered or selected row |

**The shell is flush.** The rail and the room meet at one 1px hairline (`shadow-flush`). There is no rounded frame around the room and no gutter of rail showing behind it. The current room in the sidebar is a white row with a hairline ring, not a tint.

**Ink** is charcoal, never black: `ink` (zinc-900) for primary text, `ink-2` for secondary, `ink-3` for muted text that still passes 4.5:1 on every surface, `ink-4` for decorative strokes only, never text. `line` and `line-2` are the hairlines (7.5% and 12% charcoal). `control-line` outlines a resting control at 3:1.

**One accent, earned.** Terracotta (`accent`, terra-700) is a live fill, a meter cell, a mirror dot, the now line. Words in that colour use `accent-text` (terra-900) for contrast. A count, a nav row, a heading or a card never carries the accent.

**Quiet emerald** (`live`, `positive`) means live or done, and only that. **Deep red** (`danger`) is for the last confirm of something that cannot be undone.

**Lockdown is night, not a theme.** `[data-mode="lockdown"]` on a room re-binds every semantic token: an obsidian ladder (obsidian-900 rail → 850 canvas → 800 raised → 700 sunken), pale obsidian ink, and ember as the one warm light where terracotta was. Components never ask which mode they are in; there are no `dark:` classes.

## 5. Materials, elevation, radii

**Hairlines first, lift second.** Separation is a 1px `line` before it is a shadow. Every lift is a crisp 1px ring plus a `0 1px 2px` contact drop: `shadow-raised` for a card, `-lifted` for its hover, `-hairline` for a ring alone. Only overlays (`-floating`: popovers, menus, Spotlight, toasts) add one short drop, `0 4px 12px -4px` at most. Nothing blurs wider. In Lockdown a lift is a pale outline and a tight black drop: no lit top edge and no glow, except the one ember lamp.

**Flat rows first, cards second.** A list is hairline rows on the canvas (`border-t border-line`, the first row bare) that fill `sunken` under the pointer, set in 13px with 12px meta. A card earns its place by holding one instrument: a widget in the chat, a form, a sealed message. One container never holds another box: inside a card, groups are split by a hairline, not nested in a pale inset. A panel with nothing in it says so in one quiet line on the canvas; it is never an empty box. Placeholder slots (numbered "1, 2, 3" boxes waiting to be filled) are never drawn.

**Materials are where touch lives.** Texture exists only inside a material, never as a page overlay.

- `material-charcoal`: the bevelled primary pill. Near-black top-to-bottom gradient, a light top edge, a crisp press squeeze.
- `material-well`: a recessed cup for a meter, a segmented track, a clock. Inner shadow from above, a white lip below.
- `material-tile`: a soft raised tile for a monogram or a key.
- Hardware: the dot-matrix display (terracotta-lit cells in a well), the slide switch (a knurled knob in a black slot on a machined plate, with an ember lamp), the meter's dot-screen cells and needle.

**Concentric radii.** Outer radius = inner radius + the padding between them.

| px | Token | Is |
| --- | --- | --- |
| 6 | `rounded-2xs` | A control: a nav row, a menu item, a key cap, a square icon button, the send key |
| 8 | `rounded-xs` | A container: a card, a widget, a field, a message bubble, a tile |
| 12 | `rounded-sm` | The composer, a popover, Spotlight, a block-width follow-up row |
| 14 | `rounded-md` | A well or an inset |
| 16–28 | `rounded-lg` … `rounded-3xl` | The phone dock and bottom sheets, the Today scenery, and nothing else |

Buttons, pills, checks, badges and thumbs are fully round.

## 6. Motion

Animate `transform` and `opacity` (plus `clip-path` and `filter` where a component says so). Never `transition: all`, never `ease-in` on a surface that answers you, never from `scale(0)`. Exits are shorter than entrances: a popover grows from its trigger (Radix's transform origin) in 150–180ms and leaves in 110ms. A surface opened from the keyboard (Spotlight, a shortcut menu) appears at once. Liber's Thought opens and closes on a transition that retargets mid-flight. Hover effects sit behind `hover-fine`, and every pressable thing has a `:active` detent. Every motion has a `prefers-reduced-motion` answer. Motion comes in four materials:

1. **Tactile detent.** A press, a hover, a tick. Crisp, critically damped, 140ms at most, never a bounce. Press squeezes to `scale(0.97)`.
2. **Weighted hardware.** Things with mass: the meter fills cell after cell, the knob follows your hand one to one and resists past its ends, the hold is a ten-second clock that snaps back in 160ms.
3. **Interruptible spatial transitions.** A panel arrives from where it lives (the drawer from the side, a popover from its trigger) on a transition that retargets from wherever it is if you change your mind mid-flight.
4. **Quiet ambient presence.** A live ping, Liber breathing, a scene fading in. Scale, rotate or opacity only, slow, and still under reduced motion.

## 7. Iconography and brand marks

- **Logo B1**, the tight woven bloom: six petals for Liberty (the app), three for Liber (the companion). Drawn inline in the colour of the text, never a file, never recoloured with the accent except Liber's working bloom.
- **The icon set is drawn for Liberty** (`ICONS.md`): 55 icons on a 20px grid, a 1.5 stroke matched to Inter Medium, round ends, soft 20% corners, one tone (`currentColor`). The six rooms (today, spaces, learn, inbox, lockdown, settings) each have a solid twin for the room you are in. The spark leans like B1's petals and is Liber's alone. Import named components (`TodayIcon`, `SearchIcon`) from `@liberty/ds`, or `LibertyIcon` by name when the icon is data.
- **Icons sit beside words, not instead of them**, except in a 34px icon button, which always carries a label for screen readers. An icon takes its colour from the text around it.
- **A Space is its letter.** `SpaceMark` shows the first letter of the Space's name in a soft squircle tinted with the Space's hue, or one of eight icons its owner picks (code, cube, rocket, heart, globe, terminal, layers, star). The Space you are in is charcoal. The luminous orb remains for Lockdown, where a Space you are not working in drains and dims.
- Third-party marks (GitHub, Discord, Google, mail providers) are their official logos, never redrawn.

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
