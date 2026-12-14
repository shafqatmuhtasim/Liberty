import { Badge, Counter, NavItem, Pill, cn } from "@liberty/ds";
import tokensCss from "@liberty/ds/tokens.css?raw";
import {
  BookOpenIcon,
  CalendarBlankIcon,
  CodeIcon,
  HouseSimpleIcon,
  ListBulletsIcon,
  LockSimpleIcon,
  TextAaIcon,
  TrayIcon,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Chip, DocSection } from "../shell/doc-section";
import { textToken, textTokenNames } from "./tokens";

/** The weight is part of each role, so the sheet reads it from the stylesheet and never from a class. */
const WEIGHTS: ReadonlyMap<string, number> = new Map(
  [...tokensCss.matchAll(/--text-([a-z0-9-]+)--font-weight:\s*(\d+)\s*;/g)].map((match): [string, number] => [match[1] ?? "", Number(match[2])]),
);

type Group = "regular" | "medium" | "clock";

interface Spec {
  group: Group;
  sample: string;
  usage: string;
}

/** How each role is shown and what it is for. Every role in the stylesheet needs a line here. Everything is Suisse Int'l. */
const SPECS: Readonly<Record<string, Spec>> = {
  micro: { group: "regular", sample: "Key caps and badges, 0123456789", usage: "Key caps, badge counts and tiny meta." },
  caption: { group: "regular", sample: "Tools, Chat, Recents · 11:42", usage: "Quiet section labels over a list, timestamps and the line under a specimen." },
  label: { group: "regular", sample: "Home, Analytics, Deliverables", usage: "Sidebar rows, pills, chips, table cells and the label over a field." },
  "body-sm": { group: "regular", sample: "Glow Serum creatives", usage: "The title of a row, buttons, tabs and Liber's lines." },
  body: { group: "regular", sample: "Default interface text, set in Suisse Int'l", usage: "Reading text: a message, a note, a reply." },
  "body-lg": { group: "regular", sample: "Can you create folders in Google Docs", usage: "The composer and the longest lines." },
  code: { group: "regular", sample: "<Button variant=\"primary\" />", usage: "Code blocks and inline snippets, in Suisse Int'l like everything else." },
  counter: { group: "regular", sample: "24:58", usage: "Live counters in a row, with tabular figures." },
  section: { group: "medium", sample: "Deliverables", usage: "Section headers, widget and panel titles, the heading of a form section." },
  subhead: { group: "medium", sample: "What should we work on?", usage: "Prominent item, modal and empty-state headings." },
  lead: { group: "medium", sample: "The longer line under a heading", usage: "A lead-in line and a subsection heading in prose." },
  subtitle: { group: "medium", sample: "One line under the page title", usage: "The line under a docs page title." },
  "title-sm": { group: "medium", sample: "A quiet morning", usage: "A card or a message's own title." },
  heading: { group: "medium", sample: "Section heading", usage: "Page section headings." },
  title: { group: "medium", sample: "Three things today", usage: "A room's title, and a figure that leads a card." },
  "title-lg": { group: "medium", sample: "Good morning.", usage: "The Today greeting." },
  headline: { group: "medium", sample: "Your week, softened", usage: "A headline over a scene." },
  display: { group: "medium", sample: "Page title", usage: "Page titles." },
  hero: { group: "medium", sample: "Today", usage: "The one word over a scene." },
  "counter-phone": { group: "clock", sample: "24:58", usage: "Lockdown's clock on a phone, set light at 60px." },
  "counter-xl": { group: "clock", sample: "2:49:12", usage: "Lockdown's clock, set extra light at 136px." },
};

/** A class per role, written whole so the stylesheet scanner finds it. */
const SIZE_CLASS: Readonly<Record<string, string>> = {
  micro: "text-micro",
  caption: "text-caption",
  label: "text-label",
  "body-sm": "text-body-sm",
  body: "text-body",
  "body-lg": "text-body-lg",
  code: "text-code",
  counter: "text-counter",
  section: "text-section",
  subhead: "text-subhead",
  lead: "text-lead",
  subtitle: "text-subtitle",
  "title-sm": "text-title-sm",
  heading: "text-heading",
  title: "text-title",
  "title-lg": "text-title-lg",
  headline: "text-headline",
  display: "text-display",
  hero: "text-hero",
  "counter-phone": "text-counter-phone",
  "counter-xl": "text-counter-xl",
};

const GROUP_TITLE: Readonly<Record<Group, string>> = {
  regular: "Regular 400: reading and interface",
  medium: "Medium 500: titles and headings",
  clock: "Light 300 and 200: display clocks, 28px and up",
};

interface Row {
  name: string;
  spec: Spec;
  size: string;
  weight: number;
}

const ROWS: readonly Row[] = textTokenNames.flatMap((name): Row[] => {
  const spec = SPECS[name];
  const token = textToken(name);
  if (!spec || !token) return [];
  return [
    {
      name,
      spec,
      size: `${token.px}px · ${token.lineHeight} · ${token.letterSpacing}`,
      weight: WEIGHTS.get(name) ?? 400,
    },
  ];
});

function rowsOf(group: Group): Row[] {
  return ROWS.filter((row) => row.spec.group === group).sort((a, b) => (textToken(b.name)?.px ?? 0) - (textToken(a.name)?.px ?? 0));
}

function Heading({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <th scope="col" className="px-5 py-3 text-start text-label text-ink-3">
      <span className="flex items-center gap-2">
        {icon}
        {children}
      </span>
    </th>
  );
}

function Example({ row }: { row: Row }) {
  if (row.name === "counter-xl") return <Counter value={row.spec.sample} size="xl" />;
  return <p className={cn(SIZE_CLASS[row.name], "min-w-0 tabular-nums text-ink")}>{row.spec.sample}</p>;
}

function RoleTable({ group }: { group: Group }) {
  const rows = rowsOf(group);
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-section text-ink">{GROUP_TITLE[group]}</h3>
      <div role="region" aria-label={GROUP_TITLE[group]} tabIndex={0} className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-176 border-collapse text-start">
          <thead className="border-b border-line bg-surface">
            <tr>
              <Heading icon={<TextAaIcon size={16} aria-hidden="true" />}>Example</Heading>
              <Heading icon={<CodeIcon size={16} aria-hidden="true" />}>Role</Heading>
              <Heading icon={<ListBulletsIcon size={16} aria-hidden="true" />}>Use</Heading>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={row.name} className="align-middle">
                <td className="px-5 py-5">
                  <Example row={row} />
                </td>
                <td className="w-60 px-5 py-5 align-top">
                  <div className="flex flex-col items-start gap-1.5">
                    <Chip>{SIZE_CLASS[row.name]}</Chip>
                    <span className="text-caption text-ink-3 tabular-nums">
                      {row.size} · {row.weight}
                    </span>
                  </div>
                </td>
                <td className="w-64 px-5 py-5 align-top text-body-sm text-ink-3">{row.spec.usage}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const TASKS: readonly { title: string; space: string; time: string; urgent?: boolean }[] = [
  { title: "Send the Q4 brief", space: "Work", time: "09:30" },
  { title: "Review Ana's pull request", space: "Liberty", time: "11:00", urgent: true },
  { title: "Gym, legs", space: "Life", time: "17:45" },
];

const ROWS_OF_LIST: readonly { title: string; meta: string; count?: number }[] = [
  { title: "Glow Serum creatives", meta: "Edited 2h ago" },
  { title: "Promo pricing check", meta: "Needs you", count: 3 },
  { title: "July creative refresh", meta: "Edited yesterday" },
];

/** The same small room twice: a Liberty sidebar, a flat hairline table, list rows and a paragraph. Lockdown is only a wrapper. */
function Room({ mode }: { mode: "daylight" | "lockdown" }) {
  return (
    <div {...(mode === "lockdown" ? { "data-mode": "lockdown" } : {})} className="min-w-0">
      <div className="flex min-h-120 overflow-hidden rounded-xl border border-line bg-canvas text-ink">
        <nav aria-label={`Sidebar, ${mode}`} className="flex w-48 shrink-0 flex-col gap-0.5 border-e border-line bg-rail p-2">
          <NavItem label="Today" icon={<HouseSimpleIcon size={17} aria-hidden="true" />} current />
          <NavItem label="Inbox" icon={<TrayIcon size={17} aria-hidden="true" />} badge={3} badgeLabel="3 need you" surface="rail" />
          <NavItem label="Learn" icon={<BookOpenIcon size={17} aria-hidden="true" />} />
          <NavItem label="Lockdown" icon={<LockSimpleIcon size={17} aria-hidden="true" />} trailing={<span className="text-caption text-ink-3">Off</span>} />
          <p className="mt-5 mb-1 ps-2.5 text-caption text-ink-3">Spaces</p>
          <NavItem label="Liberty" icon={<CalendarBlankIcon size={17} aria-hidden="true" />} />
          <NavItem label="Reading" icon={<BookOpenIcon size={17} aria-hidden="true" />} />
        </nav>
        <div className="flex min-w-0 flex-1 flex-col gap-6 p-5">
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-title-sm text-ink">Three things today</h4>
            <Pill variant="plain">Tuesday</Pill>
          </div>

          <section aria-label="Tasks" className="flex flex-col gap-2">
            <h5 className="text-section text-ink">Schedule</h5>
            <div className="overflow-hidden rounded-xs border border-line">
              <table className="w-full border-collapse text-start">
                <thead>
                  <tr className="bg-sunken text-label text-ink-3">
                    <th scope="col" className="px-3 py-2 text-start">Task</th>
                    <th scope="col" className="px-3 py-2 text-start">Space</th>
                    <th scope="col" className="px-3 py-2 text-end">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {TASKS.map((task) => (
                    <tr key={task.title} className="border-t border-line text-label">
                      <td className="px-3 py-2.5 text-ink">{task.title}</td>
                      <td className="px-3 py-2.5 text-ink-3">{task.space}</td>
                      <td className="px-3 py-2.5 text-end text-ink tabular-nums">{task.time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-label="Deliverables" className="flex flex-col gap-1">
            <h5 className="mb-1 text-section text-ink">Deliverables</h5>
            <ul className="flex flex-col">
              {ROWS_OF_LIST.map((row) => (
                <li key={row.title} className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-body-sm text-ink">{row.title}</span>
                    <span className="text-caption text-ink-3">{row.meta}</span>
                  </div>
                  {row.count ? <Badge count={row.count} surface="canvas" aria-label={`${row.count} need you`} /> : null}
                </li>
              ))}
            </ul>
          </section>

          <section aria-label="Note" className="flex flex-col gap-2">
            <h5 className="text-subhead text-ink">Why the week felt slow</h5>
            <p className="max-w-xl text-body text-ink-2">
              Three meetings landed on Tuesday and ate the mornings, so the brief slid to the afternoon. Nothing is late; the work just moved. Tomorrow starts with the brief, before the inbox opens.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

export function TypographyPage() {
  return (
    <>
      <DocSection title="How weight is decided" description="The role decides, never the element. A role is one choice: size, leading, tracking and weight together.">
        <ul className="grid gap-6 sm:grid-cols-3">
          <li className="flex flex-col gap-1.5">
            <h3 className="text-section text-ink">Regular carries the interface</h3>
            <p className="text-body-sm text-ink-3">Rows, nav items, pills, body, numbers and meta are all 400. Ink against quiet ink and a soft fill carry the hierarchy.</p>
          </li>
          <li className="flex flex-col gap-1.5">
            <h3 className="text-section text-ink">Medium only on a title</h3>
            <p className="text-body-sm text-ink-3">section and up are 500 and need no font-medium beside them. A surface that asks for its own weight fails the style budget.</p>
          </li>
          <li className="flex flex-col gap-1.5">
            <h3 className="text-section text-ink">Tracking follows size</h3>
            <p className="text-body-sm text-ink-3">Small sizes stay open (+0.004em to +0.012em), reading copy sits at 0em, and titles tighten progressively from 16px up. Nothing under 28px is lighter than 400.</p>
          </li>
        </ul>
      </DocSection>

      <DocSection title="Type roles" description="Every role, largest first within its weight. The class name is the role; set it on any element.">
        <div className="flex flex-col gap-10">
          <RoleTable group="regular" />
          <RoleTable group="medium" />
          <RoleTable group="clock" />
        </div>
      </DocSection>

      <DocSection title="In the room" description="The same sidebar, flat table, list rows and paragraph, in daylight and in Lockdown. Structure is a hairline, never a shadow.">
        <div className="flex flex-col gap-8">
          <div className="flex min-w-0 flex-col gap-2">
            <h3 className="text-section text-ink">Daylight</h3>
            <Room mode="daylight" />
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <h3 className="text-section text-ink">Lockdown</h3>
            <Room mode="lockdown" />
          </div>
        </div>
      </DocSection>
    </>
  );
}
