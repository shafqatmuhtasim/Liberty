import type { ComponentType } from "react";
import { registry } from "./catalogue/registry";
import { ColorsPage } from "./foundations/colors-page";
import { FontPage } from "./foundations/font-page";
import { IconsPage } from "./foundations/icons-page";
import { IntroductionPage } from "./foundations/introduction-page";
import { MaterialsPage } from "./foundations/materials-page";
import { MotionPage } from "./foundations/motion-page";
import { SceneryPage } from "./foundations/scenery-page";
import { TypographyPage } from "./foundations/typography-page";
import type { NavPage } from "./shell/nav";

export interface DocPage extends NavPage {
  Body: ComponentType;
}

const FOUNDATIONS: readonly DocPage[] = [
  {
    path: "/",
    title: "Introduction",
    summary: "The tokens, type and components behind Liberty: a calm zinc ladder, one terracotta accent and real materials.",
    group: "Foundations",
    keywords: ["overview", "start", "about", "principles"],
    Body: IntroductionPage,
  },
  {
    path: "/colors",
    title: "Colors",
    summary: "Every colour is a token. A zinc ladder, one terracotta accent, and Lockdown's obsidian and ember.",
    group: "Foundations",
    keywords: ["colour", "palette", "hex", "contrast", "ink", "surface", "theme", "zinc", "terracotta", "ember"],
    Body: ColorsPage,
  },
  {
    path: "/typography",
    title: "Typography",
    summary: "One typeface, a small scale, and every title in Inter at medium weight.",
    group: "Foundations",
    keywords: ["type", "text", "size", "heading", "scale", "tracking"],
    Body: TypographyPage,
  },
  {
    path: "/font",
    title: "Font",
    summary: "Inter for every word and figure, with tabular numbers and nothing else.",
    group: "Foundations",
    keywords: ["inter", "weight", "tabular", "italic", "numbers", "counter"],
    Body: FontPage,
  },
  {
    path: "/materials",
    title: "Materials",
    summary: "Surfaces, materials, hairlines, radii and crisp shadows.",
    group: "Foundations",
    keywords: ["shadow", "radius", "elevation", "border", "surface", "corner", "hairline"],
    Body: MaterialsPage,
  },
  {
    path: "/icons",
    title: "Icons",
    summary: "Drawn for Liberty on a 20px grid: six rooms with solid twins, the interface set, and the marks a Space wears.",
    group: "Foundations",
    keywords: ["icon", "glyph", "svg", "symbol", "room", "space", "monogram", "filled", "solid", "outline"],
    Body: IconsPage,
  },
  {
    path: "/motion",
    title: "Motion",
    summary: "Four materials of motion: short, physical and interruptible. Transform and opacity only.",
    group: "Foundations",
    keywords: ["easing", "duration", "animation", "reduced motion", "spring", "transition"],
    Body: MotionPage,
  },
  {
    path: "/scenery",
    title: "Scenery",
    summary: "A painted ridgeline at three hours, photographs and a clean sheet. Colour comes from pictures, not from chrome.",
    group: "Foundations",
    keywords: ["background", "image", "ink", "banner", "picture"],
    Body: SceneryPage,
  },
];

const COMPONENTS: readonly DocPage[] = registry.map((entry) => ({
  path: `/component/${entry.name}`,
  title: entry.title,
  summary: entry.summary,
  group: "Components",
  keywords: ["component", "primitive", entry.name],
  Body: entry.page,
}));

/** Screens are apps, not docs: they have a link in the navigation and a route of their own, but no docs body. */
const SCREENS: readonly NavPage[] = [
  {
    path: "/today",
    title: "Today",
    summary: "The Today screen and Lockdown, built from the primitives.",
    group: "Screens",
    keywords: ["screen", "plan", "lockdown", "liber"],
  },
];

/** The pages that are docs, each with its body. */
export const docPages: readonly DocPage[] = [...FOUNDATIONS, ...COMPONENTS];

/** Every page, in navigation order. Next and Previous follow this order. */
export const pages: readonly NavPage[] = [...docPages, ...SCREENS];
