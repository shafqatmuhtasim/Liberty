import { Card, Check, Dot, Pill } from "@liberty/ds";
import type { AnyOp, Item, ItemReader, SpaceId } from "@liberty/module-sdk";
import { isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { contract, microQueue } from "../contract";
import { MicroTaskQueue, web } from "../web";

const MC = "space-mc" as SpaceId;
const ZM = "space-zm" as SpaceId;

function task(id: string, spaceId: SpaceId, title: string, fields: Partial<Item<"task">["fields"]> = {}, lifecycle: "live" | "archived" = "live"): Item<"task"> {
  return {
    id,
    kind: "task",
    spaceId,
    version: 1,
    lifecycle,
    fields: { title, state: "todo", size: "micro", due: null, parent: null, ...fields },
    body: "",
    labels: {},
    needsReview: false,
  } as unknown as Item<"task">;
}

const TASKS = [
  task("01", MC, "Rename the spawn region"),
  task("02", MC, "Reply to Theo about the playtest", { state: "doing" }),
  task("03", MC, "Write the 1.21.4 changelog", { size: "normal" }),
  task("04", MC, "Close stale issue", { state: "done" }),
  task("05", MC, "Old idea", { state: "dropped" }),
  task("06", MC, "Archived chore", {}, "archived"),
  task("07", ZM, "Send Ava the checkout fix ETA"),
];

const reader: ItemReader = {
  get: () => undefined,
  list: ((kind: string, spaceId?: SpaceId) => (kind === "task" ? TASKS.filter((t) => spaceId === undefined || t.spaceId === spaceId) : [])) as ItemReader["list"],
};

const PRIMITIVES = new Set<unknown>([Card, Check, Dot, Pill]);

/** Shallow render: expands this module's own components, stops at design-system primitives. */
function expand(node: ReactNode): ReactNode {
  if (Array.isArray(node)) return node.map(expand);
  if (!isValidElement<{ children?: ReactNode }>(node)) return node;
  if (typeof node.type === "function" && !PRIMITIVES.has(node.type)) return expand((node.type as (p: unknown) => ReactNode)(node.props));
  return { ...node, props: { ...node.props, children: expand(node.props.children) } } as ReactElement;
}

/** Calls an event handler prop the way the primitive would. */
function fire(element: ReactElement<Record<string, unknown>> | undefined, handler: string, ...args: unknown[]): void {
  const fn = element?.props[handler];
  if (typeof fn !== "function") throw new Error(`no ${handler} handler`);
  fn(...args);
}

function findAll(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap((n: ReactNode) => findAll(n, type));
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  const here = node.type === type ? [node as ReactElement<Record<string, unknown>>] : [];
  return [...here, ...findAll(node.props.children, type)];
}

function render(params: Record<string, unknown>, space: SpaceId | null, live = true) {
  const submitted: AnyOp[][] = [];
  const tree = expand(<MicroTaskQueue space={space} params={params} live={live} read={reader} submit={(...ops) => submitted.push(ops)} />);
  return { tree, submitted };
}

describe("contract", () => {
  it("declares a bound queue block whose select is the micro queue", () => {
    expect(contract).toMatchObject({ id: "agents", version: "1.0.0", blocks: { queue: { data: "bound", params: { spaceId: { t: "ref", to: "space", nullable: true } } } } });
    expect(contract.blocks.queue.select({ spaceId: MC }, reader).map((t) => t.id)).toEqual(["02", "01"]);
    expect(web.blocks.queue).toBe(MicroTaskQueue);
  });

  it("keeps only live, open micro tasks, started ones first", () => {
    expect(microQueue(reader, MC).map((t) => t.fields.title)).toEqual(["Reply to Theo about the playtest", "Rename the spawn region"]);
    expect(microQueue(reader, null).map((t) => t.id)).toEqual(["02", "01", "07"]);
  });
});

describe("MicroTaskQueue", () => {
  it("lists the queue of the Space it is pinned in when the block names none", () => {
    const { tree } = render({ spaceId: null }, MC);
    const checks = findAll(tree, Check);
    expect(checks.map((c) => c.props["label"])).toEqual(["Mark done: Reply to Theo about the playtest", "Mark done: Rename the spawn region"]);
    expect(findAll(tree, Pill)[0]?.props["children"]).toBe("2 small tasks");
  });

  it("checks a task off with one CAS edit to done", () => {
    const { tree, submitted } = render({ spaceId: ZM }, null);
    const [check] = findAll(tree, Check);
    fire(check, "onCheckedChange", true);
    expect(submitted).toHaveLength(1);
    expect(submitted[0]).toEqual([{ op: "patch", kind: "task", id: "07", set: { state: "done" }, base: { version: 1, preimage: { state: "todo" } } }]);
  });

  it("is inert when not live and says so when empty", () => {
    const { tree } = render({}, null, false);
    expect(findAll(tree, Check).every((c) => c.props["disabled"] === true)).toBe(true);
    expect(findAll(tree, Dot)[0]?.props["variant"]).toBe("accent");
    const empty = render({ spaceId: "space-empty" }, null).tree;
    expect(findAll(empty, Check)).toEqual([]);
    expect(JSON.stringify(empty)).toContain("Nothing small is waiting");
  });
});
