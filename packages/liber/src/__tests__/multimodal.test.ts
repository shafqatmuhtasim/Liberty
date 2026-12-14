import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ImageAttachmentInput } from '@liberty/domain';
import { buildSystemPrompt, createAgyAcpBackend, createAnthropicBackend, createOpenAICompatibleBackend } from '../index';
import type { ModelRequest } from '../index';
import { fakePort, world } from './fake-port';

const SAMPLE_IMG: ImageAttachmentInput = {
  name: 'error.png',
  mime: 'image/png',
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  size: 68,
  caption: 'Red build banner',
};

async function baseRequest(images?: readonly ImageAttachmentInput[]): Promise<ModelRequest> {
  const prefix = await fakePort(world(), ['user: what does this screenshot show?']).prefix();
  return {
    session: prefix.session,
    prefix,
    gear: 'fast',
    system: buildSystemPrompt(),
    isolated: true,
    ...(images ? { images } : {}),
  };
}

function writeMultimodalMockAgy(dir: string): string {
  const scriptPath = join(dir, 'mock-agy-mm.mjs');
  writeFileSync(
    scriptPath,
    `
import { createInterface } from 'node:readline';
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true } } } });
  } else if (msg.method === 'session/new') {
    send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'mm-sess', models: { currentModelId: 'mock-vision' } } });
  } else if (msg.method === 'session/prompt') {
    const prompt = msg.params.prompt || [];
    const img = prompt.find((b) => b.type === 'image');
    const txt = prompt.find((b) => b.type === 'text')?.text || '';
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: JSON.stringify({ hasImg: Boolean(img), mime: img?.mimeType, hasCaption: txt.includes('Red build banner') }) } } },
    });
    send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
  }
});
`,
    'utf8',
  );
  return scriptPath;
}

function sseResponse(frames: readonly string[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      const enc = new TextEncoder();
      for (const f of frames) ctrl.enqueue(enc.encode(f));
      ctrl.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

describe('multimodal image forwarding across Liber backends', () => {
  it('sends base64 image blocks in Anthropic messages', async () => {
    let capturedBody: Record<string, unknown> | null = null;
    const fetchFn = vi.fn(async (_url: string | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return sseResponse([
        'event: content_block_start\ndata: {"type":"content_block_start","content_block":{"type":"text"}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"I see it."}}\n\n',
        'data: [DONE]\n\n',
      ]);
    }) as unknown as typeof fetch;

    const backend = createAnthropicBackend({ apiKey: 'test-key', model: 'claude-sonnet-4-20250514', fetchFn });
    const req = await baseRequest([SAMPLE_IMG]);
    let out = '';
    for await (const ev of backend.run(req, { call: async () => '' as never }, new AbortController().signal)) {
      if (ev.ev === 'text') out += ev.delta;
    }

    expect(out).toBe('I see it.');
    const messages = capturedBody!['messages'] as { role: string; content: unknown }[];
    const last = messages.at(-1)!;
    expect(last.role).toBe('user');
    expect(Array.isArray(last.content)).toBe(true);
    const blocks = last.content as Record<string, unknown>[];
    expect(blocks.some((b) => b['type'] === 'image' && (b['source'] as { data: string; media_type: string }).data === SAMPLE_IMG.data && (b['source'] as { media_type: string }).media_type === 'image/png')).toBe(true);
    expect(JSON.stringify(blocks)).toContain('Red build banner');
  });

  it('sends image_url data URIs in OpenAI-compatible chat completions', async () => {
    let capturedBody: Record<string, unknown> | null = null;
    const fetchFn = vi.fn(async (_url: string | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"Looks green"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    }) as unknown as typeof fetch;

    const backend = createOpenAICompatibleBackend({ url: 'https://api.example.com/v1', model: 'gpt-4o', apiKey: 'k', fetchFn });
    const req = await baseRequest([SAMPLE_IMG]);
    let out = '';
    for await (const ev of backend.run(req, { call: async () => '' as never }, new AbortController().signal)) {
      if (ev.ev === 'text') out += ev.delta;
    }

    expect(out).toBe('Looks green');
    const messages = capturedBody!['messages'] as { role: string; content: unknown }[];
    const last = messages.at(-1)!;
    expect(last.role).toBe('user');
    const parts = last.content as { type: string; image_url?: { url: string } }[];
    expect(parts.some((p) => p.type === 'image_url' && p.image_url?.url === `data:image/png;base64,${SAMPLE_IMG.data}`)).toBe(true);
  });

  it('sends native ACP image blocks in agy session/prompt', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'liberty-acp-mm-'));
    try {
      const backend = createAgyAcpBackend({
        agyBin: process.execPath,
        spawnOverride: { command: process.execPath, args: [writeMultimodalMockAgy(dir)] },
      });
      const req = await baseRequest([SAMPLE_IMG]);
      let out = '';
      for await (const ev of backend.run(req, { call: async () => '' as never }, new AbortController().signal)) {
        if (ev.ev === 'text') out += ev.delta;
      }
      expect(JSON.parse(out)).toEqual({ hasImg: true, mime: 'image/png', hasCaption: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
