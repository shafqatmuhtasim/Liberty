# Clean v3 (approved 2026-12-12)

The look the owner approved. `index.html` is the target at real size (1440x900, switch Liber/Today at the bottom);
`liber.png` and `today.png` are its screenshots at 1.5x. `source.mjs` is the readable source: the CSS values, the
mesh gradients and the glass glyphs are all in it. Chats, scores and habit history in it are sample content: never ship them.

1. Pure neutral greys. Chrome `#fafafa`, pane white, selected `#ededed`, hover `#f3f3f3`.
2. Menu and control text is 14px Medium in a softer grey. Reading text stays Regular.
3. Round Hugeicons (free, stroke rounded) at 18px, stroke 1.75 on a 24 grid. The active row changes ink and ground, not icon style.
4. Colour tiles are mesh gradients: three or four soft glows of neighbouring hues with a translucent glass glyph.
   They appear in one sidebar list per screen and nowhere else: never in rows, headers or cards.
5. Lists are plain rows with hairline dividers, not cards.
6. Only main actions show at rest. Pin, snooze and archive appear on hover or focus, and in a row menu on touch.
7. Dates read as Today, Tomorrow, Mon.
8. On Today the energy picker and check-in live inside Plan day, scenery lives in the Liberty menu, and "While you wait" is gone.
9. Existing motion is kept.

## Accent (chosen 2026-12-12)

Blue, `#2563eb`. The pictures here were made before it, so they show black where the app is now blue.

- Blue: the logo tile, the main button and send, the icon of the page you are on, ticks, habits, links, "Now", your chat bubble (palest tint) and Liber’s mark.
- Orange: due today or waiting on you. Red: overdue, urgent or delete.
- Mesh colours stay on Spaces and Liber’s tools only.
- Never on headings, borders or large backgrounds. Lockdown keeps its ember.
