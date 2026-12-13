import { browserDevice, createJobsClient } from "@liberty/client";
import type { JobWrite } from "@liberty/client";
import type { OperatorJobOptions, StreamRef } from "@liberty/domain";
import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { JobCompletionWatcher } from "./job-completions";
import { createJobsStore, spaceOfStream } from "./store";
import type { JobsSnapshot, JobsStore } from "./store";

/** What a composer may ask to run in the background. */
export type JobKind = "research" | "artifact" | "pipeline" | "script";

export interface SubmitJobRequest extends OperatorJobOptions {
  readonly kind: JobKind;
  readonly text: string;
  readonly stream: StreamRef;
  /** Make one per request and reuse it on every retry: the same id is the same job, never a second one. */
  readonly clientMessageId: string;
}

/**
 * Same-origin and the same device the store signs with, so a job belongs to the person who is already signed in.
 * Made on first use, so importing this file touches nothing.
 */
let shared: JobsStore | null = null;
const sharedStore = (): JobsStore => (shared ??= createJobsStore(createJobsClient({ origin: "", deviceId: browserDevice() })));

/** Replaces the app-wide store that `submitJob` and the panels use. For tests, and for a host that signs requests differently. */
export function setAppJobsStore(store: JobsStore | null): void {
  shared = store;
}

const StoreContext = createContext<JobsStore | null>(null);

/** Gives the panels below it a store of their own instead of the app-wide one. `submitJob` always uses the app-wide store. */
export function JobsProvider({ store, children }: { store: JobsStore; children: ReactNode }) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export const useJobsStore = (): JobsStore => useContext(StoreContext) ?? sharedStore();

/** The live job list. Following the server starts with the first screen that shows it and ends with the last. */
export function useJobs(): { readonly store: JobsStore; readonly snapshot: JobsSnapshot } {
  const store = useJobsStore();
  useEffect(() => store.open(), [store]);
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  return { store, snapshot };
}

/**
 * Starts background work and resolves once the server has accepted it. A lost answer is asked again with the same
 * id, so it can never start twice; a refusal (paused server, bad input) rejects with the reason in plain words.
 */
export async function submitJob(request: SubmitJobRequest): Promise<JobWrite> {
  const { kind, text, stream, clientMessageId, artifactId, expectedRevision, inputFile } = request;
  return sharedStore().submit({
    kind,
    text,
    stream,
    spaceId: spaceOfStream(stream),
    clientMessageId,
    ...(artifactId === undefined ? {} : { artifactId }),
    ...(expectedRevision === undefined ? {} : { expectedRevision }),
    ...(inputFile === undefined ? {} : { inputFile }),
  });
}

/** What must stay running for jobs started here, wherever the person goes next. */
export function JobsRuntime({ children }: { readonly children: ReactNode }) {
  return (
    <>
      {children}
      <JobCompletionWatcher />
    </>
  );
}
