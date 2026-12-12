import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { workspaceApi, WorkspaceApiError } from "./api";
import type { WorkspaceApi } from "./api";
import { newRunId } from "./model";
import type { KeptRun, RunFailure, RunInput, WorkspaceView } from "./model";

export interface WorkspaceState {
  readonly view: WorkspaceView | null;
  readonly loadError: string | null;
  readonly checking: boolean;
  readonly running: boolean;
  /** Why the latest run did not finish. Cleared by the next run. */
  readonly failure: RunFailure | null;
  /** The latest run that finished and produced output. A later failure leaves it as it was. */
  readonly kept: KeptRun | null;
}

export interface WorkspaceActions {
  readonly refresh: () => Promise<void>;
  readonly run: (script: string, inputs: readonly RunInput[]) => Promise<void>;
  readonly cancel: () => Promise<void>;
}

const INITIAL: WorkspaceState = { view: null, loadError: null, checking: false, running: false, failure: null, kept: null };

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : "Could not reach the server");

const failureFrom = (error: unknown): RunFailure => (error instanceof WorkspaceApiError ? error.failure : { code: "internal", message: messageOf(error) });

/**
 * What one run changes on screen. A finished run replaces the kept result; a failed one only says why, so the last
 * good result stays exactly as it was.
 */
export async function runOutcome(api: WorkspaceApi, id: string, script: string, inputs: readonly RunInput[], now: () => Date = () => new Date()): Promise<Partial<WorkspaceState>> {
  try {
    const result = await api.run(id, script, inputs);
    return { failure: null, kept: { at: now().toISOString(), inputs: inputs.map((f) => f.name), result } };
  } catch (error) {
    return { failure: failureFrom(error) };
  }
}

/** Everything the workspace screen reads and does. One run at a time on this screen, as on the server. */
export function useWorkspace(override?: WorkspaceApi): readonly [WorkspaceState, WorkspaceActions] {
  const api = useMemo(() => override ?? workspaceApi(), [override]);
  const [state, setState] = useState<WorkspaceState>(INITIAL);
  const runId = useRef<string | null>(null);
  const patch = useCallback((next: Partial<WorkspaceState>) => { setState((s) => ({ ...s, ...next })); }, []);

  const load = useCallback(
    async (read: () => Promise<WorkspaceView>) => {
      patch({ checking: true, loadError: null });
      try {
        patch({ view: await read(), checking: false });
      } catch (error) {
        patch({ loadError: messageOf(error), checking: false });
      }
    },
    [patch],
  );

  useEffect(() => {
    void load(api.status);
  }, [api, load]);

  const actions = useMemo<WorkspaceActions>(
    () => ({
      refresh: () => load(api.refresh),
      run: async (script, inputs) => {
        if (runId.current !== null) return;
        const id = newRunId();
        runId.current = id;
        patch({ running: true, failure: null });
        try {
          patch(await runOutcome(api, id, script, inputs));
        } finally {
          runId.current = null;
          patch({ running: false });
          await load(api.status);
        }
      },
      cancel: async () => {
        const id = runId.current;
        if (id !== null) await api.cancel(id).catch(() => undefined);
      },
    }),
    [api, load, patch],
  );

  return [state, actions];
}
