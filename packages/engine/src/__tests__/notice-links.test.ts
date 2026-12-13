import { describe, expect, it } from 'vitest';
import { noticeOf } from '../responsibilities/notices';

const id = (n: number) => `0198c1f2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [NOTICE, AUTOMATION, RESPONSIBILITY, ITEM, BRIEFING] = [1, 2, 3, 4, 5].map(id) as [string, string, string, string, string];

type Row = Parameters<typeof noticeOf>[0];
const row = (over: Partial<Row>): Row =>
  ({ id: NOTICE, class: 'routine', responsibility_id: null, automation_id: null, review_item_ids: [], briefing_id: null, payload: {}, created_at: '2026-12-12T09:00:00.000Z', event_key: 'k', ...over }) as Row;

describe('where a notification opens', () => {
  it('opens a reminder in Responsibilities, on that reminder', () => {
    const notice = noticeOf(row({ class: 'requested', automation_id: AUTOMATION, payload: { kind: 'reminder' } }));
    expect(notice.url).toBe(`/?room=liber&panel=responsibilities&reminder=${AUTOMATION}`);
    expect(notice.tag).toBe(`reminder-${AUTOMATION}`);
  });

  it('opens a briefing in Responsibilities, on that briefing', () => {
    const notice = noticeOf(row({ responsibility_id: RESPONSIBILITY, briefing_id: BRIEFING, payload: { kind: 'briefing' } }));
    expect(notice.url).toBe(`/?room=liber&panel=responsibilities&responsibility=${RESPONSIBILITY}&briefing=${BRIEFING}`);
    expect(notice.tag).toBe(`briefing-${BRIEFING}`);
  });

  it('opens a decision in Responsibilities, on the first item that needs it', () => {
    const notice = noticeOf(row({ class: 'decision', responsibility_id: RESPONSIBILITY, review_item_ids: [ITEM, id(9)] }));
    expect(notice.url).toBe(`/?room=liber&panel=responsibilities&responsibility=${RESPONSIBILITY}&item=${ITEM}`);
    expect(notice.tag).toBe(`item-${ITEM}`);
  });

  it('names only what the row has, never an empty id or the notification itself', () => {
    expect(noticeOf(row({ class: 'requested', payload: { kind: 'reminder' } })).url).toBe('/?room=liber&panel=responsibilities');
    expect(noticeOf(row({ payload: { kind: 'briefing' } })).url).toBe('/?room=liber&panel=responsibilities');
    expect(noticeOf(row({ class: 'decision', responsibility_id: RESPONSIBILITY })).url).toBe(`/?room=liber&panel=responsibilities&responsibility=${RESPONSIBILITY}`);
  });
});

it('links a pending approval without disclosing payload fields', () => {
  const notice = noticeOf(row({class:'decision',payload:{kind:'approval',decision:ITEM,title:'Private'}}));
  expect(notice.url).toBe(`/?room=liber&panel=activity&item=${ITEM}`);
  expect(JSON.stringify(notice)).not.toContain('Private');
});
