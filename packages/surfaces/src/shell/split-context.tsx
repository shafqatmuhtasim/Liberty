import type { ArtifactKind, BrowserApprovalPrompt, LedgerId } from "@liberty/domain";
import { createContext, use, useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useOptionalShell } from "./context";
import type { Shell } from "./context";
import { EMPTY_SPLIT, activateTab, closeAllTabs, closeTab, openTab } from "./split-model";
import type { SplitState, SplitTarget } from "./split-model";

export interface RunTraceStep {
  readonly label: string;
  readonly status?: "running" | "done" | "error";
  readonly detail?: string;
  readonly source?: string;
}

export interface RunTraceRecord {
  readonly id: LedgerId;
  readonly streamKey: string;
  readonly seconds: number;
  readonly steps: readonly RunTraceStep[];
  readonly title?: string;
}

export interface ArtifactSplitMeta {
  readonly rev: number;
  readonly kind?: ArtifactKind;
  readonly title?: string;
}

export interface BrowserFrameState {
  readonly sessionId: string;
  readonly url: string;
  readonly title: string;
  readonly imageBase64: string;
  readonly updatedAt: number;
  readonly approval?: BrowserApprovalPrompt;
}

export interface SplitController extends SplitState {
  openSplitTab(target: SplitTarget, title: string): void;
  activateSplitTab(key: string): void;
  closeSplitTab(key: string): void;
  closeAllSplitTabs(): void;
  expandSplitTab(key: string): void;
  publishRunTrace(record: RunTraceRecord): void;
  getRunTrace(streamKey: string, id: LedgerId): RunTraceRecord | undefined;
  recordArtifactMeta(id: string, meta: ArtifactSplitMeta): void;
  getArtifactMeta(id: string): ArtifactSplitMeta | undefined;
  recordBrowserFrame(frame: BrowserFrameState): void;
  getBrowserFrame(sessionId: string): BrowserFrameState | undefined;
}

const NOOP_SPLIT: SplitController = {
  ...EMPTY_SPLIT,
  openSplitTab: () => undefined,
  activateSplitTab: () => undefined,
  closeSplitTab: () => undefined,
  closeAllSplitTabs: () => undefined,
  expandSplitTab: () => undefined,
  publishRunTrace: () => undefined,
  getRunTrace: () => undefined,
  recordArtifactMeta: () => undefined,
  getArtifactMeta: () => undefined,
  recordBrowserFrame: () => undefined,
  getBrowserFrame: () => undefined,
};

const SplitContext = createContext<SplitController | null>(null);

const traceKey = (streamKey: string, id: LedgerId): string => `${streamKey}:${id}`;

function expandTarget(shell: Shell | null, target: SplitTarget): void {
  if (!shell) return;
  switch (target.kind) {
    case "artifact":
      shell.openPanelObject("library", "artifact", target.id);
      return;
    case "job":
      shell.openPanelObject("activity", "job", target.id);
      return;
    case "space":
      shell.openSpace(target.id);
      return;
    case "track":
      shell.openTrack(target.id);
      return;
    case "skill":
      shell.openPanel("skills");
      return;
    case "run":
      shell.openThread(target.streamKey, target.id);
      return;
    case "browser":
      return;
  }
}

/** Room-scoped Split View & Run Trace state controller. */
export function SplitProvider({ children }: { readonly children: ReactNode }) {
  const shell = useOptionalShell();
  const [state, setState] = useState<SplitState>(EMPTY_SPLIT);
  const [traces, setTraces] = useState<ReadonlyMap<string, RunTraceRecord>>(() => new Map());
  const [artifactMeta, setArtifactMeta] = useState<ReadonlyMap<string, ArtifactSplitMeta>>(() => new Map());
  const [browserFrames, setBrowserFrames] = useState<ReadonlyMap<string, BrowserFrameState>>(() => new Map());

  const openSplitTab = useCallback(
    (target: SplitTarget, title: string) => {
      setState((prev) => openTab(prev, target, title));
      if (!shell) return;
      if (shell.focus.panel !== null && !(shell.focus.panel === "skills" && target.kind === "skill")) shell.closePanel();
      if (shell.room !== "liber") shell.expandLiber();
    },
    [shell],
  );

  const activateSplitTab = useCallback((key: string) => {
    setState((prev) => activateTab(prev, key));
  }, []);

  const closeSplitTab = useCallback((key: string) => {
    setState((prev) => closeTab(prev, key));
  }, []);

  const closeAllSplitTabs = useCallback(() => {
    setState(closeAllTabs());
  }, []);

  const expandSplitTab = useCallback(
    (key: string) => {
      const tab = state.tabs.find((each) => each.key === key);
      if (!tab) return;
      expandTarget(shell, tab.target);
      setState(closeAllTabs());
    },
    [shell, state.tabs],
  );

  const publishRunTrace = useCallback((record: RunTraceRecord) => {
    setTraces((prev) => {
      const next = new Map(prev);
      next.set(traceKey(record.streamKey, record.id), record);
      return next;
    });
  }, []);

  const getRunTrace = useCallback(
    (streamKey: string, id: LedgerId): RunTraceRecord | undefined => traces.get(traceKey(streamKey, id)),
    [traces],
  );

  const recordArtifactMeta = useCallback((id: string, meta: ArtifactSplitMeta) => {
    setArtifactMeta((prev) => {
      const existing = prev.get(id);
      if (existing && existing.rev === meta.rev && existing.kind === meta.kind && existing.title === meta.title) {
        return prev;
      }
      const next = new Map(prev);
      next.set(id, meta);
      return next;
    });
  }, []);

  const getArtifactMeta = useCallback(
    (id: string): ArtifactSplitMeta | undefined => artifactMeta.get(id),
    [artifactMeta],
  );

  const recordBrowserFrame = useCallback((frame: BrowserFrameState) => {
    setBrowserFrames((prev) => {
      const next = new Map(prev);
      next.set(frame.sessionId, frame);
      return next;
    });
  }, []);

  const getBrowserFrame = useCallback(
    (sessionId: string): BrowserFrameState | undefined => browserFrames.get(sessionId),
    [browserFrames],
  );

  const controller = useMemo<SplitController>(
    () => ({
      tabs: state.tabs,
      activeKey: state.activeKey,
      openSplitTab,
      activateSplitTab,
      closeSplitTab,
      closeAllSplitTabs,
      expandSplitTab,
      publishRunTrace,
      getRunTrace,
      recordArtifactMeta,
      getArtifactMeta,
      recordBrowserFrame,
      getBrowserFrame,
    }),
    [state.tabs, state.activeKey, openSplitTab, activateSplitTab, closeSplitTab, closeAllSplitTabs, expandSplitTab, publishRunTrace, getRunTrace, recordArtifactMeta, getArtifactMeta, recordBrowserFrame, getBrowserFrame],
  );

  return <SplitContext value={controller}>{children}</SplitContext>;
}

/** Returns the active Split View controller, or throws outside `<SplitProvider>`. */
export function useSplit(): SplitController {
  const split = use(SplitContext);
  if (!split) throw new Error("useSplit() must be used inside <SplitProvider>");
  return split;
}

/** Returns the active Split View controller, or a safe no-op fallback outside `<SplitProvider>`. */
export function useOptionalSplit(): SplitController {
  return use(SplitContext) ?? NOOP_SPLIT;
}
