import { useLiberty } from "@liberty/client";
import type { TemporaryLine } from "@liberty/domain";
import { Button, Card, Check, Message, RefreshIcon, ShieldAlertIcon, toast } from "@liberty/ds";
import { useState } from "react";
import { UserWords } from "./composer-context";
import { useShell } from "./context";
import { FormattedReply } from "./formatted-reply";

/** What a temporary chat promises and what it cannot: Liberty forgets it, and the model provider has its own terms. */
export function TemporaryNotice() {
  return (
    <Card variant="inset" padding="none">
      <p className="flex items-start gap-2 px-3.5 py-2.5 text-label text-ink-2">
        <span className="inline-grid pt-0.5 text-ink-3">
          <ShieldAlertIcon size={16} />
        </span>
        <span>
          Temporary chat. Liberty keeps no transcript, summary, search entry or learned preference from it once you end it. Liber can’t see your other chats here. Your
          model provider handles each request under its own retention terms, which Liberty doesn’t control.
        </span>
      </p>
    </Card>
  );
}

/**
 * The lines of a temporary chat, kept in this tab's memory and nowhere else. Tick lines to keep them: only those lines are
 * saved, as one note in the conversation you are in. Ending the chat drops everything.
 */
export function TemporaryPane() {
  const store = useLiberty();
  const { temporaryChat, setTemporary, stream } = useShell();
  const { chat, state } = temporaryChat;
  const [kept, setKept] = useState<ReadonlySet<number>>(new Set());
  const [saving, setSaving] = useState(false);

  const flip = (index: number) =>
    setKept((now) => {
      const next = new Set(now);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  const keep = async () => {
    const lines = [...kept].sort((a, b) => a - b).map((i) => state.lines[i]?.text ?? "");
    setSaving(true);
    try {
      await store.keepLines(stream, lines);
      setKept(new Set());
      toast("Kept the lines you chose.");
    } catch {
      toast("Couldn’t keep those lines. They’re still here.");
    } finally {
      setSaving(false);
    }
  };

  const row = (line: TemporaryLine, index: number) => (
    <div key={`${String(index)}-${line.role}`} className="flex gap-2.5">
      <span className="pt-1.5">
        <Check label={`Keep this line: ${line.text.slice(0, 40)}`} checked={kept.has(index)} onCheckedChange={() => flip(index)} />
      </span>
      <div className="min-w-0 flex-1">
        <Message from={line.role === "user" ? "user" : "liber"}>{line.role === "user" ? <UserWords text={line.text} /> : <FormattedReply text={line.text} />}</Message>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <TemporaryNotice />
      {state.lines.map(row)}
      {state.running && state.streaming ? (
        <Message from="liber">
          <FormattedReply text={state.streaming} streaming />
        </Message>
      ) : null}
      {state.failed && !state.running ? (
        <Card variant="raised" padding="md" role="alert" className="flex flex-col gap-2">
          <p className="text-label text-ink">Couldn’t get a reply. Nothing was saved.</p>
          <div>
            <Button variant="secondary" size="xs" icon={<RefreshIcon />} onClick={() => void chat?.retry()}>
              Retry
            </Button>
          </div>
        </Card>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="secondary" size="xs" disabled={kept.size === 0 || saving} onClick={() => void keep()}>
          Keep {kept.size > 0 ? String(kept.size) : ""} {kept.size === 1 ? "line" : "lines"}
        </Button>
        {state.running ? (
          <Button variant="ghost" size="xs" onClick={() => chat?.stop()}>
            Stop
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            setTemporary(false);
          }}
        >
          End chat
        </Button>
      </div>
    </div>
  );
}
