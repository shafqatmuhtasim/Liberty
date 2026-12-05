import type { SceneryGroup as PickerGroup } from "@liberty/ds";
import cabin from "./natural-cabin.webp";
import falls from "./natural-falls.webp";
import oasis from "./natural-oasis.webp";
import needle from "./halftone-needle.webp";
import peak from "./halftone-peak.webp";
import tower from "./halftone-tower.webp";
import ember from "./mesh-ember.webp";
import moss from "./mesh-moss.webp";
import night from "./mesh-night.webp";
import sky from "./mesh-sky.webp";
import fallsBlur from "./natural-falls.blur.jpg";
import cabinBlur from "./natural-cabin.blur.jpg";
import oasisBlur from "./natural-oasis.blur.jpg";
import needleBlur from "./halftone-needle.blur.jpg";
import peakBlur from "./halftone-peak.blur.jpg";
import towerBlur from "./halftone-tower.blur.jpg";
import emberBlur from "./mesh-ember.blur.jpg";
import mossBlur from "./mesh-moss.blur.jpg";
import nightBlur from "./mesh-night.blur.jpg";
import skyBlur from "./mesh-sky.blur.jpg";

export type SceneryGroup = "Natural" | "Halftone" | "Gradient";

/** dark: the image melts into the surface under dark text. light: a crisp window with white text. */
export type SceneryInk = "dark" | "light";

export interface SceneryImage {
  id: string;
  name: string;
  group: SceneryGroup;
  ink: SceneryInk;
  src: string;
  /** A small blurred copy, shown while the picture loads. */
  blur: string;
  /** Where the thumbnail crops the picture. The halftone pictures keep their subject low and to the right. */
  thumb: string;
  /** Vertical position of the banner crop. */
  banner: string;
  /** Horizontal position of the banner crop, which only shows on a narrow banner: it keeps the subject in view. */
  focus: string;
  /** How far the banner enlarges the picture when it is narrow, to lift a subject out from under the title. */
  zoom: number;
}

export const SCENERY_GROUPS: readonly SceneryGroup[] = ["Natural", "Halftone", "Gradient"];

/** The ten pictures and their metadata. */
export const SCENERY: readonly SceneryImage[] = [
  { id: "natural-falls", name: "Falls", group: "Natural", ink: "light", src: falls, blur: fallsBlur, thumb: "center", banner: "68%", focus: "50%", zoom: 1 },
  { id: "natural-cabin", name: "Cabin", group: "Natural", ink: "light", src: cabin, blur: cabinBlur, thumb: "center", banner: "55%", focus: "50%", zoom: 1 },
  { id: "natural-oasis", name: "Oasis", group: "Natural", ink: "light", src: oasis, blur: oasisBlur, thumb: "center", banner: "66%", focus: "50%", zoom: 1 },
  { id: "halftone-peak", name: "Peak", group: "Halftone", ink: "dark", src: peak, blur: peakBlur, thumb: "100% 100%", banner: "100%", focus: "94%", zoom: 1.5 },
  { id: "halftone-needle", name: "Needle", group: "Halftone", ink: "dark", src: needle, blur: needleBlur, thumb: "100% 100%", banner: "100%", focus: "100%", zoom: 1.6 },
  { id: "halftone-tower", name: "Tower", group: "Halftone", ink: "dark", src: tower, blur: towerBlur, thumb: "100% 100%", banner: "100%", focus: "100%", zoom: 1.2 },
  { id: "mesh-moss", name: "Moss", group: "Gradient", ink: "light", src: moss, blur: mossBlur, thumb: "center", banner: "40%", focus: "50%", zoom: 1 },
  { id: "mesh-ember", name: "Ember", group: "Gradient", ink: "light", src: ember, blur: emberBlur, thumb: "center", banner: "45%", focus: "50%", zoom: 1 },
  { id: "mesh-night", name: "Night", group: "Gradient", ink: "light", src: night, blur: nightBlur, thumb: "center", banner: "62%", focus: "50%", zoom: 1 },
  { id: "mesh-sky", name: "Sky", group: "Gradient", ink: "dark", src: sky, blur: skyBlur, thumb: "center", banner: "35%", focus: "50%", zoom: 1 },
];

export function sceneryById(id: string): SceneryImage {
  const found = SCENERY.find((image) => image.id === id);
  if (!found) throw new Error(`No scenery called ${id}`);
  return found;
}

/** The ten pictures grouped for a SceneryPicker. */
export const PICKER_GROUPS: readonly PickerGroup[] = SCENERY_GROUPS.map((title) => ({
  title,
  choices: SCENERY.filter((image) => image.group === title).map((image) => ({ id: image.id, name: image.name, src: image.src, position: image.thumb })),
}));
