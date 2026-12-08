import { Button, Card, Check, Dot, Meter } from "@liberty/ds";
import type { AnyOp, ItemReader, SpaceId } from "@liberty/module-sdk";
import { isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it } from "vitest";
import type { ReleaseCheck } from "../contract";
import { contract, MINECRAFT_PLUGIN_STEPS, progressOf, RELEASE_CHECK, releaseChecks, seedChecklist } from "../contract";
import { ReleaseChecklist, web } from "../web";

const MC = "space-mc" as SpaceId;

function check(id: string, order: number, title: string, done: boolean, lifecycle: "live" | "archived" = "live"): ReleaseCheck {
  return {
    id,
    kind: RELEASE_CHECK,
    spaceId: MC,
    version: 3,
    lifecycle,
    fields: { title, phase: "test", order, done },
    body: "",
    labels: {},
    needsReview: false,
  } as unknown as ReleaseCheck;
}

const readerOf = (items: readonly ReleaseCheck[]): ItemReader => ({
  get: () => undefined,
  list: ((kind: string, spaceId?: SpaceId) => (kind === RELEASE_CHECK ? items.filter((i) => spaceId === undefined || i.spaceId === spaceId) : [])) as ItemReader["list"],
});

const PRIMITIVES = new Set<unknown>([Button, Card, Check, Dot, Meter]);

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

function render(items: readonly ReleaseCheck[], params: Record<string, unknown> = { spaceId: MC }, space: SpaceId | null = null) {
  const submitted: AnyOp[][] = [];
  const tree = expand(<ReleaseChecklist space={space} params={params} live read={readerOf(items)} submit={(...ops) => submitted.push(ops)} />);
  return { tree, submitted };
}

const STEPS = [check("c", 2, "Upload to Modrinth", false), check("a", 0, "Bump the version", true), check("b", 1, "Boot on Paper", false), check("z", 3, "Old step", false, "archived")];

describe("contract", () => {
  it("declares the release_check kind and a bound checklist block", () => {
    expect(contract).toMatchObject({
      id: "releases",
      version: "1.0.0",
      kinds: { release_check: { appendOnly: false, fields: { done: { t: "bool" }, order: { t: "number" } } } },
      blocks: { checklist: { data: "bound", params: { spaceId: { t: "ref", to: "space" } } } },
    });
    expect(web.blocks.checklist).toBe(ReleaseChecklist);
  });

  it("selects live steps in order and measures progress", () => {
    const checks = releaseChecks(readerOf(STEPS), MC);
    expect(checks.map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(contract.blocks.checklist.select({ spaceId: MC }, readerOf(STEPS))).toEqual(checks);
    expect(progressOf(checks)).toMatchObject({ done: 1, total: 3 });
  });

  it("seeds the whole Minecraft plugin release as one change set", () => {
    const ops = seedChecklist(MC);
    expect(ops).toHaveLength(MINECRAFT_PLUGIN_STEPS.length);
    expect(ops[0]).toMatchObject({ op: "create", kind: RELEASE_CHECK, spaceId: MC, fields: { order: 0, done: false, phase: "build" } });
    expect(ops.at(-1)).toMatchObject({ fields: { title: "Announce it in #releases on Discord", phase: "announce" } });
  });
});

describe("ReleaseChecklist", () => {
  it("shows progress on a Meter and a check per step", () => {
    const { tree } = render(STEPS);
    const [meter] = findAll(tree, Meter);
    expect(meter?.props).toMatchObject({ segments: 3, valueText: "1 of 3 steps done" });
    expect(meter?.props["value"]).toBeCloseTo(33.33, 1);
    expect(findAll(tree, Check).map((c) => [c.props["label"], c.props["checked"]])).toEqual([
      ["Mark not done: Bump the version", true],
      ["Mark done: Boot on Paper", false],
      ["Mark done: Upload to Modrinth", false],
    ]);
  });

  it("toggles a step with a CAS edit", () => {
    const { tree, submitted } = render(STEPS);
    const boot = findAll(tree, Check)[1];
    fire(boot, "onCheckedChange", true);
    expect(submitted).toEqual([[{ op: "patch", kind: RELEASE_CHECK, id: "b", set: { done: true }, base: { version: 3, preimage: { done: false } } }]]);
  });

  it("offers to start the checklist in an empty Space, using the Space it is pinned in", () => {
    const { tree, submitted } = render([], {}, MC);
    const [start] = findAll(tree, Button);
    expect(start?.props["children"]).toBe("Start checklist");
    fire(start, "onClick");
    expect(submitted[0]).toHaveLength(MINECRAFT_PLUGIN_STEPS.length);
  });

  it("says ready to ship when every step is done and can reset for the next release", () => {
    const all = STEPS.slice(0, 3).map((c) => check(c.id, Number(c.fields["order"]), String(c.fields["title"]), true));
    const { tree, submitted } = render(all);
    expect(findAll(tree, Dot)[0]?.props["variant"]).toBe("positive");
    const reset = findAll(tree, Button).find((b) => b.props["children"] === "Reset for the next release");
    fire(reset, "onClick");
    expect(submitted[0]?.map((op) => (op as { set?: unknown }).set)).toEqual([{ done: false }, { done: false }, { done: false }]);
  });
});
