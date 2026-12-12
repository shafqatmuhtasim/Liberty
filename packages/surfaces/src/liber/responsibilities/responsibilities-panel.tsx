import { BellIcon, Button, Card, Field, JewelTile, PlusIcon, PulseIcon, Switch, ToneTag, cn } from "@liberty/ds";
import type { Tone } from "@liberty/ds";
import { pipelineControl, type StreamRef } from "@liberty/domain";
import { useId, useRef, useState } from "react";
import { usePanelFocus } from "../../shell/context";
import { Section, Well } from "../parts";
import { AgreementDetails, CustomizeForm } from "./agreement";
import { request, useAction, usePolled } from "./api";
import { formatWhen, healthWords, localZone, presetPrompt, streamOrigin, usageWords } from "./logic";
import { REVEALED, elementOf, useReveal } from "./reveal";
import { BriefingList, ItemRow } from "./review";
import { BRIEFINGS_ID, needsLook, needsLookId, responsibilityDomId, targetOf } from "./target";
import type { Briefing, Prefs, Responsibility, ReviewItem } from "./wire";

export interface ResponsibilitiesPanelProps {
  readonly prompt?: string;
  readonly stream: StreamRef;
}

type Mode = "view" | "customize" | "edit" | "end";

const presetFromAddress = (): string => (typeof window === "undefined" ? "" : presetPrompt(window.location.search));

/** Typed in the composer and sent here as `?prompt=`: shown for review. Nothing is proposed until the owner presses the button. */
function Suggest({ prompt, stream, reload, onDone }: { prompt: string; stream: StreamRef; reload: () => Promise<void>; onDone: () => void }) {
  const id = useId();
  const [text, setText] = useState(prompt);
  const key = useRef(crypto.randomUUID());
  const { busy, run } = useAction(reload);
  return (
    <Card asChild>
      <form
        aria-label="Suggest an agreement"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            await request("POST", "/api/v1/responsibilities", { tz: localZone(), clientKey: key.current, origin: streamOrigin(stream), ...(text.trim() ? { objective: text.trim() } : {}) });
            key.current = crypto.randomUUID();
            setText("");
          }, "Suggestion ready to review. Nothing runs until you accept.").then((okay) => {
            if (okay) onDone();
          });
        }}
      >
        <label htmlFor={id} className="text-caption text-ink-3">
          What should Liber keep an eye on? Leave it empty for the sales pipeline.
        </label>
        <Field id={id} label="What should Liber keep an eye on" maxLength={400} value={text} placeholder="Keep my pipeline healthy" onChange={(event) => setText(event.target.value)} className="w-full" />
        <div>
          <Button type="submit" variant="primary" size="sm" loading={busy}>
            Suggest an agreement
          </Button>
        </div>
      </form>
    </Card>
  );
}

const STATUS_TAG = { proposed: "Suggested", active: "Active", paused: "Paused", ended: "Ended", declined: "Declined" } as const;
const STATUS_TONE: Readonly<Record<Responsibility["status"], Tone>> = { proposed: "amber", active: "emerald", paused: "neutral", ended: "neutral", declined: "neutral" };

function Buttons({ r, busy, post, setMode }: { r: Responsibility; busy: boolean; post: (action: string, body?: unknown, done?: string) => void; setMode: (mode: Mode) => void }) {
  if (r.status === "proposed") {
    return (
      <>
        <Button variant="primary" size="sm" disabled={busy} onClick={() => post("accept", {}, "Accepted")}>Accept</Button>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => setMode("customize")}>Customize</Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => post("decline", {}, "Declined")}>Decline</Button>
      </>
    );
  }
  if (r.status === "ended" || r.status === "declined") return null;
  return (
    <>
      {r.status === "active" ? <Button variant="secondary" size="sm" disabled={busy} onClick={() => post("check", {}, "Checking now")}>Check now</Button> : null}
      {r.status === "active" ? <Button variant="secondary" size="sm" disabled={busy} onClick={() => post("pause", {}, "Paused")}>Pause</Button> : null}
      {r.status === "paused" ? <Button variant="primary" size="sm" disabled={busy} onClick={() => post("resume", {}, "Resumed. Checking the current state.")}>Resume</Button> : null}
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => setMode("edit")}>Edit</Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => setMode("end")}>End</Button>
    </>
  );
}

function Consent({ r, busy, post }: { r: Responsibility; busy: boolean; post: (action: string, body?: unknown, done?: string) => void }) {
  if (r.pendingTerms === null) return null;
  const l = r.pendingTerms.limits;
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 border-t border-line bg-sunken px-4 py-3 text-label text-ink-2">
      <span className="min-w-0 flex-1">{`Waiting for your OK: ${String(l.checksPerDay)} reads, ${String(l.notificationsPerDay)} alerts and ${String(l.followUpsPerDay)} follow-ups a day.`}</span>
      <Button variant="primary" size="xs" disabled={busy} onClick={() => post("consent", { approve: true }, "Wider terms approved")}>Approve</Button>
      <Button variant="ghost" size="xs" disabled={busy} onClick={() => post("consent", { approve: false }, "Kept the current terms")}>Keep current</Button>
    </div>
  );
}

function canEnd(r: Responsibility) {
  return r.status === "active" || r.status === "paused";
}

function ResponsibilityHeader({ r }: { r: Responsibility }) {
  const health = healthWords(r.health, Date.now());
  return (
    <header className="flex items-start gap-3 px-4 pt-4 pb-3">
      <JewelTile tone="terra" size="md">
        <PulseIcon filled />
      </JewelTile>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-subhead text-ink">{r.terms.objective}</h3>
          <ToneTag tone={STATUS_TONE[r.status]} dot>{STATUS_TAG[r.status]}</ToneTag>
        </div>
        {r.tainted && r.status === "proposed" ? <p className="text-label text-attention-text">This suggestion was shaped by text from outside. Read each term before you accept.</p> : null}
        {canEnd(r) ? (
          <p className={cn("text-label tabular-nums", health.tone === "attention" ? "text-attention-text" : "text-ink-3")}>
            {health.text}
            {r.status === "active" && r.nextCheckAt ? ` · next read ${formatWhen(r.nextCheckAt)}` : ""}
            {` · ${usageWords(r.usage)}`}
          </p>
        ) : null}
        {r.status === "ended" ? <p className="text-label text-ink-3">{`Ended${r.endReason ? `: ${r.endReason}` : ""}. Your history is kept. Reminders you set separately keep running.`}</p> : null}
      </div>
    </header>
  );
}

function ResponsibilityCard({ r, items, reload, ending }: { r: Responsibility; items: readonly ReviewItem[]; reload: () => Promise<void>; ending: boolean }) {
  const { busy, run } = useAction(reload);
  const [mode, setMode] = useState<Mode>(ending ? "end" : "view");
  const post = (action: string, body: unknown = {}, done?: string) => {
    void run(() => request("POST", `/api/v1/responsibilities/${r.id}/${action}`, body), done).then((okay) => {
      if (okay) setMode("view");
    });
  };
  const edit = (terms: Responsibility["terms"], then: "accept" | "edit") => {
    void run(() => (then === "accept" ? request("POST", `/api/v1/responsibilities/${r.id}/accept`, { terms }) : request("PUT", `/api/v1/responsibilities/${r.id}`, { terms })), then === "accept" ? "Accepted with your changes" : "Saved").then((okay) => {
      if (okay) setMode("view");
    });
  };
  const mine = needsLook(items, r.id);
  return (
    <div id={responsibilityDomId(r.id)} className={cn("rounded-card aria-[current=true]:outline-2 aria-[current=true]:outline-offset-2 aria-[current=true]:outline-focus", REVEALED)}>
      <Card padding="none" clip>
        <ResponsibilityHeader r={r} />
        {r.status === "proposed" || mode === "view" ? <AgreementDetails terms={r.terms} /> : null}
        <Consent r={r} busy={busy} post={post} />
        {mode === "customize" ? <CustomizeForm terms={r.terms} submitLabel="Accept with changes" busy={busy} onSubmit={(t) => edit(t, "accept")} onCancel={() => setMode("view")} /> : null}
        {mode === "edit" ? <CustomizeForm terms={r.terms} submitLabel="Save" busy={busy} onSubmit={(t) => edit(t, "edit")} onCancel={() => setMode("view")} /> : null}
        {mode === "end" ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 border-t border-line bg-sunken px-4 py-3 text-label text-ink-2">
            <span className="min-w-0 flex-1">Stop watching, cancel what this owns and keep the history? Your separate reminders are not touched.</span>
            <Button variant="danger" size="xs" disabled={busy} onClick={() => post("end", {}, "Ended")}>End it</Button>
            <Button variant="ghost" size="xs" onClick={() => setMode("view")}>Keep it</Button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
          <Buttons r={r} busy={busy} post={post} setMode={setMode} />
        </div>
        {mine.length > 0 ? (
          <ul id={needsLookId(r.id)} aria-label="Needs a look" className="divide-y divide-line border-t border-line">
            {mine.map((item) => (
              <ItemRow key={item.id} item={item} reload={reload} />
            ))}
          </ul>
        ) : null}
      </Card>
    </div>
  );
}

function Notifications({ prefs, reload }: { prefs: Prefs; reload: () => Promise<void> }) {
  const id = useId();
  const { busy, run } = useAction(reload);
  const [from, setFrom] = useState(prefs.quietHours?.from ?? "22:00");
  const [to, setTo] = useState(prefs.quietHours?.to ?? "07:00");
  const [on, setOn] = useState(prefs.quietHours !== null);
  const [reminders, setReminders] = useState(prefs.quietAppliesToReminders);
  const [cap, setCap] = useState(prefs.globalNotificationsPerDay);
  const save = () =>
    run(() => request("PUT", "/api/v1/notification-prefs", { quietHours: on ? { from, to, tz: localZone() } : null, quietAppliesToReminders: reminders, globalNotificationsPerDay: cap }), "Saved");
  return (
    <Card asChild>
      <form
        aria-label="Notification settings"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-body-sm text-ink">Quiet hours</span>
          <Switch label="Use quiet hours" checked={on} onCheckedChange={setOn} />
        </div>
        {on ? (
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor={`${id}-from`} className="flex flex-col gap-1.5 text-caption text-ink-3">From<Field id={`${id}-from`} label="Quiet from" type="time" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label htmlFor={`${id}-to`} className="flex flex-col gap-1.5 text-caption text-ink-3">Until<Field id={`${id}-to`} label="Quiet until" type="time" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-3">
          <span className="text-body-sm text-ink">Reminders also wait for quiet hours</span>
          <Switch label="Reminders wait for quiet hours" checked={reminders} onCheckedChange={setReminders} />
        </div>
        <label htmlFor={`${id}-cap`} className="flex flex-col gap-1.5 text-caption text-ink-3">
          Alerts a day, across everything
          <Field id={`${id}-cap`} label="Alerts a day" type="number" min={0} max={100} value={String(cap)} onChange={(e) => setCap(Math.max(0, Math.min(100, Math.trunc(Number(e.target.value) || 0))))} />
        </label>
        <div>
          <Button type="submit" variant="secondary" size="sm" loading={busy}>Save</Button>
        </div>
      </form>
    </Card>
  );
}

const controlHints = {
  end: "Choose the agreement to end. Check its name and confirm with End it. Separate reminders keep running.",
  pause: "Choose Pause on the agreement you want to suspend. Queued follow-ups will wait.",
  resume: "Choose Resume on a paused agreement. Liber will check the pipeline again before acting.",
  capacity: "Your agreements monitor follow-ups, drafts and calls. They don’t start prospecting automatically. Check Activity for any research you started separately.",
};

/** Quiet hours and caps are set once, so they stay folded away under the work. */
function NotificationDisclosure({ prefs, reload }: { prefs: Prefs; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col items-start gap-3">
      <Button variant="ghost" size="sm" icon={<BellIcon />} aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        Quiet hours and alerts
      </Button>
      {open ? (
        <div className="flex w-full max-w-md flex-col gap-2">
          <p className="text-label text-ink-3">Lock-screen alerts say only that something needs you. Details stay in Liberty.</p>
          <Notifications key={JSON.stringify(prefs)} prefs={prefs} reload={reload} />
        </div>
      ) : null}
    </div>
  );
}

/** A pipeline instruction gets its hint. The form for a new agreement waits behind its button unless something filled it in. */
function useNewAgreement(prompt: string) {
  const control = pipelineControl(prompt);
  const [filled] = useState(() => (control === null ? prompt || presetFromAddress() : ""));
  const [creating, setCreating] = useState(filled !== "");
  return { hint: control === null ? null : controlHints[control], filled, creating, setCreating };
}

function useAgreementTarget(shown: Responsibility[], loaded: boolean, items: ReviewItem[], briefings: Briefing[]) {
  const { focus } = usePanelFocus();
  const target = focus.panel === "responsibilities" && loaded ? targetOf(focus, shown, items, briefings) : null;
  const here = target !== null && "key" in target ? target : null;
  useReveal(here?.key ?? null, loaded, () => (here === null ? null : elementOf(here.id, here.row)));
  return target !== null && "note" in target ? target.note : null;
}

function useAgreements() {
  const list = usePolled(() => request<{ responsibilities: Responsibility[] }>("GET", "/api/v1/responsibilities").then((r) => r.responsibilities));
  const items = usePolled(() => request<{ items: ReviewItem[] }>("GET", "/api/v1/review-items").then((r) => r.items));
  const briefings = usePolled(() => request<{ briefings: Briefing[] }>("GET", "/api/v1/briefings").then((r) => r.briefings), 30_000);
  const prefs = usePolled(() => request<{ prefs: Prefs }>("GET", "/api/v1/notification-prefs").then((r) => r.prefs), 60_000);
  const reloadAll = async () => {
    await Promise.all([list.reload(), items.reload(), briefings.reload(), prefs.reload()]);
  };
  const shown = (list.data ?? []).filter((r) => r.status !== "declined");
  const loaded = list.data !== null && items.data !== null && briefings.data !== null;
  const reviews = items.data ?? [];
  const summaries = briefings.data ?? [];
  const note = useAgreementTarget(shown, loaded, reviews, summaries);
  return { list, prefs, reloadAll, shown, reviews, summaries, note };
}

/** Standing responsibilities: the agreement, what changed since the last read, and what needs the owner. */
export function ResponsibilitiesPanel({ stream, prompt = "" }: ResponsibilitiesPanelProps) {
  const { list, prefs, reloadAll, shown, reviews, summaries, note } = useAgreements();
  const { hint, filled, creating, setCreating } = useNewAgreement(prompt);
  const ending = pipelineControl(prompt) === "end";
  return (
    <div className="flex flex-col gap-8" data-stream={stream.stream}>
      <Section
        title="Agreements"
        description="Ask Liber to keep an outcome healthy. It reads, prepares and tells you where to step in. Nothing runs until you accept."
        actions={
          <Button variant={creating ? "ghost" : "primary"} size="sm" {...(creating ? {} : { icon: <PlusIcon /> })} aria-expanded={creating} onClick={() => setCreating((was) => !was)}>
            {creating ? "Close form" : "New responsibility"}
          </Button>
        }
      >
        {note ? <p role="status" className="text-label text-ink-2">{note}</p> : null}
        {hint ? <p role="status" className="text-label text-ink-2">{hint}</p> : null}
        {creating ? <Suggest prompt={filled} stream={stream} reload={reloadAll} onDone={() => setCreating(false)} /> : null}
        {list.error ? <p role="alert" className="text-label text-attention-text">{list.error}</p> : null}
        {list.data !== null && shown.length === 0 ? <Well>No responsibilities yet.</Well> : null}
        {shown.length > 0 ? (
          <div className="flex flex-col gap-4">
            {shown.map((r) => (
              <ResponsibilityCard key={`${r.id}:${r.status}:${prompt}`} r={r} items={reviews} reload={reloadAll}
                ending={ending && canEnd(r)} />
            ))}
          </div>
        ) : null}
      </Section>
      <Section title="Briefings" description="Routine developments merged into one summary, with links to what changed.">
        <div id={BRIEFINGS_ID} className={REVEALED}>
          <Card padding="none" clip>
            <BriefingList briefings={summaries} reload={reloadAll} />
          </Card>
        </div>
      </Section>
      {prefs.data ? <NotificationDisclosure prefs={prefs.data} reload={reloadAll} /> : null}
    </div>
  );
}
