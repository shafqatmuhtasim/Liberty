import { cn } from "@liberty/ds";
import { DocSection, Subhead } from "../shell/doc-section";
import { colorValue, radiusPx, radiusTokens } from "./tokens";

const SURFACES = [
  { name: "canvas", className: "bg-canvas", use: "Behind the frame; the rail sits here." },
  { name: "surface", className: "bg-surface", use: "The main page panel." },
  { name: "raised", className: "bg-raised", use: "Cards and popovers." },
  { name: "sunken", className: "bg-sunken", use: "Wells, columns and Liber's bubbles." },
] as const;

const RADII = [
  { name: "xs", className: "rounded-xs" },
  { name: "sm", className: "rounded-sm" },
  { name: "md", className: "rounded-md" },
  { name: "lg", className: "rounded-lg" },
  { name: "xl", className: "rounded-xl" },
  { name: "2xl", className: "rounded-2xl" },
  { name: "full", className: "rounded-full" },
] as const;

const SHADOWS = [
  { name: "raised", className: "shadow-raised", use: "Cards and rows resting on the page." },
  { name: "lifted", className: "shadow-lifted", use: "Hover, the composer, a card being held." },
  { name: "floating", className: "shadow-floating", use: "Popovers, the command bar and toasts." },
] as const;

export function MaterialsPage() {
  return (
    <>
      <DocSection title="Surfaces" description="Paper in four layers. Shape comes from white on paper and a pale cobalt tint, never from an outline.">
        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">
          {SURFACES.map((surface) => (
            <li key={surface.name} className="flex flex-col gap-3">
              <div className={cn("h-24 rounded-lg shadow-edge", surface.className)} />
              <div className="flex flex-col gap-0.5">
                <span className="text-label font-medium text-ink">{surface.name}</span>
                <span className="text-caption text-ink-3 tabular-nums">{colorValue(surface.name)}</span>
                <span className="text-caption text-ink-3">{surface.use}</span>
              </div>
            </li>
          ))}
        </ul>
      </DocSection>

      <DocSection title="Hairlines" description="One pixel, in cobalt at a low alpha, so it sits correctly on any surface. Components do not use them: only the page structure of these docs does.">
        <ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          <li className="flex flex-col gap-3">
            <div className="h-px bg-line" />
            <div className="flex flex-col gap-0.5">
              <span className="text-label font-medium text-ink">line</span>
              <span className="text-caption text-ink-3 tabular-nums">{colorValue("line")}</span>
              <span className="text-caption text-ink-3">Dividers, table rules and the borders of this page.</span>
            </div>
          </li>
          <li className="flex flex-col gap-3">
            <div className="h-px bg-line-2" />
            <div className="flex flex-col gap-0.5">
              <span className="text-label font-medium text-ink">line-2</span>
              <span className="text-caption text-ink-3 tabular-nums">{colorValue("line-2")}</span>
              <span className="text-caption text-ink-3">The rail of the timeline and the rule between rail groups.</span>
            </div>
          </li>
        </ul>
      </DocSection>

      <DocSection title="Radii" description="Seven steps, from a key cap to a pill. 20 is a card, 26 a panel, 13 the tile of a monogram.">
        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
          {RADII.map(({ name, className }) => {
            const value = radiusTokens.find((token) => token.name === name)?.value ?? "";
            return (
              <li key={name} className="flex flex-col gap-3">
                <div className={cn(className, "h-20 bg-raised shadow-raised")} />
                <div className="flex flex-col gap-0.5">
                  <span className="text-label font-medium text-ink">rounded-{name}</span>
                  <span className="text-caption text-ink-3 tabular-nums">{name === "full" ? "Pill and circle" : radiusPx(value)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      </DocSection>

      <DocSection title="Concentric corners" description="The outer radius is the inner radius plus the padding between them, so the gap looks even all the way round.">
        <div className="flex flex-wrap items-center gap-10">
          <div className="flex flex-col gap-3">
            <div className="w-fit rounded-2xl bg-sunken p-1.5">
              <div className="grid h-20 w-44 place-items-center rounded-xl bg-raised text-caption text-ink-3 shadow-raised">20 inside 6 inside 26</div>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <div className="w-fit rounded-2xl bg-sunken p-2">
              <div className="grid h-20 w-44 place-items-center rounded-lg bg-raised text-caption text-ink-3 shadow-raised">18 inside 8 inside 26</div>
            </div>
          </div>
        </div>
      </DocSection>

      <DocSection title="Elevation" description="Three soft shadows, each a tight cobalt-night contact shadow under a wide, pale cobalt glow. No 1px rings. With increased contrast a cobalt outline appears.">
        <div className="flex flex-col gap-4">
          <Subhead>Shadows</Subhead>
          <ul className="grid gap-6 rounded-xl bg-surface p-6 sm:grid-cols-3 sm:p-8">
            {SHADOWS.map(({ name, className, use }) => (
              <li key={name} className="flex flex-col gap-3">
                <div className={cn(className, "grid h-28 place-items-center rounded-xl bg-raised text-label font-medium text-ink")}>{name}</div>
                <p className="text-caption text-ink-3">{use}</p>
              </li>
            ))}
          </ul>
        </div>
      </DocSection>
    </>
  );
}
