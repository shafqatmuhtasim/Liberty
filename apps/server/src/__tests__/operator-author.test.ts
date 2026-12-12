import { expect, it, vi } from 'vitest';
import { authorOutput } from '../operator/author';

const signal = new AbortController().signal;

it('removes a surrounding code fence and retains identity and format when the owner revises a draft', async () => {
  const analyze = vi.fn().mockResolvedValueOnce('```html\n<html>v1</html>\n```').mockResolvedValueOnce('<html>v2</html>');
  const first = await authorOutput({ analyze }, 'Make a project calculator', signal);
  expect(first).toEqual({ title: 'project calculator', body: '<html>v1</html>', format: 'prototype' });
  const updated = await authorOutput({ analyze }, 'Include maintenance', signal, first);
  expect(analyze.mock.calls[1]?.[1]).toBe(first.body);
  expect(updated).toEqual({ ...first, body: '<html>v2</html>' });
});

it('prevents partial or cancelled generation from replacing a good artifact', async () => {
  const analyze = vi.fn().mockResolvedValue('<html>incomplete');
  await expect(authorOutput({ analyze }, 'Build an interactive chart', signal)).rejects.toThrow('incomplete');
  const cancelled = AbortSignal.abort(new Error('Stopped'));
  await expect(authorOutput({ analyze }, 'Build a spreadsheet', cancelled)).rejects.toThrow('Stopped');
});
