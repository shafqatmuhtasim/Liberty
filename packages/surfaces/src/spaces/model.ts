import { useItems } from "@liberty/client";
import type { Item } from "@liberty/domain";
import { edit } from "@liberty/domain";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { useModuleBlock } from "../shell/modules";
import { parseSpaceBody, serializeSpaceBody } from "../shell/space-tabs";
import type { SpaceBodyState } from "../shell/space-tabs";

export type Space = Item<"space">;
export type Task = Item<"task">;
export type Decision = Item<"decision">;
export type Note = Item<"note">;
export type Person = Item<"person">;
export type Curiosity = Item<"curiosity">;
export type TaskState = Task["fields"]["state"];

/** The four modes every space has. Custom pages live in Docs as `custom:<id>`; the release checklist lives in Tasks. */
export type SpaceMode = "overview" | "tasks" | "docs" | "details";

export const SPACE_MODES: readonly { readonly value: SpaceMode; readonly label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "tasks", label: "Tasks" },
  { value: "docs", label: "Docs" },
  { value: "details", label: "Details" },
];

export const CUSTOM_PREFIX = "custom:";

/** The releases module stores each step as this kind. Spelled out here: surfaces read modules only through their blocks. */
export const RELEASE_CHECK = "releases/release_check";

const RANK: Readonly<Record<TaskState, number>> = { doing: 0, todo: 1, done: 2, dropped: 3 };

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const isOpenTask = (task: Task) => task.fields.state === "todo" || task.fields.state === "doing";
export const isOpenDecision = (decision: Decision) => decision.fields.state === "open";

/** In progress first, then the rest of what is open, then done; each in the order it was made. */
export const byWork = (a: Task, b: Task) => RANK[a.fields.state] - RANK[b.fields.state] || byId(a, b);

/** Newest first: ids are minted in time order. */
export const newestFirst = (a: { id: string }, b: { id: string }) => byId(b, a);

/** The one thing a space is on: whatever is in progress, else the oldest open task. */
export function topTask(tasks: readonly Task[]): Task | undefined {
  return tasks.filter(isOpenTask).toSorted(byWork)[0];
}

export const plural = (count: number, one: string, many = `${one}s`) => `${String(count)} ${count === 1 ? one : many}`;

export function wordCount(text: string): number {
  return text.trim().match(/\S+/g)?.length ?? 0;
}

/** Markdown as one plain line: no markers, no fences, no links' addresses. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function excerpt(markdown: string, max = 120): string {
  const plain = plainText(markdown);
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

/** Only web addresses open from Liberty; anything else stays plain words. */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** "github.com" for a link, without the www. */
export function domainOf(url: string | null | undefined): string | null {
  const href = safeHref(url);
  if (!href) return null;
  return new URL(href).hostname.replace(/^www\./, "");
}

/** A short id for a custom tab or one of its rows. Works on plain http too, where randomUUID is missing. */
export function localId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * A space's brief and custom tabs, read from its body, and a way to write them back as one durable edit with Undo.
 * Each write is a change to the body as last drawn, so the brief and every custom tab travel together.
 */
export function useSpaceBody(space: Space) {
  const commit = useCommit();
  const state = parseSpaceBody(space.body);
  const write = (done: string, change: (current: SpaceBodyState) => SpaceBodyState) => {
    const next = serializeSpaceBody(change(parseSpaceBody(space.body)));
    if (next === space.body) return;
    void commit(done, edit(space, {}, next));
  };
  return { ...state, write };
}

/** A Minecraft space, or one already tracking a release, shows the checklist; any other space can ask for it. */
export interface ReleaseChecklist {
  readonly available: boolean;
  readonly shown: boolean;
  show(): void;
}

export function useReleaseChecklist(space: Space): ReleaseChecklist {
  const available = useModuleBlock("releases", "checklist") !== null;
  const tracking = useItems(RELEASE_CHECK, space.id).length > 0;
  const [asked, setAsked] = useState(false);
  return {
    available,
    shown: available && (asked || tracking || space.fields.name.trim().toLowerCase() === "minecraft"),
    show() {
      setAsked(true);
    },
  };
}

export type SpaceBody = ReturnType<typeof useSpaceBody>;
