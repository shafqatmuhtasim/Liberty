# Liberty design system: component index

One list item per file in the components folder: the component name, a colon, a short
description, then the file path in backticks, for example a Button line ending in the path
of its file under `src/components`.

Outtrue's index-in-sync matches a component by its file name and drops a line whose file is
gone, so keep a line for every component and no line for a component that does not exist.
Never put another component's name in a code span inside a description: only the final path
goes in backticks.

The look is Clean v3: neutral greys (#fafafa chrome, #ededed selected, no tint), near-black ink, Inter for every word and figure
with the weight held in text roles (14px Medium menus and controls, Regular for reading), mesh tiles with glass pictographs for
identity, and Lockdown as the same room after dark (put a data-mode of lockdown on the room and every token re-binds). Motion has
four materials: tactile detent, weighted hardware, interruptible spatial transitions and quiet ambient presence.

Icons are Hugeicons (free set), one import per icon so the bundle only holds the ones used: stroke 1.75 on a 24 grid with round
caps and joins, behind src/icons/glyphs.tsx. ICONS.md at the repo root says how to add one.

- Badge: a count in a small blue pill with Inter figures and a ring in the colour of the surface under it, or a flat red square count (tone alert, shape square) for the sidebar's Inbox. `src/components/badge.tsx`
- Button: runs an action as a pill, in seven variants (a flat blue primary, a hairline secondary, ghost, plain ink text for a menu trigger, danger and two for Lockdown) and five sizes, with a leading icon, a loading state and a crisp press squeeze. `src/components/button.tsx`
- Card: one 8px white container on a crisp hairline and a 1px drop, a pale inset, or a recessed instrument well. It holds one instrument and never another box. `src/components/card.tsx`
- Check: an 18px check that fills with blue when done, whose tick materialises on a spring that never overshoots. `src/components/check.tsx`
- ChipButton: a 32px pill for a quick reply (soft) or a bare hairline follow-up or choice (line) that whitens on hover, or a flat grey way to begin (quiet), inline or as a full-width row (block). Pressed shows an ink ring, never a tick. `src/components/chip-button.tsx`
- CommandBar: cmdk in a dialog, opened by Ctrl K or Alt+Space at once, or by a click with a 40ms fade, with groups, an empty state and key hints. `src/components/command-bar.tsx`
- Composer: one white 20px box on a hairline and a single soft shadow, holding an auto-growing multiline textarea with optional inline tokens and above-context and floating command menu slots, and a bottom row for a plus menu, model, mode chips and a 32px rounded-square send or stop key. Text only, 16px on touch. `src/components/composer.tsx`
- Counter: a live number in Inter with tabular figures that tick without shifting layout, light and large for Lockdown's clock. `src/components/counter.tsx`
- Dot: a small status dot for attention, accent, positive or live, the live one with a slow ping. `src/components/dot.tsx`
- DotMatrix: a fine dot-matrix display of live activity in a recessed well, blue lit, paused under reduced motion. `src/components/dot-matrix.tsx`
- Drawer: the Liber panel that slides in from the side, or a bottom sheet you drag away on a phone, over a scrim that closes it on a tap. `src/components/drawer.tsx`
- Field: a single-line field with a recessed 3:1 outline, or the dark well you type a confession into on Lockdown's ground. `src/components/field.tsx`
- GlassGlyph: the translucent white pictographs (activity, library, responsibilities, automations, skills, life, minecraft, startup, zitemaker) that sit on a mesh tile. `src/components/glass-glyph.tsx`
- HoldButton: a button you must hold for ten seconds, with a danger fill that sweeps across while you do and snaps back if you let go early. `src/components/hold-button.tsx`
- IconButton: a 24, 30 or 32px button with only an icon and a required label, round or rounded-square (8px), with a 40px touch hit area. `src/components/icon-button.tsx`
- JewelTile: a 20 to 28px rounded mesh tile (three or four soft glows of neighbouring hues over a base, a pale inner edge, no border) holding a translucent glass pictograph, a near-white icon or a letter, for Spaces, Liber operator tools and deliverables. `src/components/jewel-tile.tsx`
- Kbd: a key cap for a shortcut, in Inter. `src/components/kbd.tsx`
- Message: one line of the conversation in Inter, Liber as plain prose with no bubble or avatar, or you in a pale 18px bubble at the end edge, with a cite chip and optional quick replies. `src/components/message.tsx`
- Mark: Liberty's six-petal or Liber's three-petal B1 bloom, drawn inline in the colour of the text, with Liber's staggered bloom for while it works. `src/components/mark.tsx`
- Meter: a recessed well of dot-screen blue cells for sleep, deep focus or a Lockdown session, with an optional needle for now. `src/components/meter.tsx`
- Monogram: a tile that stands for a space, with its letter or an icon, charcoal when current, or the space's own luminous orb. `src/components/monogram.tsx`
- NavItem: one place in the navigation as words, a 34px sidebar row (9px radius, 14px Medium) with an icon or a space's tile and a count or quiet state (the current one a flat grey fill with no border or shadow; a toggle stays filled while on), a content-width pill for Today and Inbox, or a tab with its icon over its name for a phone. `src/components/nav-item.tsx`
- Pill: a 32px glass, solid or plain pill for the banner top bar. `src/components/pill.tsx`
- Popover: a 12px white panel that grows out of its trigger in 150–180ms and leaves in 110ms, with a header row, Escape and focus return. `src/components/popover.tsx`
- Presence: Liber's avatar, the three-petal bloom, which blooms petal by petal while thinking, breathes, orbits or watches with you and never spins like a spinner. `src/components/presence.tsx`
- ProposalCard: something Liber found, with a primary and a ghost answer, folding by a layout transition into a one-line receipt with Undo. `src/components/proposal-card.tsx`
- RailItem: a 44px navigation button holding a 38px rounded square icon or logo, with tooltip, a flat grey current state and a badge slot. `src/components/rail-item.tsx`
- Receipt: a line that says what Liber did, with Undo and Redo. `src/components/receipt.tsx`
- Rows: a plain list of 44px rows divided by hairlines with no box, each with leading, title and meta slots and actions that appear over the meta on hover or focus (one more button on touch), plus a plus-and-grey-words row and an add row that turns into a text field in place. `src/components/rows.tsx`
- Ring: a conic progress ring from 0 to 100. `src/components/ring.tsx`
- Scenery: the banner across the top of a room in dark or light ink, feathered into the canvas, and the picker that chooses its picture. `src/components/scenery.tsx`
- Square: one day as a 16px square (done, skipped, slipped or none), a plain mark or, with a press handler, a button with a wide press area. `src/components/square.tsx`
- Segmented: one choice from a few, with a single crisp thumb that slides in a recessed well. `src/components/segmented.tsx`
- Select: one choice from a list, the native menu dressed in the field's recessed hairline and focus halo, with a quiet up-down caret, at 38px or a dense 32px. `src/components/select.tsx`
- SlideSwitch: Lockdown's breaker, a knurled metal knob in a black slot on a machined plate, with an ember lamp, drag and click physics and role switch. `src/components/slide-switch.tsx`
- SpaceMark: a Space as a mesh tile, a glass pictograph for a built-in Space, the first letter of its name or an icon its owner picked in near-white over a mesh built from the Space's hue. `src/components/space-mark.tsx`
- SpaceOrb: an organic luminous orb for a space, built in or at any hue. `src/components/space-orb.tsx`
- Swatch: a pressable chip of one colour token, for copying its value. `src/components/swatch.tsx`
- Switch: a machined on and off toggle, a recessed well that fills with charcoal under a lit white thumb travelling on the weighted detent, small or default, role switch. `src/components/switch.tsx`
- Tabs: a workbench row of tabs with icons, tabular counts and a needs-you point, an ink bar that slides under the open one or raised pills, edge fades when it scrolls, arrow-key navigation, a trailing slot and a paired panel. `src/components/tabs.tsx`
- Textarea: several lines of words in the field's recess and focus halo, with a label above, a hint and a tabular count below, growing with its words to a cap or filling its column as a document editor, or the dark Lockdown well. `src/components/textarea.tsx`
- TextShimmer: a short line of words with a quiet light crossing it while something is happening, still under reduced motion. `src/components/text-shimmer.tsx`
- Thought: what Liber is doing or did, as one quiet line with the bare Liber mark that opens onto the steps on a hairline rail, shimmering while it works and then saying how long it took. It retargets if you toggle it mid-flight. `src/components/thought.tsx`
- Tile: a pressable 8px raised card that firms up on hover (card), or a flat row in a hairline list that fills pale on hover (row). It eases down on press, can be picked up and dragged, and shows the one selected from its set with a crisp graphite rim (a pale ring after dark). `src/components/tile.tsx`
- Timeline: a vertical day list with a time column, a rail and a blue now row. `src/components/timeline.tsx`
- Toast: a deep charcoal message pill at the top centre with an optional action, that closes itself unless held. `src/components/toast.tsx`
- ToneTag: a 6px semantic pastel tag in neutral or one of eight readable hues for statuses, categories, skills and inline tokens. `src/components/tone-tag.tsx`
- Tooltip: a label beside a trigger, with a shared delay so neighbours open at once. `src/components/tooltip.tsx`
