import type { ViewContext } from "@liberty/client";
import { displayChatText } from "@liberty/domain";
import type { LedgerId, LedgerMessage } from "@liberty/domain";
import { replaceSegments, segmentsLength } from "@liberty/ds";
import type { EditorSelection } from "@liberty/ds";
import { describe, expect, it } from "vitest";
import { draftFromInline, draftToWire, textDraft } from "../shell/chat-draft";
import type { ChatDraft, ComposerToken } from "../shell/chat-draft";
import { applyMentionToken, buildTriggerInsertion, canInsertMention, detectTriggerAtCaret } from "../shell/composer-mentions";
import { composedOf, isEmptyChat, renderedDecisionIds } from "../shell/conversation";
import type { EmptyChatState } from "../shell/conversation";
import { classifyTryAgain, mayBeAssignment } from "../shell/turns";
import type { RecordedTurn } from "../shell/turns";

const SITE: ComposerToken = { kind: "skill", id: "site", label: "site-audit" };
const PLAN: ComposerToken = { kind: "skill", id: "plan", label: "planner" };
const ZITE: ComposerToken = { kind: "ref", ref: { kind: "space", id: "zite", label: "Zitemaker" } };

const at = (offset: number): EditorSelection => ({ start: offset, end: offset });
const end = (draft: ChatDraft): EditorSelection => at(segmentsLength(draft));
const type = (draft: ChatDraft, words: string): ChatDraft => replaceSegments(draft, end(draft), [{ type: "text", text: words }]).segments;

/** What picking from the menu does: the trigger at the caret becomes the token and a space. */
function pick(draft: ChatDraft, token: ComposerToken, selection = end(draft)) {
  const trigger = detectTriggerAtCaret(draft, selection);
  if (!trigger) throw new Error("no trigger at the caret");
  return applyMentionToken(draft, { start: trigger.start, end: trigger.end }, token);
}

const shown = (draft: ChatDraft): string => {
  const wire = draftToWire(draft);
  return displayChatText(wire.text, wire.inline);
};

describe("triggers at the caret", () => {
  it("finds / and @ in the middle of a sentence, using only the text before the caret", () => {
    expect(detectTriggerAtCaret(textDraft("use /site to organize"), at(9))).toEqual({ mode: "/", query: "site", start: 4, end: 9 });
    expect(detectTriggerAtCaret(textDraft("ask @zit about it"), at(8))).toEqual({ mode: "@", query: "zit", start: 4, end: 8 });
  });

  it("needs the start of the text or a space, on the same line, and a collapsed caret", () => {
    expect(detectTriggerAtCaret(textDraft("a@b"), at(3))).toBeNull();
    expect(detectTriggerAtCaret(textDraft("/abc\nnext"), at(9))).toBeNull();
    expect(detectTriggerAtCaret(textDraft("/abc"), { start: 0, end: 4 })).toBeNull();
    expect(detectTriggerAtCaret(textDraft("/abc"), at(0))).toBeNull();
  });

  it("stops at a token: text typed against one is not a trigger until a space", () => {
    const draft = pick(textDraft("@zit"), ZITE, at(4)).segments;
    const joined = replaceSegments(draft, at(1), [{ type: "text", text: "@more" }]).segments;
    expect(detectTriggerAtCaret(joined, at(6))).toBeNull();
    expect(detectTriggerAtCaret(type(draft, "@more"), end(type(draft, "@more")))).toMatchObject({ mode: "@", query: "more", start: 2 });
  });
});

describe("tokens inside the sentence", () => {
  it("keeps both mentions where they were typed", () => {
    const first = pick(textDraft("use /site"), SITE).segments;
    const second = pick(type(first, "to organize @zit"), ZITE).segments;
    expect(second.map((segment) => (segment.type === "text" ? segment.text : segment.token.kind))).toEqual(["use ", "skill", " to organize ", "ref", " "]);
    expect(shown(second).trim()).toBe("use site-audit to organize Zitemaker");
  });

  it("replaces only the trigger and leaves the caret after the trailing space", () => {
    const result = pick(textDraft("ask @zit about it"), ZITE, at(8));
    expect(shown(result.segments)).toBe("ask Zitemaker  about it");
    expect(result.selection).toEqual(at(6));
  });

  it("swaps an earlier skill for the new one without disturbing the words", () => {
    const first = pick(textDraft("use /site"), SITE).segments;
    const second = pick(type(first, "then /plan"), PLAN);
    const skills = second.segments.filter((segment) => segment.type === "token");
    expect(skills).toHaveLength(1);
    expect(draftToWire(second.segments).skillId).toBe("plan");
    expect(shown(second.segments).trim()).toBe("use then planner");
    expect(second.selection).toEqual(end(second.segments));
  });

  it("shows a repeated mention twice and sends one ref", () => {
    const once = pick(textDraft("@zit"), ZITE).segments;
    const twice = pick(type(once, "and @zit"), ZITE).segments;
    const wire = draftToWire(twice);
    expect(twice.filter((segment) => segment.type === "token")).toHaveLength(2);
    expect(wire.refs).toHaveLength(1);
    expect(wire.inline?.mentions).toHaveLength(2);
  });

  it("drops a deleted token from what is sent", () => {
    const draft = pick(textDraft("use /site"), SITE).segments;
    const without = replaceSegments(draft, { start: 4, end: 5 }, []).segments;
    expect(draftToWire(without).skillId).toBeUndefined();
    expect(draftToWire(without).inline?.mentions ?? []).toHaveLength(0);
  });

  it("hydrates a sent message back into the same tokens", () => {
    const draft = pick(textDraft("open @zit"), ZITE).segments;
    const wire = draftToWire(draft);
    const back = draftFromInline(wire.text, wire.inline);
    expect(back.filter((segment) => segment.type === "token").map((segment) => segment.token)).toEqual([expect.objectContaining({ kind: "ref" })]);
  });

  it("adds a space before a menu-inserted trigger only when it needs one", () => {
    expect(buildTriggerInsertion(textDraft(""), at(0), "@")).toBe("@");
    expect(buildTriggerInsertion(textDraft("hello"), at(5), "/")).toBe(" /");
    expect(buildTriggerInsertion(textDraft("hello "), at(6), "/")).toBe("/");
  });

  it("refuses more distinct refs than a message may carry", () => {
    let draft: ChatDraft = [];
    for (let i = 0; i < 8; i += 1) draft = pick(type(draft, "@x"), { kind: "ref", ref: { kind: "space", id: `s${String(i)}`, label: "S" } }).segments;
    expect(canInsertMention(draft, ZITE)).toMatchObject({ ok: false });
    expect(canInsertMention(draft, SITE)).toEqual({ ok: true });
  });
});

describe("sending a composed message", () => {
  it("never reads a message with a skill or a mention as an assignment", () => {
    const wire = draftToWire(pick(textDraft("research @zit"), ZITE).segments);
    const composed = composedOf(wire, { text: wire.text, context: undefined, attached: false });
    expect(composed.refs).toHaveLength(1);
    expect(composed.inline?.mentions).toHaveLength(1);
    expect(mayBeAssignment({ composed })).toBe(false);
    expect(mayBeAssignment({ composed: { text: "a", context: null, attached: false, skillId: "site" } })).toBe(false);
    expect(mayBeAssignment({ composed: { text: "a", context: null, attached: false } })).toBe(true);
    expect(mayBeAssignment({ mode: "plan" })).toBe(false);
  });
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}` as LedgerId;
const message = (n: number, principal: "user" | "assistant", text: string, over: Partial<LedgerMessage> = {}): LedgerMessage =>
  ({ id: id(n), principal, label: principal, at: "2026-12-13T09:00:00.000Z", parts: [{ part: "text", text }], evidence: [], interrupted: false, ...over }) as LedgerMessage;

const messages = [message(1, "user", "hello there"), message(2, "assistant", "hi")];
const view: ViewContext = { room: "liber" };
const turn = (over: Partial<RecordedTurn["attempt"]> = {}, outcomes: RecordedTurn["outcomes"] = []): ReadonlyMap<LedgerId, RecordedTurn> =>
  new Map([[id(2), { attempt: { channel: {} as RecordedTurn["attempt"]["channel"], view, text: "hello there", clientMessageId: "c1", composed: { text: "hello there", context: view, attached: false }, ...over }, outcomes }]]);

describe("try again", () => {
  it("replays a turn that only talked, from either of its messages, under a new send id", () => {
    for (const messageId of [id(1), id(2)]) {
      const result = classifyTryAgain({ messageId, messages, recorded: turn() });
      expect(result?.safe).toBe(true);
      expect(result?.replayAttempt).not.toHaveProperty("clientMessageId");
    }
  });

  it("gives the words back instead when the saved message cannot say what it changed", () => {
    const result = classifyTryAgain({ messageId: id(2), messages, recorded: new Map() });
    expect(result).toMatchObject({ safe: false, replayAttempt: null });
    expect(result?.draft).toEqual(textDraft("hello there"));
  });

  it("never replays a change, an approval, a plan start, an attachment or a delegation", () => {
    const committed = turn({}, [{ key: "k", outcome: { kind: "committed", receipt: {} as never } }]);
    expect(classifyTryAgain({ messageId: id(2), messages, recorded: committed })?.safe).toBe(false);
    expect(classifyTryAgain({ messageId: id(2), messages, recorded: turn({ start: id(2) }) })?.safe).toBe(false);
    expect(classifyTryAgain({ messageId: id(2), messages, recorded: turn({ composed: { text: "a", context: null, attached: true } }) })?.safe).toBe(false);
    const approval = [messages[0]!, message(2, "assistant", "ok", { parts: [{ part: "external_decision", id: "d1" }] })];
    expect(classifyTryAgain({ messageId: id(2), messages: approval, recorded: turn() })?.safe).toBe(false);
  });
});

const EMPTY: EmptyChatState = {
  historyReady: true,
  visibleCount: 0,
  hiddenCount: 0,
  running: false,
  temporary: false,
  proposalCount: 0,
  pendingCount: 0,
  picking: false,
  failed: false,
  tainted: false,
  lineage: false,
};

describe("the empty chat", () => {
  it("waits for history and gives way to anything else that wants the body", () => {
    expect(isEmptyChat(EMPTY)).toBe(true);
    expect(isEmptyChat({ ...EMPTY, historyReady: false })).toBe(false);
    expect(isEmptyChat({ ...EMPTY, temporary: true })).toBe(false);
    expect(isEmptyChat({ ...EMPTY, proposalCount: 1 })).toBe(false);
    expect(isEmptyChat({ ...EMPTY, running: true })).toBe(false);
  });

  it("knows which decisions a reply already shows", () => {
    const shownInline = message(3, "assistant", "x", { parts: [{ part: "external_decision", id: "d9" }] });
    expect([...renderedDecisionIds([...messages, shownInline])]).toEqual(["d9"]);
  });
});
