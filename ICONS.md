# Liberty icons

Liberty's icons are [Hugeicons](https://hugeicons.com) (the free set, MIT), drawn as outlines on a 24 grid at stroke 1.75 with round caps and joins. Nothing is redrawn: `packages/ds/src/icons/glyphs.tsx` maps Liberty's own icon names to Hugeicons and wraps each one in `IconProps`.

## Rules

- Stroke is 1.75 everywhere, set by `icon()` in `src/icons/glyph.tsx`; never scale or override it per call. `bold` (2.6) is for a tick on a small control, nothing else.
- One import per icon (`@hugeicons/core-free-icons/Home03Icon`), never the package root, so a build only carries the icons it uses.
- `filled` keeps the same outline. Only the solid ones (heart, pin, play, star, stop: `FILLABLE_ICON_NAMES`) fill with `currentColor`.
- Colour is `currentColor`; size comes from the `size` prop, then `IconScale`, then 20.
- Every icon takes a `label` or is hidden from assistive technology; a button or row names itself.
- Brand marks (`Mark`) are not icons and do not come from this set.

## Add an icon

1. Find it in the free set and look at it beside its neighbours (a contact sheet of the candidates, not one at a time). Prefer the plain outline over a decorated one.
2. In `glyphs.tsx` add the import (aliased `Huge<Name>`), then `export const FooIcon = icon("foo", HugeFoo)`, and add `foo: FooIcon` to `ICONS`.
3. Add the name to `ROOM_ICON_NAMES` or `SPACE_ICON_NAMES` only if a room or a Space may pick it.
4. Pass `true` as the third argument of `icon()` only for a shape that reads as solid when filled.

Pictographs on Space tiles are not icons: they are the translucent `GlassGlyph` shapes in `src/components/glass-glyph.tsx`.
