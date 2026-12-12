import { ICONS } from "./glyphs";
import type { IconName } from "./glyphs";
import type { IconProps } from "./glyph";

export * from "./glyphs";
export { IconScale, useIconSize } from "./glyph";
export type { IconComponent, IconProps } from "./glyph";

export interface LibertyIconProps extends IconProps {
  /** Which drawn icon. Prefer the named export (TodayIcon, SearchIcon…) where the icon is fixed: it tree-shakes. */
  name: IconName;
}

/** An icon chosen by name at run time, for a room, a Space or a setting stored as data. */
export function LibertyIcon({ name, ...props }: LibertyIconProps) {
  const Glyph = ICONS[name];
  return <Glyph {...props} />;
}
