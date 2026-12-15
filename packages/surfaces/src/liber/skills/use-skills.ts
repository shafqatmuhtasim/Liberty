import type { StreamRef } from "@liberty/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { skillsApi, SkillsApiError } from "./api";
import type { SkillsApi } from "./api";
import { parseBundleText } from "./model";
import type {
  CompiledSkillRunResult,
  Skill,
  SkillBundle,
  SkillCatalogId,
  SkillDraft,
  SkillProgramCapability,
  SkillProgramRuntime,
  SkillSelection,
  SuggestionReport,
} from "./model";

export interface SkillsState {
  readonly loading: boolean;
  readonly skills: readonly Skill[];
  readonly report: SuggestionReport | null;
  readonly selection: SkillSelection | null;
  /** The owner's automatic-memory setting, as the server holds it. */
  readonly autoMemory: boolean;
  readonly error: string | null;
  readonly notice: string | null;
  /** A skill another device edited first: the owner chooses whether to reload it. */
  readonly conflict: Skill | null;
  readonly busy: boolean;
}

const INITIAL: SkillsState = { loading: true, skills: [], report: null, selection: null, autoMemory: false, error: null, notice: null, conflict: null, busy: false };

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : "Something went wrong");

const replaceIn = (skills: readonly Skill[], next: Skill): Skill[] => (skills.some((s) => s.id === next.id) ? skills.map((s) => (s.id === next.id ? next : s)) : [...skills, next]);

export interface SkillsActions {
  readonly reload: () => Promise<void>;
  readonly save: (draft: SkillDraft, existing: Skill | null, sources?: readonly string[], suggestion?: string, catalogId?: SkillCatalogId) => Promise<boolean>;
  readonly saveSkill: (draft: SkillDraft, existing: Skill | null, sources?: readonly string[], suggestion?: string, catalogId?: SkillCatalogId) => Promise<Skill | null>;
  readonly installCatalog: (draft: SkillDraft, catalogId: SkillCatalogId) => Promise<Skill | null>;
  readonly setEnabled: (skill: Skill, enabled: boolean) => Promise<void>;
  readonly remove: (skill: Skill) => Promise<boolean>;
  readonly review: (skill: Skill, choice: "keep" | "delete") => Promise<Skill | null>;
  readonly exportBundle: (skill: Skill) => Promise<string | null>;
  readonly importBundle: (bundle: SkillBundle) => Promise<Skill | null>;
  readonly importText: (text: string) => Promise<boolean>;
  readonly preview: (text: string, targetStream?: StreamRef) => Promise<void>;
  readonly answer: (suggestion: string, answer: "accept" | "decline") => Promise<boolean>;
  readonly pause: (days: number | null) => Promise<void>;
  readonly resume: () => Promise<void>;
  readonly setProgram: (skill: Skill, input: { runtime: SkillProgramRuntime; script: string; capabilities: readonly SkillProgramCapability[] }) => Promise<Skill | null>;
  readonly clearProgram: (skill: Skill) => Promise<Skill | null>;
  readonly approveProgram: (skill: Skill) => Promise<Skill | null>;
  readonly runProgram: (skill: Skill, input?: Readonly<Record<string, unknown>>) => Promise<CompiledSkillRunResult | null>;
  readonly clearConflict: () => void;
  readonly setError: (message: string | null) => void;
}

/** Everything the skills screen reads and does. One request at a time, so a double tap cannot write twice. */
export function useSkills(stream: StreamRef, override?: SkillsApi, skipFetch = false): readonly [SkillsState, SkillsActions] {
  const api = useMemo(() => override ?? skillsApi(), [override]);
  const [state, setState] = useState<SkillsState>(INITIAL);
  const streamRef = useRef(stream);
  streamRef.current = stream;
  const streamKey = JSON.stringify(stream);
  const patch = useCallback((next: Partial<SkillsState>) => setState((s) => ({ ...s, ...next })), []);

  /** Runs one call, turning a refusal into a sentence and a stale edit into a conflict to review. */
  const run = useCallback(
    async <T>(work: () => Promise<T>, done?: (value: T) => Partial<SkillsState>): Promise<T | null> => {
      patch({ busy: true, error: null, notice: null, conflict: null });
      try {
        const value = await work();
        patch({ ...(done ? done(value) : {}), busy: false });
        return value;
      } catch (error) {
        patch({ busy: false, error: messageOf(error), conflict: error instanceof SkillsApiError ? error.current : null });
        return null;
      }
    },
    [patch],
  );

  const reload = useCallback(async () => {
    const loaded = await run(async () => {
      const [list, suggestions, preview] = await Promise.all([api.list(), api.suggestions(), api.preview(streamRef.current, "")]);
      return { list, report: suggestions.report, selection: preview.selection };
    });
    patch(loaded ? { loading: false, skills: loaded.list.skills, autoMemory: loaded.list.autoMemory, report: loaded.report, selection: loaded.selection } : { loading: false });
  }, [api, patch, run, streamKey]);

  useEffect(() => {
    if (skipFetch) return;
    void reload();
  }, [reload, skipFetch, streamKey]);

  const actions = useMemo<SkillsActions>(() => {
    const refreshReport = async () => (await api.suggestions()).report;
    const put = (skill: Skill, notice: string) => setState((s) => ({ ...s, skills: replaceIn(s.skills, skill), notice }));

    const saveSkill: SkillsActions["saveSkill"] = async (draft, existing, sources = [], suggestion, catalogId) => {
      const saved = await run(async () => {
        const out = existing ? await api.update(existing.id, draft, existing.revision) : await api.create(draft, sources, catalogId);
        if (suggestion) await api.answer(suggestion, "accept");
        return { skill: out.skill, report: suggestion ? await refreshReport() : null };
      });
      if (saved) {
        put(saved.skill, existing ? "Saved" : "Created");
        if (saved.report) patch({ report: saved.report });
      }
      return saved ? saved.skill : null;
    };

    const importBundle: SkillsActions["importBundle"] = async (bundle) => {
      const out = await run(() => api.importBundle(bundle));
      if (out) put(out.skill, "Imported and switched off. Read it, then turn it on.");
      return out ? out.skill : null;
    };

    return {
      reload,
      clearConflict: () => patch({ conflict: null, error: null }),
      setError: (error) => patch({ error, notice: null }),
      saveSkill,
      save: async (draft, existing, sources = [], suggestion, catalogId) => (await saveSkill(draft, existing, sources, suggestion, catalogId)) !== null,
      installCatalog: async (draft, catalogId) => {
        patch({ busy: true, error: null, notice: null, conflict: null });
        try {
          const out = await api.create(draft, [], catalogId);
          setState((s) => ({ ...s, busy: false, skills: replaceIn(s.skills, out.skill), notice: "Added to Yours" }));
          return out.skill;
        } catch (error) {
          if (error instanceof SkillsApiError && error.status === 409 && error.current) {
            const existing = error.current;
            setState((s) => ({ ...s, busy: false, skills: replaceIn(s.skills, existing), notice: "Already in Yours. Loaded the latest version." }));
            return existing;
          }
          patch({ busy: false, error: messageOf(error), conflict: error instanceof SkillsApiError ? error.current : null });
          return null;
        }
      },
      setEnabled: async (skill, enabled) => {
        const out = await run(() => api.setEnabled(skill.id, enabled));
        if (out) put(out.skill, enabled ? "Turned on" : "Turned off");
      },
      remove: async (skill) => {
        const out = await run(() => api.remove(skill.id));
        if (!out) return false;
        setState((s) => ({ ...s, skills: s.skills.filter((x) => x.id !== skill.id), notice: "Deleted" }));
        return true;
      },
      review: async (skill, choice) => {
        const out = await run(() => api.review(skill.id, choice));
        if (!out) return null;
        if (out.skill) {
          put(out.skill, "Kept");
          return out.skill;
        }
        setState((s) => ({ ...s, skills: s.skills.filter((x) => x.id !== skill.id), notice: "Deleted" }));
        return null;
      },
      exportBundle: async (skill) => {
        const out = await run(() => api.exportBundle(skill.id));
        return out ? JSON.stringify(out.bundle, null, 2) : null;
      },
      importBundle,
      importText: async (text) => {
        const parsed = parseBundleText(text);
        if (!parsed.ok) {
          patch({ error: parsed.why });
          return false;
        }
        const out = await run(() => api.importBundle(parsed.bundle));
        if (out) put(out.skill, "Imported and switched off. Read it, then turn it on.");
        return out !== null;
      },
      preview: async (text, targetStream) => {
        await run(() => api.preview(targetStream ?? streamRef.current, text), (out) => ({ selection: out.selection }));
      },
      answer: async (suggestion, answer) => {
        const updated = await run(async () => {
          await api.answer(suggestion, answer);
          return refreshReport();
        }, (report) => ({ report, notice: answer === "accept" ? "Noted" : "Declined. It comes back only if the pattern changes." }));
        return updated !== null;
      },
      pause: async (days) => {
        await run(() => api.pause(days), (out) => ({ report: out.report, notice: "Suggestions paused" }));
      },
      resume: async () => {
        await run(() => api.resume(), (out) => ({ report: out.report, notice: "Suggestions resumed" }));
      },
      setProgram: async (skill, input) => {
        const out = await run(() => api.setProgram(skill.id, { ...input, revision: skill.revision }));
        if (out) put(out.skill, "Shortcut script saved. Approve it to run at $0.");
        return out ? out.skill : null;
      },
      clearProgram: async (skill) => {
        const out = await run(() => api.clearProgram(skill.id, skill.revision));
        if (out) put(out.skill, "Shortcut script removed.");
        return out ? out.skill : null;
      },
      approveProgram: async (skill) => {
        if (!skill.program?.sha256) return null;
        const sha = skill.program.sha256;
        const out = await run(() => api.approveProgram(skill.id, sha));
        if (out) put(out.skill, "Shortcut approved. Ready to run at $0.");
        return out ? out.skill : null;
      },
      runProgram: async (skill, input) => {
        const out = await run(() => api.runProgram(skill.id, input));
        if (!out) return null;
        if (out.result.ok) {
          patch({ notice: `Ran in ${String(out.result.durationMs)}ms · ${String(out.result.llmCalls)} AI calls` });
        }
        return out.result;
      },
    };
  }, [api, patch, reload, run]);

  return [state, actions];
}
