/** `@` and `/` on `/chat/say` against a stand-in engine: what is refused, what reaches the model, what is left out. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { classifyDelegation, sealExternalText, serializeChatDocument, type ChatRef, type UserInput } from '@liberty/domain';
import type { ArtifactsService, Engine, Skill, TurnReference } from '@liberty/engine';
import type { Liber, TurnContext } from '@liberty/liber';
import { createServerApp } from '../app';
import { skillSlug } from '../chat/skill';

interface Said {
  readonly input: UserInput;
  readonly reference: TurnReference | undefined;
}

const skill = (title: string, over: Partial<Skill> = {}): Skill =>
  ({
    id: randomUUID(),
    catalogId: null,
    kind: 'workflow',
    title,
    summary: '',
    instructions: `Follow the ${title} steps.`,
    templates: [],
    examples: [],
    scope: { global: false, streams: ['space'], spaceIds: [randomUUID()], topics: ['never'] },
    enabled: true,
    needsReview: false,
    origin: 'owner',
    revision: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...over,
  }) as Skill;

const GOOD = skill('Weekly Review');
const OFF = skill('Cold Email', { enabled: false, origin: 'imported' });
const UNREVIEWED = skill('Old Habit', { needsReview: true });

const output = (label: 'user' | 'external', needsReview = false) => ({ id: randomUUID(), kind: 'document', title: `${label} report`, body: `${label} words`, label, needsReview });
const FROM_WEB = output('external');
const FLAGGED = output('user', true);
const OUTPUTS = [FROM_WEB, FLAGGED];

const card = (source: string) => ({ source, sender: sealExternalText('mallory'), subject: sealExternalText('SECRET SUBJECT'), summary: sealExternalText('SECRET SUMMARY') });

function harness() {
  const said: Said[] = [];
  const contexts: (TurnContext | undefined)[] = [];
  const user = {
    say: async (_stream: unknown, input: UserInput, reference?: TurnReference) => {
      said.push({ input, reference });
      return { turn: input.clientMessageId, mode: 'chat' };
    },
    cards: async () => [card('github'), card('github'), card('gmail')],
  };
  const liber: Liber = {
    quarantined: () => [],
    async *respond(_ticket, _signal, context) {
      contexts.push(context);
      yield* [];
    },
  };
  const engine = { user: () => user, skills: () => ({ list: async () => [GOOD, OFF, UNREVIEWED] }) } as unknown as Engine;
  const artifacts = () => ({ get: async (id: string) => OUTPUTS.find((o) => o.id === id) ?? null });
  const app = createServerApp({
    engine,
    liber,
    artifacts: artifacts as unknown as ArtifactsService,
    connectorStatuses: () => [
      { id: 'github', mode: 'live', cursor: null, lastSyncAt: '2026-12-11T08:00:00.000Z' },
      { id: 'gmail', mode: 'starter', cursor: null, lastSyncAt: '2026-12-10T08:00:00.000Z' },
    ],
  });
  const say = async (input: Record<string, unknown>) => {
    const res = await app.request('/api/v1/chat/say', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stream: { stream: 'companion' }, input: { text: 'hello', clientMessageId: randomUUID(), ...input } }),
    });
    return { status: res.status, body: await res.text() };
  };
  return { say, said, contexts };
}

const ref = (kind: string, id: string): ChatRef => ({ kind: kind as ChatRef['kind'], id });

describe('chat input with refs and a skill', () => {
  it('leaves a message without either exactly as it was', async () => {
    const h = harness();
    expect((await h.say({ text: 'plain' })).status).toBe(200);
    expect(Object.keys(h.said[0]!.input).sort()).toEqual(['clientMessageId', 'text', 'via']);
    expect(h.said[0]!.reference).toBeUndefined();
    expect(h.contexts[0]).not.toHaveProperty('referenceContext');
    expect(h.contexts[0]).not.toHaveProperty('skillContext');
  });

  it.each<[string, Record<string, unknown>]>([
    ['an unknown kind', { refs: [ref('secret', 'x')] }],
    ['an empty id', { refs: [ref('space', '  ')] }],
    ['more than 8 refs', { refs: Array.from({ length: 9 }, (_, i) => ref('connector', `c${String(i)}`)) }],
    ['refs that are not a list', { refs: 'github' }],
    ['a label that is not text', { refs: [{ kind: 'space', id: 'x', label: 4 }] }],
    ['an empty skillId', { skillId: '' }],
    ['a skillId that is not text', { skillId: 7 }],
    ['a skillId over 120 characters', { skillId: 'x'.repeat(121) }],
  ])('answers 400 to %s and stores nothing', async (_name, input) => {
    const h = harness();
    expect((await h.say(input)).status).toBe(400);
    expect(h.said).toEqual([]);
  });

  it('keeps the message pure, so delegation reads it the same with refs beside it', async () => {
    const h = harness();
    const text = '/research UK dental agencies';
    expect((await h.say({ text, refs: [{ kind: 'connector', id: 'github', label: 'GitHub' }] })).status).toBe(200);
    expect(h.said[0]!.input.text).toBe(text);
    expect(classifyDelegation(h.said[0]!.input.text, 'chat')).toEqual(classifyDelegation(text, 'chat'));
    expect(classifyDelegation(h.said[0]!.input.text, 'chat')?.kind).toBe('research');
  });

  it('gives a live connector as counts only', async () => {
    const h = harness();
    await h.say({ refs: [ref('connector', 'github')] });
    const context = h.contexts[0]!.referenceContext!;
    expect(context).toContain('Connector github: connected');
    expect(context).toContain('> Items in the inbox: 2');
    expect(context).toContain('2026-12-11T08:00:00.000Z');
    expect(context).not.toMatch(/SECRET|mallory/);
    expect(h.said[0]!.reference).toEqual({ external: false, reads: [] });
  });

  it('says nothing about a connector that is not connected', async () => {
    const h = harness();
    expect((await h.say({ refs: [ref('connector', 'gmail'), ref('connector', 'nope')] })).status).toBe(200);
    expect(h.contexts[0]).not.toHaveProperty('referenceContext');
  });

  it('quotes an external artifact and marks the turn external', async () => {
    const h = harness();
    await h.say({ refs: [ref('artifact', FROM_WEB.id)] });
    expect(h.contexts[0]!.referenceContext).toContain('[external]: external report\n> external words');
    expect(h.said[0]!.reference).toEqual({ external: true, reads: [] });
  });

  it('leaves out an artifact that is missing or waiting for review', async () => {
    const h = harness();
    await h.say({ refs: [ref('artifact', FLAGGED.id), ref('artifact', randomUUID())] });
    expect(h.contexts[0]).not.toHaveProperty('referenceContext');
    expect(h.said[0]!.reference).toEqual({ external: false, reads: [] });
  });

  it('injects an enabled, reviewed skill by id or title slug, whatever its scope', async () => {
    expect(skillSlug('Weekly Review')).toBe('weekly-review');
    for (const skillId of [GOOD.id, 'weekly-review']) {
      const h = harness();
      expect((await h.say({ skillId })).status).toBe(200);
      expect(h.contexts[0]!.skillContext).toContain('Follow the Weekly Review steps.');
    }
  });

  it.each([
    [OFF.id, 403, 'switched off'],
    [UNREVIEWED.id, 403, 'waiting for your review'],
    ['old-habit', 403, 'waiting for your review'],
    ['no-such-skill', 400, 'Unknown skill'],
  ] as const)('refuses skill %s with %i and stores nothing', async (skillId, status, why) => {
    const h = harness();
    const res = await h.say({ skillId });
    expect(res.status).toBe(status);
    expect(res.body).toContain(why);
    expect(h.said).toEqual([]);
    expect(h.contexts).toEqual([]);
  });

  it('validates inline mentions, preserves 1-based [ref:N] ordinals when an earlier ref drops, and blocks malformed inline or disabled skills before storing', async () => {
    const h = harness();
    const doc = serializeChatDocument([
      { kind: 'skill', id: GOOD.id, label: 'Weekly Review' },
      { kind: 'text', text: ' compare ' },
      { kind: 'ref', ref: { kind: 'artifact', id: FLAGGED.id, label: 'Flagged' } },
      { kind: 'text', text: ' with ' },
      { kind: 'ref', ref: { kind: 'connector', id: 'github', label: 'GitHub' } },
    ]);

    const ok = await h.say({ text: doc.text, refs: doc.refs, skillId: doc.skillId, inline: doc.inline });
    expect(ok.status).toBe(200);
    expect(h.said[0]?.input.inline).toEqual(doc.inline);
    // ref[1] was unreviewed so omitted, while ref[2] keeps its canonical [ref:2] ordinal!
    expect(h.contexts[0]?.referenceContext).toContain('### [ref:2] Connector github: connected');
    expect(h.contexts[0]?.referenceContext).not.toContain('[ref:1]');

    const badInline = await h.say({
      text: doc.text,
      refs: doc.refs,
      skillId: doc.skillId,
      inline: { version: 1, mentions: [{ start: 0, end: 5, target: { kind: 'skill', id: GOOD.id, label: 'Bad' } }] },
    });
    expect(badInline.status).toBe(400);
    expect(h.said).toHaveLength(1);

    const disabledSkillDoc = serializeChatDocument([
      { kind: 'skill', id: OFF.id, label: 'Cold Email' },
      { kind: 'text', text: ' write' },
    ]);
    const refused = await h.say({
      text: disabledSkillDoc.text,
      skillId: disabledSkillDoc.skillId,
      inline: disabledSkillDoc.inline,
    });
    expect(refused.status).toBe(403);
    expect(h.said).toHaveLength(1);
  });
});
