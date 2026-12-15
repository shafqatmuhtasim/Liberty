import { browserDevice } from "@liberty/client";
import type { StreamRef } from "@liberty/domain";
import { failureMessage } from "./model";
import type {
  CompiledSkillRunResult,
  Skill,
  SkillBundle,
  SkillCatalogId,
  SkillDraft,
  SkillProgramCapability,
  SkillProgramRuntime,
  SkillSelection,
  Suggestion,
  SuggestionReport,
} from "./model";

export class SkillsApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The skill as it is now, when another device edited it first. */
    readonly current: Skill | null,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

async function call<T>(fetcher: Fetch, path: string, method: "GET" | "POST" | "PUT", body?: unknown): Promise<T> {
  const res = await fetcher(path, {
    method,
    headers: { "x-liberty-device": browserDevice(), accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const parsed = (await res.json().catch(() => null)) as { readonly current?: Skill } | null;
  if (!res.ok) throw new SkillsApiError(res.status, failureMessage(res.status, parsed), parsed?.current ?? null);
  return parsed as T;
}

/** The calls the panel makes, over `fetch`. Tests pass their own `fetch`; the app passes none. */
export function skillsApi(fetcher: Fetch = (...args) => fetch(...args)) {
  const base = "/api/v1/skills";
  const id = (skill: string) => `${base}/${encodeURIComponent(skill)}`;
  return {
    list: () => call<{ skills: readonly Skill[]; autoMemory: boolean }>(fetcher, base, "GET"),
    create: (skill: SkillDraft, sources: readonly string[] = [], catalogId?: SkillCatalogId) =>
      call<{ skill: Skill }>(fetcher, base, "POST", catalogId === undefined ? { skill, sources } : { skill, sources, catalogId }),
    update: (skill: string, draft: SkillDraft, revision: number) => call<{ skill: Skill }>(fetcher, id(skill), "PUT", { skill: draft, revision }),
    setEnabled: (skill: string, enabled: boolean) => call<{ skill: Skill }>(fetcher, `${id(skill)}/enabled`, "POST", { enabled }),
    remove: (skill: string) => call<{ ok: true }>(fetcher, `${id(skill)}/delete`, "POST", {}),
    review: (skill: string, choice: "keep" | "delete") => call<{ skill: Skill | null }>(fetcher, `${id(skill)}/review`, "POST", { choice }),
    exportBundle: (skill: string) => call<{ bundle: SkillBundle }>(fetcher, `${id(skill)}/export`, "GET"),
    importBundle: (bundle: unknown) => call<{ skill: Skill }>(fetcher, `${base}/import`, "POST", { bundle }),
    preview: (stream: StreamRef, text: string) => call<{ selection: SkillSelection }>(fetcher, `${base}/preview`, "POST", { stream, text }),
    suggestions: () => call<{ report: SuggestionReport }>(fetcher, `${base}/suggestions`, "GET"),
    answer: (suggestion: string, answer: "accept" | "decline") => call<{ suggestion: Suggestion }>(fetcher, `${base}/suggestions/${encodeURIComponent(suggestion)}/answer`, "POST", { answer }),
    pause: (days: number | null) => call<{ report: SuggestionReport }>(fetcher, `${base}/suggestions/pause`, "POST", { days }),
    resume: () => call<{ report: SuggestionReport }>(fetcher, `${base}/suggestions/resume`, "POST", {}),
    setProgram: (skill: string, input: { runtime: SkillProgramRuntime; script: string; capabilities: readonly SkillProgramCapability[]; revision: number }) =>
      call<{ skill: Skill }>(fetcher, `${id(skill)}/program`, "POST", input),
    clearProgram: (skill: string, revision: number) => call<{ skill: Skill }>(fetcher, `${id(skill)}/program`, "POST", { clear: true, revision }),
    approveProgram: (skill: string, sha256: string) => call<{ skill: Skill }>(fetcher, `${id(skill)}/approve-program`, "POST", { sha256 }),
    runProgram: (skill: string, input?: Readonly<Record<string, unknown>>) =>
      call<{ ok: boolean; result: CompiledSkillRunResult }>(fetcher, `${id(skill)}/run`, "POST", input ? { input } : {}),
  };
}

export type SkillsApi = ReturnType<typeof skillsApi>;
