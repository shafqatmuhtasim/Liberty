import { Button, Card, Check, Dot, Meter, cn } from "@liberty/ds";
import type { AnyOp, ModuleBlockProps, NonEmpty, SpaceId, WebImpl } from "@liberty/module-sdk";
import { edit } from "@liberty/module-sdk";
import type { ReactElement, ReactNode } from "react";
import type { contract, Phase, ReleaseCheck } from "./contract";
import { isDone, phaseOf, progressOf, releaseChecks, seedChecklist, titleOf } from "./contract";

const PHASE_LABEL: Readonly<Record<Phase, string>> = { build: "Build", test: "Test", publish: "Publish", announce: "Announce" };

const nonEmpty = <T,>(xs: readonly T[]): xs is NonEmpty<T> => xs.length > 0;

function spaceOf(params: ModuleBlockProps["params"], pinnedIn: SpaceId | null): SpaceId | null {
  const id = params["spaceId"];
  return typeof id === "string" && id !== "" ? (id as SpaceId) : pinnedIn;
}

function StepRow({ check, live, submit }: { check: ReleaseCheck; live: boolean; submit: ModuleBlockProps["submit"] }) {
  const title = titleOf(check);
  const done = isDone(check);
  return (
    <li className="flex min-h-13 items-center gap-3.5 border-t border-line py-2.5 ps-4.5 pe-4 first:border-t-0">
      <Check
        label={done ? `Mark not done: ${title}` : `Mark done: ${title}`}
        checked={done}
        disabled={!live}
        onCheckedChange={(checked) => {
          submit(edit(check, { done: checked === true }));
        }}
      />
      <p className={cn("min-w-0 flex-1 text-body wrap-break-word", done && "text-ink-3")}>{title}</p>
      <span className="shrink-0 text-caption text-ink-3">{PHASE_LABEL[phaseOf(check)]}</span>
    </li>
  );
}

function Shell({ meta, children }: { meta?: ReactNode; children: ReactNode }) {
  return (
    <Card padding="none" clip>
      <div className="flex items-center gap-2.5 px-4.5 pt-4 pb-3">
        <h3 className="text-body font-medium text-ink">Plugin release</h3>
        {meta === undefined ? null : <span className="ms-auto flex items-center gap-2 text-label text-ink-2 tabular-nums">{meta}</span>}
      </div>
      {children}
    </Card>
  );
}

/** The Minecraft plugin release checklist. The same block sits in chat and pinned in the Space. */
export function ReleaseChecklist({ space, params, live, read, submit }: ModuleBlockProps): ReactElement {
  const spaceId = spaceOf(params, space);
  if (spaceId === null) {
    return (
      <Shell>
        <p className="border-t border-line px-4.5 py-4 text-label text-ink-2">Pin this checklist in a Space to track a release.</p>
      </Shell>
    );
  }

  const checks = releaseChecks(read, spaceId);
  if (!nonEmpty(checks)) {
    return (
      <Shell>
        <div className="flex items-center gap-3 border-t border-line px-4.5 py-4">
          <p className="min-w-0 flex-1 text-label text-ink-2">Twelve steps from version bump to the Discord announcement.</p>
          <Button variant="primary" size="sm" disabled={!live} onClick={() => submit(...seedChecklist(spaceId))}>
            Start checklist
          </Button>
        </div>
      </Shell>
    );
  }

  const { done, total, percent } = progressOf(checks);
  const shipped = done === total;
  const [first, ...others] = checks;
  /** Shown only once every step is done, so it unchecks them all in one change set. */
  const reset: NonEmpty<AnyOp> = [edit(first, { done: false }), ...others.map((c) => edit(c, { done: false }))];
  return (
    <Shell meta={shipped ? <><Dot variant="positive" />Ready to ship</> : `${done} of ${total}`}>
      <div className="px-4.5 pb-4">
        <Meter label="Release progress" value={percent} segments={total} size="sm" valueText={`${done} of ${total} steps done`} />
      </div>
      <ul className="border-t border-line">
        {checks.map((check) => (
          <StepRow key={check.id} check={check} live={live} submit={submit} />
        ))}
      </ul>
      {shipped ? (
        <div className="flex justify-end border-t border-line px-4.5 py-3">
          <Button variant="secondary" size="sm" disabled={!live} onClick={() => submit(...reset)}>
            Reset for the next release
          </Button>
        </div>
      ) : null}
    </Shell>
  );
}

export const web: WebImpl<typeof contract> = { blocks: { checklist: ReleaseChecklist } };
