import type { Db } from '../db/pool';
import type { DeviceAuth } from '../ports';
import type { DecisionConfig } from './core';
import { makeCtx } from './core';
import { claimIn, itemIn, queuedIn, readbackIn, settleIn, sweepIn, watchedIn } from './executor';
import type { ProposalInput, ProposeResult } from './model';
import { approveIn, createGrantIn, denyIn, editIn, retryIn, revokeGrantIn } from './owner';
import { grantView } from './core';
import { offeredOperations } from './operations';
import type { DecisionsAgentPort, DecisionsExecutorPort, DecisionsOwnerPort, DecisionsService } from './port-types';
import { proposeIn } from './propose';
import { getView, listViews } from './query';
import { findByRequest, listGrantRows } from './store';

const LIST_DEFAULT = 50;
const LIST_MAX = 200;

/** A model, a page or a skill can ask; it can never speak as the owner or as clean, deterministic code it is not. */
function agentInput(input: ProposalInput): ProposalInput | ProposeResult {
  if (input.origin.kind === 'owner_ui') return { kind: 'refused', why: 'not_allowed', issues: ['only the owner can make an owner request'] };
  const taint = input.origin.kind === 'liber' ? 'tainted' : input.origin.taint;
  return { ...input, origin: { ...input.origin, taint } };
}

function ownerPort(db: Db, cfg: DecisionConfig, auth: DeviceAuth): DecisionsOwnerPort {
  const c = makeCtx(db, cfg);
  const by = `device:${auth.device}`;
  return {
    list: (filter) => listViews(c, filter?.scope ?? 'attention', Math.min(LIST_MAX, filter?.limit ?? LIST_DEFAULT)),
    get: (id) => getView(c, id),
    propose: (input) => db.mutate((tx) => proposeIn(c, tx, { ...input, origin: { kind: 'owner_ui', taint: 'clean', ref: by } })),
    approve: (id, options) => db.mutate((tx) => approveIn(c, tx, id, by, options)),
    edit: (id, options) => db.mutate((tx) => editIn(c, tx, id, by, options)),
    deny: (id, hash) => db.mutate((tx) => denyIn(c, tx, id, by, hash)),
    retry: (id) => db.mutate((tx) => retryIn(c, tx, id, by)),
    grants: (limit = LIST_DEFAULT) => db.read(async (sql) => (await listGrantRows(sql, Math.min(LIST_MAX, limit))).map((g) => grantView(c, g))),
    createGrant: (request) => db.mutate((tx) => createGrantIn(c, tx, request, by)),
    revokeGrant: (id) => db.mutate((tx) => revokeGrantIn(c, tx, id, by)),
    offered: () => c.accounts().filter((a) => a.enabled !== false).map((a) => ({ id: a.id, label: a.label, provider: a.provider, operations: offeredOperations(a) })),
  };
}

function agentPort(db: Db, cfg: DecisionConfig): DecisionsAgentPort {
  const c = makeCtx(db, cfg);
  return {
    propose: (input) => {
      const checked = agentInput(input);
      return 'kind' in checked ? Promise.resolve(checked) : db.mutate((tx) => proposeIn(c, tx, checked));
    },
  };
}

function executorPort(db: Db, cfg: DecisionConfig): DecisionsExecutorPort {
  const c = makeCtx(db, cfg);
  return {
    sweep: () => db.mutate((tx) => sweepIn(c, tx)),
    existingFollowUp: (key, item, lead) => db.read(async sql => {
      const row = await findByRequest(sql, key);
      if (row?.provider !== 'zitemaker' || row.operation !== 'add_draft' || row.target_id !== lead) return null;
      return row.origin.kind === 'pipeline' && row.origin.ref === item ? row.id : null;
    }),
    queued: (limit) => db.read((sql) => queuedIn(sql, limit)),
    watched: (quietMs, limit) => db.mutate((tx) => watchedIn(c, tx, quietMs, limit)),
    item: (id) => db.read((sql) => itemIn(sql, id)),
    claim: (id, hash, observed) => db.mutate((tx) => claimIn(c, tx, id, hash, observed)),
    settle: (id, token, outcome) => db.mutate((tx) => settleIn(c, tx, id, token, outcome)),
    readback: (id, result) => db.mutate((tx) => readbackIn(c, tx, id, result)),
  };
}

export function createDecisions(db: Db, assertAuth: (auth: DeviceAuth) => void, cfg: DecisionConfig): DecisionsService {
  return {
    owner: (auth) => {
      assertAuth(auth);
      return ownerPort(db, cfg, auth);
    },
    agent: () => agentPort(db, cfg),
    executor: () => executorPort(db, cfg),
  };
}
