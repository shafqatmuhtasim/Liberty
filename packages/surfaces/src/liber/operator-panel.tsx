import { browserDevice } from "@liberty/client";
import { classifyDelegation, type LedgerId, type SkillDraftPayload, type StreamRef } from "@liberty/domain";
import type { ReactNode } from "react";
import { useShell } from "../shell/context";
import type { OperatorPage } from "../shell/operator-pages";
import type { DelegationRequest, OperatorCounts } from "../shell/operator-slots";
import type { OperatorSplitTarget } from "../shell/split-model";
import { LibraryPanel } from "./artifacts";
import { DecisionsPanel } from "./decisions";
import { ActivityPanel, JobFeed, submitJob } from "./jobs";
import { useJobs } from "./jobs/runtime";
import { isActive } from "./jobs/store";
import { Page } from "./parts";
import { ResponsibilitiesPanel, AutomationsPanel } from "./responsibilities";
import { SkillDetail, SkillDraftCard, SkillsPanel, SkillsRuntime } from "./skills";

function PageContent({ page, stream }: { page: Exclude<OperatorPage, "library" | "skills">; stream: StreamRef }) {
  const { focus } = useShell();
  const prompt = focus.prompt ?? "";
  switch (page) {
    case "activity":
      return <><DecisionsPanel stream={stream} /><ActivityPanel stream={stream} /></>;
    case "responsibilities":
      return <ResponsibilitiesPanel key={prompt} stream={stream} prompt={prompt} />;
    case "automations":
      return <AutomationsPanel key={prompt} stream={stream} prompt={prompt} />;
  }
}

/** Skills lays out its own page, wider than the others, so it does not sit inside `Page`. */
function SkillsPage({ stream }: { stream: StreamRef }) {
  const { openPanel } = useShell();
  return <SkillsPanel stream={stream} onResponsibility={prompt => openPanel("responsibilities", null, prompt)} />;
}

export function OperatorPanel({ page, stream }: { page: OperatorPage; stream: StreamRef }) {
  if (page === "library") return <LibraryPanel stream={stream} />;
  if (page === "skills") return <SkillsPage stream={stream} />;
  return <Page><PageContent page={page} stream={stream} /></Page>;
}

export const OperatorFeed = JobFeed;

/** Operator-side Split View renderer (artifact and job views are not wired yet). */
export function OperatorSplitContent({ target, stream }: { readonly target: OperatorSplitTarget; readonly stream: StreamRef }) {
  if (target.kind === "skill") return <SkillDetail id={target.id} source={target.source} stream={stream} />;
  return null;
}

/** Inline permission decision feed for unrendered active decisions (implemented in Wave 2). */
export function OperatorDecisionFeed(_props: { readonly stream: StreamRef; readonly renderedIds: ReadonlySet<string> }) {
  return null;
}

/** Inline permission card bound to a persisted external decision id (implemented in Wave 2). */
export function OperatorDecisionPart(_props: { readonly id: string }) {
  return null;
}

/** Inline skill creation card bound to a Liber skill_draft reply part. */
export function OperatorSkillDraftPart({ draft, stream }: { readonly draft: SkillDraftPayload; readonly stream: StreamRef }) {
  return <SkillDraftCard draft={draft} stream={stream} />;
}

/** Compact job status/artifact receipt attached to the triggering user message (implemented in Wave 2). */
export function OperatorJobReceipt(_props: { readonly messageId: LedgerId; readonly stream: StreamRef }) {
  return null;
}

/** Registers a locally initiated job id for session-only Split View auto-open (implemented in Wave 2). */
export function registerAutoOpenJob(_jobId: string, _streamKey: string, _clientMessageId?: string): void {
  return undefined;
}

/** Session-scoped operator runtime bridge mounted inside ShellProvider and SplitProvider. */
export function OperatorRuntime({ children }: { readonly children: ReactNode }) {
  return <SkillsRuntime>{children}</SkillsRuntime>;
}

const NO_COUNTS: OperatorCounts = {};

/** What the sidebar counts: the background jobs running now, beside Activity. Nothing running, nothing shown. */
export function useOperatorCounts(): OperatorCounts {
  const { snapshot } = useJobs();
  const running = snapshot.jobs.filter(isActive).length;
  return running > 0 ? { activity: running } : NO_COUNTS;
}

export async function submitDelegation({ text, stream, clientMessageId, openDraft }: DelegationRequest): Promise<boolean> {
  const request = classifyDelegation(text, "chat");
  if (!request) return false;
  const { kind, instruction } = request;
  if (kind === "responsibility" || kind === "reminder") {
    const saved = await fetch("/api/v1/chat/operator-draft", {
      method: "POST", headers: { "x-liberty-device": browserDevice(), "content-type": "application/json" },
      body: JSON.stringify({ stream, clientMessageId, text }),
    });
    if (!saved.ok) throw new Error("Could not save this request.");
    openDraft(kind === "responsibility" ? "responsibilities" : "automations", instruction);
    return true;
  }
  const jobText = kind === "research" && /^\/research\s/i.test(text.trim()) ? "Research " + instruction : instruction;
  await submitJob({ kind, text: jobText, stream, clientMessageId });
  return true;
}
