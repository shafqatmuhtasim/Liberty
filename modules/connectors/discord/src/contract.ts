import type { UrgencyRule } from '@liberty/module-sdk';
import { defineModule } from '@liberty/module-sdk';

export const contract = defineModule({ id: 'discord', version: '1.0.0', connectors: ['discord'] });

export const urgencyRules: readonly UrgencyRule[] = [
  {
    name: 'Urgent mention',
    when: { all: [{ is: 'mentions_me' }, { is: 'keyword_any', words: ['urgent', 'asap', 'down', 'broken', 'crash', 'crashes', 'blocker', 'tonight'] }] },
    urgency: 'now',
  },
  { name: 'Mentioned with a question', when: { all: [{ is: 'mentions_me' }, { is: 'awaiting_me' }] }, urgency: 'soon' },
  { name: 'Mentioned', when: { is: 'mentions_me' }, urgency: 'soon' },
  { name: 'Server trouble', when: { is: 'keyword_any', words: ['server down', 'outage', 'crash loop', 'cannot connect', 'lag spike'] }, urgency: 'soon' },
];
