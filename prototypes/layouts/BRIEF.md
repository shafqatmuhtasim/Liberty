> Archived: these layouts were explored and rejected. The old prototype this brief points to is gone; its data now lives in `apps/playground/src/today/data.ts`.

# Liberty home layouts: shared brief

These are three prototypes of Liberty's home screen, **Today**. Each one uses a different layout idea. All three share exactly this visual system, so the owner compares layouts, not styles. They are throwaway explorations, not design-system code.

## Skills to follow (load every one before designing)
Invoke each of these with the Skill tool **before writing any code**, and follow them throughout. Where a skill disagrees with this brief, this brief wins (palette, softness, type).
- `emil-design-eng`: component polish, animation decisions, the invisible details.
- `tactile-design`: tactile, layered, quiet product UI; hierarchy, primary versus secondary.
- `apple-design`: fluid physical motion, springs, interruptible transitions, materials and depth.
- `better-ui`: concentric radii, shadows over borders, optical alignment, icon states.
- `better-layout`: grouping, alignment, reading order, negative space, breakpoints.
- `unslop-ui`: run it on your finished page with `--surface` as the final pass. No eyebrow labels, decorative numbering, subtitle reflex, fake status pills, arrow glyphs on buttons, or edge accent stripes.

## What Today is
Liberty is a personal operating system for one person. They run an agency (Zitemaker), build Minecraft plugins (VaultShop), are exploring a startup, and are trying to sleep more. Liber is the AI companion. **Today is an overview:** the whole day at a glance. It shows the plan for the energy you have, the timeline, what your coding agents are doing, what wants you (signals), and Liber.

All copy, plan data, timeline, signals, micro-tasks, boards and Liber's lines are in `prototypes/today/src/data.js`. **Use that copy word for word.** The energy switch (Low battery / Normal / Full send) must reshape the plan and the line under the greeting exactly as `PLAN`, `PRIORITIES` and `ENERGY_LINE` say.

## Visual system (hard rules)
**Palette: Riso.** Two inks on paper, like a risograph print.
| Role | Value |
|---|---|
| Brand ink: buttons, checks, active, links | `#0d47ff` cobalt |
| Body text | `#0a1a5c` deep cobalt |
| Secondary text | `#2e3f8c` |
| Muted text (still ≥ 4.5:1) | `#5565a6` |
| Second ink: attention dots, highlights, the Lockdown accent | `#ff3d8b` fluoro pink. **Fill only, never text.** On a pink fill, use `#0a1a5c` text. Where pink must be text, use `#c4135a`. |
| Tints | `#e8edff` (fills, secondary buttons, tracks), `#f2f5ff` (Liber bubbles, wells) |
| Paper | `#f7f7f4` panels and page, `#ecece8` canvas behind, `#ffffff` raised cards |

There is no black, no grey UI text, and no default green, amber or red. "Done" and "positive" are cobalt. "Needs you" is pink.

**Softness: Soft.** Open `prototypes/layouts/reference-soft.html` (the "Soft" section) and match it exactly:
- Shapes: pill buttons 38px tall, cards with 20px corners, panels with 26px corners, monogram tiles 38px with 13px corners.
- **No outlines.** Shapes come from white on paper, tinted fills, and soft cobalt-tinted shadows: `0 1px 2px rgb(10 26 92 / .05), 0 6px 18px -6px rgb(13 71 255 / .12)`.
- Body text is 15px; meta text is 13px.
- Round checks are 22px, with a 1.75px `#b3bfeb` ring that fills cobalt when ticked.

**Type: Inter** for everything, loaded from Google Fonts with `cv11` and `ss01` on. Use the owner's serif **only** for the big room greeting ("Good morning."), from `packages/ds/src/assets/fonts/serif-display-regular.woff2`. **Liber speaks in Inter inside soft `#f2f5ff` bubbles**, never in serif. Live counters (agent elapsed `03:15`, focus timer) use Geist Pixel, from `packages/ds/src/assets/fonts/geist-pixel.woff2`. No italics anywhere.

**Brand marks:** these live in `assets/brand/`.
- `liberty-mark-faceted.svg` is the app mark (rail or header).
- `liber-mark-cobalt.svg` is Liber's avatar, on a white circle.
- Never put either on a black tile, and never use crops of scenery pictures as icons.

**Spaces:** each space is a letter tile showing its first letter: **Z**itemaker, **M**inecraft, **S**tartup, **L**ife. The current space is solid cobalt with a white letter; the others are `#e8edff` with a cobalt letter. Learn, Inbox and Lockdown use Phosphor-style line icons (regular weight). Inline SVG is fine.

**Scenery:** pictures are in `apps/playground/src/scenery/`. Today's is `natural-falls.webp`, at 68% vertical position. Text over a picture must stay legible: use a soft dark floor gradient under white text, or keep the text off the picture.

**Motion:** use `ease-out` `cubic-bezier(.23,1,.32,1)` and keep it under 300ms. Buttons scale to 0.96 while pressed. Animate only transform and opacity. Provide a `prefers-reduced-motion` fallback.

**Quality bar:** design Twitter should screenshot it. It must be calm, precise and soft, and must not look like Claude, Linear or a generic SaaS dashboard. Desktop is 1440×900. At 390px wide it must still work: no sideways scroll, and things stack sensibly.

## What to deliver (per prototype)
- `prototypes/layouts/<name>/index.html`: one self-contained page (inline CSS and JS; it may reference the fonts, marks and scenery images above by relative path). It must work when opened from disk.
- It must actually work:
  - energy reshapes the plan;
  - checks tick and update the "x of 3 done" count;
  - the agent counter ticks;
  - Liber can be opened or reached, and sending a message shows a short thinking state (Liber's mark gently pulsing, never a spinner) followed by a reply.
  - Signals can be marked Done.
- `prototypes/layouts/<name>/shots/desktop.png` at 1440×900 and `shots/phone.png` at 390×844. Take them with Playwright, using the installed Chrome (`channel: "chrome"`); `@playwright/test` is available under `apps/playground`. Look at your own screenshots and fix anything that looks off before you finish.
