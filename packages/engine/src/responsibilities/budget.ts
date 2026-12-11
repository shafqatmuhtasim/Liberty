import type { Sql } from '../db/pool';
import type { Limits } from './terms';
import type { UsageView } from './model';
import { localDayKey } from './time-rule';

export type Metric = UsageView['metric'];
export const responsibilityScope = (id: string): string => `responsibility:${id}`;
export const GLOBAL_SCOPE = 'global';

/**
 * Spends from a per-scope, per-day budget in one statement. Two workers cannot both spend the last
 * unit: the conditional update only returns a row when the new total still fits.
 */
export async function spend(sql: Sql, scope: string, metric: Metric, tz: string, nowMs: number, limit: number, amount = 1): Promise<boolean> {
  if (amount > limit) return false;
  const rows = await sql.rows(
    `INSERT INTO budget_usage (scope, metric, window_key, used) VALUES ($1, $2, $3, $4)
     ON CONFLICT (scope, metric, window_key) DO UPDATE SET used = budget_usage.used + $4
       WHERE budget_usage.used + $4 <= $5
     RETURNING used`,
    [scope, metric, localDayKey(nowMs, tz), amount, limit],
  );
  return rows.length > 0;
}

export async function usageToday(sql: Sql, id: string, limits: Limits, tz: string, nowMs: number): Promise<readonly UsageView[]> {
  const rows = await sql.rows<{ metric: Metric; used: number }>(
    'SELECT metric, used FROM budget_usage WHERE scope = $1 AND window_key = $2',
    [responsibilityScope(id), localDayKey(nowMs, tz)],
  );
  const used = (m: Metric) => rows.find((r) => r.metric === m)?.used ?? 0;
  return [
    { metric: 'checks', used: used('checks'), limit: limits.checksPerDay },
    { metric: 'notifications', used: used('notifications'), limit: limits.notificationsPerDay },
    { metric: 'followUps', used: used('followUps'), limit: limits.followUpsPerDay },
  ];
}
