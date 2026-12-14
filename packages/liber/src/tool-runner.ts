import { PARALLEL_READ_TOOLS } from './tool-names.mjs';
import type { ToolName } from './tools';

export interface BatchCall<T> {
  readonly id: string;
  readonly name: ToolName;
  readonly args: unknown;
  readonly meta: T;
  readonly parseError?: string;
}

export interface BatchResult<T> {
  readonly id: string;
  readonly meta: T;
  readonly output: string;
}

const DEFAULT_MAX_CONCURRENCY = 4;

/** True when a tool call only reads state/web and may execute concurrently with sibling reads. */
export function isParallelSafeCall(name: ToolName, args: unknown): boolean {
  if (PARALLEL_READ_TOOLS.has(name)) return true;
  if (name === 'artifact' && typeof args === 'object' && args !== null) {
    const op = (args as Record<string, unknown>)['op'];
    return op === 'list' || op === 'read';
  }
  return false;
}

async function runConcurrent<T>(
  slice: readonly BatchCall<T>[],
  executeOne: (call: BatchCall<T>) => Promise<string>,
  maxConcurrency: number,
): Promise<BatchResult<T>[]> {
  const out = Array.from({ length: slice.length }) as BatchResult<T>[];
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, maxConcurrency), slice.length);
  const worker = async () => {
    for (;;) {
      const idx = cursor++;
      if (idx >= slice.length) return;
      const call = slice[idx]!;
      const output = await executeOne(call);
      out[idx] = { id: call.id, meta: call.meta, output };
    }
  };
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return out;
}

/**
 * Runs contiguous parallel-safe read runs concurrently (up to `maxConcurrency`), while preserving
 * sequential ordering around all write/stateful calls and exact original result ordering.
 */
export async function executeToolBatch<T>(
  calls: readonly BatchCall<T>[],
  executeOne: (call: BatchCall<T>) => Promise<string>,
  maxConcurrency = DEFAULT_MAX_CONCURRENCY,
): Promise<BatchResult<T>[]> {
  const results: BatchResult<T>[] = [];
  let i = 0;
  while (i < calls.length) {
    const current = calls[i]!;
    if (current.parseError !== undefined || !isParallelSafeCall(current.name, current.args)) {
      const output = current.parseError !== undefined ? current.parseError : await executeOne(current);
      results.push({ id: current.id, meta: current.meta, output });
      i++;
      continue;
    }
    let end = i + 1;
    while (end < calls.length) {
      const next = calls[end]!;
      if (next.parseError !== undefined || !isParallelSafeCall(next.name, next.args)) break;
      end++;
    }
    const slice = calls.slice(i, end);
    const batchOut = await runConcurrent(slice, executeOne, maxConcurrency);
    results.push(...batchOut);
    i = end;
  }
  return results;
}
