import type { SceneryGroup as PickerGroup, SceneryInk } from "@liberty/ds";
import morning from "./natural-morning.jpg";
import cabin from "./natural-cabin.webp";
import cabinBlur from "./natural-cabin.blur.jpg";
import cabinThumb from "./natural-cabin.thumb.jpg";
import falls from "./natural-falls.webp";
import fallsBlur from "./natural-falls.blur.jpg";
import fallsThumb from "./natural-falls.thumb.jpg";
import oasis from "./natural-oasis.webp";
import oasisBlur from "./natural-oasis.blur.jpg";
import oasisThumb from "./natural-oasis.thumb.jpg";
import night from "./night-sky.jpg";
import peak from "./halftone-peak.webp";
import peakBlur from "./halftone-peak.blur.jpg";
import needle from "./halftone-needle.webp";
import needleBlur from "./halftone-needle.blur.jpg";
import tower from "./halftone-tower.webp";
import towerBlur from "./halftone-tower.blur.jpg";
import paper from "./paper.png";

export type SceneryId =
  | "natural-morning"
  | "natural-cabin"
  | "natural-falls"
  | "natural-oasis"
  | "night"
  | "halftone-peak"
  | "halftone-needle"
  | "halftone-tower"
  | "paper";
type SetName = "Natural" | "Halftone" | "Paper";

export interface SceneryImage {
  readonly id: SceneryId;
  readonly name: string;
  readonly group: SetName;
  readonly ink: SceneryInk;
  /** Empty for Paper, which is the canvas itself with a fine grain. */
  readonly src: string;
  readonly blur: string;
  readonly thumb: string;
  /** Thumbnail crop position inside SceneryPicker. */
  readonly thumbPos: string;
  /** Vertical crop of the banner. */
  readonly banner: string;
  /** Horizontal crop, only seen on a narrow banner. */
  readonly focus: string;
  /** Narrow-banner zoom to keep halftone subjects clear of the title. */
  readonly zoom: number;
}

/** Real landscapes, tactile halftone prints, and the clean paper sheet. */
export const SCENERY: readonly SceneryImage[] = [
  { id: "natural-morning", name: "Morning lake", group: "Natural", ink: "light", src: morning, blur: "", thumb: morning, thumbPos: "center", banner: "52%", focus: "50%", zoom: 1 },
  { id: "natural-cabin", name: "Cabin", group: "Natural", ink: "light", src: cabin, blur: cabinBlur, thumb: cabinThumb, thumbPos: "center", banner: "55%", focus: "50%", zoom: 1 },
  { id: "natural-falls", name: "Falls", group: "Natural", ink: "light", src: falls, blur: fallsBlur, thumb: fallsThumb, thumbPos: "center", banner: "68%", focus: "50%", zoom: 1 },
  { id: "natural-oasis", name: "Oasis", group: "Natural", ink: "light", src: oasis, blur: oasisBlur, thumb: oasisThumb, thumbPos: "center", banner: "66%", focus: "50%", zoom: 1 },
  { id: "night", name: "Night ridge", group: "Natural", ink: "light", src: night, blur: "", thumb: night, thumbPos: "center", banner: "68%", focus: "62%", zoom: 1 },
  { id: "halftone-peak", name: "Peak", group: "Halftone", ink: "dark", src: peak, blur: peakBlur, thumb: peak, thumbPos: "100% 100%", banner: "100%", focus: "94%", zoom: 1.5 },
  { id: "halftone-needle", name: "Needle", group: "Halftone", ink: "dark", src: needle, blur: needleBlur, thumb: needle, thumbPos: "100% 100%", banner: "100%", focus: "100%", zoom: 1.6 },
  { id: "halftone-tower", name: "Tower", group: "Halftone", ink: "dark", src: tower, blur: towerBlur, thumb: tower, thumbPos: "100% 100%", banner: "100%", focus: "100%", zoom: 1.2 },
  { id: "paper", name: "Paper", group: "Paper", ink: "dark", src: "", blur: "", thumb: paper, thumbPos: "center", banner: "0%", focus: "50%", zoom: 1 },
];

const SETS: readonly SetName[] = ["Natural", "Halftone", "Paper"];

export const isSceneryId = (id: string): id is SceneryId => SCENERY.some((image) => image.id === id);

export function sceneryById(id: SceneryId): SceneryImage {
  return SCENERY.find((image) => image.id === id) ?? (SCENERY[0] as SceneryImage);
}

export const PICKER_GROUPS: readonly PickerGroup[] = SETS.map((title) => ({
  title,
  choices: SCENERY.filter((image) => image.group === title).map((image) => ({
    id: image.id,
    name: image.name,
    src: image.thumb,
    position: image.thumbPos,
  })),
}));

/** A data-saver or 2G/3G connection, where megabytes of pictures nobody asked for would crowd out the app. */
function onSlowLink(): boolean {
  const link = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return link?.saveData === true || /(?:^|-)(?:2g|3g)$/.test(link?.effectiveType ?? "");
}

/**
 * Decode every picture once the app has settled, so choosing a scene never decodes one mid-fade. One at a time
 * and at low priority: the pictures add up to megabytes, and on a slow link (a phone reaching the server through
 * Tailscale) fetching them all at once held back every API call behind them.
 */
export function warmScenery(): () => void {
  let stopped = false;
  let handle = 0;
  const warmFrom = (index: number) => {
    const image = SCENERY.slice(index).find((each) => each.src);
    if (stopped || !image) return;
    const picture = new Image();
    picture.fetchPriority = "low";
    picture.src = image.src;
    void picture
      .decode()
      .catch(() => undefined)
      .then(() => {
        handle = window.setTimeout(() => warmFrom(SCENERY.indexOf(image) + 1), 250);
      });
  };
  if (!onSlowLink()) handle = window.setTimeout(() => warmFrom(0), 4000);
  return () => {
    stopped = true;
    window.clearTimeout(handle);
  };
}
