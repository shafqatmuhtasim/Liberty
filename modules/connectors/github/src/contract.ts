import type { UrgencyRule } from '@liberty/module-sdk';
import { defineModule } from '@liberty/module-sdk';

export const contract = defineModule({ id: 'github', version: '1.0.0', connectors: ['github'] });

/** Tags the connector puts on facts. Rules below match on these, never on free text alone. */
export const GITHUB_TAGS = {
  ciFailed: 'ci_failed',
  reviewRequested: 'review_requested',
  changesRequested: 'changes_requested',
  assigned: 'assign',
  securityAlert: 'security_alert',
} as const;

export const urgencyRules: readonly UrgencyRule[] = [
  { name: 'Security alert', when: { is: 'tag_any', tags: [GITHUB_TAGS.securityAlert] }, urgency: 'now' },
  { name: 'Your build is red', when: { all: [{ is: 'tag_any', tags: [GITHUB_TAGS.ciFailed] }, { is: 'awaiting_me' }] }, urgency: 'now' },
  { name: 'Production words', when: { is: 'keyword_any', words: ['hotfix', 'outage', 'production down', 'revert', 'data loss'] }, urgency: 'now' },
  { name: 'Review requested', when: { is: 'tag_any', tags: [GITHUB_TAGS.reviewRequested] }, urgency: 'soon' },
  { name: 'Changes requested on your PR', when: { all: [{ is: 'tag_any', tags: [GITHUB_TAGS.changesRequested] }, { is: 'awaiting_me' }] }, urgency: 'soon' },
  { name: 'Mentioned', when: { is: 'mentions_me' }, urgency: 'soon' },
  { name: 'Assigned to you', when: { is: 'tag_any', tags: [GITHUB_TAGS.assigned] }, urgency: 'soon' },
  { name: 'CI failing', when: { is: 'tag_any', tags: [GITHUB_TAGS.ciFailed] }, urgency: 'soon' },
];
