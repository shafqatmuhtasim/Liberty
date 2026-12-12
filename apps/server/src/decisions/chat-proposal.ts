import { createHash } from 'node:crypto';
import type { AccountConfig } from '@liberty/engine';
import type { TurnTicket } from '@liberty/engine/ports';
import type { LiberDeps } from '@liberty/liber';
import type { DecisionAccounts } from './accounts';
import type { DecisionService } from './service';

export type ChatProposer = NonNullable<LiberDeps['proposeExternalAction']>;

export interface ChatProposerDeps {
  readonly decisions: Pick<DecisionService, 'agentPropose' | 'readRevision'>;
  readonly accounts: DecisionAccounts;
  readonly log?: (line: string) => void;
}

const READ_MS = 30_000;

/** The same tool call in the same turn is the same request, however often the backend repeats it. */
const requestIdOf = (ticket: TurnTicket, toolCallId: string): string =>
  `chat:${ticket.turn}:${createHash('sha256').update(toolCallId).digest('hex').slice(0, 32)}`;

/** The one connected account that can do this. The model's `provider` and `account` only narrow the choice. */
function accountFor(accounts: readonly AccountConfig[], draft: Parameters<ChatProposer>[1]['draft']): AccountConfig | string {
  const matching = accounts.filter(
    (a) =>
      a.enabled !== false &&
      a.operations.includes(draft.operation) &&
      (draft.provider === undefined || a.provider === draft.provider) &&
      (draft.account === undefined || a.id === draft.account),
  );
  const [only, second] = matching;
  if (only === undefined) {
    return `no connected ${draft.provider ?? 'account'} can do "${draft.operation}"; ask the owner to connect it in Settings`;
  }
  return second === undefined ? only : `more than one account can do "${draft.operation}"; name the provider`;
}

/**
 * Turns a model's `external_action` draft into a pending decision. Everything that carries authority is derived here
 * or in the engine: the account, the target revision, the conversation and its taint. The result always waits for the
 * owner (`requireReview`), so a standing grant never sends something the owner asked only to see.
 */
export function createChatProposer({ decisions, accounts, log = () => undefined }: ChatProposerDeps): ChatProposer {
  return async (ticket, { toolCallId, draft, cites }) => {
    if (ticket.mode === 'plan') return { kind: 'refused', why: 'Plan mode cannot propose external actions' };
    try {
      await accounts.refresh(AbortSignal.timeout(READ_MS));
      const account = accountFor(accounts.accounts(), draft);
      if (typeof account === 'string') return { kind: 'refused', why: account };
      const revision = await decisions.readRevision(account.id, draft.operation, draft.payload);
      const evidence = draft.evidence ?? cites.map((c) => ({ label: `Liberty ${c.kind}`, note: c.id }));
      const result = await decisions.agentPropose({
        requestId: requestIdOf(ticket, toolCallId),
        account: account.id,
        operation: draft.operation,
        payload: draft.payload,
        ...(revision === undefined ? {} : { targetRevision: revision }),
        ...(draft.reason === undefined ? {} : { reason: draft.reason }),
        evidence,
        origin: { kind: 'liber', taint: 'tainted' },
        requireReview: true,
        turn: { turnId: ticket.turn, sessionId: ticket.session },
      });
      if (result.kind === 'refused') return { kind: 'refused', why: result.issues.join('; ') || result.why };
      return { kind: 'proposed', id: result.decision.id, replayed: result.kind === 'replayed', summary: result.decision.preview.title };
    } catch (error) {
      log(`chat proposal failed: ${error instanceof Error ? error.message : String(error)}`);
      return { kind: 'refused', why: 'the approval card could not be created; nothing was sent' };
    }
  };
}
