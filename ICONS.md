# Liberty icons

The spec for every icon Liberty draws. A new icon starts here, is drawn with the pipeline below, is looked at on a contact sheet beside its neighbours, and ships as an SVG in `packages/ds/src/icons/svg/`. `pnpm --filter @liberty/ds icons` turns those files into the React components in `src/icons/glyphs.tsx`; never edit that file by hand.

## Origin

Asked for: a bespoke set replacing Phosphor's stock outlines, soft-geometric precision, round ends, a solid twin for every room, and a spark that echoes Logo B1. Taken from the product: the weight from Inter Medium at 14–15px beside the icons, the corners from the zinc controls (a 34px nav row rounds 8px, about a quarter), the single-tone construction from a UI that has one accent and hairlines, and the one organic curve from B1's woven petal.

## Rules

All values in viewBox units. At 20px one unit is one display pixel.

| Trait | Value |
| --- | --- |
| Canvas | `viewBox="0 0 20 20"`. Live area 2–18 (16×16), measured to the outer edge of the stroke. Points (a star, a spark, an arrowhead's round join) may reach 1.75. |
| Grid | Outer contours sit with their centreline 0.75 inside a whole pixel (2.75, 3.75, 16.25, 17.25), so the outside edge of a 1.5 stroke lands on the pixel grid. Horizontal and vertical lines that are not the outline sit on n.25 or n.75 for one crisp edge (the plus at 9.75, list rows at 5.25 / 9.75 / 14.25). Strokes on a mirror axis stay on 10 (a keyhole, a mic stem, a clock hand): symmetry wins there. |
| View | Straight on. No perspective, except the cube, which is a true isometric hexagon. |
| Construction | Outline: stroked paths, `stroke-width="1.5"`. Solid twin: one filled `fill-rule="evenodd"` path, made by booleans. |
| Weight | 1.5, uniform, never scaled in CSS or props. |
| Ends and corners | Round caps and round joins everywhere. Container corners r 2.5 at the centreline (outer 3.25, inner 1.75): about 20% of the box, the share a nav row rounds. Small parts r 1.5–1.75 (the spaces cells, the archive lid). The pin, zap, play, send and cube keep sharp polygon corners softened only by the round join. |
| Keyshapes | Landscape box 2.75–17.25 × 3.75–16.25. Circle r 7.25 at 10,10 (edges exactly 2–18; circles are not enlarged further because the box already sits 1 px in from the top and bottom). Portrait page 4.75–15.25 × 2.75–17.25. Square cell 5.5 at r 1.75. |
| Optical centre | Mass-centred: the play triangle sits 0.5 right of the geometric centre, the star's centre is 10.6, the today sunrise sits low so rays and ground balance. |
| Line quality | Exact geometry, computed, never eyeballed. |
| Tones | One: `currentColor`. No secondary opacity in this set. |
| Negative space | Details are drawn lines inside a body. In a solid twin they become cuts at the stroke width (1.5) or holes. Minimum gap between two strokes' edges: 1.5 (1.25 tolerated in two places: the image sun to the frame, the link bar to its loops at 45°). |
| Detail | At most three inner details per icon (doc: fold and two lines; trash: lid, handle, two ribs). |
| Fill | Outline files keep the body fillable: the body path has no `fill`, lines carry `fill="none"`, dots carry `fill="currentColor" stroke="none"`. The product does not fill bodies with CSS; it swaps to the drawn solid twin (`filled`). |
| Modifiers | None yet. When one is needed: a 7-unit badge centred at 15,15, with a 1.5 gap cut out of the base. |
| Signature | Soft round geometry with exactly one organic curve family, B1's: the spark's points each have one steep side and one gentle side (the same curve turned a quarter, never mirrored), so they lean like the woven petals; the flag, the book pages and the shield shoulders use the same soft S-curve. |

## Pipeline

The source geometry lives in a throwaway script; this is the part every icon goes through. Run with `paper@0.12.18` and `paperjs-offset@1.0.8` installed in a temp folder.

```js
const paper = require("paper");
const { PaperOffset } = require("paperjs-offset");
paper.setup(new paper.Size(20, 20));

const W = 1.5, HALF = W / 2;
const r2 = (n) => Math.round(n * 100) / 100;
const fmt = (d) => d.replace(/-?\d*\.?\d+(e-?\d+)?/g, (n) => String(r2(Number(n))));
const ROOT = `xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="20" height="20"`;

// An icon is { body: [d], line: [d], dot: [[cx, cy, r]], twin?: { solidOnly?, lineOnly?, cut?, hole? } }.
function outline(icon) {
  const parts = [];
  for (const d of icon.body ?? []) parts.push(`<path d="${fmt(d)}"/>`);
  for (const d of icon.line ?? []) parts.push(`<path d="${fmt(d)}" fill="none"/>`);
  for (const [cx, cy, r] of icon.dot ?? []) parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" stroke="none"/>`);
  return `<svg ${ROOT} fill="none" stroke="currentColor" stroke-width="${W}" stroke-linecap="round" stroke-linejoin="round">\n  ${parts.join("\n  ")}\n</svg>\n`;
}

const pieces = (d) => { const item = paper.PathItem.create(d); return item.children ? [...item.children] : [item]; };
const unite = (items) => items.reduce((a, b) => (a ? a.unite(b, { insert: false }) : b), null);
// A two-point line becomes one capsule path; paperjs-offset misdraws short diagonal lines.
function capsule(p) {
  const a = p.firstSegment.point, b = p.lastSegment.point;
  const d = b.subtract(a).normalize(HALF), n = d.rotate(90);
  const c = new paper.Path({ insert: false });
  c.moveTo(a.add(n)); c.lineTo(b.add(n)); c.arcTo(b.add(d), b.subtract(n));
  c.lineTo(a.subtract(n)); c.arcTo(a.subtract(d), a.add(n)); c.closePath();
  return c;
}
const strokeOne = (p) => (!p.closed && p.segments.length === 2 && p.curves[0].isStraight()
  ? capsule(p) : PaperOffset.offsetStroke(p, HALF, { cap: "round", join: "round", insert: false }));
const strokeArea = (d) => unite(pieces(d).map(strokeOne));
const fillArea = (d) => unite(pieces(d).map((p) => { const c = p.clone({ insert: false }); c.closed = true; return unite([c, strokeOne(p)]); }));

// Solid twin: bodies filled out to the stroke's outer edge, lines outlined, then cuts (a line at
// stroke width) and holes removed. One even-odd path: no ids, so two copies on a page never collide.
function solid(icon) {
  const t = icon.twin;
  const solids = t.solidOnly ?? icon.body ?? [];
  const lines = t.lineOnly ?? (t.solidOnly ? [] : icon.line ?? []);
  const dots = t.solidOnly ? [] : (icon.dot ?? []).map(([cx, cy, r]) => fillArea(circ(cx, cy, r - HALF)));
  let area = unite([...solids.map(fillArea), ...lines.map(strokeArea), ...dots].filter(Boolean));
  for (const d of t.cut ?? []) area = area.subtract(strokeArea(d), { insert: false });
  for (const d of t.hole ?? []) area = area.subtract(paper.PathItem.create(d), { insert: false });
  return `<svg ${ROOT} fill="currentColor">\n  <path fill-rule="evenodd" d="${fmt(area.pathData)}"/>\n</svg>\n`;
}
```

## Sizes

- Drawn once, at 20px: the sidebar rows, rail tiles, the 38px Space tile, empty states. Every gap is tested at 20.
- Shown from the same drawing at 15–18px (tabs 15–16, icon buttons 18, the composer's send 17, button icons 14–17). Below 20 the stroke thins in proportion (1.35 at 18, 1.2 at 16); that range holds.
- Not yet drawn: a 12px set for the tiny bold glyphs (the Check tick, Thought's check and caret, the proposal card's plus and cross, the receipt tick, all 8–12px). They stay on Phosphor bold until they get their own 12-unit drawings; a 20-unit drawing at 12px would fall to a 0.9 stroke.

## Shared parts

```js
const rr = (x0, y0, x1, y1, r) => `M${x0 + r} ${y0} H${x1 - r} A${r} ${r} 0 0 1 ${x1} ${y0 + r} V${y1 - r} A${r} ${r} 0 0 1 ${x1 - r} ${y1} H${x0 + r} A${r} ${r} 0 0 1 ${x0} ${y1 - r} V${y0 + r} A${r} ${r} 0 0 1 ${x0 + r} ${y0} Z`;
const circ = (cx, cy, r) => `M${cx - r} ${cy} A${r} ${r} 0 1 1 ${cx + r} ${cy} A${r} ${r} 0 1 1 ${cx - r} ${cy} Z`;

const BOX = rr(2.75, 3.75, 17.25, 16.25, 2.5);   // inbox, sidebar, calendar, kanban, terminal, image
const CIRCLE = circ(10, 10, 7.25);               // check-circle, clock, globe
const SHIELD = "M10 2.75 C11.9 3.95 13.9 4.6 16.25 4.75 V9.5 C16.25 13.25 13.75 15.9 10 17.25 C6.25 15.9 3.75 13.25 3.75 9.5 V4.75 C6.1 4.6 8.1 3.95 10 2.75 Z"; // shield, shield-alert
// spark: base curve from the top point to the right point, turned a quarter four times (R 7.25 about 10,10)
const SPARK_SIDE = [[0, -7.25], [0.45, -2.35], [3.7, -0.85], [7.25, 0]];
// gear: 6 teeth, tip R 7.25 ±13°, root r 5.25 inset 16° from each tooth, hub r 2.25 (hole r 2.5 in the twin)
// refresh: arc r 5.75 about 10,10.75 from 0° clockwise to −90°, a 2.25 chevron head at the end; reset is its mirror
```

## Decisions

- **Solid twins are drawn, not CSS fills.** The brief asked for a balanced solid state per room; a CSS `fill` on the outline would bury inner details (the inbox notch, the keyhole). The twin cuts them out instead.
- **Twins for:** the six rooms, check-circle, shield, shield-alert, pin, play, stop, zap, heart, star, spark. Others have no filled state on purpose; `filled` on them is ignored.
- **Settings is a gear, not sliders.** Sliders is its own icon (filters and tuning); the room needs the convention everyone already reads.
- **Today is a sunrise over a horizon with a ground line**, not a calendar: the calendar icon is for dates; the room is the day.
- **Learn is an open book with soft page curves**, not a graduation cap.
- **Spaces is three soft cells and one circle**: the circle is the Space you are in, and keeps it from reading as a generic app grid.
- **The spark leans.** A mirrored four-point sparkle is everyone's AI icon; the quarter-turned asymmetric side is the B1 echo.
- **Refresh and reset share one drawing**, mirrored. Undo is a separate hooked arrow, for stepping back one action.
- **paperjs-offset is not used on two-point lines.** It drew a star-shaped artefact on the 315° ray of today's twin; capsules fixed it.
- **Brand marks (GitHub, Discord, Google, mail providers) stay out of the set.** Use their official marks.
- **Icons take their colour from the parent's text.** A product caller cannot set a colour class on an icon (the design-system lint allows layout only); colour the row, button or span around it.
- **Space identity moved from the orb to `SpaceMark`.** The letter or a picked icon in a tinted squircle reads at 20px and in a list; the orb stays for Lockdown's dimming and keeps its export.

## Neighbours

Render a new icon beside `inbox`, `search` and `spark` (and `lockdown` for anything solid). Contact sheets: `node <draw-icons>/scripts/sheet.mjs out.png 20 [--dark] <files…>`.
