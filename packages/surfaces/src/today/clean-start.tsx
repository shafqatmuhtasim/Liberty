import { Button, Card, Field, PlusIcon, SparkIcon } from "@liberty/ds";
import { create } from "@liberty/domain";
import { useId, useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { GET_TO_KNOW_ME } from "../shell/get-to-know";
import { SpaceCreator } from "../shell/space-identity";

const PLAN_WITH_LIBER =
  "I'm starting fresh in Liberty. Ask me what I'm working on, set up my first Spaces with their opening tasks, then plan today with me and pin up to three priorities.";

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
 * The first day, before there is a Space or a task: one short line, one primary way in (a first Space), Liber as the
 * other, and a quick task for when a Space is more than you need yet. Nothing invented fills the room.
 */
export function CleanStart() {
  const { ask } = useShell();
  const headingId = useId();
  const [creating, setCreating] = useState(false);
  return (
    <section aria-labelledby={headingId} className="arrive mx-auto flex w-full max-w-140 flex-col gap-5 pt-6 pb-12">
      <div>
        <h2 id={headingId} className="text-heading text-balance text-ink">
          Start with one Space
        </h2>
        <p className="mt-1.5 text-body text-pretty text-ink-2">A Space holds one area of your work or life.</p>
      </div>
      {creating ? (
        <Card>
          <SpaceCreator
            focus
            primary
            onCancel={() => {
              setCreating(false);
            }}
          />
        </Card>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            icon={<PlusIcon />}
            onClick={() => {
              setCreating(true);
            }}
          >
            Create your first Space
          </Button>
          <Button
            variant="secondary"
            icon={<SparkIcon />}
            onClick={() => {
              ask(PLAN_WITH_LIBER);
            }}
          >
            Plan today with Liber
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              ask(GET_TO_KNOW_ME);
            }}
          >
            Get to know me first
          </Button>
        </div>
      )}
      <Card>
        <QuickTask />
      </Card>
    </section>
  );
}
