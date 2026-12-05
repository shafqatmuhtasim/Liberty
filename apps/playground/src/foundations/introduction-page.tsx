import { Badge, Button, Check, Pill, Segmented, cn } from "@liberty/ds";
import type { ReactNode } from "react";
import { hrefOf } from "../router";
import { sceneryById } from "../scenery/images";
import { CodeBlock } from "../shell/code-block";
import { DocSection } from "../shell/doc-section";

/** Ten pills: the ink ladder, the tints, then the two inks. */
const PILLS = ["bg-ink", "bg-ink-2", "bg-ink-3", "bg-ink-4", "bg-sunken", "bg-accent-soft", "bg-accent", "bg-attention", "bg-danger", "bg-lock-floor"] as const;

function ColorVisual() {
  return (
    <div className="flex items-center gap-1.5 sm:gap-2" aria-hidden="true">
      {PILLS.map((fill) => (
        <span key={fill} className={cn("h-32 w-5 rounded-full shadow-edge sm:w-7", fill)} />
      ))}
    </div>
  );
}

const SPECIMENS = [
  { name: "Inter", family: "font-sans", note: "Everything you read" },
  { name: "Geist Pixel", family: "font-pixel", note: "Live counters only" },
  { name: "Serif", family: "font-serif", note: "The greeting only" },
] as const;

function TypeVisual() {
  return (
    <div className="grid w-full max-w-sm grid-cols-3 divide-x divide-line rounded-xl bg-surface" aria-hidden="true">
      {SPECIMENS.map((specimen) => (
        <div key={specimen.name} className="flex flex-col items-center gap-3 px-2 py-6">
          <span
            {...(specimen.name === "Serif" ? { "data-serif-specimen": "" } : {})}
            className={cn("text-display leading-none text-ink", specimen.family)}
          >
            Aa
          </span>
          <span className="text-caption font-medium text-ink-2">{specimen.name}</span>
        </div>
      ))}
    </div>
  );
}

const ENERGY = [
  { value: "low", label: "Low" },
  { value: "steady", label: "Steady" },
  { value: "high", label: "High" },
] as const;

function ComponentVisual() {
  return (
    <div inert aria-hidden="true" className="flex flex-col items-center gap-5">
      <div className="flex items-center gap-2">
        <Button variant="primary">Start focus</Button>
        <Button variant="secondary">Not now</Button>
      </div>
      <Segmented label="Energy" options={ENERGY} defaultValue="steady" />
      <div className="flex items-center gap-3">
        <Check label="Done" defaultChecked />
        <Pill variant="solid">Friday</Pill>
        <Badge count={3} surface="raised" />
      </div>
    </div>
  );
}

const PICTURES = ["natural-falls", "halftone-peak", "mesh-ember", "natural-cabin", "mesh-night"] as const;
const PICTURE_SIZE = ["h-20 w-14", "h-24 w-16", "h-28 w-20", "h-24 w-16", "h-20 w-14"] as const;

function SceneryVisual() {
  return (
    <div className="flex items-center" aria-hidden="true">
      {PICTURES.map((id, index) => (
        <img key={id} src={sceneryById(id).src} alt="" className={cn("-ms-3 rounded-xl object-cover shadow-raised first:ms-0", PICTURE_SIZE[index])} />
      ))}
    </div>
  );
}

interface CellProps {
  path: string;
  title: string;
  line: string;
  children: ReactNode;
}

/** A cell of the grid. The whole cell is the link; the visual above it is decoration. */
function Cell({ path, title, line, children }: CellProps) {
  return (
    <div className="group relative flex flex-col border-t border-line first:border-t-0 md:nth-2:border-t-0 md:even:border-s">
      <div className="flex h-60 items-center justify-center px-6">{children}</div>
      <div className="flex flex-col gap-1 px-6 pt-2 pb-8">
        <h2 className="text-body-lg font-bold text-ink">
          <a
            href={hrefOf(path)}
            className="rounded-sm after:absolute after:inset-0 after:content-[''] focus-visible:-outline-offset-2"
          >
            {title}
          </a>
        </h2>
        <p className="text-body text-ink-3">{line}</p>
      </div>
    </div>
  );
}

const PRINCIPLES = [
  { title: "Two inks on paper", line: "Cobalt and fluoro pink on off-white. There is no black, no grey text and no green, amber or red. Lockdown's dark night is a state, never a theme." },
  { title: "Inter first", line: "One typeface for the interface and for Liber, who speaks in a bubble. The serif is kept for the room greeting." },
  { title: "Soft, not outlined", line: "Shape comes from white on paper, pale tints and soft cobalt shadows. A ring appears only where a control needs 3:1." },
  { title: "Tokens, not values", line: "A colour, length or timing is written once, in the tokens, and named everywhere else." },
  { title: "Every state shown", line: "Rest, hover, pressed, focus, disabled and loading each have a specimen." },
  { title: "Quiet motion", line: "Transform and opacity, under 300ms, with a still fallback for reduced motion." },
] as const;

const SETUP = `import "@liberty/ds/styles.css";
import { Button, TooltipProvider } from "@liberty/ds";

export function App() {
  return (
    <TooltipProvider>
      <Button variant="primary">Start focus</Button>
    </TooltipProvider>
  );
}`;

export function IntroductionPage() {
  return (
    <>
      <section aria-label="Overview" className="grid border-t border-line md:grid-cols-2">
        <Cell path="/colors" title="Colors" line="Cobalt and pink ink on paper. Warmth arrives with the scenery.">
          <ColorVisual />
        </Cell>
        <Cell path="/typography" title="Typeface" line="Inter for the interface and a pixel face for live numbers.">
          <TypeVisual />
        </Cell>
        <Cell path="/component/button" title="Components" line="Small primitives, with every state shown.">
          <ComponentVisual />
        </Cell>
        <Cell path="/scenery" title="Scenery" line="Ten pictures give each room its colour.">
          <SceneryVisual />
        </Cell>
      </section>

      <DocSection title="Principles" description="The few rules everything else follows.">
        <ul className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
          {PRINCIPLES.map((principle) => (
            <li key={principle.title} className="flex flex-col gap-1">
              <h3 className="text-body font-bold text-ink">{principle.title}</h3>
              <p className="text-body text-ink-3">{principle.line}</p>
            </li>
          ))}
        </ul>
      </DocSection>

      <DocSection title="Getting started" description="Import the stylesheet once, then use the primitives.">
        <div className="overflow-hidden rounded-xl border border-line">
          <CodeBlock code={SETUP} />
        </div>
      </DocSection>
    </>
  );
}
