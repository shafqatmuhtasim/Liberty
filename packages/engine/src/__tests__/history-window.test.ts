import { describe, expect, it } from 'vitest';
import { fitHistory } from '../history-window';

describe('fitHistory', () => {
  it('keeps a short chat whole', () => {
    const lines = ['user: hi', 'assistant: hello'];
    expect(fitHistory(lines, 100)).toEqual(lines);
  });

  it('keeps the newest lines that fit and says how many were left out', () => {
    const lines = ['user: one', 'assistant: two', 'user: three', 'assistant: four'];
    const fitted = fitHistory(lines, 30);
    expect(fitted.slice(1)).toEqual(['user: three', 'assistant: four']);
    expect(fitted[0]).toMatch(/^os: 2 earlier messages in this chat were left out/);
  });

  it('always keeps the newest line, even when it alone is over budget', () => {
    const long = `user: ${'x'.repeat(200)}`;
    const fitted = fitHistory(['user: old', long], 50);
    expect(fitted).toEqual(['os: 1 earlier message in this chat was left out to save room. Ask the user if you need something from before.', long]);
  });

  it('handles an empty chat', () => {
    expect(fitHistory([], 10)).toEqual([]);
  });
});
