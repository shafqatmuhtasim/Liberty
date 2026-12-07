import type { SceneryGroup as PickerGroup, SceneryInk } from "@liberty/ds";
import dawn from "./dawn.jpg";
import dawnBlur from "./dawn.blur.jpg";
import dawnThumb from "./dawn.thumb.jpg";
import dusk from "./dusk.jpg";
import duskBlur from "./dusk.blur.jpg";
import duskThumb from "./dusk.thumb.jpg";
import night from "./night.jpg";
import nightBlur from "./night.blur.jpg";
import nightThumb from "./night.thumb.jpg";
import cabin from "./natural-cabin.webp";
import cabinBlur from "./natural-cabin.blur.jpg";
import cabinThumb from "./natural-cabin.thumb.jpg";
import falls from "./natural-falls.webp";
import fallsBlur from "./natural-falls.blur.jpg";
import fallsThumb from "./natural-falls.thumb.jpg";
import oasis from "./natural-oasis.webp";
import oasisBlur from "./natural-oasis.blur.jpg";
import oasisThumb from "./natural-oasis.thumb.jpg";
import paper from "./paper.png";

export type SceneryId = "dawn" | "dusk" | "night" | "natural-cabin" | "natural-falls" | "natural-oasis" | "paper";
type SetName = "Atmosphere" | "Natural" | "Paper";

export interface SceneryImage {
  readonly id: SceneryId;
  readonly name: string;
  readonly group: SetName;
  readonly ink: SceneryInk;
  /** Empty for Paper, which is the canvas itself with a fine grain. */
  readonly src: string;
  readonly blur: string;
  readonly thumb: string;
  /** Vertical crop of the banner. */
  readonly banner: string;
  /** Horizontal crop, only seen on a narrow banner. */
  readonly focus: string;
}

/** Dawn, Dusk and Night are one ridgeline at three hours; then the photographs and the clean sheet. */
export const SCENERY: readonly SceneryImage[] = [
  { id: "dawn", name: "Dawn", group: "Atmosphere", ink: "dark", src: dawn, blur: dawnBlur, thumb: dawnThumb, banner: "0%", focus: "50%" },
  { id: "dusk", name: "Golden hour", group: "Atmosphere", ink: "dark", src: dusk, blur: duskBlur, thumb: duskThumb, banner: "0%", focus: "50%" },
  { id: "night", name: "Night", group: "Atmosphere", ink: "light", src: night, blur: nightBlur, thumb: nightThumb, banner: "100%", focus: "62%" },
  { id: "natural-cabin", name: "Cabin", group: "Natural", ink: "light", src: cabin, blur: cabinBlur, thumb: cabinThumb, banner: "55%", focus: "50%" },
  { id: "natural-falls", name: "Falls", group: "Natural", ink: "light", src: falls, blur: fallsBlur, thumb: fallsThumb, banner: "68%", focus: "50%" },
  { id: "natural-oasis", name: "Oasis", group: "Natural", ink: "light", src: oasis, blur: oasisBlur, thumb: oasisThumb, banner: "66%", focus: "50%" },
  { id: "paper", name: "Paper", group: "Paper", ink: "dark", src: "", blur: "", thumb: paper, banner: "0%", focus: "50%" },
];

const SETS: readonly SetName[] = ["Atmosphere", "Natural", "Paper"];

export const isSceneryId = (id: string): id is SceneryId => SCENERY.some((image) => image.id === id);

export function sceneryById(id: SceneryId): SceneryImage {
  return SCENERY.find((image) => image.id === id) ?? (SCENERY[0] as SceneryImage);
}

export const PICKER_GROUPS: readonly PickerGroup[] = SETS.map((title) => ({
  title,
  choices: SCENERY.filter((image) => image.group === title).map((image) => ({ id: image.id, name: image.name, src: image.thumb })),
}));

/** Decode every picture once the screen is idle, so choosing a scene never decodes one mid-fade. */
export function warmScenery(): () => void {
  const handle = window.setTimeout(() => {
    for (const image of SCENERY) {
      if (!image.src) continue;
      const picture = new Image();
      picture.src = image.src;
      void picture.decode().catch(() => undefined);
    }
  }, 600);
  return () => {
    window.clearTimeout(handle);
  };
}
