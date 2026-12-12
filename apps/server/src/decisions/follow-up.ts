import type { Integrations, ZmLeadDetail } from '../integrations';
import type { FollowUpHandoff } from '../responsibilities/routes';
import type { DecisionAccounts } from './accounts';
import { revisionForLead } from './observe';
import type { DecisionService } from './service';

const starter = {
  subject: 'Following up',
  body: 'Hi, I wanted to follow up on my last message. Would a quick conversation be useful, or should I check back later?',
};

export class FollowUpError extends Error {}

function checkLead(lead: ZmLeadDetail, proposal: Parameters<FollowUpHandoff['propose']>[0]['proposal']) {
  if (lead.id !== proposal.leadId || lead.next_follow_up_at !== proposal.followUpAt || lead.business_name !== proposal.leadName) {
    throw new FollowUpError('The lead changed. Refresh the pipeline before proposing a follow-up.');
  }
  if (['replied', 'won', 'lost', 'call_booked'].includes(lead.stage)) {
    throw new FollowUpError('Review the latest conversation in Zitemaker before following up.');
  }
  if (lead.drafts.some(d => d.status === 'pending' || d.status === 'approved')) {
    throw new FollowUpError('This lead already has a draft waiting in Zitemaker.');
  }
}

/** A review item may request one pending decision. Only a subsequent owner action can deliver it. */
export function createFollowUpHandoff(
  decisions: Pick<DecisionService, 'agentPropose' | 'existingFollowUp'>,
  accounts: DecisionAccounts,
  integrations: Pick<Integrations, 'read'>,
): FollowUpHandoff {
  return {
    async propose({ proposal, draft, signal }) {
      // A crash after creating the decision may leave its review item unlinked. Reconnect
      // the original proposal without changing its contents or authorizing anything.
      const ref = await decisions.existingFollowUp(proposal.operationKey, proposal.itemId, proposal.leadId);
      if (ref) return { ref };
      await accounts.refresh(signal);
      const account = accounts.accounts().find(a => a.provider === 'zitemaker' && a.operations.includes('add_draft'));
      if (!account) throw new FollowUpError('Connect Zitemaker with CRM draft access.');
      const lead = await integrations.read('get_lead', { lead_id: proposal.leadId }, signal);
      signal.throwIfAborted();
      checkLead(lead, proposal);
      const result = await decisions.agentPropose({
        requestId: proposal.operationKey, account: account.id, operation: 'add_draft',
        payload: { lead_id: lead.id, kind: 'follow_up', ...(draft ?? starter) },
        targetRevision: revisionForLead(lead),
        origin: { kind: 'pipeline', taint: 'tainted', ref: proposal.itemId },
        reason: proposal.reason,
        evidence: proposal.sources.map(source => ({ label: source.label, note: source.id })),
      });
      if (result.kind === 'refused') throw new FollowUpError('Could not propose the draft. Check the lead and account.');
      return { ref: result.decision.id };
    },
  };
}
