import type {
  ApprovedSource,
  InputKind,
  LimitOverrides,
  RenderLimits,
  RenderRequest,
  ScriptLimits,
  ScriptRequest,
  WorkspaceResult,
} from './types';
import { fail, ok } from './types';

/** One name rule for inputs and outputs: a plain file name, never a path. */
export const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const REQUEST_ID = /^[A-Za-z0-9._:-]{1,64}$/;
const APPROVAL_REF = /^[A-Za-z0-9._:-]{1,128}$/;
const MAX_URL_LENGTH = 2048;

export interface ValidInput {
  name: string;
  bytes: Buffer;
}

export interface ValidScript {
  requestId: string | null;
  script: Buffer;
  inputs: ValidInput[];
  limits: ScriptLimits;
}

export interface ValidRender {
  requestId: string | null;
  html: Buffer;
  source: ApprovedSource;
  limits: RenderLimits;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPositiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

function decodeStrict(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Text the layer will hand to a script or page: valid UTF-8 with no NUL bytes. */
function textProblem(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return 'contains a NUL byte';
  return decodeStrict(bytes) === null ? 'is not valid UTF-8' : null;
}

function countLines(bytes: Uint8Array): number {
  let lines = 0;
  for (const byte of bytes) if (byte === 0x0a) lines += 1;
  return lines;
}

function checkRequestId(value: unknown): WorkspaceResult<string | null> {
  if (value === undefined) return ok(null);
  if (typeof value !== 'string' || !REQUEST_ID.test(value)) return fail('invalid', 'requestId must be 1-64 letters, digits, or . _ : -');
  return ok(value);
}

function checkScriptText(value: unknown, maxBytes: number): WorkspaceResult<Buffer> {
  if (typeof value !== 'string' || value.trim() === '') return fail('invalid', 'script must be non-empty text');
  const bytes = Buffer.from(value, 'utf8');
  if (bytes.length > maxBytes) return fail('invalid', `script is over ${maxBytes} bytes`);
  const problem = textProblem(bytes);
  return problem ? fail('invalid', `script ${problem}`) : ok(bytes);
}

function toBytes(content: unknown): Buffer | null {
  if (typeof content === 'string') return Buffer.from(content, 'utf8');
  return content instanceof Uint8Array ? Buffer.from(content) : null;
}

function inputKind(name: string, kind: unknown): InputKind | null {
  if (kind === undefined) return name.toLowerCase().endsWith('.csv') ? 'csv' : 'text';
  return kind === 'csv' || kind === 'text' ? kind : null;
}

function checkOneInput(raw: unknown, limits: ScriptLimits): WorkspaceResult<ValidInput> {
  if (!isRecord(raw)) return fail('invalid', 'each input must be an object');
  const { name } = raw;
  if (typeof name !== 'string' || !FILE_NAME.test(name)) return fail('invalid', 'input name must be a plain file name');
  const bytes = toBytes(raw.content);
  const kind = inputKind(name, raw.kind);
  if (!bytes || !kind) return fail('invalid', `input ${name} has unusable content or kind`);
  const problem = textProblem(bytes);
  if (problem) return fail('invalid', `input ${name} ${problem}`);
  if (kind === 'csv' && countLines(bytes) > limits.maxCsvLines) return fail('invalid', `input ${name} has more than ${limits.maxCsvLines} lines`);
  return ok({ name, bytes });
}

function checkInputs(value: unknown, limits: ScriptLimits): WorkspaceResult<ValidInput[]> {
  if (value === undefined) return ok([]);
  if (!Array.isArray(value)) return fail('invalid', 'inputs must be a list');
  if (value.length > limits.maxInputFiles) return fail('invalid', `at most ${limits.maxInputFiles} inputs`);
  const seen = new Set<string>();
  const inputs: ValidInput[] = [];
  let total = 0;
  for (const raw of value) {
    const one = checkOneInput(raw, limits);
    if (!one.ok) return one;
    const key = one.value.name.toLowerCase();
    total += one.value.bytes.length;
    if (seen.has(key)) return fail('invalid', `duplicate input name ${one.value.name}`);
    if (total > limits.maxInputBytes) return fail('invalid', `inputs are over ${limits.maxInputBytes} bytes together`);
    seen.add(key);
    inputs.push(one.value);
  }
  return ok(inputs);
}

function lowered(raw: Record<string, unknown>, key: string, ceiling: number): WorkspaceResult<number | null> {
  const value = raw[key];
  if (value === undefined) return ok(null);
  if (!isPositiveInt(value) || value > ceiling) return fail('invalid', `${key} must be a whole number up to ${ceiling}`);
  return ok(value);
}

const OVERRIDE_KEYS = ['wallMs', 'cpuSeconds', 'memoryBytes'] as const;

function checkOverrides(value: LimitOverrides | undefined, base: ScriptLimits): WorkspaceResult<ScriptLimits> {
  if (value === undefined) return ok(base);
  if (!isRecord(value)) return fail('invalid', 'limits must be an object');
  const unknownKey = Object.keys(value).find((key) => !(OVERRIDE_KEYS as readonly string[]).includes(key));
  if (unknownKey) return fail('invalid', `limits.${unknownKey} cannot be set`);
  const next = { ...base };
  for (const key of OVERRIDE_KEYS) {
    const picked = lowered(value, key, base[key]);
    if (!picked.ok) return picked;
    if (picked.value !== null) next[key] = picked.value;
  }
  return ok(next);
}

/** Checks a script request against the configured limits. Nothing outside the checked shape reaches the sandbox. */
export function validateScriptRequest(request: ScriptRequest, base: ScriptLimits): WorkspaceResult<ValidScript> {
  const raw: unknown = request;
  if (!isRecord(raw)) return fail('invalid', 'request must be an object');
  const requestId = checkRequestId(raw.requestId);
  if (!requestId.ok) return requestId;
  const limits = checkOverrides(raw.limits as LimitOverrides | undefined, base);
  if (!limits.ok) return limits;
  const script = checkScriptText(raw.script, limits.value.maxScriptBytes);
  if (!script.ok) return script;
  const inputs = checkInputs(raw.inputs, limits.value);
  if (!inputs.ok) return inputs;
  return ok({ requestId: requestId.value, script: script.value, inputs: inputs.value, limits: limits.value });
}

function checkSourceUrl(value: unknown): WorkspaceResult<string> {
  if (typeof value !== 'string' || value.length > MAX_URL_LENGTH) return fail('invalid', 'source.url must be a short URL');
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return fail('invalid', 'source.url is not a URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return fail('invalid', 'source.url must be http or https');
  if (parsed.username || parsed.password) return fail('invalid', 'source.url must not carry credentials');
  return ok(parsed.href);
}

function checkSource(value: unknown): WorkspaceResult<ApprovedSource> {
  if (!isRecord(value)) return fail('invalid', 'source is required: the page must come from an approved fetch');
  const url = checkSourceUrl(value.url);
  if (!url.ok) return url;
  const { approvalRef, fetchedAt } = value;
  if (typeof approvalRef !== 'string' || !APPROVAL_REF.test(approvalRef)) return fail('invalid', 'source.approvalRef is required');
  if (typeof fetchedAt !== 'string' || Number.isNaN(Date.parse(fetchedAt))) return fail('invalid', 'source.fetchedAt must be a date');
  return ok({ url: url.value, approvalRef, fetchedAt });
}

function checkHtml(value: unknown, maxBytes: number): WorkspaceResult<Buffer> {
  if (typeof value !== 'string' || value.trim() === '') return fail('invalid', 'html must be non-empty text');
  const bytes = Buffer.from(value, 'utf8');
  if (bytes.length > maxBytes) return fail('invalid', `html is over ${maxBytes} bytes`);
  const problem = textProblem(bytes);
  return problem ? fail('invalid', `html ${problem}`) : ok(bytes);
}

function checkRenderLimits(value: unknown, base: RenderLimits): WorkspaceResult<RenderLimits> {
  if (value === undefined) return ok(base);
  if (!isRecord(value)) return fail('invalid', 'limits must be an object');
  const unknownKey = Object.keys(value).find((key) => key !== 'wallMs' && key !== 'settleMs');
  if (unknownKey) return fail('invalid', `limits.${unknownKey} cannot be set`);
  const wallMs = lowered(value, 'wallMs', base.wallMs);
  if (!wallMs.ok) return wallMs;
  const settleMs = lowered(value, 'settleMs', base.settleMs);
  if (!settleMs.ok) return settleMs;
  return ok({ ...base, wallMs: wallMs.value ?? base.wallMs, settleMs: settleMs.value ?? base.settleMs });
}

/** Checks a render request: bounded HTML, plus the provenance that says an approved fetch produced it. */
export function validateRenderRequest(request: RenderRequest, base: RenderLimits): WorkspaceResult<ValidRender> {
  const raw: unknown = request;
  if (!isRecord(raw)) return fail('invalid', 'request must be an object');
  const requestId = checkRequestId(raw.requestId);
  if (!requestId.ok) return requestId;
  const limits = checkRenderLimits(raw.limits, base);
  if (!limits.ok) return limits;
  const source = checkSource(raw.source);
  if (!source.ok) return source;
  const html = checkHtml(raw.html, limits.value.maxHtmlBytes);
  if (!html.ok) return html;
  return ok({ requestId: requestId.value, html: html.value, source: source.value, limits: limits.value });
}
