import type { StreamRef } from "@liberty/domain";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgreementDetails, CustomizeForm } from "../agreement";
import { usageWords } from "../logic";
import { ResponsibilitiesPanel } from "../responsibilities-panel";
import { BriefingList } from "../review";
import type { Briefing, Responsibility, Terms } from "../wire";

const seen = vi.hoisted(() => ({
  buttons: [] as { readonly label: string; readonly disabled?: boolean; readonly onClick?: () => void }[],
  switches: new Map<string, { readonly checked: boolean; readonly toggle: (next: boolean) => void }>(),
  forms: new Map<string, () => void>(),
  requests: [] as { readonly method: string; readonly path: string; readonly body?: unknown }[],
  polledData: { responsibilities: [] as Responsibility[] },
}));

vi.mock(import("@liberty/ds"), async (original) => {
  const ds = await original();
  const labelOf = (node: ReactNode): string => {
    if (typeof node === "string") return node;
    if (typeof node === "number") return String(node);
    return Array.isArray(node) ? node.map(labelOf).join("") : "";
  };
  return {
    ...ds,
    Button: (props: Parameters<typeof ds.Button>[0]) => {
      const label = labelOf(props.children);
      seen.buttons.push({ label, disabled: props.disabled, onClick: props.onClick as (() => void) | undefined });
      return <ds.Button {...props} />;
    },
    Switch: (props: Parameters<typeof ds.Switch>[0]) => {
      seen.switches.set(props.label, {
        checked: props.checked === true,
        toggle: (next) => props.onCheckedChange?.(next),
      });
      return <ds.Switch {...props} />;
    },
  };
});

vi.mock(import("../api"), async (original) => ({
  ...(await original()),
  request: async <T,>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> => {
    seen.requests.push({ method, path, body });
    return {} as T;
  },
  usePolled: <T,>(loader: () => Promise<T>) => {
    const key = loader.toString();
    const data = (key.includes("/api/v1/responsibilities") ? seen.polledData.responsibilities : []) as T | null;
    return { data, error: null, reload: async () => undefined };
  },
  useAction: (reload: () => Promise<void>) => ({
    busy: false,
    run: async (fn: () => Promise<unknown>) => {
      await fn();
      await reload();
      return true;
    },
  }),
}));

const STREAM: StreamRef = { stream: "companion" };

function baseTerms(over: Partial<Terms> = {}): Terms {
  return {
    objective: "Keep the Zitemaker pipeline healthy.",
    measures: ["Follow-ups due"],
    helpWhen: ["Zitemaker cannot be read"],
    scopes: { sources: ["zitemaker.pipeline"], actions: ["review_item", "propose_follow_up", "briefing", "queue_research"] },
    limits: { checksPerDay: 24, notificationsPerDay: 6, followUpsPerDay: 10, prospectRunsPerWeek: 2 },
    notify: { preset: "balanced", quietHours: null },
    tz: "UTC",
    rules: [],
    prospecting: {
      enabled: true,
      minActiveLeads: 5,
      query: "Independent dental clinics in Austin without online booking",
      maxProspects: 10,
      cooldownHours: 48,
    },
    ...over,
  };
}

function makeResponsibility(over: Partial<Responsibility> = {}): Responsibility {
  return {
    id: "resp-1",
    status: "active",
    terms: baseTerms(),
    pendingTerms: null,
    tainted: false,
    health: { state: "fresh", lastSuccessAt: "2026-12-13T09:00:00Z", lastFailure: null, consecutiveFailures: 0, expectedBy: null },
    openItems: 0,
    nextCheckAt: "2026-12-13T13:00:00Z",
    prospectingPaused: false,
    lastProspectJobAt: "2026-12-12T15:00:00Z",
    rules: [],
    usage: [
      { metric: "checks", used: 3, limit: 24 },
      { metric: "prospect_runs", used: 1, limit: 2 },
    ],
    endReason: null,
    ...over,
  };
}

beforeEach(() => {
  seen.buttons.length = 0;
  seen.switches.clear();
  seen.forms.clear();
  seen.requests.length = 0;
  seen.polledData.responsibilities = [];
});

describe("Responsibilities auto-prospecting & capacity pause", () => {
  it("renders auto-prospecting terms, queue_research scope, and prospect_runs usage", () => {
    const html = renderToStaticMarkup(<AgreementDetails terms={baseTerms()} />);
    expect(html).toContain("Auto-prospecting");
    expect(html).toContain("When active leads drop below 5");
    expect(html).toContain("Independent dental clinics in Austin without online booking");
    expect(html).toContain("up to 10 prospects");
    expect(html).toContain("48h cooldown");
    expect(html).toContain("max 2/week");
    expect(html).toContain("Queue prospect research when leads run low");
    expect(usageWords(makeResponsibility().usage)).toBe("3 of 24 reads · 1 of 2 prospect runs");
  });

  it("renders Auto-prospecting fields in CustomizeForm when enabled and hides them when disabled", () => {
    const enabledHtml = renderToStaticMarkup(
      <CustomizeForm terms={baseTerms()} submitLabel="Save" busy={false} onSubmit={() => undefined} onCancel={() => undefined} />,
    );
    expect(enabledHtml).toContain("Auto-prospecting");
    expect(enabledHtml).toContain("Search query");
    expect(enabledHtml).toContain("Min active leads");
    expect(enabledHtml).toContain("Max prospects per run");
    expect(enabledHtml).toContain("Cooldown (hours)");
    expect(enabledHtml).toContain("Runs per week");

    const disabledTerms = baseTerms({
      prospecting: undefined,
      scopes: { sources: ["zitemaker.pipeline"], actions: ["review_item", "briefing"] },
      limits: { checksPerDay: 24, notificationsPerDay: 6, followUpsPerDay: 10 },
    });
    const disabledHtml = renderToStaticMarkup(
      <CustomizeForm terms={disabledTerms} submitLabel="Save" busy={false} onSubmit={() => undefined} onCancel={() => undefined} />,
    );
    expect(disabledHtml).toContain("Auto-prospecting");
    expect(disabledHtml).not.toContain("Min active leads");
  });

  it("shows Pause prospecting when active & unpaused and posts /prospecting/pause", async () => {
    seen.polledData.responsibilities = [makeResponsibility({ prospectingPaused: false })];
    const html = renderToStaticMarkup(<ResponsibilitiesPanel stream={STREAM} />);

    expect(html).toContain("Pause prospecting");
    expect(html).not.toContain("Prospecting paused");
    expect(html).toContain("1 of 2 prospect runs");

    const pauseBtn = seen.buttons.find((b) => b.label === "Pause prospecting");
    expect(pauseBtn).toBeDefined();
    pauseBtn?.onClick?.();

    await vi.waitFor(() => {
      expect(seen.requests).toContainEqual({ method: "POST", path: "/api/v1/responsibilities/resp-1/prospecting/pause", body: {} });
    });
  });

  it("shows Prospecting paused tag and Resume prospecting when paused, and posts /prospecting/resume", async () => {
    const r = makeResponsibility({
      prospectingPaused: true,
      pendingTerms: {
        scopes: { sources: ["zitemaker.pipeline"], actions: ["review_item", "propose_follow_up", "briefing", "queue_research"] },
        limits: { checksPerDay: 24, notificationsPerDay: 6, followUpsPerDay: 10, prospectRunsPerWeek: 4 },
        prospecting: { enabled: true, minActiveLeads: 8, query: "SaaS founders in Chicago", maxProspects: 12, cooldownHours: 24 },
      },
    });
    seen.polledData.responsibilities = [r];

    const html = renderToStaticMarkup(<ResponsibilitiesPanel stream={STREAM} prompt="we are at capacity" />);
    expect(html).toContain("Prospecting paused");
    expect(html).toContain("Resume prospecting");
    expect(html).toContain("Pause prospecting"); // included in controlHints.capacity prompt guidance!
    expect(html).toContain("up to 4 prospect runs a week");
    expect(html).toContain("Auto-prospecting below 8 active leads");

    const resumeBtn = seen.buttons.find((b) => b.label === "Resume prospecting");
    resumeBtn?.onClick?.();

    await vi.waitFor(() => {
      expect(seen.requests).toContainEqual({ method: "POST", path: "/api/v1/responsibilities/resp-1/prospecting/resume", body: {} });
    });
  });

  it("renders routine source/action labels, routine presets, and Open brief action on routine briefings", () => {
    const routineTerms = baseTerms({
      scopes: { sources: ["workspace.brief", "calendar.upcoming"], actions: ["routine_run", "artifact_write"] },
    });
    const detailsHtml = renderToStaticMarkup(<AgreementDetails terms={routineTerms} />);
    expect(detailsHtml).toContain("Workspace tasks, calendar &amp; notes (read only)");
    expect(detailsHtml).toContain("Upcoming calendar events (read only)");
    expect(detailsHtml).toContain("Run quiet background routine");
    expect(detailsHtml).toContain("Save updated brief to Library");

    const panelHtml = renderToStaticMarkup(<ResponsibilitiesPanel stream={STREAM} prompt="prepare morning check" />);
    expect(panelHtml).toContain("Morning brief");
    expect(panelHtml).toContain("Pre-meeting brief");
    expect(panelHtml).toContain("Weekly review");
    expect(panelHtml).toContain("Instant watcher ($0)");
    expect(panelHtml).toContain("Sales pipeline");

    const routineBriefings: Briefing[] = [
      {
        id: "b-1",
        responsibilityId: "resp-1",
        kind: "routine",
        summary: {
          routine: true,
          title: "Morning brief",
          summary: "2 meetings and 1 priority task changed since yesterday.",
          artifactId: "art-123",
          llmCalls: 0,
        },
        createdAt: "2026-12-15T06:00:00Z",
        readAt: null,
      },
    ];
    const briefingHtml = renderToStaticMarkup(<BriefingList briefings={routineBriefings} reload={async () => undefined} />);
    expect(briefingHtml).toContain("Morning brief");
    expect(briefingHtml).toContain("$0 run");
    expect(briefingHtml).toContain("2 meetings and 1 priority task changed since yesterday.");
    expect(briefingHtml).toContain("Open brief");
  });
});
