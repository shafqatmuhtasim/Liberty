import type { SpaceName, SpaceOrbSpec } from "@liberty/ds";
import type { Item } from "@liberty/domain";

const BUILT_IN: readonly SpaceName[] = ["zitemaker", "minecraft", "startup", "life"];

/** A built-in space wears its own orb; any other wears its accent hue. */
export function orbOf(space: Item<"space"> | undefined): SpaceOrbSpec {
  if (!space) return 30;
  const name = space.fields.name.trim().toLowerCase();
  return BUILT_IN.find((each) => each === name) ?? space.fields.accentHue;
}
