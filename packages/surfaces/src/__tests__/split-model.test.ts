import type { ItemId, LedgerId, SpaceId, SubskillId } from "@liberty/domain";
import { describe, expect, it } from "vitest";
import {
  EMPTY_SPLIT,
  activateTab,
  closeAllTabs,
  closeTab,
  isOperatorSplitTarget,
  openTab,
  splitTabKey,
} from "../shell/split-model";
import type { SplitTarget } from "../shell/split-model";

const SPACE_ID = "00000000-0000-4000-8000-000000000001" as SpaceId;
const EVENT_ID_A = "00000000-0000-4000-8000-000000000002" as ItemId<"event">;
const EVENT_ID_B = "00000000-0000-4000-8000-000000000003" as ItemId<"event">;
const TRACK_ID = "00000000-0000-4000-8000-000000000004" as ItemId<"skill_track">;
const SUB_A = "sub-a" as SubskillId;
const SUB_B = "sub-b" as SubskillId;
const LEDGER_ID = "00000000-0000-4000-8000-000000000005" as LedgerId;

describe("splitTabKey and target classification", () => {
  it("builds canonical keys for every split target kind", () => {
    expect(splitTabKey({ kind: "artifact", id: "art-1", sourceIndex: 2 })).toBe("artifact:art-1");
    expect(splitTabKey({ kind: "browser", id: "br-1" })).toBe("browser:br-1");
    expect(splitTabKey({ kind: "job", id: "job-1" })).toBe("job:job-1");
    expect(splitTabKey({ kind: "run", id: LEDGER_ID, streamKey: "thread:t1" })).toBe(`run:thread:t1:${LEDGER_ID}`);
    expect(splitTabKey({ kind: "space", id: SPACE_ID })).toBe(`space:${SPACE_ID}`);
    expect(splitTabKey({ kind: "track", id: TRACK_ID })).toBe(`track:${TRACK_ID}`);
    expect(splitTabKey({ kind: "skill", id: "sk-1", source: "installed" })).toBe("skill:installed:sk-1");
    expect(splitTabKey({ kind: "skill", id: "sk-1", source: "catalog" })).toBe("skill:catalog:sk-1");
  });

  it("distinguishes operator-owned split targets from shell-owned ones", () => {
    const operatorTargets: readonly SplitTarget[] = [
      { kind: "artifact", id: "art-1" },
      { kind: "job", id: "job-1" },
      { kind: "skill", id: "sk-1", source: "installed" },
    ];
    const shellTargets: readonly SplitTarget[] = [
      { kind: "browser", id: "br-1" },
      { kind: "run", id: LEDGER_ID, streamKey: "companion" },
      { kind: "space", id: SPACE_ID },
      { kind: "track", id: TRACK_ID },
    ];
    for (const target of operatorTargets) expect(isOperatorSplitTarget(target)).toBe(true);
    for (const target of shellTargets) expect(isOperatorSplitTarget(target)).toBe(false);
  });
});

describe("split-model reducer", () => {
  it("deduplicates tabs and updates focus payload and title in place without creating duplicates", () => {
    const artInitial: SplitTarget = { kind: "artifact", id: "art-1", sourceIndex: 0 };
    const spaceInitial: SplitTarget = { kind: "space", id: SPACE_ID, eventId: EVENT_ID_A };
    const trackInitial: SplitTarget = { kind: "track", id: TRACK_ID, subskillId: SUB_A };

    let state = openTab(EMPTY_SPLIT, artInitial, "Dental report");
    state = openTab(state, spaceInitial, "Zitemaker");
    state = openTab(state, trackInitial, "Pricing mastery");

    expect(state.tabs).toHaveLength(3);
    expect(state.activeKey).toBe(`track:${TRACK_ID}`);

    // Re-open artifact with updated sourceIndex and title: stays in slot 0 and becomes active.
    state = openTab(state, { kind: "artifact", id: "art-1", sourceIndex: 3 }, "Dental report (updated)");
    expect(state.tabs).toHaveLength(3);
    expect(state.tabs.map((tab) => tab.key)).toEqual(["artifact:art-1", `space:${SPACE_ID}`, `track:${TRACK_ID}`]);
    expect(state.tabs[0]).toEqual({
      key: "artifact:art-1",
      target: { kind: "artifact", id: "art-1", sourceIndex: 3 },
      title: "Dental report (updated)",
    });
    expect(state.activeKey).toBe("artifact:art-1");

    // Re-open space & track with new focus fields without adding duplicates.
    state = openTab(state, { kind: "space", id: SPACE_ID, eventId: EVENT_ID_B }, "Zitemaker");
    expect(state.tabs[1]?.target).toEqual({ kind: "space", id: SPACE_ID, eventId: EVENT_ID_B });
    state = openTab(state, { kind: "track", id: TRACK_ID, subskillId: SUB_B }, "Pricing mastery");
    expect(state.tabs[2]?.target).toEqual({ kind: "track", id: TRACK_ID, subskillId: SUB_B });
    expect(state.tabs).toHaveLength(3);
  });

  it("activates known tabs and ignores unknown or already-active keys", () => {
    let state = openTab(EMPTY_SPLIT, { kind: "job", id: "j1" }, "Research");
    state = openTab(state, { kind: "job", id: "j2" }, "Report");
    expect(activateTab(state, "job:j2")).toBe(state);
    expect(activateTab(state, "job:missing")).toBe(state);

    const activated = activateTab(state, "job:j1");
    expect(activated.activeKey).toBe("job:j1");
  });

  it("activates previous neighbor on closing active tab, next remaining on closing first, and null when empty", () => {
    let state = openTab(EMPTY_SPLIT, { kind: "job", id: "j1" }, "One");
    state = openTab(state, { kind: "job", id: "j2" }, "Two");
    state = openTab(state, { kind: "job", id: "j3" }, "Three");

    // Closing non-active tab leaves activeKey untouched.
    const keepActive = closeTab(state, "job:j1");
    expect(keepActive.tabs.map((t) => t.key)).toEqual(["job:j2", "job:j3"]);
    expect(keepActive.activeKey).toBe("job:j3");

    // Closing active middle tab activates previous neighbor.
    state = activateTab(state, "job:j2");
    const afterMiddle = closeTab(state, "job:j2");
    expect(afterMiddle.tabs.map((t) => t.key)).toEqual(["job:j1", "job:j3"]);
    expect(afterMiddle.activeKey).toBe("job:j1");

    // Closing active first tab activates next remaining tab.
    const afterFirst = closeTab(afterMiddle, "job:j1");
    expect(afterFirst.tabs.map((t) => t.key)).toEqual(["job:j3"]);
    expect(afterFirst.activeKey).toBe("job:j3");

    // Closing final tab returns empty split state.
    expect(closeTab(afterFirst, "job:j3")).toEqual(EMPTY_SPLIT);

    // Closing unknown tab is a no-op; closeAllTabs clears everything.
    expect(closeTab(state, "job:unknown")).toBe(state);
    expect(closeAllTabs()).toEqual(EMPTY_SPLIT);
  });
});
