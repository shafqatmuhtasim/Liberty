# Liberty design system: component index

One list item per file in the components folder: the component name, a colon, a short
description, then the file path in backticks, for example a Button line ending in the path
of its file under `src/components`.

Outtrue's index-in-sync matches a component by its file name and drops a line whose file is
gone, so keep a line for every component and no line for a component that does not exist.
Never put another component's name in a code span inside a description: only the final path
goes in backticks.

- Badge: a count in a small pink pill with ink type, and a ring in the colour of the surface under it. `src/components/badge.tsx`
- Button: runs an action as a pill, in six variants and five sizes, with a leading icon, a loading state and a press shrink. `src/components/button.tsx`
- Card: a raised white card or a pale inset well with concentric corners, no outline. `src/components/card.tsx`
- Check: a round 22px check, cobalt when done, whose white tick arrives on a spring that never overshoots. `src/components/check.tsx`
- ChipButton: a 32px pale cobalt pill for a quick reply, deepened on hover and shrunk on press. `src/components/chip-button.tsx`
- CommandBar: cmdk in a dialog, opened by Ctrl K or Alt+Space at once, or by a click with a short lift, with groups, an empty state and key hints. `src/components/command-bar.tsx`
- Composer: a text field, a voice toggle and a send button in one bar, with a live waveform while listening. `src/components/composer.tsx`
- Counter: a live number in Geist Pixel with tabular figures that tick without shifting layout. `src/components/counter.tsx`
- Dot: a small status dot for attention, accent, positive or live. `src/components/dot.tsx`
- Drawer: the Liber panel that slides in from the side, or a bottom sheet you drag away on a phone, over a scrim that closes it on a tap. `src/components/drawer.tsx`
- Field: a single-line pill field with a 3:1 ring, or pale on Lockdown's dark ground. `src/components/field.tsx`
- HoldButton: a button you must hold for five seconds, with a danger fill that sweeps across while you do. `src/components/hold-button.tsx`
- IconButton: a 34px button with only an icon and a required label. `src/components/icon-button.tsx`
- Kbd: a key cap for a shortcut. `src/components/kbd.tsx`
- Message: one line of the conversation in Inter, Liber in a pale bubble or you in a cobalt one, with optional quick replies. `src/components/message.tsx`
- Mark: Liberty's or Liber's brand mark in the colour of the text, or Liberty's faceted app mark. `src/components/mark.tsx`
- Monogram: a tile that stands for a space, with its letter or an icon, solid cobalt when current. `src/components/monogram.tsx`
- Pill: a 36px glass, solid or plain pill for the banner top bar. `src/components/pill.tsx`
- Popover: a panel that grows out of its trigger, with a header row, Escape and focus return. `src/components/popover.tsx`
- Presence: Liber's avatar, which shows Liber idle, thinking, listening or done, never as a spinner. `src/components/presence.tsx`
- ProposalCard: something Liber found, with a primary and a ghost answer, collapsing to one line with Undo. `src/components/proposal-card.tsx`
- RailItem: a 44px navigation button holding a 38px tile, with tooltip, current state and a badge slot. `src/components/rail-item.tsx`
- Receipt: a line that says what Liber did, with Undo and Redo. `src/components/receipt.tsx`
- Ring: a conic progress ring from 0 to 100. `src/components/ring.tsx`
- Scenery: the banner across the top of a room in dark or light ink, and the picker that chooses its picture. `src/components/scenery.tsx`
- Segmented: one choice from a few, with a single thumb that slides. `src/components/segmented.tsx`
- Swatch: a pressable chip of one colour token, for copying its value. `src/components/swatch.tsx`
- Thought: a quiet pill that says how long Liber thought, with Liber's avatar. `src/components/thought.tsx`
- Tile: a pressable raised card that lifts on hover, shrinks on press and can be picked up and dragged. `src/components/tile.tsx`
- Timeline: a vertical day list with a time column, a rail and a blue now row. `src/components/timeline.tsx`
- Toast: a deep cobalt message pill at the top centre with an optional action, that closes itself unless held. `src/components/toast.tsx`
- Tooltip: a label beside a trigger, with a shared delay so neighbours open at once. `src/components/tooltip.tsx`
