import { Counter, cn } from "@liberty/ds";
import { CodeIcon, ListBulletsIcon, TextAaIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Chip, DocSection } from "../shell/doc-section";
import { textToken, textTokenNames } from "./tokens";

type Family = "sans" | "counter";

interface Spec {
  family: Family;
  weight?: "bold" | "medium";
  sample: string;
  usage: string;
}

const TITLE_NOTE = "A room's greeting and titles, in Inter at medium weight";

/** How each token is shown and what it is for. Every token in the stylesheet needs a line here. Everything is Inter. */
const SPECS: Readonly<Record<string, Spec>> = {
  micro: { family: "sans", sample: "Key caps and badges, 0123456789", usage: "Key caps, badge counts and tiny meta." },
  caption: { family: "sans", sample: "Timeline times and quiet meta, 11:42", usage: "Timeline times and the label under a specimen." },
  label: { family: "sans", sample: "Meta, hints and small controls", usage: "Meta text: hints, table headers, the line under a title and small controls." },
  "body-sm": { family: "sans", sample: "Buttons, timeline titles and list rows", usage: "Buttons, navigation rows, Liber's lines and list rows." },
  body: { family: "sans", sample: "Default interface text, set in Inter", usage: "Default text for the interface, and the title of a row." },
  "body-lg": { family: "sans", sample: "Fields and the longest lines", usage: "Fields and card titles." },
  lead: { family: "sans", sample: "The longer line under a heading", usage: "The longer line under a heading." },
  subtitle: { family: "sans", sample: "One line under the page title", usage: "The line under a docs page title." },
  heading: { family: "sans", weight: "bold", sample: "Section heading", usage: "Section headings. Semibold, tracking -0.02em." },
  display: { family: "sans", weight: "bold", sample: "Page title", usage: "Page titles. Semibold, tracking -0.03em." },
  code: { family: "sans", sample: "<Button variant=\"primary\" />", usage: "Code blocks and inline snippets, in Inter like everything else." },
  "title-sm": { family: "sans", weight: "medium", sample: "A quiet morning", usage: TITLE_NOTE },
  title: { family: "sans", weight: "medium", sample: "Three things today", usage: `${TITLE_NOTE}, on a phone` },
  "title-lg": { family: "sans", weight: "medium", sample: "Good morning.", usage: "The Today greeting and every room title" },
  headline: { family: "sans", weight: "medium", sample: "Your week, softened", usage: TITLE_NOTE },
  hero: { family: "sans", weight: "medium", sample: "Today", usage: TITLE_NOTE },
  counter: { family: "counter", sample: "24:58", usage: "Live counters, with tabular figures" },
  "counter-xl": { family: "counter", sample: "2:49:12", usage: "The Lockdown clock, set light at 136px" },
};

const FAMILY_CLASS: Readonly<Record<Family, string>> = {
  sans: "font-sans",
  counter: "font-sans tabular-nums",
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
  if (spec.family === "counter") {
    return <Counter value={spec.sample} size={row.name === "counter-xl" ? "xl" : "md"} />;
  }
  return (
    <p className={cn(FAMILY_CLASS[spec.family], SIZE_CLASS[row.name], spec.weight === "bold" && "font-bold", spec.weight === "medium" && "font-medium", "min-w-0 text-ink")}>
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
