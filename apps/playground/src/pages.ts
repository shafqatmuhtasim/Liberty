import type { ComponentType } from "react";
import { registry } from "./catalogue/registry";
import { ColorsPage } from "./foundations/colors-page";
import { FontPage } from "./foundations/font-page";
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
    summary: "The tokens, type and components behind Liberty: two inks on paper, soft and made to be read.",
    group: "Foundations",
    keywords: ["overview", "start", "about", "principles"],
    Body: IntroductionPage,
  },
  {
    path: "/colors",
    title: "Colors",
    summary: "Every colour is a token. Cobalt and pink ink on paper, with warmth left to the scenery.",
    group: "Foundations",
    keywords: ["colour", "palette", "hex", "contrast", "ink", "surface", "theme", "riso", "cobalt", "pink"],
    Body: ColorsPage,
  },
  {
    path: "/typography",
    title: "Typography",
    summary: "One typeface, a small scale, and a serif kept for the room greeting.",
    group: "Foundations",
    keywords: ["type", "text", "size", "heading", "scale", "tracking"],
    Body: TypographyPage,
  },
  {
    path: "/font",
    title: "Font",
    summary: "Inter for everything you read, a serif for the greeting, and Geist Pixel for live numbers.",
    group: "Foundations",
    keywords: ["inter", "geist", "pixel", "weight", "tabular", "italic", "serif"],
    Body: FontPage,
  },
  {
    path: "/materials",
    title: "Materials",
    summary: "Surfaces, hairlines, radii and three soft cobalt shadows.",
    group: "Foundations",
    keywords: ["shadow", "radius", "elevation", "border", "surface", "corner", "hairline"],
    Body: MaterialsPage,
  },
  {
    path: "/motion",
    title: "Motion",
    summary: "Short, physical and interruptible. Transform and opacity only.",
    group: "Foundations",
    keywords: ["easing", "duration", "animation", "reduced motion", "spring", "transition"],
    Body: MotionPage,
  },
  {
    path: "/scenery",
    title: "Scenery",
    summary: "Colour and warmth come from pictures, not from chrome.",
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
    summary: "The Horizon screen, built from the primitives.",
    group: "Screens",
    keywords: ["horizon", "screen", "plan", "timeline"],
  },
];

/** The pages that are docs, each with its body. */
export const docPages: readonly DocPage[] = [...FOUNDATIONS, ...COMPONENTS];

/** Every page, in navigation order. Next and Previous follow this order. */
export const pages: readonly NavPage[] = [...docPages, ...SCREENS];
