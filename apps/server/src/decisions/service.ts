import type {
  DecisionFilter, DecisionsOwnerPort, DecisionView, DeviceAuth, EditOptions, GrantRequest, GrantResult, GrantView, LibertyEngine, OfferedAccount, ProposalInput, ProposeResult,
  TransitionResult,
} from '@liberty/engine';
import type { Integrations } from '../integrations';
import type { DecisionAccounts } from './accounts';
import { createDelivery, type Delivery, type TickReport } from './deliver';
import { createObserver, type Observer } from './observe';

const READ_MS = 30_000;

export type OwnerRequest = Omit<ProposalInput, 'origin'>;

/** A proposal made from a live chat turn: the engine reads that turn for its mode, conversation and taint. */
export type AgentRequest = ProposalInput & {
  readonly requireReview?: boolean;
  readonly turn?: { readonly turnId: string; readonly sessionId: string };
};

export interface DecisionService {
  list(auth: DeviceAuth, filter?: DecisionFilter): Promise<readonly DecisionView[]>;
  get(auth: DeviceAuth, id: string): Promise<DecisionView | null>;
  offered(auth: DeviceAuth): Promise<readonly OfferedAccount[]>;
  /** The owner's own request. A revisioned target the owner did not state is read now. */
  propose(auth: DeviceAuth, input: OwnerRequest): Promise<ProposeResult>;
  /** Liber, the pipeline or a skill asking. Never approves anything. */
  agentPropose(input: AgentRequest): Promise<ProposeResult>;
  /** The server's own reading of what a new request would change, for operations that are revision-bound. */
  readRevision(account: string, operation: string, payload: unknown): Promise<string | undefined>;
  existingFollowUp(requestId: string, itemId: string, leadId: string): Promise<string | null>;
  approve(auth: DeviceAuth, id: string, hash: string, grant?: { readonly days: number; readonly maxUses: number | null }): Promise<TransitionResult>;
  edit(auth: DeviceAuth, id: string, options: EditOptions): Promise<TransitionResult>;
  deny(auth: DeviceAuth, id: string, hash?: string): Promise<TransitionResult>;
  retry(auth: DeviceAuth, id: string): Promise<TransitionResult>;
  /** Reads the destination now for a decision that is waiting on it, then returns its current state. */
  verify(auth: DeviceAuth, id: string): Promise<DecisionView | null>;
  grants(auth: DeviceAuth): Promise<readonly GrantView[]>;
  createGrant(auth: DeviceAuth, request: GrantRequest): Promise<GrantResult>;
  revokeGrant(auth: DeviceAuth, id: string): Promise<GrantView | null>;
  /** What a target is right now, for a proposer that must state what it read. */
  revisionOf(item: Parameters<Observer>[0]): Promise<string | undefined>;
  tick(): Promise<TickReport>;
  /** Asks for a delivery pass soon, without waiting for the next interval. */
  poke(): void;
  start(intervalMs: number): void;
  stop(): void;
}

export interface DecisionServiceDeps {
  readonly engine: Pick<LibertyEngine, 'decisions'>;
  readonly integrations: Pick<Integrations, 'dispatch' | 'reconcile' | 'read' | 'lookup'>;
  readonly accounts: DecisionAccounts;
  readonly log?: (line: string) => void;
  readonly quietMs?: number;
  readonly observe?: Observer;
}

export function createDecisionService(deps: DecisionServiceDeps): DecisionService {
  const log = deps.log ?? (() => undefined);
  const observe = deps.observe ?? createObserver(deps.integrations);
  const executor = deps.engine.decisions.executor();
  const delivery: Delivery = createDelivery({ executor, integrations: deps.integrations, accounts: deps.accounts, observe, log, ...(deps.quietMs === undefined ? {} : { quietMs: deps.quietMs }) });
  const owner = (auth: DeviceAuth): DecisionsOwnerPort => deps.engine.decisions.owner(auth);
  const fresh = (): Promise<void> => deps.accounts.refresh(AbortSignal.timeout(READ_MS)).catch((error: unknown) => log(`accounts not refreshed: ${error instanceof Error ? error.message : String(error)}`));
  let timer: ReturnType<typeof setInterval> | null = null;
  let running: Promise<TickReport> | null = null;

  /** The target as the server reads it right now, for an approval of something that is already stored. */
  async function observeStored(id: string): Promise<string | undefined> {
    const item = await executor.item(id);
    return item === null ? undefined : observe(item, AbortSignal.timeout(READ_MS)).catch(() => undefined);
  }

  async function observeRequest(input: Pick<OwnerRequest, 'account' | 'operation' | 'payload'>): Promise<string | undefined> {
    const account = deps.accounts.accounts().find((a) => a.id === input.account);
    if (account === undefined || !isRecord(input.payload)) return undefined;
    const target = { kind: '', id: typeof input.payload['lead_id'] === 'string' ? input.payload['lead_id'] : '', revision: null };
    return observe({ provider: account.provider, operation: input.operation, target, payload: input.payload }, AbortSignal.timeout(READ_MS)).catch(() => undefined);
  }

  const tick = async (): Promise<TickReport> => {
    if (running !== null) return running;
    running = delivery.tick();
    try {
      return await running;
    } finally {
      running = null;
    }
  };
  const poke = (): void => {
    // Approval may be recorded with dispatch disabled. Respect stop() even between turns of the event loop.
    if (timer === null) return;
    setImmediate(() => {
      if (timer !== null) void tick().catch((error: unknown) => log(`decision delivery failed: ${error instanceof Error ? error.message : String(error)}`));
    });
  };

  return {
    list: async (auth, filter) => {
      await fresh();
      return owner(auth).list(filter);
    },
    get: (auth, id) => owner(auth).get(id),
    offered: async (auth) => {
      await fresh();
      return owner(auth).offered();
    },
    propose: async (auth, input) => {
      await fresh();
      const revision = input.targetRevision ?? (await observeRequest(input));
      return owner(auth).propose({ ...input, ...(revision === undefined ? {} : { targetRevision: revision }) });
    },
    existingFollowUp: (key, item, lead) => executor.existingFollowUp(key, item, lead),
    agentPropose: async (input) => {
      await fresh();
      return deps.engine.decisions.agent().propose(input);
    },
    readRevision: (account, operation, payload) => observeRequest({ account, operation, payload }),
    approve: async (auth, id, hash, grant) => {
      await fresh();
      const out = await owner(auth).approve(id, { hash, observedRevision: await observeStored(id), grant });
      if (out.kind !== 'refused') poke();
      return out;
    },
    edit: (auth, id, options) => owner(auth).edit(id, options),
    deny: (auth, id, hash) => owner(auth).deny(id, hash),
    retry: async (auth, id) => {
      const out = await owner(auth).retry(id);
      if (out.kind === 'done') poke();
      return out;
    },
    verify: async (auth, id) => {
      const current = await owner(auth).get(id);
      if (current === null) return null;
      await fresh();
      return (await delivery.check(id)) ?? current;
    },
    grants: (auth) => owner(auth).grants(),
    createGrant: async (auth, request) => {
      await fresh();
      return owner(auth).createGrant(request);
    },
    revokeGrant: (auth, id) => owner(auth).revokeGrant(id),
    revisionOf: (item) => observe(item, AbortSignal.timeout(READ_MS)).catch(() => undefined),
    tick,
    poke,
    start: (intervalMs) => {
      if (timer !== null) return;
      timer = setInterval(poke, intervalMs);
      timer.unref();
    },
    stop: () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    },
  };
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);
