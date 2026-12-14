import type { Db } from '../db/pool';
import type { DeviceAuth } from '../ports';
import * as agreement from './agreement';
import { claimChecks, completeCheck } from './checks';
import * as items from './items';
import { beginNotice, claimNotices, finishNotice, readPrefs, writePrefs } from './notices';
import { cancelReminder, fireEventTrigger, listReminders, setReminder, tick } from './schedule';
import type { ResponsibilitiesService, ResponsibilitiesUserPort, ResponsibilitiesWorkerPort } from './types';
import type { Ctx } from './views';
import { briefingRow, listViews } from './views';
import { briefingOf, ok, refuse } from './model';

export interface ResponsibilitiesOptions {
  readonly now?: () => number;
  /** What the owner is doing right now, for the nudge gate. Defaults to idle. */
  readonly activity?: Ctx['activity'];
  readonly leaseMs?: number;
}

const DEFAULT_LEASE_MS = 2 * 60_000;

function userPort(c: Ctx, device: string): ResponsibilitiesUserPort {
  return {
    responsibilities: () => c.db.read((sql) => listViews(sql, c.now())),
    responsibility: (id) => agreement.viewOne(c, id),
    propose: (input) => agreement.propose(c, input),
    accept: (id, terms) => agreement.accept(c, id, terms),
    decline: (id) => agreement.decline(c, id),
    pauseProspecting: id => agreement.setProspectingPaused(c, id, true),
    resumeProspecting: id => agreement.setProspectingPaused(c, id, false),
    pause: (id) => agreement.pause(c, id),
    resume: (id) => agreement.resume(c, id),
    end: (id, reason) => agreement.end(c, id, reason ?? 'ended by owner'),
    edit: (id, terms) => agreement.edit(c, id, terms),
    consent: (id, approve) => agreement.consent(c, id, approve),
    checkNow: (id) => agreement.checkNow(c, id),
    reminders: () => listReminders(c),
    setReminder: (input) => setReminder(c, input),
    cancelReminder: (id) => cancelReminder(c, id),
    items: (filter = {}) => c.db.read((sql) => items.listItems(sql, filter)),
    readItem: (id) => items.readItem(c, id, device),
    resolveItem: (id, resolution) => items.resolveItem(c, id, resolution ?? 'resolved by owner'),
    dismissItem: (id) => items.dismissItem(c, id),
    beginFollowUp: (id) => items.beginFollowUp(c, id),
    finishFollowUp: (id, outcome) => items.finishFollowUp(c, id, outcome),
    briefings: async (responsibilityId) => {
      const rows = await c.db.read((sql) =>
        sql.rows<Record<string, unknown>>(
          'SELECT id, responsibility_id, kind, summary, item_ids, quiet, created_at, read_at FROM briefings WHERE ($1::uuid IS NULL OR responsibility_id = $1) ORDER BY created_at DESC, id LIMIT 50',
          [responsibilityId ?? null],
        ),
      );
      return rows.map(briefingOf);
    },
    readBriefing: (id) =>
      c.db.mutate(async (tx) => {
        await tx.rows('UPDATE briefings SET read_at = COALESCE(read_at, $2) WHERE id = $1', [id, new Date(c.now()).toISOString()]);
        const row = await briefingRow(tx, id);
        return row ? ok(row) : refuse('not_found');
      }),
    prefs: () => c.db.read(readPrefs),
    setPrefs: (raw) => writePrefs(c, raw),
  };
}

function workerPort(c: Ctx): ResponsibilitiesWorkerPort {
  return {
    tick: () => tick(c),
    claimChecks: (max) => claimChecks(c, max),
    fireEventTrigger: (eventName, payload, occurrenceKey) => fireEventTrigger(c, eventName, payload, occurrenceKey),
    completeCheck: (id, outcome) => completeCheck(c, id, outcome),
    claimNotices: (max) => claimNotices(c, max),
    beginNotice: id => beginNotice(c,id),
    finishNotice: (id, outcome) => finishNotice(c, id, outcome),
  };
}

export function createResponsibilities(db: Db, assertAuth: (auth: DeviceAuth) => void, options: ResponsibilitiesOptions = {}): ResponsibilitiesService {
  const c: Ctx = { db, now: options.now ?? Date.now, activity: options.activity ?? (() => 'idle'), leaseMs: options.leaseMs ?? DEFAULT_LEASE_MS };
  const worker = workerPort(c);
  return {
    user: (auth) => {
      assertAuth(auth);
      return userPort(c, auth.device);
    },
    worker: () => worker,
  };
}

export type * from './types';
export type { AutomationView, BriefingView, FollowUpProposal, FollowUpState, NotificationPrefs, Result, ResponsibilityView, ReviewItemView, SourceLink, UsageView } from './model';
export type { PipelineRead } from './snapshot';
export type { Terms, OwnedRuleSpec, Limits, Scopes, NotifyChoices, ChangeKind, RoutineKind } from './terms';
export type { TimeRule } from './time-rule';
export {
  compiledWatcherTerms,
  morningBriefTerms,
  parseTerms,
  pipelineTerms,
  preMeetingBriefTerms,
  ROUTINE_KINDS,
  weeklyReviewTerms,
} from './terms';
export { describeRule } from './time-rule';
