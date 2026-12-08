import type { AnyOp, BlockSpec, ItemId, KindName, LiberDraftable, MutableKind, Outcome, ReplyPart, SourceRef, Stance } from '@liberty/domain';
import { archive, create, edit, isNonEmpty, parseBlock } from '@liberty/domain';
import type { LiberPort, ModelText, VfsPath } from '@liberty/engine/ports';

export const LIBER_TOOLS = Object.freeze(['cat', 'draft', 'learn_reveal', 'ls', 'record', 'rg', 'show', 'sql'] as const);
export type ToolName = (typeof LIBER_TOOLS)[number];
export const isToolName = (name: string): name is ToolName => (LIBER_TOOLS as readonly string[]).includes(name);

export interface ToolHost {
  call(name: ToolName, args: unknown, toolCallId: string): Promise<ModelText>;
}

/** What one tool may touch during one turn: the port, and the two channels back to the UI. */
export interface TurnScope {
  readonly port: LiberPort;
  readonly moduleBlocks?: Readonly<Record<string, BlockSpec>>;
  emitPart(part: ReplyPart): void;
  outcome(outcome: Outcome): void;
}
export type ToolTable = { readonly [N in ToolName]: (scope: TurnScope, args: unknown, toolCallId: string) => Promise<ModelText> };

export class ToolArgsError extends Error {}

/**
 * Liber's own receipts: built from closed vocabulary (kinds, ids, outcome kinds, counts), never from
 * stored or external text, so they are safe to hand back to the model.
 */
const note = (text: string): ModelText => text as ModelText;

const STANCES: ReadonlySet<string> = new Set(['clear', 'reversal', 'self_report', 'hedged', 'implied', 'vent'] satisfies Stance[]);
const SOURCE_KINDS: ReadonlySet<string> = new Set(['ledger', 'card', 'item'] satisfies SourceRef['kind'][]);
const VFS_ROOTS = ['/spaces', '/diary', '/mirrors', '/learn'] as const;

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
function obj(v: unknown, what: string): Obj {
  if (!isObj(v)) throw new ToolArgsError(`${what} must be an object`);
  return v;
}
function str(v: unknown, what: string): string {
  if (typeof v !== 'string' || v === '') throw new ToolArgsError(`${what} must be a non-empty string`);
  return v;
}
function vfsPath(v: unknown): VfsPath {
  const path = str(v, 'path');
  if (!VFS_ROOTS.some((root) => path === root || path.startsWith(`${root}/`))) throw new ToolArgsError(`path must start with one of ${VFS_ROOTS.join(', ')}`);
  return path as VfsPath;
}
function cites(v: unknown): SourceRef[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new ToolArgsError('cites must be an array');
  return v.map((c, i) => {
    const ref = obj(c, `cites[${i}]`);
    if (typeof ref['kind'] !== 'string' || !SOURCE_KINDS.has(ref['kind'])) throw new ToolArgsError(`cites[${i}].kind must be ledger, card or item`);
    return { kind: ref['kind'], id: str(ref['id'], `cites[${i}].id`) } as SourceRef;
  });
}

/** The model names what it wants; CAS evidence is captured here from the item as stored, never written by the model. */
async function toOp(port: LiberPort, raw: unknown, i: number): Promise<AnyOp> {
  const op = obj(raw, `ops[${i}]`);
  const body = op['body'] === undefined ? undefined : typeof op['body'] === 'string' ? op['body'] : undefined;
  switch (op['op']) {
    case 'create': {
      const kind = str(op['kind'], `ops[${i}].kind`) as KindName;
      const spaceId = op['spaceId'] === undefined || op['spaceId'] === null ? null : (str(op['spaceId'], `ops[${i}].spaceId`) as ItemId<'space'>);
      return create(kind, spaceId, obj(op['fields'], `ops[${i}].fields`) as never, body);
    }
    case 'patch': {
      const item = await port.item(str(op['id'], `ops[${i}].id`) as ItemId<MutableKind>);
      return edit(item, obj(op['set'], `ops[${i}].set`) as never, body);
    }
    case 'archive':
      return archive(await port.item(str(op['id'], `ops[${i}].id`) as ItemId<MutableKind>));
    default:
      throw new ToolArgsError(`ops[${i}].op must be create, patch or archive`);
  }
}

function describeOutcome(o: Outcome): string {
  switch (o.kind) {
    case 'committed':
      return `committed ${o.receipt.commandId}: ${o.receipt.changes.map((c) => `${c.op} ${c.kind} ${c.itemId}`).join(', ')}`;
    case 'proposed':
      return `proposed ${o.proposal.id} (${o.proposal.reason}): waiting for the user to accept or reject; nothing changed yet`;
    case 'diary_only':
      return 'kept in the diary only; nothing changed';
    case 'rejected':
      return `rejected: ${o.rejection.why}${o.rejection.why === 'invalid' ? ` (${o.rejection.issues.join('; ')})` : ''}`;
  }
}

export const TOOL_TABLE: ToolTable = {
  ls: (s, args) => s.port.vfs.ls(vfsPath(obj(args, 'args')['path'])),

  cat: (s, args) => {
    const a = obj(args, 'args');
    const from = a['from'];
    const to = a['to'];
    const range = typeof from === 'number' && typeof to === 'number' ? { from, to } : undefined;
    return s.port.vfs.cat(vfsPath(a['path']), range);
  },

  rg: (s, args) => {
    const a = obj(args, 'args');
    return s.port.vfs.rg(str(a['pattern'], 'pattern'), vfsPath(a['path'] ?? '/diary'));
  },

  sql: (s, args) => s.port.vfs.sql(str(obj(args, 'args')['query'], 'query')),

  record: async (s, args, toolCallId) => {
    const a = obj(args, 'args');
    const stance = a['stance'];
    if (typeof stance !== 'string' || !STANCES.has(stance)) throw new ToolArgsError(`stance must be one of ${[...STANCES].join(', ')}`);
    if (!Array.isArray(a['ops'])) throw new ToolArgsError('ops must be an array');
    const ops: AnyOp[] = [];
    for (const [i, raw] of a['ops'].entries()) ops.push(await toOp(s.port, raw, i));
    if (!isNonEmpty(ops)) throw new ToolArgsError('ops must hold at least one op');
    const outcome = await s.port.submit({ toolCallId, stance: stance as Stance, cites: cites(a['cites']), ops });
    s.outcome(outcome);
    return note(describeOutcome(outcome));
  },

  draft: async (s, args) => {
    const a = obj(args, 'args');
    const result = await s.port.draft(obj(a['intent'], 'intent') as LiberDraftable, cites(a['cites']));
    if ('why' in result) return note(`draft refused: ${result.why}`);
    s.emitPart(result);
    return note('drafted: a confirm card is in front of the user; nothing happens until they accept it');
  },

  show: async (s, args) => {
    const part: ReplyPart = { part: 'block', block: parseBlock(obj(args, 'args')['block'], s.moduleBlocks ?? {}) };
    s.emitPart(part);
    return note(part.block.type === 'unverified' ? `shown as unverified: ${part.block.reason}` : `shown: ${part.block.type}`);
  },

  /** After the user has tried a drill, put the drill block back in front of them with its question. */
  learn_reveal: async (s, args) => {
    const a = obj(args, 'args');
    const block = parseBlock({ type: 'socratic_drill', params: { track: a['track'], subskill: a['subskill'], drill: a['drill'], question: a['question'] } }, {});
    s.emitPart({ part: 'block', block });
    return note(block.type === 'unverified' ? `reveal shown as unverified: ${block.reason}` : 'revealed: the drill and its worked answer are on screen');
  },
};
