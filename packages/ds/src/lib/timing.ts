/**
 * Timings that behaviour (not a stylesheet) needs. They mirror the duration tokens in
 * styles/tokens.css, the one place timings are decided: change both together.
 */

/** How long a pointer rests on a trigger before the first tooltip opens, in milliseconds. */
export const TOOLTIP_DELAY = 260;

/** After a tooltip closes, the next one opens with no delay for this long, in milliseconds. */
export const TOOLTIP_SKIP_WINDOW = 400;

/** How long a toast stays when nothing holds it, in milliseconds. */
export const TOAST_DURATION = 4200;

/** How long a surface that is leaving stays mounted so its exit transition can finish, in milliseconds. */
export const EXIT_MS = 150;

/** The window under which the Liber drawer is a bottom sheet. Mirrors --breakpoint-sheet. */
export const SHEET_QUERY = "(max-width: 640px)";

/** A sheet is let go of past this share of its height, counting where its release velocity carries it. */
export const SHEET_DISMISS_SHARE = 0.3;

/** Pixels of the sheet's height over which a pull upward resists, for the rubber band. */
export const SHEET_STRETCH = 80;

/** How long a HoldButton must be held before it confirms by default, in milliseconds. Mirrors --transition-duration-hold. */
export const HOLD_MS = 10000;
