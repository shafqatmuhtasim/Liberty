import type { UrgencyRule } from '@liberty/module-sdk';
import { defineModule } from '@liberty/module-sdk';

export const contract = defineModule({ id: 'zitemaker', version: '1.0.0', connectors: ['zitemaker'] });

/** Route keys: every Zitemaker event belongs to one of these families. */
export const FAMILIES = ['support', 'orders', 'billing', 'ops'] as const;
export type Family = (typeof FAMILIES)[number];

export const urgencyRules: readonly UrgencyRule[] = [
  { name: 'Store is down', when: { is: 'tag_any', tags: ['site_down'] }, urgency: 'now' },
  {
    name: 'Checkout or payments broken',
    when: {
      all: [
        { is: 'tag_any', tags: ['support'] },
        { is: 'keyword_any', words: ['checkout', 'payment', 'payments', 'charged twice', 'cannot pay', 'card declined', 'lost orders'] },
      ],
    },
    urgency: 'now',
  },
  { name: 'Urgent ticket', when: { is: 'tag_any', tags: ['priority_urgent'] }, urgency: 'now' },
  { name: 'Paying customer waiting', when: { all: [{ is: 'sender_in', list: 'client' }, { is: 'awaiting_me' }] }, urgency: 'soon' },
  { name: 'Customer waiting', when: { all: [{ is: 'tag_any', tags: ['support'] }, { is: 'awaiting_me' }] }, urgency: 'soon' },
  { name: 'Payment failed', when: { is: 'tag_any', tags: ['payment_failed'] }, urgency: 'soon' },
  { name: 'Cancellation', when: { is: 'tag_any', tags: ['subscription_cancelled'] }, urgency: 'soon' },
];
