import type { SceneryGroup as PickerGroup } from "@liberty/ds";
import dawn from "./dawn.jpg";
import dusk from "./dusk.jpg";
import night from "./night.jpg";
import cabin from "./natural-cabin.webp";
import falls from "./natural-falls.webp";
import oasis from "./natural-oasis.webp";
import paper from "./paper.png";
import dawnBlur from "./dawn.blur.jpg";
import dawnThumb from "./dawn.thumb.jpg";
import duskBlur from "./dusk.blur.jpg";
import duskThumb from "./dusk.thumb.jpg";
import nightBlur from "./night.blur.jpg";
import nightThumb from "./night.thumb.jpg";
import cabinBlur from "./natural-cabin.blur.jpg";
import cabinThumb from "./natural-cabin.thumb.jpg";
import fallsBlur from "./natural-falls.blur.jpg";
import fallsThumb from "./natural-falls.thumb.jpg";
import oasisBlur from "./natural-oasis.blur.jpg";
import oasisThumb from "./natural-oasis.thumb.jpg";

export type SceneryGroup = "Atmosphere" | "Natural" | "Paper";

/** dark: the picture melts into the canvas under dark type. light: a crisp window with white type. */
export type SceneryInk = "dark" | "light";

export interface SceneryImage {
  id: string;
  name: string;
  group: SceneryGroup;
  ink: SceneryInk;
  /** The picture. Empty for Paper, which is the canvas itself with a fine grain and no photograph. */
  src: string;
  /** A small blurred copy, shown while the picture loads. */
  blur: string;
  /** What the picker shows for it: a small copy, so choosing a scene never decodes a full picture for a thumbnail. */
  thumb: string;
  /** Vertical position of the banner crop. */
  banner: string;
  /** Horizontal position of the banner crop, which only shows on a narrow banner. */
  focus: string;
  /** How far the banner enlarges the picture when it is narrow. */
  zoom: number;
}

export const SCENERY_GROUPS: readonly SceneryGroup[] = ["Atmosphere", "Natural", "Paper"];

/** The painted places, the photographs and the clean sheet. Dawn, Dusk and Night are one ridgeline at three hours. */
export const SCENERY: readonly SceneryImage[] = [
  { id: "dawn", name: "Dawn", group: "Atmosphere", ink: "dark", src: dawn, blur: dawnBlur, thumb: dawnThumb, banner: "0%", focus: "50%", zoom: 1 },
  { id: "dusk", name: "Golden hour", group: "Atmosphere", ink: "dark", src: dusk, blur: duskBlur, thumb: duskThumb, banner: "0%", focus: "50%", zoom: 1 },
  { id: "night", name: "Night", group: "Atmosphere", ink: "light", src: night, blur: nightBlur, thumb: nightThumb, banner: "100%", focus: "62%", zoom: 1 },
  { id: "natural-cabin", name: "Cabin", group: "Natural", ink: "light", src: cabin, blur: cabinBlur, thumb: cabinThumb, banner: "55%", focus: "50%", zoom: 1 },
  { id: "natural-falls", name: "Falls", group: "Natural", ink: "light", src: falls, blur: fallsBlur, thumb: fallsThumb, banner: "68%", focus: "50%", zoom: 1 },
  { id: "natural-oasis", name: "Oasis", group: "Natural", ink: "light", src: oasis, blur: oasisBlur, thumb: oasisThumb, banner: "66%", focus: "50%", zoom: 1 },
  { id: "paper", name: "Paper", group: "Paper", ink: "dark", src: "", blur: "", thumb: paper, banner: "0%", focus: "50%", zoom: 1 },
];

export function sceneryById(id: string): SceneryImage {
  const found = SCENERY.find((image) => image.id === id);
  if (!found) throw new Error(`No scenery called ${id}`);
  return found;
}

/** The pictures grouped for a SceneryPicker. */
export const PICKER_GROUPS: readonly PickerGroup[] = SCENERY_GROUPS.map((title) => ({
  title,
  choices: SCENERY.filter((image) => image.group === title).map((image) => ({ id: image.id, name: image.name, src: image.thumb, position: "center" })),
}));
