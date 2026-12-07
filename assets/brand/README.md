# Liberty & Liber: brand assets

The locked mark is **B1, Tight Woven Bloom**. Liberty is the six-petal bloom, Liber the three-petal companion. Both share one petal drawn on a 64 × 64 grid and rotated about (32, 32). The source drawings are `docs/design/explorations/b1-liberty.svg` and `b1-liber.svg`.

The icons are calm obsidian with a chalk bloom. There is no cobalt, no rainbow and no faceting. Liber's icon and avatar add one soft ember glow at the bottom edge, the same ember as the accent in Study 1 v2.

## Vectors (`assets/brand/`)

| File | Use for |
| --- | --- |
| `liberty-mark-mono.svg` | The six-petal mark in `currentColor`: top bar, rail, inline wordmarks, tray. Inline it so it takes the text colour. |
| `liber-mark-mono.svg` | The three-petal mark in `currentColor`: Liber message gutter, thinking indicator, shortcuts. |
| `liberty-app-icon.svg` | Liberty app icon: squircle, obsidian, chalk bloom, soft drop, fine rim. 1024 viewBox. |
| `liber-app-icon.svg` | Liber app icon: the same squircle with a soft luminous orb and ember glow behind the bloom. |
| `liber-avatar.svg` | Liber's circular avatar: the whole circle is the orb. Chat headers, notifications, the Lockdown drawer. |

The squircle is a superellipse (exponent 5). The bloom gradient is painted through a mask so it runs across the whole bloom, not petal by petal.

## Raster exports (`assets/brand/exports/`)

- `liberty-icon-{16,32,48,64,180,256,512,1024}.png` and `liber-icon-{16,32,48,64,180,256,512,1024}.png`: transparent corners.
- `liber-avatar-{64,128,512}.png`: transparent outside the circle.
- `liberty.ico` and `liber.ico`: 16, 32, 48 and 256 px, PNG-compressed entries.

Rendered at 48 px and under (avatar: 128 px and under), the art switches to a small variant: the bloom grows about 15% and the rim, drop shadow and Liber's inner orb are dropped, so the silhouette stays crisp.

## Where else it lands

- `apps/playground/public/favicon.svg`: Liberty app icon, small variant.
- `apps/playground/public/apple-touch-icon.png`: 180 px, opaque full-bleed square (iOS rounds the corners itself).
- `packages/ds/src/assets/brand/`:
  - `liberty-mark-mono.svg` and `liber-mark-mono.svg`: the flat marks.
  - `liberty-mark-ink.svg`: the bloom in obsidian ink, self-contained for `<img>` use on light surfaces, because `currentColor` does not reach into an `<img>`.
  - `liberty-mark-faceted.svg`: an identical copy of the ink mark, kept only because `components/mark.tsx` still imports that name. Delete it once `mark.tsx` points at `liberty-mark-ink.svg`.

## Rebuilding

```
node assets/brand/build.mjs
```

`build.mjs` is the source of truth. It writes every file above, plus the playground favicon and touch icon, from the B1 petals. It needs Chrome and the Playwright in `apps/playground`. Edit the palette or sizes there, never the generated files.
