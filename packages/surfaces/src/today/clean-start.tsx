import { Button, Field } from "@liberty/ds";
import { create } from "@liberty/domain";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { GET_TO_KNOW_ME } from "../shell/get-to-know";
import { LiberStart, StartAside, StartCard, StartGrid } from "../shell/liber-start";
import type { Starter } from "../shell/liber-start";
import { SpaceCreator } from "../shell/space-identity";

const STARTERS: readonly Starter[] = [
  { label: "Get to know me first", ask: GET_TO_KNOW_ME },
  {
    label: "Set up my Spaces and today’s 3 priorities",
    ask: "I'm starting fresh in Liberty. Ask me what I'm building, then set up my first Spaces with their opening tasks and pin today's three priorities.",
  },
  {
    label: "Build a learning track for something I want to master",
    ask: "Help me pick something I want to master, then architect a full skill graph for it, create the track, slot it, and start a diagnostic drill.",
  },
  {
    label: "Brain-dump everything on my mind into tasks",
    ask: "I want to brain-dump everything on my mind. Let me ramble, then turn it into tasks sorted into Spaces, and suggest today's three priorities.",
  },
];

const frame = (text: string) => `I'm starting fresh in Liberty. Here's what I'm building: ${text}\n\nSet up my Spaces, their first tasks, today's priorities and any learning track this needs.`;

/** One loose task, typed and added: the quickest first step when a Space is more than you need yet. */
function QuickTask() {
  const commit = useCommit();
  const [text, setText] = useState("");
  const title = text.trim();
  return (
    <form
      aria-label="Add a quick task"
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!title) return;
        setText("");
        void commit(`Added “${title}”`, create("task", null, { title, state: "todo", size: "normal", due: null, parent: null }));
      }}
    >
      <Field
        label="Quick task"
        placeholder="A task for today"
        autoComplete="off"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        className="min-w-0 flex-1"
      />
      <Button type="submit" variant="secondary" size="sm" disabled={!title}>
        Add
      </Button>
    </form>
  );
}

/**
 * The first day, before there is a Space or a task. Liber leads on the start column: one question, a prompt right on
 * the canvas and three ready-made asks. The end column holds the two ways to start by hand. Nothing invented fills
 * the room while it is empty.
 */
export function CleanStart() {
  return (
    <StartGrid>
      <LiberStart
        title="What are you building?"
        line="Tell Liber in plain words. It sets up your Spaces, tasks, priorities and learning tracks with you."
        label="Tell Liber what you’re building"
        placeholder="A thesis, a startup, getting fit…"
        frame={frame}
        starters={STARTERS}
      />
      <StartAside label="Start by hand">
        <StartCard title="Create a Space">
          <SpaceCreator />
        </StartCard>
        <StartCard title="Add a quick task" plain>
          <QuickTask />
        </StartCard>
      </StartAside>
    </StartGrid>
  );
}
