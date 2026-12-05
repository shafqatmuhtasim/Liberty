import { Counter, cn } from "@liberty/ds";
import { CodeIcon, ListBulletsIcon, TextAaIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Chip, DocSection } from "../shell/doc-section";
import { textToken, textTokenNames } from "./tokens";

type Family = "sans" | "serif" | "pixel" | "mono";

interface Spec {
  family: Family;
  weight?: "bold";
  sample: string;
  usage: string;
}

const SERIF_NOTE = "App only: the room greeting and room titles";
const PIXEL_NOTE = "Live counters only";

/** How each token is shown and what it is for. Every token in the stylesheet needs a line here. */
const SPECS: Readonly<Record<string, Spec>> = {
  micro: { family: "sans", sample: "Key caps and badges, 0123456789", usage: "Key caps, badge counts and tiny meta." },
  caption: { family: "sans", sample: "Timeline times and quiet meta, 11:42", usage: "Timeline times and the label under a specimen." },
  label: { family: "sans", sample: "Meta, hints and small controls", usage: "Meta text: hints, table headers, the line under a title and small controls." },
  "body-sm": { family: "sans", sample: "Buttons, timeline titles and list rows", usage: "Buttons, timeline titles and list rows." },
  body: { family: "sans", sample: "Default interface text, set in Inter", usage: "Default text for the interface, and Liber's lines." },
  "body-lg": { family: "sans", sample: "Fields and the longest lines", usage: "Fields on Lockdown, navigation and card titles." },
  lead: { family: "sans", sample: "The longer line under a heading", usage: "The longer line under a heading and under the greeting." },
  subtitle: { family: "sans", sample: "One line under the page title", usage: "The line under a docs page title." },
  heading: { family: "sans", weight: "bold", sample: "Section heading", usage: "Section headings. Semibold, tracking -0.02em." },
  display: { family: "sans", weight: "bold", sample: "Page title", usage: "Page titles. Semibold, tracking -0.03em." },
  code: { family: "mono", sample: "<Button variant=\"primary\" />", usage: "Code blocks and inline snippets, in the system monospace." },
  "title-sm": { family: "serif", sample: "A quiet morning", usage: SERIF_NOTE },
  title: { family: "serif", sample: "Three things matter today", usage: SERIF_NOTE },
  "title-lg": { family: "serif", sample: "Good morning", usage: SERIF_NOTE },
  headline: { family: "serif", sample: "Your week, softened", usage: SERIF_NOTE },
  hero: { family: "serif", sample: "Today", usage: SERIF_NOTE },
  counter: { family: "pixel", sample: "24:58", usage: PIXEL_NOTE },
  "counter-xl": { family: "pixel", sample: "09:41", usage: PIXEL_NOTE },
};

const FAMILY_CLASS: Readonly<Record<Family, string>> = {
  sans: "font-sans",
  serif: "font-serif",
  pixel: "font-pixel",
  mono: "font-mono",
};

/** A class per token, written whole so the stylesheet scanner finds it. */
const SIZE_CLASS: Readonly<Record<string, string>> = {
  micro: "text-micro",
  caption: "text-caption",
  label: "text-label",
  "body-sm": "text-body-sm",
  body: "text-body",
  "body-lg": "text-body-lg",
  lead: "text-lead",
  subtitle: "text-subtitle",
  heading: "text-heading",
  display: "text-display",
  code: "text-code",
  "title-sm": "text-title-sm",
  title: "text-title",
  "title-lg": "text-title-lg",
  headline: "text-headline",
  hero: "text-hero",
  counter: "text-counter",
  "counter-xl": "text-counter-xl",
};

interface Row {
  name: string;
  px: number;
  spec: Spec;
  meta: string;
}

const ROWS: readonly Row[] = textTokenNames
  .flatMap((name): Row[] => {
    const spec = SPECS[name];
    const token = textToken(name);
    if (!spec || !token) return [];
    return [{ name, px: token.px, spec, meta: `${token.px}px / ${token.lineHeight} / ${token.letterSpacing}` }];
  })
  .sort((a, b) => b.px - a.px);

function Heading({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <th scope="col" className="px-5 py-3 text-start text-label font-medium text-ink-3">
      <span className="flex items-center gap-2">
        {icon}
        {children}
      </span>
    </th>
  );
}

function Example({ row }: { row: Row }) {
  const { spec } = row;
  const serif = spec.family === "serif";
  if (spec.family === "pixel") {
    return <Counter value={spec.sample} size={row.name === "counter-xl" ? "xl" : "md"} />;
  }
  return (
    <p
      {...(serif ? { "data-serif-specimen": "" } : {})}
      className={cn(FAMILY_CLASS[spec.family], SIZE_CLASS[row.name], spec.weight && "font-bold", "min-w-0 text-ink")}
    >
      {spec.sample}
    </p>
  );
}

export function TypographyPage() {
  return (
    <DocSection title="Type scale" description="Every type token, largest first. The class name is the token; set it on any element.">
      <div
        role="region"
        aria-label="Type tokens"
        tabIndex={0}
        className="overflow-x-auto rounded-xl border border-line"
      >
        <table className="w-full min-w-176 border-collapse text-start">
          <thead className="border-b border-line bg-surface">
            <tr>
              <Heading icon={<TextAaIcon size={16} aria-hidden="true" />}>Example</Heading>
              <Heading icon={<CodeIcon size={16} aria-hidden="true" />}>Token</Heading>
              <Heading icon={<ListBulletsIcon size={16} aria-hidden="true" />}>Usage</Heading>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {ROWS.map((row) => (
              <tr key={row.name} className="align-middle">
                <td className="px-5 py-5">
                  <Example row={row} />
                </td>
                <td className="w-56 px-5 py-5 align-top">
                  <div className="flex flex-col items-start gap-1.5">
                    <Chip>{SIZE_CLASS[row.name]}</Chip>
                    <span className="text-caption text-ink-3 tabular-nums">{row.meta}</span>
                  </div>
                </td>
                <td className="w-64 px-5 py-5 align-top text-body text-ink-3">{row.spec.usage}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DocSection>
  );
}
