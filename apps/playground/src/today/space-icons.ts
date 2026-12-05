import {
  BookOpenIcon,
  BriefcaseIcon,
  CameraIcon,
  ChartLineUpIcon,
  CodeIcon,
  CubeIcon,
  GameControllerIcon,
  HeartIcon,
  LeafIcon,
  MusicNoteIcon,
  PencilSimpleLineIcon,
  RocketLaunchIcon,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";

/** The icons an owner can give a space instead of its letter, in the order the picker shows them. */
export const SPACE_ICON_IDS = ["briefcase", "cube", "rocket", "leaf", "code", "pencil", "chart", "book", "heart", "music", "camera", "game"] as const;

export type SpaceIconId = (typeof SPACE_ICON_IDS)[number];

export const SPACE_ICONS: Readonly<Record<SpaceIconId, Icon>> = {
  briefcase: BriefcaseIcon,
  cube: CubeIcon,
  rocket: RocketLaunchIcon,
  leaf: LeafIcon,
  code: CodeIcon,
  pencil: PencilSimpleLineIcon,
  chart: ChartLineUpIcon,
  book: BookOpenIcon,
  heart: HeartIcon,
  music: MusicNoteIcon,
  camera: CameraIcon,
  game: GameControllerIcon,
};

/** What a screen reader hears for each icon in the picker. */
export const SPACE_ICON_NAMES: Readonly<Record<SpaceIconId, string>> = {
  briefcase: "Briefcase",
  cube: "Cube",
  rocket: "Rocket",
  leaf: "Leaf",
  code: "Code",
  pencil: "Pencil",
  chart: "Chart",
  book: "Book",
  heart: "Heart",
  music: "Music note",
  camera: "Camera",
  game: "Game controller",
};
