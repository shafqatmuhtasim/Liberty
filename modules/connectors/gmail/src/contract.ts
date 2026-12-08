import type { UrgencyRule } from '@liberty/module-sdk';
import { defineModule } from '@liberty/module-sdk';

export const contract = defineModule({ id: 'gmail', version: '1.0.0', connectors: ['gmail'] });

export const urgencyRules: readonly UrgencyRule[] = [
  { name: 'VIP waiting on you', when: { all: [{ is: 'sender_in', list: 'vip' }, { is: 'awaiting_me' }] }, urgency: 'now' },
  {
    name: 'Client deadline',
    when: { all: [{ is: 'sender_in', list: 'client' }, { is: 'keyword_any', words: ['today', 'tomorrow', 'eod', 'deadline', 'urgent', 'asap'] }] },
    urgency: 'now',
  },
  { name: 'Client waiting on you', when: { all: [{ is: 'sender_in', list: 'client' }, { is: 'awaiting_me' }] }, urgency: 'soon' },
  { name: 'From a VIP', when: { is: 'sender_in', list: 'vip' }, urgency: 'soon' },
  { name: 'Money or contracts', when: { is: 'keyword_any', words: ['invoice', 'overdue', 'payment failed', 'term sheet', 'contract', 'chargeback'] }, urgency: 'soon' },
  { name: 'Marked important and waiting', when: { all: [{ is: 'tag_any', tags: ['important'] }, { is: 'awaiting_me' }] }, urgency: 'soon' },
];
