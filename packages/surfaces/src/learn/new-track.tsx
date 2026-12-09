import { Button, Field, Popover } from "@liberty/ds";
import type { ItemId, SubskillId } from "@liberty/domain";
import { claimSlot, create, isSkillGraph, parseSkillGraph } from "@liberty/domain";
import { ChatCircleDotsIcon, PlusIcon, TreeStructureIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import type { Slots } from "./model";
import { intoSlot } from "./model";

/** The starter shape: two foundations feed the core idea, and the core feeds using it for real. */
const STARTER: readonly { readonly role: string; readonly placeholder: string }[] = [
  { role: "First foundation", placeholder: "Such as Reading a stack trace" },
  { role: "Second foundation", placeholder: "Such as Ownership and borrowing" },
  { role: "The core idea", placeholder: "Such as Lifetimes" },
  { role: "Applying it", placeholder: "Such as Designing a safe API" },
];

const EDGES: readonly { readonly from: number; readonly to: number; readonly encompass: number }[] = [
  { from: 0, to: 2, encompass: 0.5 },
  { from: 1, to: 2, encompass: 0.5 },
  { from: 2, to: 3, encompass: 0.6 },
];

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-+|-+$/g, "")
      .slice(0, 32) || "subskill"
  );
}

interface NewTrackProps {
  readonly slots: Slots | undefined;
  /** How the opener looks: primary on an empty room, secondary in a header. */
  readonly variant?: "primary" | "secondary";
  onCreated(id: ItemId<"skill_track">): void;
}

/** A starter track in one form: a goal and four subskills already wired as a small graph, or Liber maps a full one. */
export function NewTrack({ slots, variant = "secondary", onCreated }: NewTrackProps) {
  const commit = useCommit();
  const { ask } = useShell();
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState("");
  const [names, setNames] = useState<readonly string[]>(["", "", "", ""]);
  const aim = goal.trim();
  const filled = names.map((name) => name.trim());
  const ready = aim.length > 0 && filled.every((name) => name.length > 0) && new Set(filled.map((name) => name.toLowerCase())).size === filled.length;

  const close = () => {
    setOpen(false);
    setGoal("");
    setNames(["", "", "", ""]);
  };

  const architect = () => {
    ask(
      aim
        ? `Architect a full skill graph for "${aim}". Break it into 6 to 12 subskills, wire every prerequisite with an encompass weight, and create the track for me.`
        : "Help me pick something to learn next, then architect a full skill graph for it with subskills and weighted prerequisites.",
    );
    close();
  };

  return (
    <Popover
      label="New learning track"
      size="md"
      align="end"
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else close();
      }}
      trigger={
        <Button variant={variant} size="sm" icon={<PlusIcon />}>
          New track
        </Button>
      }
    >
      <Popover.Header title="New learning track" meta="Starts in diagnosis" />
      <form
        className="flex flex-col gap-3 px-1.5 pb-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          const ids = filled.map((name, index) => `${String(index + 1)}-${slug(name)}` as SubskillId);
          const graph = parseSkillGraph({
            subskills: filled.map((name, index) => ({ id: ids[index], name })),
            edges: EDGES.map((edge) => ({ from: ids[edge.from], to: ids[edge.to], encompass: edge.encompass })),
          });
          if (!isSkillGraph(graph)) return;
          const op = create("skill_track", null, { goal: aim, graph, phase: "diagnosing" });
          const claim = slots ? claimSlot(slots, op.id) : intoSlot(undefined, op.id, "first");
          if (claim === "full") void commit(`Started ${aim}, parked until a slot frees`, op);
          else void commit(`Started ${aim}`, op, claim);
          onCreated(op.id);
          close();
        }}
      >
        <Field
          label="What do you want to master?"
          placeholder="Such as Rust for systems work"
          autoComplete="off"
          maxLength={80}
          value={goal}
          onChange={(event) => {
            setGoal(event.target.value);
          }}
          className="w-full"
        />
        <div className="flex flex-col gap-2 rounded-md bg-sunken p-3 shadow-hairline">
          <p className="flex items-center gap-1.5 text-caption font-medium text-ink-2">
            <TreeStructureIcon size={14} aria-hidden="true" />
            Four subskills, already wired
          </p>
          <div className="grid grid-cols-2 gap-2 max-sheet:grid-cols-1">
            {STARTER.map((slot, index) => (
              <Field
                key={slot.role}
                label={slot.role}
                placeholder={slot.placeholder}
                autoComplete="off"
                maxLength={60}
                value={names[index] ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  setNames((current) => current.map((name, at) => (at === index ? value : name)));
                }}
                className="w-full"
              />
            ))}
          </div>
          <p className="text-caption text-pretty text-ink-3">Both foundations feed the core idea, and the core feeds applying it. Add or rewire subskills later with Liber.</p>
        </div>
        <Button type="submit" variant="primary" size="sm" icon={<PlusIcon />} disabled={!ready}>
          Start the track
        </Button>
      </form>
      <div className="mt-1.5 border-t border-line px-1.5 pt-2.5 pb-1">
        <Button variant="ghost" size="sm" icon={<ChatCircleDotsIcon />} onClick={architect}>
          {aim ? "Ask Liber to architect the full graph" : "Ask Liber to architect a track"}
        </Button>
      </div>
    </Popover>
  );
}
