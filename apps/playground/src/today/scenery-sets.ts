import { SCENERY } from "../scenery/images";
import type { SceneryGroup } from "../scenery/images";

/** The ids of the pictures in a set, in catalogue order. */
export function IMAGE_SETS(group: SceneryGroup): readonly string[] {
  return SCENERY.filter((image) => image.group === group).map((image) => image.id);
}
