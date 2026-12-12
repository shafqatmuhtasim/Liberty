import { CalendarIcon, ChartColumnIcon, CubeIcon, LearnIcon, RocketIcon, SendIcon, WandIcon } from "@liberty/ds";
import type { IconProps } from "@liberty/ds";
import type { ComponentType } from "react";
import type { Skill, SkillCatalogId } from "./model";

export type SkillIconComponent = ComponentType<Pick<IconProps, "size" | "className">>;

export interface CatalogSkill {
  readonly id: SkillCatalogId;
  readonly title: string;
  readonly summary: string;
  readonly instructions: string;
  readonly topics: readonly string[];
  readonly area: string;
  readonly preferredSpace?: string;
  readonly connector?: "gmail" | "gcal";
  readonly icon: SkillIconComponent;
}

/** Curated ready-made skills with production instructions that join chats by real scope and topic. */
export const CATALOG_SKILLS: readonly CatalogSkill[] = [
  {
    id: "weekly-review",
    title: "Weekly review",
    summary: "Reviews completed and open tasks, logged habits, and recorded decisions, then recommends three priorities for the week ahead.",
    instructions: [
      "## Process",
      "",
      "1. Ask which week or date range to review if it is not stated.",
      "2. Review completed and open tasks, logged habits, and recorded decisions from that period.",
      "3. Separate observed results from missing or unlogged records; never invent completion data.",
      "",
      "## Output",
      "",
      "- **Wins & patterns**: summarize up to 3 concrete wins, unresolved commitments, and repeated obstacles.",
      "- **Week ahead**: recommend 3 clear priorities with one short reason for each.",
      "",
      "## Guardrails",
      "",
      "Ask before changing priorities, tasks, or schedule blocks.",
    ].join("\n"),
    topics: ["weekly review", "review my week", "week ahead"],
    area: "Your tasks and habits",
    icon: ChartColumnIcon,
  },
  {
    id: "teach-me",
    title: "Teach me",
    summary: "Explains one concept with a concrete example, asks for a teach-back, finds specific gaps, and gives targeted practice.",
    instructions: [
      "## Approach",
      "",
      "1. Ask what the owner wants to learn and what they already understand if either is unclear.",
      "2. Explain **one concept** clearly with a concrete example before moving on.",
      "3. Ask the owner to explain it back in their own words and wait for their reply.",
      "",
      "## Practice loop",
      "",
      "- Identify specific gaps or misconceptions in their teach-back.",
      "- Give **one targeted exercise** focused on the weakest link.",
      "- Use a matching learning track when available.",
      "",
      "## Guardrails",
      "",
      "Record attempts only from real owner answers.",
    ].join("\n"),
    topics: ["teach me", "explain", "practice"],
    area: "Learn",
    icon: LearnIcon,
  },
  {
    id: "cold-outreach",
    title: "Cold outreach",
    summary: "Drafts a short, personalized first email grounded in one verifiable observation from an available source.",
    instructions: [
      "## Preparation",
      "",
      "1. Ask for the business, recipient, and goal if any of them are missing.",
      "2. Ground the opening in **one verifiable observation** from an available source and cite it.",
      "",
      "## Draft structure",
      "",
      "- **Subject line**: short, specific, and plain.",
      "- **Opening**: tie directly to the cited observation.",
      "- **Close**: end with one clear, low-friction question.",
      "",
      "## Guardrails",
      "",
      "Avoid invented claims, unverified numbers, or generic filler. Present the draft for review; sending or queueing an email requires explicit owner approval.",
    ].join("\n"),
    topics: ["cold outreach", "prospect", "first email"],
    area: "Drafting",
    connector: "gmail",
    icon: SendIcon,
  },
  {
    id: "release-checklist",
    title: "Release checklist",
    summary: "Checks changes, test results, migrations, config, release notes, and rollback plans before you ship.",
    instructions: [
      "## Before checking",
      "",
      "Ask for the release scope and target version if not specified.",
      "",
      "## Readiness checks",
      "",
      "- [ ] Code changes reviewed and scoped",
      "- [ ] Test results verified directly",
      "- [ ] Database migrations checked for reversibility",
      "- [ ] Configuration changes and secrets verified",
      "- [ ] Release notes and rollback plan ready",
      "",
      "## Reporting & guardrails",
      "",
      "- Separate **completed checks**, **missing evidence**, and **active blockers** clearly.",
      "- Propose concrete tasks for any gaps found.",
      "- Never claim a build passed, deployed, or shipped without direct evidence.",
    ].join("\n"),
    topics: ["release", "deploy", "ship"],
    area: "Releases",
    icon: RocketIcon,
  },
  {
    id: "redstone-helper",
    title: "Redstone helper",
    summary: "Plans builds in numbered stages with materials, how each mechanism works, verification steps, and edition differences.",
    instructions: [
      "## Gather context",
      "",
      "Ask for **Minecraft edition and version**, available materials, space dimensions, and the desired mechanism if missing.",
      "",
      "## Build plan",
      "",
      "1. Lay out the build in **numbered stages** with a materials list for each stage.",
      "2. Explain how each mechanism works in plain terms.",
      "3. Include a quick verification test before building further.",
      "",
      "## Edition notes",
      "",
      "Call out any **Java vs. Bedrock** edition differences (quasi-connectivity, update order, or tick timing) that affect the circuit.",
    ].join("\n"),
    topics: ["redstone", "minecraft"],
    area: "Builds and mechanisms",
    preferredSpace: "minecraft",
    icon: CubeIcon,
  },
  {
    id: "meeting-prep",
    title: "Meeting prep",
    summary: "Gathers calendar details, prior decisions, notes, and accessible messages into a concise brief with three questions.",
    instructions: [
      "## Gather context",
      "",
      "1. Ask which meeting and participants to prepare for if not specified.",
      "2. Gather calendar details, prior decisions, notes, and explicitly accessible correspondence.",
      "3. State clearly which sources were **not accessible** or **unavailable**.",
      "",
      "## Brief format",
      "",
      "- **Objective**: what a good outcome looks like.",
      "- **Key context**: relevant decisions and background.",
      "- **Open commitments**: unresolved items from prior threads.",
      "- **Questions**: 3 useful questions to move the call forward.",
      "",
      "## Guardrails",
      "",
      "Ask for explicit owner approval before sending notes or editing any calendar event.",
    ].join("\n"),
    topics: ["meeting prep", "prepare for meeting", "before the call"],
    area: "Meetings and notes",
    connector: "gcal",
    icon: CalendarIcon,
  },
];

export function catalogById(id: SkillCatalogId | string | null | undefined): CatalogSkill | null {
  if (!id) return null;
  return CATALOG_SKILLS.find((entry) => entry.id === id) ?? null;
}

/** Ready-made skills not yet installed in Yours (matched strictly by durable catalogId). */
export function availableCatalogSkills(installed: readonly Skill[]): readonly CatalogSkill[] {
  const taken = new Set(installed.map((skill) => skill.catalogId).filter((id): id is SkillCatalogId => Boolean(id)));
  return CATALOG_SKILLS.filter((entry) => !taken.has(entry.id));
}

export function skillIcon(skill: Pick<Skill, "catalogId">): SkillIconComponent {
  return catalogById(skill.catalogId)?.icon ?? WandIcon;
}
