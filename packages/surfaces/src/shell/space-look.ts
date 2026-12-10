import type { SpaceIconName, SpaceName, SpaceOrbSpec } from "@liberty/ds";
import type { Item } from "@liberty/domain";

const BUILT_IN: readonly SpaceName[] = ["zitemaker", "minecraft", "startup", "life"];

/** A built-in space wears its own orb; any other wears its accent hue. */
export function orbOf(space: Item<"space"> | undefined): SpaceOrbSpec {
  if (!space) return 30;
  const name = space.fields.name.trim().toLowerCase();
  return BUILT_IN.find((each) => each === name) ?? space.fields.accentHue;
}

/** The hue a Space's mark is tinted with: the same spec its orb wears, so the two always agree. */
export const spaceHue = orbOf;

/** The icon a Space's owner picked, or undefined for its first letter. */
export function spaceIcon(space: Item<"space"> | undefined): SpaceIconName | undefined {
  return space?.fields.icon ?? undefined;
}

/** The hues a new Space can wear, spaced around the wheel so no two read alike. */
export const SPACE_HUES: readonly { readonly name: string; readonly hue: number }[] = [
  { name: "Clay", hue: 40 },
  { name: "Ochre", hue: 80 },
  { name: "Moss", hue: 135 },
  { name: "Teal", hue: 190 },
  { name: "Slate", hue: 240 },
  { name: "Iris", hue: 285 },
  { name: "Rose", hue: 340 },
];
