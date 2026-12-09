import { useItems } from "@liberty/client";
import { Button, IconButton, SpaceOrb } from "@liberty/ds";
import { ArrowLeftIcon, ChatCircleDotsIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useCommit } from "../shell/actions";
import { SyncPill } from "../shell/chrome";
import { useShell } from "../shell/context";
import { useSignals } from "../shell/signals";
import { orbOf } from "../shell/space-look";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import { DetailsTab } from "./details-tab";
import { SpacesDirectory } from "./directory";
import { DocsTab, newDocOp } from "./docs-tab";
import type { Space, SpaceMode } from "./model";
import { CUSTOM_PREFIX, SPACE_MODES, isOpenDecision, isOpenTask, newestFirst, plural, useReleaseChecklist, useSpaceBody } from "./model";
import { OverviewTab } from "./overview-tab";
import { ModeSwitch, PhoneModes } from "./parts";
import { TasksTab } from "./tasks-tab";

/** One space, open as a workbench: four modes in one switch, and the mode you chose below. */
function SpaceWorkbench({ space, onBack }: { space: Space; onBack: () => void }) {
  const { openLiber, setViewContext, stream } = useShell();
  const commit = useCommit();
  const tasks = useItems("task", space.id).filter((task) => task.fields.state !== "dropped");
  const decisions = useItems("decision", space.id);
  const notes = useItems("note", space.id).toSorted(newestFirst);
  const people = useItems("person", space.id);
  const links = useItems("curiosity", space.id);
  const signals = useSignals(space.id);
  const release = useReleaseChecklist(space);
  const body = useSpaceBody(space);
  const [mode, setMode] = useState<SpaceMode>("overview");
  const [docKey, setDocKey] = useState<string | null>(null);

  const open = tasks.filter(isOpenTask).length;
  const doing = tasks.filter((task) => task.fields.state === "doing").length;
  const calls = decisions.filter(isOpenDecision).length;
  const talking = stream.stream === "space" && stream.spaceId === space.id;

  const page = docKey?.startsWith(CUSTOM_PREFIX) ? body.customTabs.find((each) => `${CUSTOM_PREFIX}${each.id}` === docKey) : undefined;
  const doc = page ? null : (notes.find((note) => note.id === docKey) ?? notes[0] ?? null);
  const selected = page ? `${CUSTOM_PREFIX}${page.id}` : (doc?.id ?? null);
  const label = SPACE_MODES.find((each) => each.value === mode)?.label ?? "Overview";
  const itemTitle = mode === "docs" ? (page?.label ?? doc?.fields.title ?? null) : null;

  // Liber always knows which space, which mode and which doc you are working in.
  useEffect(() => {
    setViewContext({ spaceId: space.id, spaceName: space.fields.name, tab: label, itemTitle });
  }, [setViewContext, space.id, space.fields.name, label, itemTitle]);

  const newDoc = (title: string) => {
    const op = newDocOp(space, title);
    void commit("New doc", op);
    setDocKey(op.id);
    setMode("docs");
  };

  const switcher = <ModeSwitch label={`${space.fields.name} modes`} modes={SPACE_MODES} value={mode} onChange={setMode} />;
  const status = [`${String(open)} open`, doing > 0 ? `${String(doing)} in progress` : null, calls > 0 ? plural(calls, "open decision") : null].filter(Boolean).join(" · ");

  let content: ReactNode = null;
  if (mode === "overview") content = <OverviewTab space={space} body={body} tasks={tasks} decisions={decisions} signals={signals} onMode={setMode} />;
  if (mode === "tasks") content = <TasksTab space={space} tasks={tasks} release={release} />;
  if (mode === "details") content = <DetailsTab space={space} decisions={decisions} signals={signals} people={people} links={links} />;

  const flush = mode === "docs";

  return (
    <Workbench flush={flush}>
      <WorkbenchHeader
        title={space.fields.name}
        leading={
          <span className="flex items-center gap-2">
            <IconButton label="All spaces" icon={<ArrowLeftIcon />} onClick={onBack} />
            <SpaceOrb space={orbOf(space)} size="lg" lit />
          </span>
        }
        subtitle={<span className="tabular-nums">{status}</span>}
        actions={
          <>
            <SyncPill />
            {switcher}
            <Button
              variant="primary"
              size="sm"
              icon={<ChatCircleDotsIcon />}
              onClick={() => {
                openLiber({ stream: "space", spaceId: space.id });
              }}
            >
              {talking ? "Liber active" : "Ask Liber"}
            </Button>
          </>
        }
      />
      <PhoneModes>{switcher}</PhoneModes>
      {flush ? (
        <WorkbenchBody flush>
          <DocsTab space={space} notes={notes} body={body} selected={selected} onSelect={setDocKey} onNewDoc={newDoc} />
        </WorkbenchBody>
      ) : (
        <WorkbenchBody>
          <div key={mode} className="arrive">
            {content}
          </div>
        </WorkbenchBody>
      )}
    </Workbench>
  );
}

/** Spaces: the directory of every space, or one space open as a workbench. No picture: this is where you work. */
export function SpacesRoom() {
  const { spaceId, openSpace, closeSpace } = useShell();
  const spaces = useItems("space").toSorted((a, b) => a.fields.name.localeCompare(b.fields.name));
  const space = spaces.find((each) => each.id === spaceId);
  if (!space) return <SpacesDirectory spaces={spaces} onOpen={openSpace} />;
  return <SpaceWorkbench key={space.id} space={space} onBack={closeSpace} />;
}
