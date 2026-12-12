import { describe, expect, it } from 'vitest';

import {
  ATTACHED_MARK,
  MAX_CHAT_MENTION_LABEL,
  MAX_CHAT_MENTIONS,
  MAX_CHAT_REFS,
  displayChatText,
  serializeChatDocument,
  validateChatMentions,
  type ChatDocumentSegment,
} from '../index';

describe('chat-mentions', () => {
  it('serializes plain text with whitespace normalization and no mention metadata', () => {
    const out = serializeChatDocument([{ kind: 'text', text: '  hello\r\nworld\u00A0today\r!  ' }]);
    expect(out).toEqual({ text: 'hello\nworld today\n!' });
    expect(out.refs).toBeUndefined();
    expect(out.skillId).toBeUndefined();
    expect(out.inline).toBeUndefined();
  });

  it('computes exact UTF-16 offsets across emoji, newlines, trimming, and repeated refs', () => {
    const segments: ChatDocumentSegment[] = [
      { kind: 'text', text: '\u00A0 🚀 Check\r\n' },
      { kind: 'skill', id: 'weekly-review', label: 'Weekly\u00A0Review' },
      { kind: 'text', text: ' for ' },
      { kind: 'ref', ref: { kind: 'space', id: 'sp-alpha', label: 'Alpha Space' } },
      { kind: 'text', text: ' and ' },
      { kind: 'ref', ref: { kind: 'artifact', id: 'art-1', label: 'Q4 Plan 📄' } },
      { kind: 'text', text: ' vs ' },
      { kind: 'ref', ref: { kind: 'space', id: 'sp-alpha' } },
      { kind: 'text', text: '  ' },
    ];

    const doc = serializeChatDocument(segments);
    expect(doc.text).toBe('🚀 Check\n[skill] for [ref:1] and [ref:2] vs [ref:1]');
    expect(doc.skillId).toBe('weekly-review');
    expect(doc.refs).toEqual([
      { kind: 'space', id: 'sp-alpha', label: 'Alpha Space' },
      { kind: 'artifact', id: 'art-1', label: 'Q4 Plan 📄' },
    ]);
    expect(doc.inline).toBeDefined();

    const mentions = doc.inline!.mentions;
    expect(mentions).toHaveLength(4);
    for (const mention of mentions) {
      const span = doc.text.slice(mention.start, mention.end);
      if (mention.target.kind === 'skill') expect(span).toBe('[skill]');
      else if (mention.target.ref.id === 'sp-alpha') expect(span).toBe('[ref:1]');
      else expect(span).toBe('[ref:2]');
    }
    expect(mentions[0]?.target).toEqual({ kind: 'skill', id: 'weekly-review', label: 'Weekly Review' });
    expect(mentions[3]?.target).toEqual({
      kind: 'ref',
      ref: { kind: 'space', id: 'sp-alpha', label: 'Alpha Space' },
    });

    const check = validateChatMentions(doc.inline, doc.text, doc.refs, doc.skillId);
    expect(check).toEqual({ ok: true, value: doc.inline });
    expect(displayChatText(doc.text, doc.inline)).toBe(
      '🚀 Check\nWeekly Review for Alpha Space and Q4 Plan 📄 vs Alpha Space',
    );
  });

  it('safely clips long labels without splitting surrogate pairs and handles repeated skill mentions', () => {
    const longWithEmoji = `${'a'.repeat(MAX_CHAT_MENTION_LABEL - 1)}😀`;
    const doc = serializeChatDocument([
      { kind: 'skill', id: 'teach-me', label: 'Teach Me' },
      { kind: 'text', text: ' then ' },
      { kind: 'skill', id: 'teach-me', label: 'Teach Me' },
      { kind: 'text', text: ' on ' },
      { kind: 'ref', ref: { kind: 'thread', id: 'th-1', label: longWithEmoji } },
    ]);

    expect(doc.skillId).toBe('teach-me');
    expect(doc.inline?.mentions).toHaveLength(3);
    const refLabel = doc.refs?.[0]?.label ?? '';
    expect(refLabel.length).toBe(MAX_CHAT_MENTION_LABEL - 1);
    expect(validateChatMentions(doc.inline, doc.text, doc.refs, doc.skillId).ok).toBe(true);
  });

  it('enforces caps on distinct refs, distinct skills, total mentions, and attached sections', () => {
    expect(() =>
      serializeChatDocument([
        { kind: 'skill', id: 'skill-a', label: 'A' },
        { kind: 'skill', id: 'skill-b', label: 'B' },
      ]),
    ).toThrow(/one distinct skill/i);

    const tooManyDistinctRefs: ChatDocumentSegment[] = Array.from({ length: MAX_CHAT_REFS + 1 }, (_, i) => ({
      kind: 'ref',
      ref: { kind: 'space', id: `sp-${String(i)}`, label: `Space ${String(i)}` },
    }));
    expect(() => serializeChatDocument(tooManyDistinctRefs)).toThrow(/distinct @ mentions/i);

    // 8 distinct refs repeated across 32 occurrences is allowed; 33rd occurrence fails.
    const maxRepeated: ChatDocumentSegment[] = Array.from({ length: MAX_CHAT_MENTIONS }, (_, i) => ({
      kind: 'ref',
      ref: { kind: 'space', id: `sp-${String(i % MAX_CHAT_REFS)}`, label: 'S' },
    }));
    const validMax = serializeChatDocument(maxRepeated);
    expect(validMax.refs).toHaveLength(MAX_CHAT_REFS);
    expect(validMax.inline?.mentions).toHaveLength(MAX_CHAT_MENTIONS);

    expect(() =>
      serializeChatDocument([...maxRepeated, { kind: 'ref', ref: { kind: 'space', id: 'sp-0' } }]),
    ).toThrow(/at most 32 inline mentions/i);

    expect(() =>
      serializeChatDocument([
        { kind: 'text', text: `hi\n\n${ATTACHED_MARK}\n` },
        { kind: 'ref', ref: { kind: 'artifact', id: 'a1', label: 'Doc' } },
      ]),
    ).toThrow(/attached context/i);
  });

  it('rejects malformed, out-of-bounds, overlapping, attached-suffix, and mismatched inline data', () => {
    const validRefs = [{ kind: 'space' as const, id: 'sp-1', label: 'Work' }];

    expect(validateChatMentions(undefined, 'plain text')).toEqual({ ok: true, value: undefined });
    expect(validateChatMentions({ version: 1, mentions: [] }, 'plain text')).toEqual({ ok: true, value: undefined });

    expect(validateChatMentions('bad', 'hi').ok).toBe(false);
    expect(validateChatMentions({ version: 2, mentions: [] }, 'hi').ok).toBe(false);
    expect(validateChatMentions({ version: 1, mentions: [], extra: 1 }, 'hi').ok).toBe(false);

    // Non-integer / out of bounds / wrong slice
    expect(
      validateChatMentions(
        { version: 1, mentions: [{ start: 0.5, end: 7, target: { kind: 'ref', ref: validRefs[0] } }] },
        '[ref:1]',
        validRefs,
      ).ok,
    ).toBe(false);
    expect(
      validateChatMentions(
        { version: 1, mentions: [{ start: 0, end: 99, target: { kind: 'ref', ref: validRefs[0] } }] },
        '[ref:1]',
        validRefs,
      ).ok,
    ).toBe(false);
    expect(
      validateChatMentions(
        { version: 1, mentions: [{ start: 0, end: 5, target: { kind: 'ref', ref: validRefs[0] } }] },
        'hello',
        validRefs,
      ).ok,
    ).toBe(false);

    // Overlapping or out-of-order spans
    const two = '[ref:1] [ref:1]';
    expect(
      validateChatMentions(
        {
          version: 1,
          mentions: [
            { start: 8, end: 15, target: { kind: 'ref', ref: validRefs[0] } },
            { start: 0, end: 7, target: { kind: 'ref', ref: validRefs[0] } },
          ],
        },
        two,
        validRefs,
      ).ok,
    ).toBe(false);

    // Ordinal or target disagreement with wire refs / skillId
    expect(
      validateChatMentions(
        { version: 1, mentions: [{ start: 0, end: 7, target: { kind: 'ref', ref: validRefs[0] } }] },
        '[ref:2]',
        validRefs,
      ).ok,
    ).toBe(false);
    expect(
      validateChatMentions(
        {
          version: 1,
          mentions: [{ start: 0, end: 7, target: { kind: 'ref', ref: { kind: 'space', id: 'other' } } }],
        },
        '[ref:1]',
        validRefs,
      ).ok,
    ).toBe(false);
    expect(
      validateChatMentions(
        {
          version: 1,
          mentions: [{ start: 0, end: 7, target: { kind: 'skill', id: 'weekly-review', label: 'Weekly' } }],
        },
        '[skill]',
        undefined,
        'other-skill',
      ).ok,
    ).toBe(false);

    // Rejects mention inside attached context suffix
    const withAttach = `Check\n\n${ATTACHED_MARK}\n[ref:1]`;
    const offset = withAttach.indexOf('[ref:1]');
    expect(
      validateChatMentions(
        {
          version: 1,
          mentions: [{ start: offset, end: offset + 7, target: { kind: 'ref', ref: validRefs[0] } }],
        },
        withAttach,
        validRefs,
      ).ok,
    ).toBe(false);
  });

  it('displayChatText falls back to id when label is missing and skips stale offsets', () => {
    const text = 'Ask [skill] about [ref:1] and [ref:2]';
    const rendered = displayChatText(text, {
      version: 1,
      mentions: [
        { start: 4, end: 11, target: { kind: 'skill', id: 's-1', label: 'Weekly Review' } },
        { start: 18, end: 25, target: { kind: 'ref', ref: { kind: 'thread', id: 'th-9' } } },
        { start: 29, end: 36, target: { kind: 'ref', ref: { kind: 'space', id: 'stale' } } }, // misaligned offset (starts at space)
      ],
    });
    expect(rendered).toBe('Ask Weekly Review about th-9 and [ref:2]');
    expect(displayChatText('plain')).toBe('plain');
  });
});
