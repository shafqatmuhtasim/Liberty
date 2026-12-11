import { Button, Card, Check, DotMatrix, Meter, Segmented, SlideSwitch, cn } from "@liberty/ds";
import { DocSection, Subhead } from "../shell/doc-section";
import { colorValue, radiusPx, radiusTokens } from "./tokens";

const SURFACES = [
  { name: "rail", className: "bg-rail", use: "The sidebar (zinc-50)." },
  { name: "canvas", className: "bg-canvas", use: "The room and Liber's column (zinc-25), flush beside the rail." },
  { name: "raised", className: "bg-raised", use: "White: a widget, the composer, a popover, the place you are in." },
  { name: "sunken", className: "bg-sunken", use: "A selected or hovered row, a well." },
] as const;

const RADII = [
  { name: "2xs", className: "rounded-2xs" },
  { name: "xs", className: "rounded-xs" },
  { name: "sm", className: "rounded-sm" },
  { name: "md", className: "rounded-md" },
  { name: "lg", className: "rounded-lg" },
  { name: "xl", className: "rounded-xl" },
  { name: "2xl", className: "rounded-2xl" },
  { name: "3xl", className: "rounded-3xl" },
  { name: "full", className: "rounded-full" },
] as const;

const SHADOWS = [
  { name: "raised", className: "shadow-raised", use: "The one container that earns lift, the composer, a widget: a flat fill in a 1px ring, no drop." },
  { name: "lifted", className: "shadow-lifted", use: "Hover on a pressable card: the ring firms up." },
  { name: "floating", className: "shadow-floating", use: "Only what floats over the page (popovers, the command bar, the composer): a 1px ring and one large, very soft ambient shadow." },
  { name: "frame", className: "shadow-frame", use: "The phone dock: a ring, nothing more." },
] as const;

export function MaterialsPage() {
  return (
    <>
      <DocSection title="Surfaces" description="A calm zinc ladder in four layers: rail, canvas, white, sunken. Structure comes from a 1px border on a flat fill; only floating overlays cast a soft shadow.">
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

      <DocSection title="Materials" description="Things that are made of something. A flat charcoal pill in a crisp edge ring, a quiet soft pill, a recessed well that a meter, a switch or a field sits in, and a knurled metal knob.">
        <div className="grid gap-8 rounded-xl bg-canvas p-6 sm:grid-cols-2 sm:p-8">
          <figure className="flex flex-col items-start gap-3">
            <Button variant="primary">Start</Button>
            <figcaption className="text-caption text-ink-3">Charcoal: a solid fill and an edge ring</figcaption>
          </figure>
          <figure className="flex flex-col items-start gap-3">
            <Button variant="secondary">Open draft</Button>
            <figcaption className="text-caption text-ink-3">Soft: a raised fill and a hairline</figcaption>
          </figure>
          <figure className="flex flex-col items-start gap-3">
            <Segmented label="Energy material" options={[{ value: "a", label: "Low" }, { value: "b", label: "Normal" }]} defaultValue="b" />
            <figcaption className="text-caption text-ink-3">Well: recessed, with a white thumb</figcaption>
          </figure>
          <figure className="flex flex-col items-start gap-3">
            <Check label="Material, done" defaultChecked />
            <figcaption className="text-caption text-ink-3">Cup: shallow, filled with charcoal</figcaption>
          </figure>
          <figure className="flex w-full min-w-0 flex-col items-start gap-3 sm:col-span-2">
            <Meter label="Material, meter" value={72.9} className="w-full max-w-md" />
            <figcaption className="text-caption text-ink-3">Instrument cells: dot-screen terracotta in a well</figcaption>
          </figure>
          <figure className="flex w-full min-w-0 flex-col items-start gap-3">
            <DotMatrix label="Material, dot matrix" paused className="w-full max-w-md" />
            <figcaption className="text-caption text-ink-3">Dot matrix: lit terracotta dots on grey</figcaption>
          </figure>
          <figure className="flex flex-col items-start gap-3">
            <SlideSwitch label="Material, breaker" />
            <figcaption className="text-caption text-ink-3">Plate, slot and knurled knob</figcaption>
          </figure>
          <Card className="sm:col-span-2" variant="inset" padding="sm">
            <Card>
              <p className="text-label text-ink-2">A raised card inside an inset: 16 inside 6 inside 22.</p>
            </Card>
          </Card>
        </div>
      </DocSection>

      <DocSection title="Hairlines" description="One pixel, in charcoal at a low alpha, so it sits correctly on any surface. Most components draw theirs as an inset ring in the shadow, so it never changes their size.">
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

      <DocSection title="Radii" description="Nine steps, from a key cap to a pill. 6 is a key, 8 a nav row, 12 a row or a field, 14 a proposal, 16 a card, 18 a bubble, 22 a drawer or sheet and 28 the frame.">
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
              <div className="grid h-20 w-44 place-items-center rounded-xl bg-raised text-caption text-ink-3 shadow-raised">16 inside 6 inside 22</div>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <div className="w-fit rounded-3xl bg-sunken p-3">
              <div className="grid h-20 w-44 place-items-center rounded-lg bg-raised text-caption text-ink-3 shadow-raised">16 inside 12 inside 28</div>
            </div>
          </div>
        </div>
      </DocSection>

      <DocSection title="Elevation" description="Four shadows. Every surface is flat: a fill and a 1px ring, no drop. Only what floats adds one large, very soft ambient shadow after its ring, and in Lockdown the same, in black, never a glow. With increased contrast the ring gets stronger.">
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
