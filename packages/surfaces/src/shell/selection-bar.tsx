import { useLiberty } from "@liberty/client";
import { Button, Field, toast } from "@liberty/ds";
import type { LedgerId, LedgerMessage, StreamRef } from "@liberty/domain";
import { useState } from "react";
import { chosenInOrder, suggestTitle, wordsOf } from "./conversation-model";
import { useShell } from "./context";

const DECISION_MAX = 1_900;

/**
 * What can be done with the messages ticked in a conversation: move them into a thread of their own, branch the
 * conversation from the last of them, or keep them as a decision Liber can recall by topic. The originals stay where
 * they are, and the new thread links back to them.
 */
export function SelectionBar({
  stream,
  messages,
  chosen,
  onDone,
}: {
  stream: StreamRef;
  messages: readonly LedgerMessage[];
  chosen: ReadonlySet<LedgerId>;
  onDone: () => void;
}) {
  const store = useLiberty();
  const { openThread } = useShell();
  const picked = chosenInOrder(messages, chosen);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const shownTitle = title === "" ? suggestTitle(messages, chosen) : title;
  const ids = picked.map((m) => m.id);
  const last = picked.at(-1);

  const attempt = async (job: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await job();
      onDone();
    } catch {
      toast(failure);
    } finally {
      setBusy(false);
    }
  };

  const split = (mode: "selected" | "branch") =>
    attempt(async () => {
      const thread = await store.splitThread({ title: shownTitle, from: stream, mode, ledgerIds: mode === "branch" && last ? [last.id] : ids });
      openThread(thread.key);
    }, "Couldn’t make the thread. Try again.");

  const keep = () =>
    attempt(async () => {
      const body = picked.map(wordsOf).filter((w) => w !== "").join("\n\n").slice(0, DECISION_MAX);
      await store.saveDecision({ stream, title: shownTitle, body, sources: ids });
      toast("Saved as a decision. Liber can recall it by topic.");
    }, "Couldn’t save the decision. Messages from outside content can’t be kept as one.");

  return (
    <div role="group" aria-label="Chosen messages" className="flex flex-col gap-2 px-3 pt-2 pb-3">
      <p className="px-0.5 text-caption text-ink-3">{picked.length === 0 ? "Tick the messages to use." : `${String(picked.length)} chosen`}</p>
      <Field label="Name for the thread or decision" value={shownTitle} maxLength={80} onChange={(event) => setTitle(event.target.value)} />
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="primary" size="xs" disabled={busy || picked.length === 0} onClick={() => void split("selected")}>
          New thread
        </Button>
        <Button variant="secondary" size="xs" disabled={busy || picked.length === 0} onClick={() => void split("branch")}>
          Branch from last
        </Button>
        <Button variant="secondary" size="xs" disabled={busy || picked.length === 0} onClick={() => void keep()}>
          Save as decision
        </Button>
        <Button variant="ghost" size="xs" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
