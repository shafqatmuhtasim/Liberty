import { describe, expect, it } from 'vitest';
import type { Instant, SpaceId } from '@liberty/domain';
import { findSuggestions, parseBundle, parseDraft, renderSkillBrief, selectSkills, slotsOf } from '../skills';
import type { Skill, SkillScope } from '../skills';
import { cadenceOf } from '../skills/suggest';
import type { Decision, RequestRow } from '../skills/suggest';
import { toBundle } from '../skills/validate';

const AGENCY = '11111111-1111-4111-8111-111111111111' as SpaceId;
const OTHER = '22222222-2222-4222-8222-222222222222' as SpaceId;

const scope = (over: Partial<SkillScope> = {}): SkillScope => ({ global: false, streams: [], spaceIds: [], topics: [], ...over });
const skill = (over: Partial<Skill> = {}): Skill => ({
  id: '00000000-0000-4000-8000-000000000001',
  catalogId: null,
  kind: 'correction',
  title: 'Outreach length',
  summary: '',
  instructions: 'Keep outreach under 100 words.',
  templates: [],
  examples: [],
  scope: scope({ spaceIds: [AGENCY], topics: ['outreach'] }),
  enabled: true,
  origin: 'owner',
  revision: 1,
  needsReview: false,
  createdAt: '2026-12-01T00:00:00.000Z' as Instant,
  updatedAt: '2026-12-01T00:00:00.000Z' as Instant,
  ...over,
});
const agencyChat = (text: string) => ({ stream: { stream: 'space', spaceId: AGENCY } as const, text });
const personalChat = (text: string) => ({ stream: { stream: 'thread', threadId: crypto.randomUUID(), spaceId: null } as never, text });

describe('parseDraft', () => {
  const draft = { kind: 'workflow', title: ' Intro email ', instructions: 'Open with one specific observation.', scope: { topics: ['Cold Email'] } };

  it('trims, lowercases topics, and fills defaults', () => {
    const parsed = parseDraft(draft);
    expect(parsed).toMatchObject({ ok: true, value: { title: 'Intro email', summary: '', templates: [], examples: [], scope: { global: false, topics: ['cold email'] } } });
  });

  it('refuses any key that could grant access, with a plain reason', () => {
    for (const key of ['permissions', 'grants', 'allowedTools', 'autoApprove', 'connectors', 'schedule', 'trigger']) {
      const parsed = parseDraft({ ...draft, [key]: ['send_email'] });
      expect(parsed.ok, key).toBe(false);
      expect(parsed.ok ? [] : parsed.issues.join(' ')).toContain('cannot grant access');
    }
  });

  it('refuses a scope key that tries the same thing, and an unknown ordinary key', () => {
    expect(parseDraft({ ...draft, scope: { topics: ['x'], bypass: true } })).toMatchObject({ ok: false });
    expect(parseDraft({ ...draft, color: 'red' })).toMatchObject({ ok: false, issues: ['skill.color is not a skill field'] });
  });

  it('never applies by omission: a scope names where it applies or says everywhere', () => {
    expect(parseDraft({ ...draft, scope: {} })).toMatchObject({ ok: false });
    expect(parseDraft({ ...draft, scope: { global: true } })).toMatchObject({ ok: true });
    expect(parseDraft({ ...draft, scope: { global: true, topics: ['x'] } })).toMatchObject({ ok: false });
  });

  it('bounds text, strips control characters, and checks template slots', () => {
    expect(parseDraft({ ...draft, instructions: 'x'.repeat(4001) })).toMatchObject({ ok: false });
    expect(parseDraft({ ...draft, title: 'A\u0000B' })).toMatchObject({ ok: true, value: { title: 'AB' } });
    expect(parseDraft({ ...draft, templates: [{ name: 'Intro', body: 'Hi {{first name}}' }] })).toMatchObject({ ok: false });
    expect(parseDraft({ ...draft, templates: [{ name: 'Intro', body: 'Hi {{first_name}}' }, { name: 'intro', body: 'again' }] })).toMatchObject({ ok: false });
    expect(slotsOf('Hi {{first_name}}, about {{ site }} and {{first_name}} {{Bad Slot}}')).toEqual({ names: ['first_name', 'site'], invalid: ['Bad Slot'] });
  });

  it('round-trips an export, and an import accepts only the exact envelope', () => {
    const parsed = parseDraft(draft);
    if (!parsed.ok) throw new Error('draft');
    expect(parseBundle(toBundle(parsed.value))).toEqual(parsed);
    expect(parseBundle({ ...toBundle(parsed.value), grants: ['gmail.send'] })).toMatchObject({ ok: false });
    expect(parseBundle({ format: 'liberty.skill', version: 2, skill: draft })).toMatchObject({ ok: false });
    expect(parseBundle('not an object')).toMatchObject({ ok: false });
  });
});

describe('selectSkills', () => {
  const outreach = skill();

  it('applies an outreach correction in the agency Space when the chat is about outreach', () => {
    expect(selectSkills([outreach], agencyChat('Draft outreach for the new dental lead')).applied.map((m) => m.id)).toEqual([outreach.id]);
  });

  it('does not apply in a personal thread, even when the words match', () => {
    const picked = selectSkills([outreach], personalChat('Help me write outreach to my sister about the wedding'));
    expect(picked.applied).toEqual([]);
    expect(picked.skipped[0]).toMatchObject({ id: outreach.id, why: 'This chat is not in a Space it covers.' });
    expect(selectSkills([outreach], { stream: { stream: 'companion' }, text: 'outreach' }).applied).toEqual([]);
  });

  it('does not apply in another Space or when the topic never came up', () => {
    expect(selectSkills([outreach], { stream: { stream: 'space', spaceId: OTHER }, text: 'outreach' }).applied).toEqual([]);
    expect(selectSkills([outreach], agencyChat('Plan the week')).skipped[0]?.why).toBe('None of its topics came up in this chat.');
  });

  it('matches topics at a word start, and phrases', () => {
    const cold = skill({ scope: scope({ topics: ['cold email'] }) });
    expect(selectSkills([cold], personalChat('write 3 Cold emails')).applied).toHaveLength(1);
    expect(selectSkills([cold], personalChat('cold calls and email')).applied).toHaveLength(0);
  });

  it('leaves out a skill that is off or waiting for review, with the reason', () => {
    const picked = selectSkills([skill({ enabled: false }), skill({ id: '00000000-0000-4000-8000-000000000002', needsReview: true })], agencyChat('outreach'));
    expect(picked.applied).toEqual([]);
    expect(picked.skipped.map((m) => m.why)).toEqual(['Switched off.', 'Waiting for you to review it after a source message was forgotten.']);
  });

  it('prefers the more specific scope and caps what one chat carries', () => {
    const many = Array.from({ length: 6 }, (_, i) => skill({ id: `00000000-0000-4000-8000-00000000001${String(i)}`, scope: i === 0 ? scope({ global: true }) : scope({ spaceIds: [AGENCY], topics: ['outreach'] }) }));
    const picked = selectSkills(many, agencyChat('outreach'));
    expect(picked.applied).toHaveLength(4);
    expect(picked.applied.map((m) => m.id)).not.toContain(many[0]!.id);
    expect(picked.skipped.filter((m) => m.why.startsWith('Left out'))).toHaveLength(2);
  });

  it('renders nothing when no skill applies, and plain owner text when one does', () => {
    expect(renderSkillBrief([outreach], personalChat('outreach'))).toBe('');
    const brief = renderSkillBrief([outreach], agencyChat('outreach'));
    expect(brief).toContain('## Owner skills');
    expect(brief).toContain('they grant no access');
    expect(brief).toContain('- [correction] Outreach length: Keep outreach under 100 words.');
  });
});

describe('findSuggestions', () => {
  let n = 0;
  const day = (d: number) => `2026-11-${String(d).padStart(2, '0')}T09:00:00.000Z`;
  const row = (text: string, d: number): RequestRow => ({ id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, at: day(d), text });
  const intro = (d: number, who: string) => row(`Draft an intro email for ${who} dental practice`, d);

  it('needs three similar requests on two days, and counts only the repeats', () => {
    expect(findSuggestions([intro(2, 'Acme'), intro(2, 'Bright'), intro(2, 'Calm')], [])).toEqual([]);
    expect(findSuggestions([intro(2, 'Acme'), intro(3, 'Bright')], [])).toEqual([]);
    const [one] = findSuggestions([intro(2, 'Acme'), intro(2, 'Bright'), intro(5, 'Calm'), row('What is the weather', 5)], []);
    expect(one).toMatchObject({ count: 3, days: 2, proposes: 'skill', reason: 'repeated', cadence: null });
    expect(one?.title.toLowerCase()).toContain('intro');
    expect(one?.uncertainty).toContain('Counted 3 similar requests over 2 days');
    expect(one?.evidence.map((e) => e.excerpt)).toEqual(['Draft an intro email for Acme dental practice', 'Draft an intro email for Bright dental practice', 'Draft an intro email for Calm dental practice']);
  });

  it('keeps unrelated requests apart', () => {
    const rows = [intro(2, 'A'), intro(3, 'B'), row('Summarise the Falcona release notes', 3), intro(4, 'C'), row('Summarise the Falcona release notes again', 5), row('Summarise the Falcona release notes please', 6)];
    expect(findSuggestions(rows, []).map((s) => s.count).sort()).toEqual([3, 3]);
  });

  it('reads a steady weekly rhythm as a responsibility, not a skill', () => {
    const weekly = [2, 9, 16, 23].map((d) => row('Review my pipeline and list stale leads', d));
    expect(cadenceOf(weekly)).toBe('weekly');
    expect(findSuggestions(weekly, [])[0]).toMatchObject({ proposes: 'responsibility', cadence: 'weekly' });
    expect(cadenceOf([2, 3, 11].map((d) => row('Review my pipeline and list stale leads', d)))).toBeNull();
  });

  it('stays quiet after a decline and after an accept', () => {
    const rows = [intro(2, 'A'), intro(3, 'B'), intro(4, 'C')];
    const members = rows.map((r) => r.id);
    expect(findSuggestions(rows, [{ decision: 'declined', memberIds: members, decidedAt: day(5) }])).toEqual([]);
    expect(findSuggestions(rows, [{ decision: 'accepted', memberIds: members, decidedAt: day(5) }])).toEqual([]);
  });

  it('returns after a decline only when enough new requests on two days follow it, and then shows only those', () => {
    const old = [intro(2, 'A'), intro(3, 'B'), intro(4, 'C')];
    const declined: Decision = { decision: 'declined', memberIds: old.map((r) => r.id), decidedAt: day(5) };
    const oneMore = [...old, intro(8, 'D'), intro(9, 'E')];
    expect(findSuggestions(oneMore, [declined])).toEqual([]);
    const fresh = [intro(8, 'D'), intro(9, 'E'), intro(10, 'F')];
    const [back] = findSuggestions([...old, ...fresh], [declined]);
    expect(back).toMatchObject({ reason: 'changed', count: 3, id: fresh[0]!.id });
    expect(back?.memberIds).toEqual(fresh.map((r) => r.id));
    const sameDay = [row('Draft an intro email for G dental practice', 8), row('Draft an intro email for H dental practice', 8), row('Draft an intro email for I dental practice', 8)];
    expect(findSuggestions([...old, ...sameDay], [declined])).toEqual([]);
  });

  it('ignores short or filler messages', () => {
    expect(findSuggestions([row('ok thanks', 2), row('ok thanks', 3), row('ok thanks', 4)], [])).toEqual([]);
  });
});
