import { describe, expect, it } from 'vitest';
import { classifyDelegation } from '../delegation';
import { isSkillRequest } from '../skill-request';

describe('an explicit request for a skill', () => {
  it.each([
    'Create a skill that ',
    'create a skill that keeps outreach short',
    'Please make me a new skill for code review',
    'Hey Liber, can you write a skill that answers leads',
    'Liber: draft a reusable skill for standups',
    'Turn this into a skill',
    'Save that as a skill',
    "I'd like a skill that reviews my copy",
    'New skill: always answer in British English',
  ])('takes %j', (text) => {
    expect(isSkillRequest(text)).toBe(true);
  });

  it.each([
    'What skills do I have?',
    'Use my outreach skill to write this',
    'Create a skill track for Rust',
    'Create a skill tree',
    'Build my skillset',
    'I want to learn a new skill',
    'Write a report about a skill shortage',
    'She said "create a skill" yesterday',
  ])('leaves %j alone', (text) => {
    expect(isSkillRequest(text)).toBe(false);
  });

  it('is answered in chat, not turned into a background job', () => {
    expect(classifyDelegation('Create a skill that writes my weekly report', 'chat')).toBeNull();
    expect(classifyDelegation('Create a weekly report', 'chat')?.kind).toBe('artifact');
    expect(classifyDelegation('/artifact a skill matrix spreadsheet', 'chat')?.kind).toBe('artifact');
  });
});
