import { hasAttachedContext, validateChatMentions } from '@liberty/domain';
import type {
  CalendarSpan,
  CardId,
  CardView,
  CommandId,
  ConfirmDisposition,
  ConfirmRef,
  Confirmable,
  ConnectorId,
  DeviceId,
  EvidenceRef,
  ExternalFacts,
  Instant,
  Item,
  KindName,
  Label,
  LedgerId,
  LedgerMessage,
  LiberDraftable,
  PrivilegedIntent,
  Rejection,
  ReplyPart,
  SessionId,
  SourceRef,
  SpaceId,
  StateVersion,
  StreamRef,
  TurnId,
  Urgency,
  UrgencyRule,
} from '@liberty/domain';
import { clampRemoteTighten, nudgeGate, parseTighteningEdits, scoreUrgency, sealExternalText, unsealExternalText } from '@liberty/domain';
import type { ModuleContract } from '@liberty/module-sdk';
import { archiveSearch } from './archive-search';
import { compileBrief } from './brief';
import type { ConfirmResolutionRow, ItemRow, KindRegistry, LedgerRow } from './codec';
import { ITEM_COLUMNS, kindRegistry, LEDGER_COLUMNS, modelText, partsText, streamKey, toItem, toMessage, uuidv5 } from './codec';
import { commit, decideProposal, undo } from './commit';
import { Db } from './db/pool';
import type { Sql, Tx } from './db/pool';
import { forgetTx, purgeItems, suppressionKey } from './forget';
import { type EpochHandoffRecord, latestEpochHandoff, type SaveEpochHandoffInput, writeEpochHandoff } from './handoff';
import { fitHistoryWithHandoff } from './history-window';
import { deleteDecision, recall, saveDecision } from './recall';
import { deleteThread, recordOperatorDraft, saveSelection, splitThread, startPlan } from './thread-ops';
import { createThread, listThreads, markRead, noteDevice, patchThread } from './threads';
import type { RootSources } from './lineage';
import { cardRoots, resolveRoots, writeDerives } from './lineage';
import type { ConnectorPort, DeviceAuth, DevicePort, Engine, LiberPort, LiberReply, SessionHandoffCandidate, TurnReference, TurnTicket, UserPort } from './ports';
import { appendLedger, assertTicket, liveTurn, mintTicket, openSession, recordRead, sessionTaint, taintSession } from './session';
import { changesSince, metricSeries } from './sync';
import type { JobOutputStore } from './job-ports';
import type { ArtifactsService } from './artifacts';
import { createArtifacts } from './artifacts';
import { liberArtifactsPort } from './artifacts/liber-port';
import type { JobsService } from './jobs';
import { createJobs } from './jobs';
import type { DecisionConfig, DecisionsService } from './decisions';
import { createDecisions } from './decisions';
import type { ResponsibilitiesOptions, ResponsibilitiesService } from './responsibilities';
import { createResponsibilities } from './responsibilities';
import { skillBrief, skillsPort, wipeSkills } from './skills';
import { skillDraftPart } from './skills/chat-draft';
import { createVfs } from './vfs';

const SIGNAL_NAMESPACE = '6f1c2a52-4f0e-4e8b-9a43-3f0d2b7c9e11';
const RAW_TTL = "interval '14 days'";
const HISTORY_PAGE = 50;

const issued = new WeakSet<object>();
/** Called by the server's auth middleware once a device has proven itself. */
export function mintDeviceAuth(device: DeviceId): DeviceAuth {
  const auth = Object.freeze({ device }) as DeviceAuth;
  issued.add(auth);
  return auth;
}
function assertAuth(auth: DeviceAuth): void {
  if (!issued.has(auth)) throw new TypeError('DeviceAuth was not minted by mintDeviceAuth');
}

const now = (): Instant => new Date().toISOString() as Instant;
const EVIDENCE_TABLE = { ledger: 'ledger_active', card: 'mirror_cards', item: 'items' } as const satisfies Record<SourceRef['kind'], string>;

async function finishTurn(tx: Tx, ticket: TurnTicket, reply: LiberReply): Promise<LedgerMessage | Rejection> {
  const turn = await liveTurn(tx, ticket);
  if (!turn) return { why: 'session_cut' };
  if (turn.finished) {
    const [stored] = await tx.rows<LedgerRow>(`SELECT ${LEDGER_COLUMNS} FROM ledger_active WHERE id = $1`, [turn.replyLedgerId]);
    return stored ? toMessage(stored) : { why: 'session_cut' };
  }
  // A paraphrase cannot launder taint: everything said in a tainted session is external.
  const label = (await sessionTaint(tx, ticket.session)) === 'tainted' ? 'external' : 'assistant';
  const evidence: { ref: EvidenceRef; verified: boolean }[] = [];
  for (const ref of reply.cites) {
    const verified = ref.kind === 'metric' || (await tx.rows(`SELECT 1 FROM ${EVIDENCE_TABLE[ref.kind]} WHERE id = $1`, [ref.id])).length > 0;
    evidence.push({ ref, verified });
  }
  const sources = reply.cites.filter((c): c is SourceRef => c.kind !== 'metric');
  const roots = (await resolveRoots(tx, { cites: sources, prompt: turn.userLedgerId, session: ticket.session, writtenText: partsText(reply.parts) }, false)) as RootSources;
  const row = await appendLedger(tx, ticket.session, turn.stream, { principal: 'assistant', label, parts: reply.parts, interrupted: reply.interrupted, evidence });
  await writeDerives(tx, 'ledger', row.id, roots);
  await tx.rows('UPDATE turns SET finished = true, reply_ledger_id = $2 WHERE id = $1', [ticket.turn, row.id]);
  tx.feed('ledger', row.id, 'upsert');
  return { id: row.id, principal: 'assistant', label, at: row.at as Instant, parts: reply.parts, evidence, interrupted: reply.interrupted };
}

const PLAN_REFUSAL = 'Plan mode: nothing changes until the owner presses Start. Say what you would do instead.';

const DRAFTABLE: ReadonlySet<string> = new Set(['trigger.put', 'trigger.remove', 'outbox.send', 'policy.put', 'lock.tighten'] satisfies LiberDraftable['do'][]);

function liberPort(db: Db, kinds: KindRegistry, ticket: TurnTicket): LiberPort {
  assertTicket(ticket);
  const alive = async (sql: Sql) => (await sql.rows('SELECT 1 FROM sessions WHERE id = $1 AND cut_at IS NULL', [ticket.session])).length > 0;
  return {
    turn: ticket.turn,
    vfs: createVfs(db, ticket.session, alive),
    archiveSearch: (query, opts) =>
      db.read(async (sql) => {
        const [sess] = await sql.rows<{ stream_key: string }>('SELECT stream_key FROM sessions WHERE id = $1', [ticket.session]);
        const stream: StreamRef | undefined = sess
          ? sess.stream_key.startsWith('space:')
            ? { stream: 'space', spaceId: sess.stream_key.slice(6) as SpaceId }
            : { stream: 'companion' }
          : undefined;
        return archiveSearch(sql, query, { ...opts, stream });
      }),

    prefix: () =>
      db.mutate(async (tx) => {
        const turn = await liveTurn(tx, ticket);
        if (!turn) throw new Error('session_cut');
        const rows = await tx.rows<LedgerRow & { content: string }>(`SELECT ${LEDGER_COLUMNS}, content FROM ledger_active WHERE session_id = $1 ORDER BY at, id`, [ticket.session]);
        await recordRead(tx, ticket.session, rows);
        const handoff = await latestEpochHandoff(tx, ticket.session);
        const cutoffIdx = handoff ? rows.findIndex((r) => r.id === handoff.upToLedgerId) : -1;
        const uncovered = cutoffIdx >= 0 ? rows.slice(cutoffIdx + 1) : rows;
        const recentUserText = rows.filter((r) => r.principal === 'user').slice(-3).map((r) => r.content).join('\n');
        const skills = await skillBrief(tx, turn.stream, recentUserText);
        const brief = await compileBrief(tx, turn.stream, tx.base, { topic: turn.userText, plan: ticket.mode === 'plan', session: ticket.session });
        const lines = uncovered.map((r) => `${r.principal}${r.label === 'external' ? ' [external]' : ''}: ${r.content}`);
        return {
          session: ticket.session,
          at: tx.base,
          brief: skills === '' ? brief : modelText(`${brief}\n${skills}`),
          history: fitHistoryWithHandoff(lines, handoff ? handoff.summaryText : null).map(modelText),
        };
      }),

    item: <K extends KindName>(id: Parameters<LiberPort['item']>[0]) =>
      db.mutate(async (tx) => {
        const [row] = await tx.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = $1`, [id]);
        if (!row) throw new Error(`no such item: ${id}`);
        if (Object.values(row.labels).includes('external')) await taintSession(tx, ticket.session);
        return toItem(row) as unknown as Item<K>;
      }),

    submit: (write) =>
      ticket.mode === 'plan'
        ? Promise.resolve({ kind: 'rejected', rejection: { why: 'invalid', issues: [PLAN_REFUSAL] } } as const)
        : db.mutate((tx) =>
            commit(tx, kinds, { commandId: uuidv5(ticket.turn, write.toolCallId) as CommandId, ops: write.ops }, { by: 'liber', ticket, stance: write.stance, cites: write.cites }),
          ),

    draft: (intent, cites) =>
      db.mutate(async (tx) => {
        const turn = await liveTurn(tx, ticket);
        if (!turn) return { why: 'session_cut' } as const;
        if (ticket.mode === 'plan') return { why: 'invalid', issues: [PLAN_REFUSAL] } as const;
        if ((await sessionTaint(tx, ticket.session)) === 'tainted') return { why: 'needs_ui_confirmation' } as const;
        if (intent.do !== 'skill.draft' && !DRAFTABLE.has(intent.do)) return { why: 'invalid', issues: [`${intent.do} cannot be drafted`] } as const;
        if (intent.do === 'lock.tighten') {
          const parsed = parseTighteningEdits(intent.edits);
          if ('issues' in parsed) return { why: 'invalid', issues: parsed.issues } as const;
        }
        const roots = await resolveRoots(tx, { cites, prompt: null, session: ticket.session, writtenText: '' }, true);
        if (roots === 'source_forgotten') return { why: 'source_forgotten' } as const;
        if (intent.do === 'skill.draft') return skillDraftPart(tx, ticket, turn.stream, intent);
        return { part: 'confirm', intent } as const;
      }),

    finish: (reply) => db.mutate((tx) => finishTurn(tx, ticket, reply)),

    artifacts: liberArtifactsPort(db, ticket, PLAN_REFUSAL),

    taint: (_source) => db.mutate((tx) => taintSession(tx, ticket.session)),

    taintState: () => db.read((sql) => sessionTaint(sql, ticket.session)),

    recordWorkspaceFile: (spaceScope, relPath, sha256, label) =>
      db.mutate(async (tx) => {
        await tx.rows(
          `INSERT INTO workspace_files (space_scope, rel_path, sha256, label, updated_at)
           VALUES ($1, $2, $3, $4, now())
           ON CONFLICT (space_scope, rel_path) DO UPDATE SET
             sha256 = EXCLUDED.sha256,
             label = CASE WHEN workspace_files.label = 'external' OR EXCLUDED.label = 'external' THEN 'external' ELSE EXCLUDED.label END,
             updated_at = now()`,
          [spaceScope, relPath, sha256, label],
        );
      }),

    workspaceScopeLabel: (spaceScope) =>
      db.read(async (sql) => {
        const rows = await sql.rows<{ label: Label }>(
          "SELECT label FROM workspace_files WHERE space_scope = $1 AND label = 'external' LIMIT 1",
          [spaceScope],
        );
        return rows.length > 0 ? 'external' : 'assistant';
      }),
  };
}

/** A retry resolves its references again, so what they hold now is recorded on the turn's own session too. */
async function noteReference(tx: Tx, session: SessionId, reference: TurnReference | undefined): Promise<void> {
  if (!reference) return;
  if (reference.external) await taintSession(tx, session);
  if (reference.reads.length === 0) return;
  const rows = await tx.rows<{ id: string; label: Label }>('SELECT id, label FROM ledger_active WHERE id = ANY($1::uuid[])', [reference.reads]);
  await recordRead(tx, session, rows);
}

async function applyPrivilegedIntent(tx: Tx, intent: PrivilegedIntent): Promise<void> {
  switch (intent.do) {
    case 'trigger.put':
      await tx.rows('INSERT INTO triggers (id, spec) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET spec = EXCLUDED.spec', [intent.trigger.id, intent.trigger]);
      break;
    case 'trigger.remove':
      await tx.rows('DELETE FROM triggers WHERE id = $1', [intent.id]);
      break;
    case 'outbox.send':
      await tx.rows('INSERT INTO outbox (connector, reply_to, text) VALUES ($1, $2, $3)', [intent.message.connector, intent.message.replyTo, intent.message.text]);
      break;
    case 'policy.put':
      await tx.rows('INSERT INTO policy (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [intent.key, JSON.stringify(intent.value)]);
      break;
    case 'connector.put':
      await tx.rows(
        'INSERT INTO connector_state (connector, config) VALUES ($1, $2) ON CONFLICT (connector) DO UPDATE SET config = EXCLUDED.config',
        [intent.connector, JSON.stringify(intent.config)],
      );
      break;
  }
}

async function verifyConfirmPart(tx: Tx, confirmRef: ConfirmRef, expectedDo?: Confirmable['do']): Promise<{ readonly streamKey: string }> {
  if (!Number.isSafeInteger(confirmRef.partIndex) || confirmRef.partIndex < 0) {
    throw new TypeError('confirmRef.partIndex must be a non-negative integer');
  }
  const [msg] = await tx.rows<{ stream_key: string; parts: LedgerRow['parts'] }>(
    'SELECT stream_key, parts FROM ledger_active WHERE id = $1 FOR UPDATE',
    [confirmRef.ledgerId],
  );
  if (!msg) throw new Error(`no such ledger message: ${confirmRef.ledgerId}`);
  const part = msg.parts[confirmRef.partIndex];
  if (!part || part.part !== 'confirm') {
    throw new TypeError('confirmRef does not reference a confirm part');
  }
  if (expectedDo !== undefined && part.intent.do !== expectedDo) {
    throw new TypeError('intent does not match the referenced confirm card');
  }
  return { streamKey: msg.stream_key };
}

const cleanConfirmSummary = (summary: string | undefined): string | null => {
  if (summary === undefined) return null;
  const trimmed = summary.trim().slice(0, 500);
  return trimmed === '' ? null : trimmed;
};

function userPort(db: Db, kinds: KindRegistry, device: string): UserPort {
  return {
    say: (stream, input, reference) =>
      db.mutate(async (tx) => {
        const inlineResult = validateChatMentions(input.inline, input.text, input.refs, input.skillId);
        if (!inlineResult.ok) throw new TypeError(inlineResult.error);
        const inline = inlineResult.value;
        const turnId = input.clientMessageId as unknown as TurnId;
        const [replay] = await tx.rows<{ session_id: SessionId; mode: 'chat' | 'plan' }>('SELECT session_id, mode FROM turns WHERE id = $1', [turnId]);
        if (replay) {
          await noteReference(tx, replay.session_id, reference);
          return mintTicket(turnId, replay.session_id, 'user', replay.mode);
        }
        const mode = input.mode === 'plan' ? 'plan' : 'chat';
        const session = await openSession(tx, stream);
        await noteReference(tx, session, reference);
        const hasImages = Boolean(input.images && input.images.length > 0);
        const attached = hasAttachedContext(input.text) || hasImages;
        if (attached) await taintSession(tx, session);
        const parts: ReplyPart[] = [
          ...(input.text !== '' || !hasImages ? [{ part: 'text' as const, text: input.text, ...(inline ? { inline } : {}) }] : []),
          ...(input.images ?? []).map((img) => ({
            part: 'image' as const,
            name: img.name,
            mime: img.mime,
            data: img.data,
            size: img.size,
            ...(img.caption ? { caption: img.caption } : {}),
          })),
        ];
        const row = await appendLedger(tx, session, stream, {
          principal: 'user',
          label: attached ? 'external' : 'user',
          parts,
        });
        const hasStructured = Boolean(input.skillId || input.refs?.length || inline?.mentions.length);
        await tx.rows(
          'INSERT INTO turns (id, session_id, user_ledger_id, cause, mode, has_structured_input) VALUES ($1, $2, $3, $4, $5, $6)',
          [turnId, session, row.id, JSON.stringify('user'), mode, hasStructured],
        );
        tx.feed('ledger', row.id, 'upsert');
        return mintTicket(turnId, session, 'user', mode);
      }),

    threads: () =>
      db.mutate(async (tx) => {
        await noteDevice(tx, device);
        return listThreads(tx, device);
      }),
    createThread: (thread) => db.mutate((tx) => createThread(tx, thread, device)),
    patchThread: (key, patch) => db.mutate((tx) => patchThread(tx, key, patch, device)),
    deleteThread: (key) => db.mutate((tx) => deleteThread(tx, key)),
    markRead: (key, through) => db.mutate((tx) => markRead(tx, key, device, through)),
    splitThread: (request) => db.mutate((tx) => splitThread(tx, request, device)),
    saveDecision: (draft) => db.mutate((tx) => saveDecision(tx, draft)),
    deleteDecision: (id) => db.mutate((tx) => deleteDecision(tx, id)),
    recall: (query, scope) => db.read((sql) => recall(sql, query, scope)),
    startPlan: (stream, plan, allowed) => db.mutate((tx) => startPlan(tx, stream, plan, allowed)),
    recordOperatorDraft: (stream, request, text) => db.mutate((tx) => recordOperatorDraft(tx, stream, request, text)),
    saveSelection: (stream, lines) => db.mutate((tx) => saveSelection(tx, stream, lines)),

    submit: (set) => db.mutate((tx) => commit(tx, kinds, set, { by: 'user' })),
    undo: (target, undoId, only) => db.mutate((tx) => undo(tx, kinds, target, undoId, only)),
    decide: (proposal, decision) => db.mutate((tx) => decideProposal(tx, kinds, proposal, decision)),
    forget: (target) => db.mutate((tx) => forgetTx(tx, target)),

    resolveReview: (item, choice) =>
      db.mutate(async (tx) => {
        if (choice === 'delete') return purgeItems(tx, [item]);
        await tx.rows('UPDATE items SET needs_review = false, version = version + 1 WHERE id = $1 AND needs_review', [item]);
        tx.feed('item', item, 'upsert');
      }),

    pullCard: (stream, card) =>
      db.mutate(async (tx) => {
        const [c] = await tx.rows<{ subject: string; summary: string | null }>('SELECT subject, summary FROM mirror_cards WHERE id = $1 FOR KEY SHARE', [card]);
        if (!c) throw new Error(`no such card: ${card}`);
        const session = await openSession(tx, stream);
        const row = await appendLedger(tx, session, stream, {
          principal: 'external',
          label: 'external',
          parts: [{ part: 'quoted', card, text: sealExternalText(c.summary ?? c.subject) }],
        });
        await writeDerives(tx, 'ledger', row.id, cardRoots(card));
        await recordRead(tx, session, [{ id: row.id, label: 'external' }]);
        tx.feed('ledger', row.id, 'upsert');
      }),

    capture: (stream, material) =>
      db.mutate(async (tx) => {
        const session = await openSession(tx, stream);
        const text = material.url === null ? material.text : `${material.text}\n${material.url}`;
        const row = await appendLedger(tx, session, stream, { principal: 'external', label: 'external', parts: [{ part: 'text', text }] });
        await recordRead(tx, session, [{ id: row.id, label: 'external' }]);
        const turnId = uuidv5(row.id, 'capture') as TurnId;
        await tx.rows('INSERT INTO turns (id, session_id, user_ledger_id, cause) VALUES ($1, $2, $3, $4)', [turnId, session, row.id, JSON.stringify('user')]);
        tx.feed('ledger', row.id, 'upsert');
        return mintTicket(turnId, session, 'user');
      }),

    cleanReset: (stream) =>
      db.mutate(async (tx) => {
        await tx.rows('UPDATE sessions SET ended_at = now() WHERE stream_key = $1 AND ended_at IS NULL', [streamKey(stream)]);
        return openSession(tx, stream);
      }),

    confirm: (intent, confirmRef, summary) =>
      db.mutate(async (tx) => {
        if (!confirmRef) {
          await applyPrivilegedIntent(tx, intent);
          return { applied: true } as const;
        }
        const target = await verifyConfirmPart(tx, confirmRef, intent.do);
        const [existing] = await tx.rows<{ status: ConfirmDisposition }>(
          'SELECT status FROM confirm_resolutions WHERE ledger_id = $1 AND part_index = $2 FOR UPDATE',
          [confirmRef.ledgerId, confirmRef.partIndex],
        );
        if (existing) {
          if (existing.status === 'skipped') {
            return { why: 'invalid', issues: ['This action was already skipped.'] } as const;
          }
          return { applied: true, status: 'confirmed', alreadyResolved: true } as const;
        }
        await applyPrivilegedIntent(tx, intent);
        await tx.rows(
          'INSERT INTO confirm_resolutions (ledger_id, part_index, status, summary) VALUES ($1, $2, $3, $4)',
          [confirmRef.ledgerId, confirmRef.partIndex, 'confirmed', cleanConfirmSummary(summary)],
        );
        tx.feed('thread', target.streamKey, 'upsert');
        return { applied: true, status: 'confirmed', alreadyResolved: false } as const;
      }),

    skipConfirm: (confirmRef, summary) =>
      confirmRef
        ? db.mutate(async (tx) => {
            const target = await verifyConfirmPart(tx, confirmRef);
            const [existing] = await tx.rows<{ status: ConfirmDisposition }>(
              'SELECT status FROM confirm_resolutions WHERE ledger_id = $1 AND part_index = $2 FOR UPDATE',
              [confirmRef.ledgerId, confirmRef.partIndex],
            );
            if (existing) {
              return { skipped: existing.status === 'skipped', status: existing.status, alreadyResolved: true };
            }
            await tx.rows(
              'INSERT INTO confirm_resolutions (ledger_id, part_index, status, summary) VALUES ($1, $2, $3, $4)',
              [confirmRef.ledgerId, confirmRef.partIndex, 'skipped', cleanConfirmSummary(summary)],
            );
            tx.feed('thread', target.streamKey, 'upsert');
            return { skipped: true, status: 'skipped', alreadyResolved: false };
          })
        : Promise.resolve({ skipped: true, status: 'skipped', alreadyResolved: false }),

    resolveConfirm: (confirmRef, status, summary, expectedDo) =>
      db.mutate(async (tx) => {
        const target = await verifyConfirmPart(tx, confirmRef, expectedDo);
        const [existing] = await tx.rows<{ status: ConfirmDisposition }>(
          'SELECT status FROM confirm_resolutions WHERE ledger_id = $1 AND part_index = $2 FOR UPDATE',
          [confirmRef.ledgerId, confirmRef.partIndex],
        );
        if (existing) {
          return { status: existing.status, alreadyResolved: true };
        }
        await tx.rows(
          'INSERT INTO confirm_resolutions (ledger_id, part_index, status, summary) VALUES ($1, $2, $3, $4)',
          [confirmRef.ledgerId, confirmRef.partIndex, status, cleanConfirmSummary(summary)],
        );
        tx.feed('thread', target.streamKey, 'upsert');
        return { status, alreadyResolved: false };
      }),

    relayTighten: (edits) =>
      db.mutate(async (tx) => {
        const parsed = parseTighteningEdits(edits);
        if ('issues' in parsed) throw new TypeError(parsed.issues.join('; '));
        await tx.rows('INSERT INTO lockdown_relay (edits) VALUES ($1)', [JSON.stringify(clampRemoteTighten(parsed, now()))]);
        return 'queued_for_pc' as const;
      }),

    history: (stream, before) =>
      db.read(async (sql) => {
        const rows = await sql.rows<LedgerRow>(
          `SELECT ${LEDGER_COLUMNS},
             CASE WHEN EXISTS (SELECT 1 FROM turns t WHERE t.reply_ledger_id = ledger_active.id AND t.mode = 'plan')
                  THEN CASE WHEN EXISTS (SELECT 1 FROM plan_starts p WHERE p.anchor_ledger_id = ledger_active.id) THEN 'started' ELSE 'open' END
             END AS plan
           FROM ledger_active WHERE stream_key = $1
             AND ($2::uuid IS NULL OR (at, id) < (SELECT at, id FROM ledger_active WHERE id = $2))
           ORDER BY at DESC, id DESC LIMIT ${HISTORY_PAGE}`,
          [streamKey(stream), before],
        );
        const confirmIds = rows.filter((r) => r.parts.some((p) => p.part === 'confirm')).map((r) => r.id);
        const byLedger = new Map<string, Map<number, ConfirmResolutionRow>>();
        if (confirmIds.length > 0) {
          const resolutions = await sql.rows<ConfirmResolutionRow & { ledger_id: string }>(
            'SELECT ledger_id, part_index, status, summary, resolved_at FROM confirm_resolutions WHERE ledger_id = ANY($1::uuid[])',
            [confirmIds],
          );
          for (const res of resolutions) {
            let perPart = byLedger.get(res.ledger_id);
            if (!perPart) {
              perPart = new Map();
              byLedger.set(res.ledger_id, perPart);
            }
            perPart.set(res.part_index, res);
          }
        }
        return rows.reverse().map((r) => toMessage(r, byLedger.get(r.id)));
      }),

    cards: (spaceId) =>
      db.read(async (sql) => {
        const rows = await sql.rows<{
          id: CardId;
          source: ConnectorId;
          space_id: SpaceId | null;
          urgency: Urgency;
          rule: string | null;
          event: CalendarSpan | null;
          sender: string;
          subject: string;
          summary: string | null;
          ref: string;
        }>(
          `SELECT id, source, space_id, urgency, rule, event, sender, subject, summary, ref
           FROM mirror_cards
           WHERE ($1::uuid IS NULL OR space_id = $1)
           ORDER BY CASE urgency WHEN 'now' THEN 0 WHEN 'soon' THEN 1 ELSE 2 END, id DESC`,
          [spaceId ?? null],
        );
        return rows.map((r) => ({
          id: r.id,
          source: r.source,
          spaceId: r.space_id,
          urgency: r.urgency,
          rule: r.rule,
          event: r.event,
          sender: sealExternalText(r.sender),
          subject: sealExternalText(r.subject),
          summary: sealExternalText(r.summary ?? r.subject),
          ref: r.ref,
        }));
      }),

    changes: (since) => db.read((sql) => changesSince(sql, kinds, since, device)),
    metric: (metric, days) => db.read((sql) => metricSeries(sql, metric, days)),
  };
}

interface StoredCardFacts {
  readonly mentionsMe?: boolean;
  readonly senderLists?: readonly ('vip' | 'client')[];
  readonly tags?: readonly string[];
  readonly deadline?: Instant | null;
  readonly awaitingMe?: boolean;
}

function connectorPort(
  db: Db,
  def: Parameters<Engine['connector']>[0],
  resolveUrgencyRules?: (connector: ConnectorId, fallback: readonly UrgencyRule[]) => readonly UrgencyRule[],
): ConnectorPort {
  return {
    cursor: () =>
      db.read(async (sql) => {
        const cursor = (await sql.rows<{ cursor: string | null }>('SELECT cursor FROM connector_state WHERE connector = $1', [def.id]))[0]?.cursor ?? null;
        if (cursor === 'starter:1') {
          const [missing] = await sql.rows<{ n: string }>('SELECT count(*)::text AS n FROM mirror_cards WHERE source = $1 AND facts IS NULL', [def.id]);
          if (Number(missing?.n ?? '0') > 0) return null;
        }
        return cursor;
      }),

    ingest: (deltas, nextCursor) =>
      db.mutate(async (tx) => {
        const [state] = await tx.rows<{ config: unknown }>('SELECT config FROM connector_state WHERE connector = $1', [def.id]);
        const spaces = def.spaceMapping(state?.config ?? null);
        const at = now();
        const rules = resolveUrgencyRules ? resolveUrgencyRules(def.id, def.urgencyRules) : def.urgencyRules;
        const needSummary = new Map<string, CardId>();
        for (const d of deltas) {
          const key = suppressionKey(tx, def.id, d.externalId);
          if ((await tx.rows('SELECT 1 FROM mirror_suppressions WHERE opaque_key = $1', [key])).length > 0) continue;
          if (d.deleted) {
            const [gone] = await tx.rows<{ id: CardId }>('SELECT id FROM mirror_cards WHERE source = $1 AND external_id = $2', [def.id, d.externalId]);
            if (gone) await forgetTx(tx, { kind: 'card', id: gone.id });
            continue;
          }
          const scored = scoreUrgency(rules, d.facts, at);
          const storedFacts: StoredCardFacts = {
            mentionsMe: d.facts.mentionsMe,
            senderLists: d.facts.senderLists,
            tags: d.facts.tags,
            deadline: d.facts.deadline,
            awaitingMe: d.facts.awaitingMe,
          };
          const [card] = await tx.rows<{ id: CardId; summary: string | null }>(
            `INSERT INTO mirror_cards (source, external_id, revision, route_key, space_id, sender, subject, urgency, rule, event, ref, facts)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             ON CONFLICT (source, external_id) DO UPDATE SET
               summary = CASE WHEN mirror_cards.revision = EXCLUDED.revision THEN mirror_cards.summary END,
               revision = EXCLUDED.revision, route_key = EXCLUDED.route_key, space_id = EXCLUDED.space_id, sender = EXCLUDED.sender,
               subject = EXCLUDED.subject, urgency = EXCLUDED.urgency, rule = EXCLUDED.rule, event = EXCLUDED.event, ref = EXCLUDED.ref,
               facts = EXCLUDED.facts
             RETURNING id, summary`,
            [
              def.id,
              d.externalId,
              d.revision,
              d.routeKey,
              spaces.get(d.routeKey) ?? null,
              unsealExternalText(d.sender),
              unsealExternalText(d.subject),
              scored.urgency,
              scored.rule,
              d.event === null ? null : JSON.stringify(d.event),
              d.externalId,
              JSON.stringify(storedFacts),
            ],
          );
          await tx.rows(
            `INSERT INTO mirror_raw (card_id, raw, expires_at) VALUES ($1, $2, now() + ${RAW_TTL})
             ON CONFLICT (card_id) DO UPDATE SET raw = EXCLUDED.raw, expires_at = EXCLUDED.expires_at`,
            [card!.id, unsealExternalText(d.raw)],
          );
          tx.feed('card', card!.id, 'upsert');
          if (card!.summary === null) needSummary.set(d.externalId, card!.id);
        }
        await tx.rows('DELETE FROM mirror_raw WHERE expires_at < now()');
        await tx.rows(
          'INSERT INTO connector_state (connector, cursor) VALUES ($1, $2) ON CONFLICT (connector) DO UPDATE SET cursor = EXCLUDED.cursor',
          [def.id, nextCursor],
        );
        return needSummary;
      }),

    attachSummary: (card, summary) =>
      db.mutate(async (tx) => {
        const updated = await tx.rows('UPDATE mirror_cards SET summary = $2 WHERE id = $1 AND source = $3 RETURNING id', [card, unsealExternalText(summary), def.id]);
        if (updated.length > 0) tx.feed('card', card, 'upsert');
      }),
  };
}

function devicePort(db: Db, auth: DeviceAuth): DevicePort {
  return {
    report: async (signal, context) => {
      const verdict = nudgeGate(signal, context, now());
      if (!verdict.deliver) return null;
      return db.mutate(async (tx) => {
        const fired = await tx.rows('INSERT INTO trigger_fire (trigger_id, occurrence_key) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1', ['signal', verdict.occurrence]);
        if (fired.length === 0) return null;
        const stream: StreamRef = { stream: 'companion' };
        const session = await openSession(tx, stream);
        const row = await appendLedger(tx, session, stream, { principal: 'os', label: 'os', parts: [{ part: 'text', text: `signal ${JSON.stringify(signal)}` }] });
        const turnId = uuidv5(SIGNAL_NAMESPACE, verdict.occurrence) as TurnId;
        await tx.rows('INSERT INTO turns (id, session_id, user_ledger_id, cause) VALUES ($1, $2, $3, $4)', [turnId, session, row.id, JSON.stringify(signal)]);
        tx.feed('ledger', row.id, 'upsert');
        return mintTicket(turnId, session, signal);
      });
    },

    /** Upsert REPLACES the device's day, so a re-sent day never double-counts. */
    aggregate: (day) =>
      db.mutate(async (tx) => {
        if (day.device !== auth.device) throw new TypeError('a device may only report its own aggregates');
        await tx.rows(
          'INSERT INTO day_aggregates (device, day, seconds) VALUES ($1, $2, $3) ON CONFLICT (device, day) DO UPDATE SET seconds = EXCLUDED.seconds',
          [day.device, day.day, JSON.stringify(day.seconds)],
        );
      }),

    replicateLockdown: (status) =>
      db.mutate(async (tx) => {
        await tx.rows('INSERT INTO lockdown_replica (status) VALUES ($1) ON CONFLICT (singleton) DO UPDATE SET status = EXCLUDED.status, at = now()', [JSON.stringify(status)]);
      }),
  };
}

export interface DbConfig {
  readonly url: string;
  /** Login for role liber_ro. Defaults to `url` with the user swapped for liber_ro and no password. */
  readonly readOnlyUrl?: string;
  /** Optional dynamic urgency-rule resolver so saved Inbox triage rules score incoming cards live. */
  readonly resolveUrgencyRules?: (connector: ConnectorId, fallback: readonly UrgencyRule[]) => readonly UrgencyRule[];
  /** Saves a job's published result as a durable output inside the publishing transaction. */
  readonly jobOutputs?: JobOutputStore;
  /** The owner's configured external accounts. Absent, no external action can be proposed, approved or sent. */
  readonly decisions?: DecisionConfig;
  /** Clock and activity hooks for responsibilities and reminders. Tests inject a clock here. */
  readonly responsibilities?: ResponsibilitiesOptions;
}
export interface LibertyEngine extends Engine {
  /** Deterministically re-scores all live mirror_cards using current rules and emits card deltas for changed rows. */
  rescoreCards(
    rulesFor: (connector: ConnectorId) => readonly UrgencyRule[],
    at?: Instant,
  ): Promise<{ readonly checked: number; readonly updated: number }>;
  saveEpochHandoff(input: SaveEpochHandoffInput): Promise<EpochHandoffRecord | null>;
  sessionHandoffCandidate(
    sessionId: SessionId,
    opts?: { readonly minChars?: number; readonly keepRecent?: number },
  ): Promise<SessionHandoffCandidate | null>;
  /** Wipes all user items, chat history, mirror cards, proposals, and aggregates and forces connected clients to reset. */
  resetWorkspace(): Promise<{ readonly version: StateVersion }>;
  /** Durable background jobs: acceptance per device, and the fenced worker port for the server's runner. */
  readonly jobs: JobsService;
  /** Library outputs: one identity, append-only revisions, durable files. Per authenticated device. */
  readonly artifacts: ArtifactsService;
  /** Owner-bound decisions for external actions: propose, approve, grants, and the checked delivery worker's port. */
  readonly decisions: DecisionsService;
  /** Standing responsibilities, reminders, pipeline review and notifications: per-device owner port and the server worker. */
  readonly responsibilities: ResponsibilitiesService;
  close(): Promise<void>;
}

function readOnlyUrlOf(url: string): string {
  const u = new URL(url);
  u.username = 'liber_ro';
  u.password = '';
  return u.toString();
}

export interface CardViewWire {
  readonly id: CardId;
  readonly source: ConnectorId;
  readonly spaceId: SpaceId | null;
  readonly urgency: Urgency;
  readonly rule: string | null;
  readonly event: CalendarSpan | null;
  readonly sender: string;
  readonly subject: string;
  readonly summary: string;
  readonly ref: string;
}

/** Wire serializer for GET /api/v1/cards so ExternalText crosses JSON safely and is re-sealed on the client. */
export function serializeCardView(card: CardView): CardViewWire {
  return {
    id: card.id,
    source: card.source,
    spaceId: card.spaceId,
    urgency: card.urgency,
    rule: card.rule,
    event: card.event,
    sender: unsealExternalText(card.sender),
    subject: unsealExternalText(card.subject),
    summary: unsealExternalText(card.summary),
    ref: card.ref,
  };
}

export type { EpochHandoffRecord, SaveEpochHandoffInput } from './handoff';

export function createEngine(db: DbConfig, modules: readonly ModuleContract[]): LibertyEngine {
  const store = new Db(db.url, db.readOnlyUrl ?? readOnlyUrlOf(db.url));
  const kinds = kindRegistry(modules);
  return {
    user: (auth) => {
      assertAuth(auth);
      return userPort(store, kinds, auth.device);
    },
    liber: (ticket) => liberPort(store, kinds, ticket),
    connector: (def) => connectorPort(store, def, db.resolveUrgencyRules),
    jobs: createJobs(store, assertAuth, db.jobOutputs),
    artifacts: createArtifacts(store, assertAuth),
    decisions: createDecisions(store, assertAuth, db.decisions ?? { accounts: () => [] }),
    responsibilities: createResponsibilities(store, assertAuth, db.responsibilities),
    device: (auth) => {
      assertAuth(auth);
      return devicePort(store, auth);
    },
    skills: (auth) => {
      assertAuth(auth);
      return skillsPort(store);
    },
    rescoreCards: (rulesFor, at = now()) =>
      store.mutate(async (tx) => {
        const rows = await tx.rows<{
          id: CardId;
          source: ConnectorId;
          sender: string;
          subject: string;
          summary: string | null;
          urgency: Urgency;
          rule: string | null;
          event: CalendarSpan | null;
          facts: StoredCardFacts | null;
          raw: string | null;
        }>(
          `SELECT c.id, c.source, c.sender, c.subject, c.summary, c.urgency, c.rule, c.event, c.facts, r.raw
           FROM mirror_cards AS c
           LEFT JOIN mirror_raw AS r ON r.card_id = c.id`,
        );
        let updated = 0;
        for (const row of rows) {
          const rules = rulesFor(row.source);
          const stored = row.facts ?? {};
          const facts: ExternalFacts = {
            mentionsMe: stored.mentionsMe === true,
            senderLists: Array.isArray(stored.senderLists) ? stored.senderLists : [],
            tags: Array.isArray(stored.tags) ? stored.tags : [],
            text: sealExternalText(`${row.sender}\n${row.subject}\n${row.raw ?? row.summary ?? ''}`),
            deadline: stored.deadline ?? row.event?.start ?? null,
            awaitingMe: stored.awaitingMe === true,
          };
          const scored = scoreUrgency(rules, facts, at);
          if (scored.urgency !== row.urgency || scored.rule !== row.rule) {
            await tx.rows('UPDATE mirror_cards SET urgency = $2, rule = $3 WHERE id = $1', [row.id, scored.urgency, scored.rule]);
            tx.feed('card', row.id, 'upsert');
            updated++;
          }
        }
        return { checked: rows.length, updated };
      }),
    saveEpochHandoff: (input) => store.mutate((tx) => writeEpochHandoff(tx, input)),
    sessionHandoffCandidate: (sessionId, opts) =>
      store.read(async (sql) => {
        const minChars = opts?.minChars ?? 90_000;
        const keepRecent = Math.max(0, opts?.keepRecent ?? 8);
        const [sess] = await sql.rows<{ stream_key: string; cut_at: string | null }>(
          'SELECT stream_key, cut_at FROM sessions WHERE id = $1',
          [sessionId],
        );
        if (!sess || sess.cut_at !== null) return null;
        const handoff = await latestEpochHandoff(sql, sessionId);
        const rows = await sql.rows<{ id: LedgerId; principal: string; label: string; content: string }>(
          'SELECT id, principal, label, content FROM ledger_active WHERE session_id = $1 ORDER BY at, id',
          [sessionId],
        );
        const cutoffIdx = handoff ? rows.findIndex((r) => r.id === handoff.upToLedgerId) : -1;
        const uncovered = cutoffIdx >= 0 ? rows.slice(cutoffIdx + 1) : rows;
        if (uncovered.length < keepRecent + 4) return null;
        const uncoveredChars = uncovered.reduce((acc, r) => acc + r.content.length + 16, 0);
        if (uncoveredChars < minChars) return null;
        const toCover = uncovered.slice(0, uncovered.length - keepRecent);
        const upToLedgerId = toCover[toCover.length - 1]!.id;
        const coveredCount = (cutoffIdx >= 0 ? cutoffIdx + 1 : 0) + toCover.length;
        const transcript = toCover.map(
          (r) => `${r.principal}${r.label === 'external' ? ' [external]' : ''}: ${r.content.slice(0, 1_200)}`,
        );
        return {
          sessionId,
          streamKey: sess.stream_key,
          upToLedgerId,
          coveredCount,
          uncoveredChars,
          transcript,
        };
      }),
    resetWorkspace: () =>
      store.mutate(async (tx) => {
        await tx.rows(
          `TRUNCATE derives, session_reads, turns, proposals, command_log, ledger_active, ledger_tombstone,
                    sessions, mirror_raw, mirror_cards, mirror_suppressions, connector_state, items,
                    change_feed, trigger_fire, outbox, lockdown_relay, day_aggregates, lockdown_replica,
                    threads, thread_reads, thread_devices, plan_starts, thread_decisions, thread_decision_sources,
                    confirm_resolutions,
                    jobs, job_inputs, job_results, job_events,
                    responsibilities, automations, automation_fires, responsibility_state, checks, review_items, briefings,
                    notifications, budget_usage, notification_prefs, decisions, decision_events, decision_grants, decision_grant_uses,
                    artifacts, artifact_revisions, artifact_streams, artifact_tombstones, artifact_files,
                    epoch_handoffs, workspace_files CASCADE`,
        );
        await wipeSkills(tx);
        await tx.rows('UPDATE state_clock SET version = $1, feed_floor = $1', [tx.next]);
        await tx.rows("SELECT pg_notify('liberty_changes', $1)", [String(tx.next)]);
        return { version: tx.next };
      }),
    close: () => store.close(),
  };
}
