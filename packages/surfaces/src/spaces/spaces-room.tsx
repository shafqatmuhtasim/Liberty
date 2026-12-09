import { useItems } from "@liberty/client";
import { Button, Card, IconButton, SpaceOrb, TabPanel } from "@liberty/ds";
import type { TabItem } from "@liberty/ds";
import type { ItemId } from "@liberty/domain";
import { create } from "@liberty/domain";
import {
  ArrowLeftIcon,
  BroadcastIcon,
  ChatCircleDotsIcon,
  CheckSquareIcon,
  FileTextIcon,
  GaugeIcon,
  RocketLaunchIcon,
  SignpostIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useCommit } from "../shell/actions";
import { SyncPill } from "../shell/chrome";
import { useShell } from "../shell/context";
import { ModuleBlockSlot } from "../shell/modules";
import { Tag } from "../shell/parts";
import { useSignals } from "../shell/signals";
import { orbOf } from "../shell/space-look";
import { Workbench, WorkbenchBody, WorkbenchHeader } from "../shell/workbench";
import { AddTab, CustomTabView, customTabIcon } from "./custom-tabs";
import { DecisionsTab } from "./decisions-tab";
import { SpacesDirectory } from "./directory";
import { DocsTab } from "./docs-tab";
import type { CoreTab, Space } from "./model";
import { CUSTOM_PREFIX, excerpt, isOpenDecision, isOpenTask, newestFirst, plural, useReleaseChecklist, useSpaceBody } from "./model";
import { OverviewTab } from "./overview-tab";
import { PeopleTab } from "./people-tab";
import { SignalsTab } from "./signals-tab";
import { TasksTab } from "./tasks-tab";

const TABS_ID = "space";

/** The release module's live checklist, with Liber one press away for a readiness review. */
function ReleasesTab({ space }: { space: Space }) {
  const { ask } = useShell();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,20rem)] items-start gap-6 @max-split/horizon:grid-cols-1">
      <section aria-label="Release checklist" className="min-w-0">
        <ModuleBlockSlot moduleId="releases" blockId="checklist" space={space.id} params={{ spaceId: space.id }} live done="Checked off" />
      </section>
      <Card variant="inset" padding="none">
        <div className="flex flex-col gap-3 p-5">
          <RocketLaunchIcon size={20} aria-hidden="true" className="text-ink-3" />
          <h2 className="text-body font-medium text-ink">Release readiness</h2>
          <p className="text-label text-pretty text-ink-2">
            Every step you tick is saved with {space.fields.name} and synced to your other devices. Before you ship, let Liber walk the list with you and name what is
            still risky.
          </p>
          <Button
            variant="secondary"
            size="sm"
            icon={<ChatCircleDotsIcon />}
            className="self-start"
            onClick={() => {
              ask(
                `Is ${space.fields.name} ready to release? Walk the release checklist with me: what is still unchecked, what is risky, and what must happen before I ship.`,
              );
            }}
          >
            Ask Liber about release readiness
          </Button>
        </div>
      </Card>
    </div>
  );
}

/** One space, open as a full workbench: its header and tabs, and the section you chose below them. */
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
  const [tab, setTab] = useState<string>("overview");
  const [docId, setDocId] = useState<ItemId<"note"> | null>(null);
  const [composing, setComposing] = useState(false);

  const open = tasks.filter(isOpenTask).length;
  const doing = tasks.filter((task) => task.fields.state === "doing").length;
  const calls = decisions.filter(isOpenDecision).length;
  const urgent = signals.filter((signal) => signal.urgency === "now").length;
  const talking = stream.stream === "space" && stream.spaceId === space.id;

  const items: TabItem[] = [
    { id: "overview", label: "Overview", icon: <GaugeIcon /> },
    { id: "tasks", label: "Tasks", icon: <CheckSquareIcon />, count: open },
    { id: "docs", label: "Docs & Notes", icon: <FileTextIcon />, count: notes.length },
    { id: "decisions", label: "Decisions", icon: <SignpostIcon />, count: decisions.length, dot: calls > 0, dotLabel: `${plural(calls, "open call")}` },
    { id: "signals", label: "Signals", icon: <BroadcastIcon />, count: signals.length, dot: urgent > 0, dotLabel: `${plural(urgent, "urgent signal")}` },
    { id: "people", label: "People & Links", icon: <UsersThreeIcon />, count: people.length + links.length },
    ...(release.shown ? [{ id: "releases", label: "Release Checklist", icon: <RocketLaunchIcon /> }] : []),
    ...body.customTabs.map((custom) => ({ id: `${CUSTOM_PREFIX}${custom.id}`, label: custom.label, icon: customTabIcon(custom.kind) })),
  ];
  const current = items.some((item) => item.id === tab) ? tab : "overview";
  const label = items.find((item) => item.id === current)?.label ?? "Overview";
  const custom = current.startsWith(CUSTOM_PREFIX) ? body.customTabs.find((each) => `${CUSTOM_PREFIX}${each.id}` === current) : undefined;
  const doc = notes.find((note) => note.id === docId) ?? notes[0] ?? null;
  const itemTitle = current === "docs" ? (doc?.fields.title ?? null) : (custom?.label ?? null);

  // Liber always knows which space, which section and which doc you are working in.
  useEffect(() => {
    setViewContext({ spaceId: space.id, spaceName: space.fields.name, tab: label, itemTitle });
  }, [setViewContext, space.id, space.fields.name, label, itemTitle]);

  const go = (next: CoreTab | string) => {
    setTab(next);
  };

  const newDoc = () => {
    const op = create("note", space.id, { title: "Untitled doc" }, "# Untitled doc\n\n");
    void commit("New doc", op);
    setDocId(op.id);
    setTab("docs");
  };

  let content: ReactNode;
  switch (current) {
    case "overview":
      content = (
        <OverviewTab
          space={space}
          body={body}
          tasks={tasks}
          decisions={decisions}
          notes={notes}
          signals={signals}
          onTab={go}
          onNewDoc={newDoc}
          onLogDecision={() => {
            setComposing(true);
            setTab("decisions");
          }}
        />
      );
      break;
    case "tasks":
      content = <TasksTab space={space} tasks={tasks} />;
      break;
    case "decisions":
      content = <DecisionsTab space={space} decisions={decisions} composing={composing} onComposingChange={setComposing} />;
      break;
    case "signals":
      content = <SignalsTab space={space} signals={signals} />;
      break;
    case "people":
      content = <PeopleTab space={space} people={people} links={links} />;
      break;
    case "releases":
      content = <ReleasesTab space={space} />;
      break;
    default:
      content = custom ? (
        <CustomTabView
          key={custom.id}
          tab={custom}
          body={body}
          onRemoved={() => {
            setTab("overview");
          }}
        />
      ) : null;
  }

  const flush = current === "docs";
  const brief = excerpt(body.brief, 140);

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
        meta={
          <>
            <Tag tone={doing > 0 ? "accent" : "plain"}>
              <span className="tabular-nums">{open} open</span>
            </Tag>
            {calls > 0 ? (
              <Tag>
                <span className="tabular-nums">{plural(calls, "call")} to make</span>
              </Tag>
            ) : null}
          </>
        }
        subtitle={brief || "Liber keeps this space’s thread apart from the rest. Write a brief on the Overview to give it direction."}
        actions={
          <>
            <SyncPill />
            <Button
              variant="primary"
              size="sm"
              icon={<ChatCircleDotsIcon />}
              onClick={() => {
                openLiber({ stream: "space", spaceId: space.id });
              }}
            >
              {talking ? "Talking here" : "Ask Liber"}
            </Button>
          </>
        }
        tabs={{
          id: TABS_ID,
          label: `${space.fields.name} sections`,
          items,
          value: current,
          onValueChange: setTab,
          trailing: (
            <AddTab
              body={body}
              release={{ offer: release.available && !release.shown, show: release.show }}
              onAdded={(id) => {
                setTab(id);
              }}
            />
          ),
        }}
      />
      {flush ? (
        <WorkbenchBody flush>
          <TabPanel tabs={TABS_ID} value="docs" className="flex min-h-0 w-full flex-1">
            <DocsTab space={space} notes={notes} selected={doc?.id ?? null} onSelect={setDocId} onNew={newDoc} />
          </TabPanel>
        </WorkbenchBody>
      ) : (
        <WorkbenchBody>
          <TabPanel tabs={TABS_ID} value={current}>
            <div key={current} className="arrive">
              {content}
            </div>
          </TabPanel>
        </WorkbenchBody>
      )}
    </Workbench>
  );
}

/** Spaces: the directory of every space, or one space open as a multi-tab workbench. No picture: this is where you work. */
export function SpacesRoom() {
  const { spaceId, openSpace, closeSpace } = useShell();
  const spaces = useItems("space").toSorted((a, b) => a.fields.name.localeCompare(b.fields.name));
  const space = spaces.find((each) => each.id === spaceId);
  if (!space) return <SpacesDirectory spaces={spaces} onOpen={openSpace} />;
  return <SpaceWorkbench key={space.id} space={space} onBack={closeSpace} />;
}
