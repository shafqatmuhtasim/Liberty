import { browserDevice } from "@liberty/client";
import { classifyDelegation, type StreamRef } from "@liberty/domain";
import { useShell } from "../shell/context";
import type { OperatorPage } from "../shell/operator-pages";
import type { DelegationRequest } from "../shell/operator-slots";
import { LibraryPanel } from "./artifacts";
import { DecisionsPanel } from "./decisions";
import { ActivityPanel, JobFeed, submitJob } from "./jobs";
import { ResponsibilitiesPanel, AutomationsPanel } from "./responsibilities";
import { SkillsPanel } from "./skills";

function PageContent({ page, stream }: { page: Exclude<OperatorPage, "library">; stream: StreamRef }) {
  const { focus, openPanel } = useShell();
  const prompt = focus.prompt ?? "";
  switch (page) {
    case "activity":
      return <><DecisionsPanel stream={stream} /><ActivityPanel stream={stream} /></>;
    case "skills":
      return <SkillsPanel stream={stream} onResponsibility={prompt => openPanel("responsibilities", null, prompt)} />;
    case "responsibilities":
      return <ResponsibilitiesPanel key={prompt} stream={stream} prompt={prompt} />;
    case "automations":
      return <AutomationsPanel key={prompt} stream={stream} prompt={prompt} />;
  }
}

export function OperatorPanel({ page, stream }: { page: OperatorPage; stream: StreamRef }) {
  if (page === "library") return <LibraryPanel stream={stream} />;
  return <div className="flex min-w-0 flex-col gap-6 p-4"><PageContent page={page} stream={stream} /></div>;
}

export const OperatorFeed = JobFeed;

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
