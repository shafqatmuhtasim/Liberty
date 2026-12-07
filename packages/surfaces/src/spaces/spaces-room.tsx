import { useItems } from "@liberty/client";
import { Button, Card, NavItem, SceneryTitle, SpaceOrb } from "@liberty/ds";
import type { Item } from "@liberty/domain";
import { ChatCircleDotsIcon, CheckCircleIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { RoomHeader } from "../scenery/room-header";
import { TopBar } from "../shell/chrome";
import { useShell } from "../shell/context";
import { Empty, RoomBody, SectionHead, Tally } from "../shell/parts";
import { orbOf } from "../shell/space-look";
import { TaskAdd, TaskRow, byOpenThenId, isOpen } from "../shell/tasks";

function SpaceTasks({ space }: { space: Item<"space"> }) {
  const tasks = useItems("task", space.id)
    .filter((task) => task.fields.state !== "dropped")
    .toSorted(byOpenThenId);
  const open = tasks.filter(isOpen).length;
  return (
    <section aria-label={`${space.fields.name} tasks`}>
      <SectionHead title="Tasks">
        <Tally>{open} open</Tally>
      </SectionHead>
      <Card padding="none" clip>
        {tasks.length > 0 ? (
          <ul className="flex flex-col">
            {tasks.map((task) => (
              <TaskRow key={task.id} task={task} showSpace={false} />
            ))}
          </ul>
        ) : (
          <Empty icon={<CheckCircleIcon />} title={`Nothing open in ${space.fields.name}`} line="Add the next thing, or ask Liber to break the big one down." />
        )}
        <TaskAdd spaceId={space.id} placeholder={`Add a task to ${space.fields.name}`} />
      </Card>
    </section>
  );
}

/** Your spaces, each with its own orb, its own tasks and its own conversation with Liber. */
export function SpacesRoom() {
  const { spaceId, openSpace, openLiber, stream, sceneryFor } = useShell();
  const spaces = useItems("space").toSorted((a, b) => a.fields.name.localeCompare(b.fields.name));
  const tasks = useItems("task");
  const selected = spaces.find((space) => space.id === spaceId) ?? spaces[0];
  const talking = selected !== undefined && stream.stream === "space" && stream.spaceId === selected.id;
  const openIn = (space: Item<"space">) => tasks.filter((task) => task.spaceId === space.id && isOpen(task)).length;

  return (
    <>
      <RoomHeader
        scenery={sceneryFor("space")}
        top={<TopBar room="space" {...(selected ? { title: selected.fields.name, orb: orbOf(selected) } : {})} />}
        head={
          <>
            <SceneryTitle
              title={selected ? selected.fields.name : "Spaces"}
              subtitle={selected ? `${String(openIn(selected))} open. Liber keeps this space’s thread apart from the rest.` : "A place for each part of your life."}
            />
            {selected ? (
              <Button
                variant={talking ? "secondary" : "primary"}
                size="sm"
                icon={<ChatCircleDotsIcon size={15} />}
                onClick={() => {
                  openLiber({ stream: "space", spaceId: selected.id });
                }}
              >
                {talking ? "Talking here" : `Talk in ${selected.fields.name}`}
              </Button>
            ) : null}
          </>
        }
      />
      <RoomBody>
        {spaces.length === 0 ? (
          <Empty icon={<SquaresFourIcon />} title="No spaces yet" line="Ask Liber to make one: a project, a game, a part of life." />
        ) : (
          <div className="grid grid-cols-[minmax(0,15rem)_minmax(0,1fr)] items-start gap-5 @max-room-narrow/horizon:grid-cols-1">
            <nav aria-label="Spaces">
              <SectionHead title="Spaces" />
              <Card padding="sm">
                <ul className="flex flex-col gap-px">
                  {spaces.map((space) => {
                    const open = openIn(space);
                    return (
                      <li key={space.id}>
                        <NavItem
                          label={space.fields.name}
                          current={selected?.id === space.id}
                          surface="raised"
                          onClick={() => {
                            openSpace(space.id);
                          }}
                          icon={<SpaceOrb space={orbOf(space)} size="sm" lit={selected?.id === space.id} />}
                          {...(open > 0 ? { trailing: <span className="tabular-nums">{open}</span> } : {})}
                        />
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </nav>
            {selected ? <SpaceTasks space={selected} /> : null}
          </div>
        )}
      </RoomBody>
    </>
  );
}
