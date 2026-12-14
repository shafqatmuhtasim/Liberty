import { describe, expect, it } from 'vitest';
import { classifyDelegation, pipelineControl } from '../delegation';

describe('operator requests', () => {
  it.each([
    ['Stop managing sales', 'end'], ['Please pause monitoring my sales pipeline.', 'pause'],
    ['Resume pipeline checks', 'resume'], ['We’re at capacity', 'capacity'],
  ])('opens review of an existing agreement for %s', (text, control) => {
    const request = classifyDelegation(text, 'chat');
    expect(request?.kind).toBe('responsibility');
    expect(pipelineControl(request!.instruction)).toBe(control);
    expect(classifyDelegation(text, 'temporary')).toBeNull();
    expect(classifyDelegation(text, 'plan')).toBeNull();
  });
  it.each([
    ['/pipeline', 'pipeline'],
    ['/artifact Build me a pricing calculator', 'artifact'],
    ['/research December sales opportunities', 'research'],
    ['/responsibility Keep my sales pipeline healthy', 'responsibility'],
    ['/reminder Remind me on Friday to review my pipeline', 'reminder'],
  ])('routes explicit slash command %s to %s', (text, kind) => {
    expect(classifyDelegation(text, 'chat')?.kind).toBe(kind);
  });

  it.each([
    'Find five independent dental practices in Manchester. Skip existing clients.',
    'Can you please compare https://example.com with https://example.org?',
    'Keep my Zitemaker sales pipeline healthy',
    'Remind me on Friday to review my pipeline',
    "How's the Zitemaker pipeline looking?",
    'Build me a pricing calculator',
    'Should we stop managing sales?',
    'Stop managing sales next month',
    'I think we’re at capacity',
    'I hate chasing leads',
    'Should we research the market?',
    'I need to remind myself about that report.',
    'Do not research this company',
    'Please find my tasks',
    'Find the proposal in my notes',
    'Create a table of my open tasks',
    'Write a proposal from our chat',
    'Draft a proposal for prospect #1',
  ])('leaves natural language in live chat without hijacking: %s', (text) => {
    expect(classifyDelegation(text, 'chat')).toBeNull();
  });

  it('does not persist a request from a plan or temporary chat', () => {
    for (const mode of ['plan', 'temporary'] as const) {
      expect(classifyDelegation('/research UK agencies', mode)).toBeNull();
      expect(classifyDelegation('Keep my sales pipeline healthy', mode)).toBeNull();
    }
  });
});

it('requires explicit capability and a plain owner instruction for scripts', () => {
  const options = { scripts: true };
  expect(classifyDelegation('/script total the rows','chat',options)).toEqual({kind:'script',instruction:'total the rows'});
  expect(classifyDelegation('/script total the rows','chat')).toBeNull();
  expect(classifyDelegation('/script total the rows','plan',options)).toBeNull();
  expect(classifyDelegation('/script total the rows','temporary',options)).toBeNull();
});
