import { describe, expect, it } from 'vitest';
import { CEILINGS, DEFAULT_RENDER_LIMITS, DEFAULT_SCRIPT_LIMITS, loadWorkspaceConfig } from '../workspace/config';
import type { RenderRequest, ScriptRequest } from '../workspace/types';
import { validateRenderRequest, validateScriptRequest } from '../workspace/validate';

const limits = DEFAULT_SCRIPT_LIMITS;
const script = (extra: Partial<ScriptRequest> = {}): ScriptRequest => ({ script: 'console.log(1)', ...extra });
const code = (result: { ok: boolean; error?: { code: string } }) => (result.ok ? 'ok' : result.error?.code);

describe('workspace config', () => {
  const root = process.platform === 'win32' ? 'C:\\liberty-ws' : '/var/lib/liberty-ws';

  it('is off unless explicitly enabled', () => {
    expect(loadWorkspaceConfig({}).enabled).toBe(false);
    expect(loadWorkspaceConfig({ LIBERTY_WORKSPACE: 'true', LIBERTY_WORKSPACE_ROOT: root }).enabled).toBe(false);
    expect(loadWorkspaceConfig({ LIBERTY_WORKSPACE: '1', LIBERTY_WORKSPACE_ROOT: root }).enabled).toBe(true);
  });

  it('needs an absolute root and reports it', () => {
    const missing = loadWorkspaceConfig({ LIBERTY_WORKSPACE: '1' });
    expect(missing.enabled).toBe(false);
    expect(missing.problems).toContain('LIBERTY_WORKSPACE_ROOT is required');
    const relative = loadWorkspaceConfig({ LIBERTY_WORKSPACE: '1', LIBERTY_WORKSPACE_ROOT: 'relative/dir' });
    expect(relative.enabled).toBe(false);
  });

  it('reads limits within the hard ceilings', () => {
    const config = loadWorkspaceConfig({ LIBERTY_WORKSPACE: '1', LIBERTY_WORKSPACE_ROOT: root, LIBERTY_WORKSPACE_WALL_MS: '5000', LIBERTY_WORKSPACE_MEMORY_MB: '256' });
    expect(config.enabled).toBe(true);
    expect(config.script.wallMs).toBe(5000);
    expect(config.script.memoryBytes).toBe(256 * 1024 * 1024);
  });

  it('fails closed on a limit above its ceiling, below its floor, or not a number', () => {
    const base = { LIBERTY_WORKSPACE: '1', LIBERTY_WORKSPACE_ROOT: root };
    for (const bad of [
      { LIBERTY_WORKSPACE_WALL_MS: String(CEILINGS.wallMs + 1) },
      { LIBERTY_WORKSPACE_MEMORY_MB: '99999' },
      { LIBERTY_WORKSPACE_CPU_SECONDS: '0' },
      { LIBERTY_WORKSPACE_WALL_MS: 'soon' },
      { LIBERTY_WORKSPACE_RENDER_MEMORY_MB: '1' },
    ]) {
      const config = loadWorkspaceConfig({ ...base, ...bad });
      expect(config.enabled).toBe(false);
      expect(config.problems.length).toBeGreaterThan(0);
    }
  });

  it('rejects a relative browser or node path', () => {
    const config = loadWorkspaceConfig({ LIBERTY_WORKSPACE: '1', LIBERTY_WORKSPACE_ROOT: root, LIBERTY_WORKSPACE_BROWSER: 'chromium' });
    expect(config.enabled).toBe(false);
  });
});

describe('script request validation', () => {
  it('accepts a script with a CSV input and fills defaults', () => {
    const result = validateScriptRequest(script({ requestId: 'job:1', inputs: [{ name: 'sales.csv', content: 'a,b\n1,2\n' }] }), limits);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.requestId).toBe('job:1');
      expect(result.value.inputs.map((i) => i.name)).toEqual(['sales.csv']);
      expect(result.value.limits).toEqual(limits);
    }
  });

  it.each([
    ['empty script', script({ script: '   ' })],
    ['non-string script', { script: 42 } as unknown as ScriptRequest],
    ['NUL in script', script({ script: 'a\0b' })],
    ['oversize script', script({ script: 'x'.repeat(limits.maxScriptBytes + 1) })],
    ['bad request id', script({ requestId: 'a b' })],
    ['non-object request', null as unknown as ScriptRequest],
  ])('rejects %s', (_label, request) => {
    expect(code(validateScriptRequest(request, limits))).toBe('invalid');
  });

  it.each(['../etc/passwd', 'a/b.csv', 'a\\b.csv', '.hidden', '', 'x'.repeat(65), 'tab\t.csv', 'main.js\0'])('rejects input name %j', (name) => {
    expect(code(validateScriptRequest(script({ inputs: [{ name, content: 'a' }] }), limits))).toBe('invalid');
  });

  it('rejects duplicate names even when only the case differs', () => {
    const inputs = [
      { name: 'Data.csv', content: 'a' },
      { name: 'data.CSV', content: 'b' },
    ];
    expect(code(validateScriptRequest(script({ inputs }), limits))).toBe('invalid');
  });

  it('bounds the number and total size of inputs', () => {
    const many = Array.from({ length: limits.maxInputFiles + 1 }, (_v, i) => ({ name: `f${i}.txt`, content: 'a' }));
    expect(code(validateScriptRequest(script({ inputs: many }), limits))).toBe('invalid');
    const big = { name: 'big.txt', content: 'x'.repeat(6 * 1024 * 1024) };
    const together = [big, { ...big, name: 'big2.txt' }];
    expect(code(validateScriptRequest(script({ inputs: together }), limits))).toBe('invalid');
  });

  it('checks CSV text: UTF-8, no NUL, bounded lines', () => {
    expect(code(validateScriptRequest(script({ inputs: [{ name: 'a.csv', content: new Uint8Array([0xff, 0xfe, 0x41]) }] }), limits))).toBe('invalid');
    expect(code(validateScriptRequest(script({ inputs: [{ name: 'a.csv', content: 'a,b\0c\n' }] }), limits))).toBe('invalid');
    const tight = { ...limits, maxCsvLines: 3 };
    expect(code(validateScriptRequest(script({ inputs: [{ name: 'a.csv', content: '1\n2\n3\n4\n' }] }), tight))).toBe('invalid');
    expect(code(validateScriptRequest(script({ inputs: [{ name: 'a.csv', content: '1\n2\n3\n' }] }), tight))).toBe('ok');
  });

  it('treats an unknown input kind or content type as invalid', () => {
    expect(code(validateScriptRequest(script({ inputs: [{ name: 'a.txt', content: 'x', kind: 'binary' as never }] }), limits))).toBe('invalid');
    expect(code(validateScriptRequest(script({ inputs: [{ name: 'a.txt', content: 5 as never }] }), limits))).toBe('invalid');
    expect(code(validateScriptRequest(script({ inputs: 'a.csv' as never }), limits))).toBe('invalid');
  });

  it('lets a request lower limits but never raise or add them', () => {
    const lowered = validateScriptRequest(script({ limits: { wallMs: 1000, memoryBytes: 64 * 1024 * 1024 } }), limits);
    expect(lowered.ok && lowered.value.limits.wallMs).toBe(1000);
    expect(code(validateScriptRequest(script({ limits: { wallMs: limits.wallMs + 1 } }), limits))).toBe('invalid');
    expect(code(validateScriptRequest(script({ limits: { wallMs: 0 } }), limits))).toBe('invalid');
    expect(code(validateScriptRequest(script({ limits: { wallMs: 1.5 } }), limits))).toBe('invalid');
    expect(code(validateScriptRequest(script({ limits: { maxProcesses: 9999 } as never }), limits))).toBe('invalid');
  });
});

describe('render request validation', () => {
  const source = { url: 'https://example.com/page', approvalRef: 'fetch:approval-1', fetchedAt: '2026-12-12T10:00:00Z' };
  const render = (extra: Partial<RenderRequest> = {}): RenderRequest => ({ html: '<p>hi</p>', source, ...extra });

  it('accepts bounded html with approved-fetch provenance and normalizes the url', () => {
    const result = validateRenderRequest(render(), DEFAULT_RENDER_LIMITS);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.source.url).toBe('https://example.com/page');
  });

  it('requires provenance', () => {
    expect(code(validateRenderRequest({ html: '<p>x</p>' } as RenderRequest, DEFAULT_RENDER_LIMITS))).toBe('invalid');
    expect(code(validateRenderRequest(render({ source: { ...source, approvalRef: '' } }), DEFAULT_RENDER_LIMITS))).toBe('invalid');
    expect(code(validateRenderRequest(render({ source: { ...source, fetchedAt: 'yesterday' } }), DEFAULT_RENDER_LIMITS))).toBe('invalid');
  });

  it.each(['file:///etc/passwd', 'javascript:alert(1)', 'https://user:pw@example.com/', 'not a url', `https://example.com/${'a'.repeat(2100)}`])(
    'rejects source url %s',
    (url) => {
      expect(code(validateRenderRequest(render({ source: { ...source, url } }), DEFAULT_RENDER_LIMITS))).toBe('invalid');
    },
  );

  it('bounds the html and rejects NUL', () => {
    expect(code(validateRenderRequest(render({ html: 'x'.repeat(DEFAULT_RENDER_LIMITS.maxHtmlBytes + 1) }), DEFAULT_RENDER_LIMITS))).toBe('invalid');
    expect(code(validateRenderRequest(render({ html: '<p>\0</p>' }), DEFAULT_RENDER_LIMITS))).toBe('invalid');
    expect(code(validateRenderRequest(render({ html: ' ' }), DEFAULT_RENDER_LIMITS))).toBe('invalid');
  });

  it('lets a request lower the wall and settle time only', () => {
    const lowered = validateRenderRequest(render({ limits: { wallMs: 5000, settleMs: 500 } }), DEFAULT_RENDER_LIMITS);
    expect(lowered.ok && lowered.value.limits.settleMs).toBe(500);
    expect(code(validateRenderRequest(render({ limits: { settleMs: DEFAULT_RENDER_LIMITS.settleMs + 1 } }), DEFAULT_RENDER_LIMITS))).toBe('invalid');
    expect(code(validateRenderRequest(render({ limits: { memoryBytes: 1 } as never }), DEFAULT_RENDER_LIMITS))).toBe('invalid');
  });
});
