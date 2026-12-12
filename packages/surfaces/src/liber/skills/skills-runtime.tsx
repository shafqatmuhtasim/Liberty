import type { StreamRef } from "@liberty/domain";
import { createContext, use, useEffect } from "react";
import type { ReactNode } from "react";
import { COMPANION_STREAM, useOptionalShell } from "../../shell/context";
import type { SkillsApi } from "./api";
import { useSkills } from "./use-skills";
import type { SkillsActions, SkillsState } from "./use-skills";

export type SkillsSession = readonly [SkillsState, SkillsActions];

/** Exported for tests that render against a fixed session; the app reaches it only through `SkillsRuntime`. */
export const SkillsRuntimeContext = createContext<SkillsSession | null>(null);

export interface SkillsRuntimeProps {
  readonly children: ReactNode;
  /** Optional API override for tests. */
  readonly api?: SkillsApi;
}

/**
 * Shared skills runtime keeping `SkillsPanel`, Split View `SkillDetail`, and chat `SkillDraftCard`
 * synchronized across every toggle, install, edit, import, review, and delete.
 */
export function SkillsRuntime({ children, api }: SkillsRuntimeProps) {
  const shell = useOptionalShell();
  const stream = shell?.stream ?? COMPANION_STREAM;
  const session = useSkills(stream, api);
  return <SkillsRuntimeContext value={session}>{children}</SkillsRuntimeContext>;
}

/** Reads the shared `SkillsRuntime` session when present, or creates an isolated session when rendered standalone or overridden. */
export function useSkillsSession(stream: StreamRef, apiOverride?: SkillsApi): SkillsSession {
  const shared = use(SkillsRuntimeContext);
  const useLocal = shared === null || apiOverride !== undefined;
  const local = useSkills(stream, apiOverride, !useLocal);
  return useLocal ? local : shared;
}

/** The shared session outlives the page, so the page asks the server again each time it opens. */
export function useReloadSharedOnOpen(reload: () => Promise<void>, apiOverride?: SkillsApi): void {
  const shared = use(SkillsRuntimeContext) !== null && apiOverride === undefined;
  useEffect(() => {
    if (shared) void reload();
  }, [reload, shared]);
}
