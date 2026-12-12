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
      "1. Ask which week or date range to review if it is not stated.",
      "2. Review completed and open tasks, logged habits, and recorded decisions from that period.",
      "3. Separate observed results from missing or unlogged records; never invent completion data.",
      "4. Summarize up to 3 concrete wins, unresolved commitments, and repeated obstacles.",
      "5. Recommend 3 clear priorities for the week ahead with one short reason for each.",
      "6. Ask before changing priorities, tasks, or schedule blocks.",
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
      "1. Ask what the owner wants to learn and what they already understand if either is unclear.",
      "2. Explain one concept clearly with a concrete example before moving on.",
      "3. Ask the owner to explain it back in their own words and wait for their answer.",
      "4. Identify specific gaps or misconceptions in their reply and give one targeted exercise.",
      "5. Use a matching learning track when available, and record attempts only from real owner answers.",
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
      "1. Ask for the business, recipient, and goal if any of them are missing.",
      "2. Ground the opening in one verifiable observation from an available source and cite it.",
      "3. Write a short personalized subject line and first email ending with one clear question.",
      "4. Avoid invented claims, unverified numbers, or generic filler.",
      "5. Present the draft for review; sending or queueing an email requires explicit owner approval.",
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
      "1. Ask for the release scope and target version if not specified.",
      "2. Check code changes, test results, database migrations, configuration changes, release notes, and rollback plan.",
      "3. Separate completed checks, missing evidence, and active blockers clearly.",
      "4. Propose concrete tasks for any gaps found.",
      "5. Never claim a build passed, deployed, or shipped without direct evidence.",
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
      "1. Ask for Minecraft edition and version, available materials, space dimensions, and desired mechanism if missing.",
      "2. Lay out the build in numbered stages with a materials list for each stage.",
      "3. Explain how each mechanism works, how to test it before building further, and any Java vs. Bedrock differences.",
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
      "1. Ask which meeting and participants to prepare for if not specified.",
      "2. Gather calendar details, prior decisions, notes, and explicitly accessible correspondence.",
      "3. State clearly what sources were not accessible or unavailable.",
      "4. Produce the meeting objective, key context, open commitments, and 3 useful questions.",
      "5. Ask for explicit owner approval before sending notes or editing any calendar event.",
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
