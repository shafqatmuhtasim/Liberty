/** Reading decisions for the owner. Reads never change a row: an unrecorded expiry is derived, not written. */
import type { Ctx } from './core';
import { readRow, viewOf } from './core';
import type { DecisionView } from './model';
import { listRows } from './store';

type Scope = 'attention' | 'open' | 'recent' | 'all';

const keeps = (scope: Scope, view: DecisionView): boolean => (scope === 'attention' ? view.state.attention : scope === 'open' ? !view.state.terminal : true);

export async function listViews(c: Ctx, scope: Scope, limit: number): Promise<readonly DecisionView[]> {
  return c.db.read(async (sql) => {
    const views: DecisionView[] = [];
    for (const row of await listRows(sql, scope, 200)) {
      const view = await viewOf(c, sql, row);
      if (keeps(scope, view)) views.push(view);
      if (views.length >= limit) break;
    }
    return views;
  });
}

export async function getView(c: Ctx, id: string): Promise<DecisionView | null> {
  return c.db.read(async (sql) => {
    const row = await readRow(sql, id);
    return row === null ? null : viewOf(c, sql, row);
  });
}
