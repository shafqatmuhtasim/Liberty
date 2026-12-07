import type {
  AnyOp,
  ChangeSet,
  CommandId,
  Decision,
  Disposition,
  FieldSpec,
  ItemChange,
  ItemId,
  KindName,
  Label,
  NonEmpty,
  Outcome,
  Principal,
  Proposal,
  ProposalId,
  ProposalReason,
  Receipt,
  SourceRef,
  Stance,
  StateVersion,
  StreamRef,
} from '@liberty/domain';
import { downgradeByHedgeLexicon, endorsable, isNonEmpty, parseKindFields, WRITE_POLICY } from '@liberty/domain';
import type { ItemRow, KindRegistry } from './codec';
import { deepEqual, ITEM_COLUMNS, specOf, uuidv5 } from './codec';
import type { Sql, Tx } from './db/pool';
import type { RootSources } from './lineage';
import { NO_ROOTS, resolveRoots, rootsOf, writeDerives, writtenText } from './lineage';
import type { TurnTicket } from './ports';
import { liveTurn, sessionTaint } from './session';

/** Who is writing. Liber's trust is computed here, from its ticket; nobody passes `tainted`. */
export type Writer =
  | { readonly by: 'user'; readonly accepting?: AcceptedProposal }
  | { readonly by: 'liber'; readonly ticket: TurnTicket; readonly stance: Stance; readonly cites: readonly SourceRef[] };

interface AcceptedProposal {
  readonly roots: RootSources;
  readonly label: (field: string, spec: FieldSpec) => Label;
  /** A conflict card shows the user both sides, so accepting it is the user's explicit overwrite. */
  readonly force: boolean;
}

/** The changed keys of one item, before and after. `null` before means created; forget() nulls both. */
interface Snapshot {
  readonly values: Readonly<Record<string, unknown>>;
  readonly labels: Readonly<Record<string, Label>>;
}
export interface Entry {
  readonly itemId: string;
  readonly kind: string;
  readonly op: AnyOp['op'];
  readonly keys: readonly string[];
  readonly before: Snapshot | null;
  readonly after: Snapshot | null;
  readonly undone: boolean;
}

const reject = (why: 'source_forgotten' | 'session_cut' | 'undo_unavailable'): Outcome => ({ kind: 'rejected', rejection: { why } });
const invalid = (issues: NonEmpty<string>): Outcome => ({ kind: 'rejected', rejection: { why: 'invalid', issues } });
const COMMIT: Disposition = { do: 'commit' };

// ── reading stored outcomes ────────────────────────────────────────────────

interface CommandRow {
  command_id: CommandId;
  actor: Principal;
  at_version: number;
  undo_state: Receipt['undo'];
  entries: Entry[];
}

function changesOf(kinds: KindRegistry, entries: readonly Entry[]): NonEmpty<ItemChange> {
  const changes = entries.map((e) => ({
    itemId: e.itemId as ItemId,
    kind: e.kind as KindName,
    op: e.op,
    changes: e.keys.map((field) => ({
      field,
      spec: specOf(kinds, e.kind, field),
      before: e.before?.values[field] ?? null,
      after: e.after?.values[field] ?? null,
      label: e.after?.labels[field] ?? 'user',
    })),
  }));
  if (!isNonEmpty(changes)) throw new Error('a receipt has at least one item');
  return changes;
}

export const receiptOf = (kinds: KindRegistry, r: CommandRow): Receipt => ({
  commandId: r.command_id,
  actor: r.actor,
  changes: changesOf(kinds, r.entries),
  at: r.at_version as StateVersion,
  undo: r.undo_state,
});

interface ProposalRow {
  id: ProposalId;
  command_id: string;
  reason: ProposalReason;
  writer_label: Label;
  ops: NonEmpty<AnyOp>;
  preview: NonEmpty<ItemChange>;
  sources: SourceRef[];
  stream: StreamRef | null;
  status: Proposal['status'];
  resurfaced: boolean;
  decided: Outcome | null;
}
const PROPOSAL_COLUMNS = 'id, command_id, reason, writer_label, ops, preview, sources, stream, status, resurfaced, decided';

export const proposalOf = (r: ProposalRow): Proposal => ({
  id: r.id,
  reason: r.reason,
  ops: r.ops,
  preview: r.preview,
  sources: r.sources,
  stream: r.stream,
  status: r.status,
  resurfaced: r.resurfaced,
});

export async function loadReceipt(sql: Sql, kinds: KindRegistry, commandId: string): Promise<Receipt | null> {
  const [row] = await sql.rows<CommandRow>('SELECT command_id, actor, at_version, undo_state, entries FROM command_log WHERE command_id = $1', [commandId]);
  return row ? receiptOf(kinds, row) : null;
}

export async function loadProposal(sql: Sql, id: string): Promise<Proposal | null> {
  const [row] = await sql.rows<ProposalRow>(`SELECT ${PROPOSAL_COLUMNS} FROM proposals WHERE id = $1`, [id]);
  return row ? proposalOf(row) : null;
}

async function storedOutcome(tx: Tx, kinds: KindRegistry, commandId: string): Promise<Outcome | null> {
  const receipt = await loadReceipt(tx, kinds, commandId);
  if (receipt) return { kind: 'committed', receipt };
  const [p] = await tx.rows<ProposalRow>(`SELECT ${PROPOSAL_COLUMNS} FROM proposals WHERE command_id = $1`, [commandId]);
  return p ? { kind: 'proposed', proposal: proposalOf(p) } : null;
}

// ── planning: lock, merge, validate ────────────────────────────────────────

interface Working {
  row: ItemRow | null;
  values: Record<string, unknown>;
  body: string;
  lifecycle: 'live' | 'archived';
}
interface Planned {
  readonly itemId: string;
  readonly kind: string;
  readonly op: AnyOp['op'];
  readonly target: Readonly<Record<string, unknown>>;
  readonly before: Readonly<Record<string, unknown>> | null;
}
type Plan = { readonly ok: true; readonly planned: readonly Planned[]; readonly conflict: boolean } | { readonly ok: false; readonly issues: NonEmpty<string> };

const valueOf = (w: Working, key: string): unknown => (key === 'body' ? w.body : key === 'lifecycle' ? w.lifecycle : w.values[key]);

/**
 * Each patched key must still hold its preimage, or already hold the target. Disjoint offline edits
 * therefore merge, and a real collision makes the set a 'conflict' proposal, never last-write-wins.
 */
async function plan(tx: Tx, kinds: KindRegistry, ops: readonly AnyOp[], force: boolean): Promise<Plan> {
  const issues: string[] = [];
  const working = new Map<string, Working>();
  const planned: Planned[] = [];
  let conflict = false;

  const load = async (id: string): Promise<Working | null> => {
    const cached = working.get(id);
    if (cached) return cached;
    const [row] = await tx.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = $1 FOR UPDATE`, [id]);
    if (!row) return null;
    const w: Working = { row, values: { ...row.fields }, body: row.body, lifecycle: row.lifecycle };
    working.set(id, w);
    return w;
  };

  for (const op of ops) {
    const def = kinds.get(op.kind);
    const where = `${op.kind} ${op.id}`;
    if (!def) {
      issues.push(`${where}: unknown kind`);
      continue;
    }
    if (op.op === 'create') {
      if (working.has(op.id) || (await load(op.id))) {
        issues.push(`${where}: already exists`);
        continue;
      }
      const values = { ...(op.fields as Record<string, unknown>) };
      working.set(op.id, { row: null, values, body: op.body, lifecycle: 'live' });
      planned.push({ itemId: op.id, kind: op.kind, op: 'create', target: op.body === '' ? values : { ...values, body: op.body }, before: null });
      continue;
    }
    if (def.appendOnly) {
      issues.push(`${where}: append-only kind rejects ${op.op}`);
      continue;
    }
    const w = await load(op.id);
    if (!w || (w.row && w.row.kind !== op.kind)) {
      issues.push(`${where}: not found`);
      continue;
    }
    const desired: Record<string, unknown> =
      op.op === 'archive' ? { lifecycle: 'archived' } : { ...(op.set as Record<string, unknown>), ...(op.body === undefined ? {} : { body: op.body }) };
    if (op.op === 'patch' && w.lifecycle === 'archived') issues.push(`${where}: archived`);
    const target: Record<string, unknown> = {};
    const before: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(desired)) {
      const current = valueOf(w, key);
      if (deepEqual(current, value)) continue;
      const seen = op.base.preimage;
      if (!force && !(Object.hasOwn(seen, key) && deepEqual(current, seen[key]))) conflict = true;
      target[key] = value;
      before[key] = current ?? null;
    }
    for (const [key, value] of Object.entries(target)) {
      if (key === 'body') w.body = value as string;
      else if (key === 'lifecycle') w.lifecycle = value as 'live' | 'archived';
      else w.values[key] = value;
    }
    planned.push({ itemId: op.id, kind: op.kind, op: op.op, target, before });
  }

  for (const [id, w] of working) {
    const kind = planned.find((p) => p.itemId === id)?.kind;
    if (!kind) continue;
    const parsed = parseKindFields(kinds.get(kind)!, w.values);
    if (!parsed.ok) issues.push(...parsed.issues.map((i) => `${kind} ${id}: ${i}`));
  }
  return isNonEmpty(issues) ? { ok: false, issues } : { ok: true, planned, conflict };
}

function toEntries(kinds: KindRegistry, planned: readonly Planned[], labelFor: (field: string, spec: FieldSpec) => Label, priorLabels: ReadonlyMap<string, Readonly<Record<string, Label>>>): Entry[] {
  return planned.map((p) => {
    const keys = Object.keys(p.target);
    const labels: Record<string, Label> = {};
    for (const k of keys) labels[k] = k === 'lifecycle' ? 'user' : labelFor(k, specOf(kinds, p.kind, k));
    const prior = priorLabels.get(p.itemId) ?? {};
    return {
      itemId: p.itemId,
      kind: p.kind,
      op: p.op,
      keys,
      before: p.before === null ? null : { values: p.before, labels: Object.fromEntries(keys.map((k) => [k, prior[k] ?? 'user'])) },
      after: { values: p.target, labels },
      undone: false,
    };
  });
}

// ── writing ────────────────────────────────────────────────────────────────

/** Applies one entry's `after` (or `before`, for undo) to items. */
async function applySnapshot(tx: Tx, e: Pick<Entry, 'itemId' | 'kind' | 'op'>, snap: Snapshot, spaceId: string | null, create: boolean): Promise<void> {
  const fields: Record<string, unknown> = {};
  let body: string | null = null;
  let lifecycle: string | null = null;
  for (const [k, v] of Object.entries(snap.values)) {
    if (k === 'body') body = v as string;
    else if (k === 'lifecycle') lifecycle = v as string;
    else fields[k] = v;
  }
  const labels = Object.fromEntries(Object.entries(snap.labels).filter(([k]) => k !== 'lifecycle'));
  if (create) {
    await tx.rows('INSERT INTO items (id, kind, space_id, fields, body, labels) VALUES ($1, $2, $3, $4, $5, $6)', [e.itemId, e.kind, spaceId, fields, body ?? '', labels]);
  } else {
    await tx.rows(
      `UPDATE items SET fields = fields || $2, body = COALESCE($3, body), lifecycle = COALESCE($4, lifecycle),
         labels = labels || $5, version = version + 1 WHERE id = $1`,
      [e.itemId, fields, body, lifecycle, labels],
    );
  }
  tx.feed('item', e.itemId, 'upsert');
}

async function writeCommand(tx: Tx, kinds: KindRegistry, commandId: string, actor: Principal, entries: readonly Entry[], undoes: string | null): Promise<Receipt> {
  await tx.rows('INSERT INTO command_log (command_id, actor, undoes, at_version, entries) VALUES ($1, $2, $3, $4, $5)', [commandId, actor, undoes, tx.next, JSON.stringify(entries)]);
  tx.feed('receipt', commandId, 'upsert');
  return receiptOf(kinds, { command_id: commandId as CommandId, actor, at_version: tx.next, undo_state: 'available', entries: [...entries] });
}

async function propose(
  tx: Tx,
  input: {
    commandId: string;
    reason: ProposalReason;
    writerLabel: Label;
    ops: readonly AnyOp[];
    preview: NonEmpty<ItemChange>;
    sources: readonly SourceRef[];
    roots: RootSources;
    ticket: TurnTicket | null;
    stream: StreamRef | null;
  },
): Promise<Outcome> {
  const [row] = await tx.rows<ProposalRow>(
    `INSERT INTO proposals (command_id, turn_id, session_id, reason, writer_label, ops, preview, sources, stream)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (turn_id) WHERE reason = 'remember' DO NOTHING
     RETURNING ${PROPOSAL_COLUMNS}`,
    [
      input.commandId,
      input.ticket?.turn ?? null,
      input.ticket?.session ?? null,
      input.reason,
      input.writerLabel,
      JSON.stringify(input.ops),
      JSON.stringify(input.preview),
      JSON.stringify(input.sources),
      input.stream === null ? null : JSON.stringify(input.stream),
    ],
  );
  if (!row) return { kind: 'diary_only' };
  await writeDerives(tx, 'proposal', row.id, input.roots);
  tx.feed('proposal', row.id, 'upsert');
  return { kind: 'proposed', proposal: proposalOf(row) };
}

/**
 * 1 replay → 2 roots → 3 taint + hedge ratchet + WRITE_POLICY → 4 CAS merge → 5 validate → 6 persist.
 * Runs inside mutate(), so the taint read in step 3 sees every VFS read this turn already recorded.
 */
export async function commit(tx: Tx, kinds: KindRegistry, set: ChangeSet, writer: Writer): Promise<Outcome> {
  const replay = await storedOutcome(tx, kinds, set.commandId);
  if (replay) return replay;

  let roots = writer.by === 'user' ? (writer.accepting?.roots ?? NO_ROOTS) : NO_ROOTS;
  let disposition: Disposition = COMMIT;
  let stream: StreamRef | null = null;
  let tainted = false;
  if (writer.by === 'liber') {
    const turn = await liveTurn(tx, writer.ticket);
    if (!turn) return reject('session_cut');
    const resolved = await resolveRoots(tx, { cites: writer.cites, prompt: turn.userLedgerId, session: writer.ticket.session, writtenText: writtenText(set.ops) }, true);
    if (resolved === 'source_forgotten') return reject('source_forgotten');
    roots = resolved;
    stream = turn.stream;
    const taint = await sessionTaint(tx, writer.ticket.session);
    tainted = taint === 'tainted';
    disposition = WRITE_POLICY[downgradeByHedgeLexicon(writer.stance, turn.userText)][taint];
    if (disposition.do === 'diary') return { kind: 'diary_only' };
  }

  const force = writer.by === 'user' && writer.accepting?.force === true;
  const p = await plan(tx, kinds, set.ops, force);
  if (!p.ok) return invalid(p.issues);

  const writerLabel: Label = writer.by === 'user' ? 'user' : tainted ? 'external' : 'assistant';
  const labelFor = writer.by === 'user' && writer.accepting ? writer.accepting.label : () => writerLabel;
  const prior = new Map<string, Readonly<Record<string, Label>>>();
  for (const { itemId } of p.planned) {
    const [row] = await tx.rows<{ labels: Record<string, Label> }>('SELECT labels FROM items WHERE id = $1', [itemId]);
    if (row) prior.set(itemId, row.labels);
  }
  const entries = toEntries(kinds, p.planned, labelFor, prior);
  const preview = changesOf(kinds, entries);

  if (p.conflict || disposition.do === 'propose') {
    const reason: ProposalReason = p.conflict ? 'conflict' : disposition.do === 'propose' ? disposition.reason : 'conflict';
    return propose(tx, {
      commandId: set.commandId,
      reason,
      writerLabel,
      ops: set.ops,
      preview,
      sources: writer.by === 'liber' ? writer.cites : [],
      roots,
      ticket: writer.by === 'liber' ? writer.ticket : null,
      stream,
    });
  }

  const spaces = new Map(set.ops.flatMap((op) => (op.op === 'create' ? [[op.id as string, op.spaceId as string | null] as const] : [])));
  for (const e of entries) {
    if (e.keys.length > 0 || e.op === 'create') await applySnapshot(tx, e, e.after!, spaces.get(e.itemId) ?? null, e.op === 'create');
    await writeDerives(tx, 'item', e.itemId, roots);
  }
  const receipt = await writeCommand(tx, kinds, set.commandId, writer.by === 'user' ? 'user' : 'assistant', entries, null);
  return { kind: 'committed', receipt };
}

// ── undo ───────────────────────────────────────────────────────────────────

/** Whole-command or per-item CAS undo. Every undone key must still hold what the command wrote. */
export async function undo(tx: Tx, kinds: KindRegistry, target: CommandId, undoId: CommandId, only?: ItemId): Promise<Outcome> {
  const replay = await loadReceipt(tx, kinds, undoId);
  if (replay) return { kind: 'committed', receipt: replay };
  const [cmd] = await tx.rows<CommandRow>('SELECT command_id, actor, at_version, undo_state, entries FROM command_log WHERE command_id = $1 FOR UPDATE', [target]);
  if (!cmd || cmd.undo_state !== 'available') return reject('undo_unavailable');
  const picked = cmd.entries.filter((e) => !e.undone && (only === undefined || e.itemId === only) && (e.keys.length > 0 || e.op === 'create'));
  if (picked.length === 0) return reject('undo_unavailable');

  const reverted: Entry[] = [];
  for (const e of picked) {
    if (e.after === null) return reject('undo_unavailable');
    const [row] = await tx.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = $1 FOR UPDATE`, [e.itemId]);
    if (!row) return reject('undo_unavailable');
    const w: Working = { row, values: row.fields, body: row.body, lifecycle: row.lifecycle };
    const keys = e.op === 'create' ? ['lifecycle'] : e.keys;
    const now: Record<string, unknown> = {};
    for (const k of keys) now[k] = valueOf(w, k);
    if (e.op !== 'create' && !keys.every((k) => deepEqual(now[k], e.after!.values[k]))) return reject('undo_unavailable');
    if (e.op === 'create' && row.lifecycle === 'archived') return reject('undo_unavailable');
    const back: Snapshot = e.op === 'create' ? { values: { lifecycle: 'archived' }, labels: { lifecycle: 'user' } } : e.before!;
    reverted.push({
      itemId: e.itemId,
      kind: e.kind,
      op: e.op === 'create' ? 'archive' : e.op,
      keys,
      before: { values: now, labels: Object.fromEntries(keys.map((k) => [k, row.labels[k] ?? 'user'])) },
      after: back,
      undone: false,
    });
  }
  for (const e of reverted) await applySnapshot(tx, e, e.after!, null, false);
  const done = new Set(picked.map((e) => e.itemId));
  const entries = cmd.entries.map((e) => (done.has(e.itemId) ? { ...e, undone: true } : e));
  const state = entries.every((e) => e.undone || (e.keys.length === 0 && e.op !== 'create')) ? 'undone' : 'available';
  await tx.rows('UPDATE command_log SET entries = $2, undo_state = $3 WHERE command_id = $1', [target, JSON.stringify(entries), state]);
  tx.feed('receipt', target, 'upsert');
  const receipt = await writeCommand(tx, kinds, undoId, 'user', reverted, target);
  return { kind: 'committed', receipt };
}

// ── proposals ──────────────────────────────────────────────────────────────

function retype(ops: NonEmpty<AnyOp>, retyped: Readonly<Record<string, unknown>>): NonEmpty<AnyOp> {
  return ops.map((op) => {
    if (op.op === 'create') return { ...op, fields: { ...op.fields, ...pick(op.fields, retyped) } };
    if (op.op === 'patch') return { ...op, set: { ...op.set, ...pick(op.set, retyped) } };
    return op;
  }) as unknown as NonEmpty<AnyOp>;
}
const pick = (has: object, from: Readonly<Record<string, unknown>>) => Object.fromEntries(Object.entries(from).filter(([k]) => Object.hasOwn(has, k)));

/**
 * Double-tap safe. Accepting endorses closed-vocabulary values and anything the user retyped; free
 * text from a tainted proposal stays `external`. The proposal's roots move onto the items.
 */
export async function decideProposal(tx: Tx, kinds: KindRegistry, id: ProposalId, d: Decision): Promise<Outcome> {
  const [row] = await tx.rows<ProposalRow>(`SELECT ${PROPOSAL_COLUMNS} FROM proposals WHERE id = $1 FOR UPDATE`, [id]);
  if (!row) return invalid(['unknown proposal']);
  if (row.decided) return row.decided;
  let outcome: Outcome;
  if (!d.accept) {
    outcome = { kind: 'proposed', proposal: { ...proposalOf(row), status: 'rejected' } };
    await tx.rows("UPDATE proposals SET status = 'rejected', decided = $2 WHERE id = $1", [id, JSON.stringify(outcome)]);
  } else {
    const retyped = d.retyped ?? {};
    const label = (field: string, spec: FieldSpec): Label => (Object.hasOwn(retyped, field) || endorsable(spec) ? 'user' : row.writer_label);
    outcome = await commit(tx, kinds, { commandId: uuidv5(id, 'accept') as CommandId, ops: retype(row.ops, retyped) }, {
      by: 'user',
      accepting: { roots: await rootsOf(tx, 'proposal', id), label, force: row.reason === 'conflict' },
    });
    if (outcome.kind !== 'committed') return outcome;
    await tx.rows("UPDATE proposals SET status = 'accepted', decided = $2 WHERE id = $1", [id, JSON.stringify(outcome)]);
  }
  tx.feed('proposal', id, 'upsert');
  return outcome;
}
