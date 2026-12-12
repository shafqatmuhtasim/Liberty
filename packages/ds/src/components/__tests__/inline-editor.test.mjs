import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  clampSelection,
  domPointToEditorOffset,
  editorOffsetToDomPoint,
  hasSubmittableSegments,
  InlineEditor,
  isSegmentsEmpty,
  normalizeSegments,
  readDomSegments,
  removeStaleHosts,
  replaceSegments,
  segmentsLength,
  segmentsToPlainText,
  sliceSegments,
  tokenAtOffset,
  tokenBeforeOffset,
} from "../inline-editor";

function makeTextNode(text) {
  const node = {
    nodeType: 3,
    nodeName: "#text",
    textContent: text,
    childNodes: [],
  };
  node.contains = (target) => target === node;
  return node;
}

function makeElement(tagName, attrs = {}, children = []) {
  const el = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    nodeName: tagName.toUpperCase(),
    childNodes: children,
    previousSibling: null,
    nextSibling: null,
    removeChild: (child) => {
      el.childNodes = el.childNodes.filter((each) => each !== child);
    },
    hasAttribute: (name) => Object.hasOwn(attrs, name),
    getAttribute: (name) => (Object.hasOwn(attrs, name) ? attrs[name] : null),
    contains: (target) => target === el || el.childNodes.some((child) => child.contains(target)),
  };
  for (let i = 1; i < children.length; i += 1) {
    children[i].previousSibling = children[i - 1];
    children[i - 1].nextSibling = children[i];
  }
  return el;
}

describe("InlineEditor document & selection model", () => {
  it("normalizes adjacent text segments, line endings, and NBSP", () => {
    const token = { id: "zite", label: "Zitemaker" };
    const normalized = normalizeSegments([
      { type: "text", text: "" },
      { type: "text", text: "Hello\u00a0" },
      { type: "text", text: "world\r\n" },
      { type: "token", key: "k1", token },
      { type: "text", text: "" },
      { type: "text", text: "!" },
    ]);
    assert.deepEqual(normalized, [
      { type: "text", text: "Hello world\n" },
      { type: "token", key: "k1", token },
      { type: "text", text: "!" },
    ]);
  });

  it("measures UTF-16 code units + 1 unit per token", () => {
    const token = { id: "audit", label: "Site audit" };
    const segments = [
      { type: "text", text: "Hi 😀 " }, // "Hi " (3) + "😀" (2 UTF-16) + " " (1) = 6
      { type: "token", key: "t1", token }, // +1 = 7
      { type: "text", text: " now" }, // +4 = 11
    ];
    assert.equal(segmentsLength(segments), 11);
  });

  it("clamps and orders reversed selections", () => {
    assert.deepEqual(clampSelection({ start: 14, end: -2 }, 8), { start: 0, end: 8 });
    assert.deepEqual(clampSelection({ start: 5, end: 2 }, 8), { start: 2, end: 5 });
  });

  it("slices and replaces segments across text and token boundaries", () => {
    const t1 = { id: "audit" };
    const t2 = { id: "zitemaker" };
    const segments = [
      { type: "text", text: "Use " },
      { type: "token", key: "k1", token: t1 },
      { type: "text", text: " for pitching" },
    ];
    assert.deepEqual(sliceSegments(segments, 2, 7), [
      { type: "text", text: "e " },
      { type: "token", key: "k1", token: t1 },
      { type: "text", text: " f" },
    ]);

    // Replace "/au" text trigger at [4, 7] with a token + trailing space
    const draft = [{ type: "text", text: "Use /au for" }];
    const replaced = replaceSegments(draft, { start: 4, end: 7 }, [
      { type: "token", key: "k2", token: t2 },
      { type: "text", text: " " },
    ]);
    assert.deepEqual(replaced.segments, [
      { type: "text", text: "Use " },
      { type: "token", key: "k2", token: t2 },
      { type: "text", text: "  for" },
    ]);
    assert.deepEqual(replaced.selection, { start: 6, end: 6 });
  });

  it("detects tokens adjacent to caret for atomic Backspace and Delete", () => {
    const t1 = { id: "audit" };
    const segments = [
      { type: "text", text: "Use " }, // 0..4
      { type: "token", key: "k1", token: t1 }, // 4..5
      { type: "text", text: " today" }, // 5..11
    ];
    assert.equal(tokenBeforeOffset(segments, 5)?.key, "k1");
    assert.equal(tokenBeforeOffset(segments, 4), null);
    assert.equal(tokenBeforeOffset(segments, 6), null);

    assert.equal(tokenAtOffset(segments, 4)?.key, "k1");
    assert.equal(tokenAtOffset(segments, 5), null);
    assert.equal(tokenAtOffset(segments, 3), null);

    // Atomic Backspace at offset 5 deletes [4, 5] cleanly and merges surrounding text
    const afterBackspace = replaceSegments(segments, { start: 4, end: 5 }, []);
    assert.deepEqual(afterBackspace.segments, [{ type: "text", text: "Use  today" }]);
    assert.deepEqual(afterBackspace.selection, { start: 4, end: 4 });
  });

  it("distinguishes placeholder emptiness from submittable content", () => {
    const token = { id: "zitemaker" };
    assert.equal(isSegmentsEmpty([]), true);
    assert.equal(hasSubmittableSegments([]), false);

    assert.equal(isSegmentsEmpty([{ type: "text", text: "   \n" }]), false);
    assert.equal(hasSubmittableSegments([{ type: "text", text: "   \n" }]), false);

    assert.equal(isSegmentsEmpty([{ type: "token", key: "k1", token }]), false);
    assert.equal(hasSubmittableSegments([{ type: "token", key: "k1", token }]), true);

    assert.equal(segmentsToPlainText([{ type: "text", text: "Check " }, { type: "token", key: "k1", token }], (t) => `@${t.id}`), "Check @zitemaker");
  });
});

describe("InlineEditor DOM synchronization and bidirectional selection mapping", () => {
  it("parses tokens, plain text, BR newlines, blocks, and ignores sentinel BR", () => {
    const t1 = { id: "audit", label: "Site audit" };
    const lookup = new Map([["k1", t1]]);
    const root = makeElement("div", {}, [
      makeTextNode("Use\u00a0"),
      makeElement("span", { "data-token-key": "k1" }, [makeTextNode("Site audit")]),
      makeElement("b", {}, [makeTextNode(" bold")]),
      makeElement("br"),
      makeElement("div", {}, [makeTextNode("line 2")]),
      makeElement("br", { "data-editor-br": "true" }),
    ]);

    assert.deepEqual(readDomSegments(root, lookup), [
      { type: "text", text: "Use " },
      { type: "token", key: "k1", token: t1 },
      { type: "text", text: " bold\nline 2" },
    ]);

    const blankFirstBlock = makeElement("div", {}, [
      makeElement("div", {}, [makeElement("br")]),
      makeElement("div", {}, [makeTextNode("second")]),
    ]);
    assert.deepEqual(readDomSegments(blankFirstBlock, lookup), [{ type: "text", text: "\nsecond" }]);

    const blankMiddleBlock = makeElement("div", {}, [
      makeElement("div", {}, [makeTextNode("first")]),
      makeElement("div", {}, [makeElement("br")]),
      makeElement("div", {}, [makeTextNode("third")]),
    ]);
    assert.deepEqual(readDomSegments(blankMiddleBlock, lookup), [{ type: "text", text: "first\n\nthird" }]);
  });

  it("round-trips every editor offset through DOM point and back across text, emoji, tokens, and trailing newline", () => {
    const text1 = makeTextNode("Hi 😀 "); // 6 UTF-16 units
    const tok1 = makeElement("span", { "data-token-key": "k1" }, [makeTextNode("Zitemaker")]); // +1 = 7
    const text2 = makeTextNode(" & "); // +3 = 10
    const tok2 = makeElement("span", { "data-token-key": "k2" }, [makeTextNode("Clinic list")]); // +1 = 11
    const text3 = makeTextNode("\n"); // +1 = 12
    const sentinel = makeElement("br", { "data-editor-br": "true" }); // +0
    const root = makeElement("div", {}, [text1, tok1, text2, tok2, text3, sentinel]);

    for (let offset = 0; offset <= 12; offset += 1) {
      const point = editorOffsetToDomPoint(root, offset);
      const mappedBack = domPointToEditorOffset(root, point.node, point.offset);
      assert.equal(mappedBack, offset, `Failed round-trip at offset ${offset}`);
    }

    // Points inside a non-editable token map cleanly to its start boundary
    assert.equal(domPointToEditorOffset(root, tok1.childNodes[0], 3), 6);
    // Out-of-tree nodes return null
    const outside = makeTextNode("outside");
    assert.equal(domPointToEditorOffset(root, outside, 0), null);
  });

  it("does not read the browser's own placeholder <br> as a typed new line", () => {
    const lookup = new Map([["k1", { id: "audit" }]]);
    const token = () => makeElement("span", { "data-token-key": "k1" }, [makeTextNode("Site audit")]);
    const read = (children) => segmentsToPlainText(readDomSegments(makeElement("div", {}, children), lookup), () => "@");

    assert.equal(read([makeElement("br")]), "");
    assert.equal(read([token(), makeElement("br")]), "@");
    assert.equal(read([makeTextNode("a"), makeElement("br"), makeTextNode("")]), "a");
    assert.equal(read([makeElement("div", {}, [makeTextNode("a"), makeElement("br")])]), "a");
    // Two breaks draw one new line, and a typed one is text with the sentinel after it.
    assert.equal(read([makeTextNode("a"), makeElement("br"), makeElement("br")]), "a\n");
    assert.equal(read([makeTextNode("a\n"), makeElement("br", { "data-editor-br": "true" })]), "a\n");
    assert.equal(read([makeTextNode("a"), makeElement("br"), makeTextNode("b")]), "a\nb");

    // The placeholder holds no caret position either.
    const root = makeElement("div", {}, [token(), makeElement("br")]);
    assert.equal(domPointToEditorOffset(root, root, 2), 1);
    assert.deepEqual(editorOffsetToDomPoint(root, 5), { node: root, offset: 1 });
  });

  it("removes a deleted token's empty host so it no longer counts under the caret", () => {
    const kept = makeElement("span", { "data-token-key": "k2" });
    const stale = makeElement("span", { "data-token-key": "k1" });
    const tail = makeTextNode("after");
    const root = makeElement("div", {}, [makeTextNode("Use "), stale, makeElement("b", {}, [kept]), tail]);
    assert.equal(domPointToEditorOffset(root, tail, 0), 6);

    removeStaleHosts(root, new Map([["k2", {}]]));
    assert.equal(root.childNodes.includes(stale), false);
    assert.equal(domPointToEditorOffset(root, tail, 0), 5);
  });

  it("renders accessible textbox attributes in SSR", () => {
    const html = renderToStaticMarkup(
      createElement(InlineEditor, {
        label: "Message Liber",
        placeholder: "Ask anything",
        segments: [],
        onSegmentsChange: () => undefined,
        renderToken: (t) => String(t),
        controlsId: "menu-1",
        activeDescendant: "menu-1-opt-0",
      }),
    );
    assert.match(html, /role="textbox"/);
    assert.match(html, /aria-multiline="true"/);
    assert.match(html, /aria-label="Message Liber"/);
    assert.match(html, /aria-placeholder="Ask anything"/);
    assert.match(html, /aria-controls="menu-1"/);
    assert.match(html, /aria-activedescendant="menu-1-opt-0"/);
    assert.match(html, /data-empty="true"/);
  });
});
