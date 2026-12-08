import type { UrgencyRule } from '@liberty/module-sdk';
import { defineModule } from '@liberty/module-sdk';

export const contract = defineModule({ id: 'gcal', version: '1.0.0', connectors: ['gcal'] });

/** A timed event's start is its deadline; all-day events carry none, so they never read as "now". */
export const urgencyRules: readonly UrgencyRule[] = [
  { name: 'Starts within 2 hours', when: { is: 'deadline_within', hours: 2 }, urgency: 'now' },
  { name: 'Needs your RSVP', when: { is: 'awaiting_me' }, urgency: 'soon' },
  { name: 'Later today', when: { is: 'deadline_within', hours: 12 }, urgency: 'soon' },
  { name: 'Customer or investor call', when: { is: 'keyword_any', words: ['investor', 'board', 'customer', 'client', 'demo', 'interview'] }, urgency: 'soon' },
];
