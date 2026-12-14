import type { AnyItem, Label, SessionId } from '@liberty/domain';
import { archiveSearch } from './archive-search';
import { shown } from './brief';
import type { ItemRow } from './codec';
import { ITEM_COLUMNS, modelText, toItem } from './codec';
import type { Db, Sql, Tx } from './db/pool';
import type { ModelText, Vfs, VfsPath } from './ports';
import { topicWords } from './recall';
import { recordRead, taintSession } from './session';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SQL_ROW_LIMIT = 200;
const RG_LIMIT = 50;
const CUT = 'session cut: this conversation was forgotten';

type Route =
  | { readonly at: 'spaces' }
  | { readonly at: 'space'; readonly space: string }
  | { readonly at: 'item'; readonly space: string; readonly item: string }
  | { readonly at: 'memories' }
  | { readonly at: 'memory'; readonly id: string }
  | { readonly at: 'archive' }
  | { readonly at: 'diary' }
  | { readonly at: 'day'; readonly day: string }
  | { readonly at: 'entry'; readonly day: string; readonly id: string }
  | { readonly at: 'mirrors' }
  | { readonly at: 'card'; readonly card: string }
  | { readonly at: 'learn' };

function route(path: VfsPath): Route | null {
  const [root, a, b, ...rest] = path.split('/').filter((s) => s !== '');
  if (rest.length > 0) return null;
  const id = (s: string | undefined) => s !== undefined && UUID.test(s);
  switch (root) {
    case 'spaces':
      if (a === undefined) return { at: 'spaces' };
      if (!id(a)) return null;
      if (b === undefined) return { at: 'space', space: a };
      return id(b) ? { at: 'item', space: a, item: b } : null;
    case 'memories':
      if (a === undefined) return { at: 'memories' };
      return id(a) && b === undefined ? { at: 'memory', id: a } : null;
    case 'archive':
      return a === undefined ? { at: 'archive' } : null;
    case 'diary':
      if (a === undefined) return { at: 'diary' };
      if (!DATE.test(a)) return null;
      if (b === undefined) return { at: 'day', day: a };
      return id(b) ? { at: 'entry', day: a, id: b } : null;
    case 'mirrors':
      if (a === undefined) return { at: 'mirrors' };
      return id(a) && b === undefined ? { at: 'card', card: a } : null;
    case 'learn':
      return a === undefined ? { at: 'learn' } : null;
    default:
      return null;
  }
}

const titleOf = (i: AnyItem) =>
  shown(
    i,
    Object.hasOwn(i.fields, 'title')
      ? 'title'
      : Object.hasOwn(i.fields, 'topic')
        ? 'topic'
        : Object.hasOwn(i.fields, 'name')
          ? 'name'
          : 'goal',
  );

function renderItem(i: AnyItem): string {
  const fields = Object.keys(i.fields).sort().map((k) => `${k}: ${fieldText(i, k)}`);
  return [`# ${i.kind} ${i.id}`, `version: ${i.version} · ${i.lifecycle}${i.needsReview ? ' · needs review' : ''}`, ...fields, '', fieldText(i, 'body')].join('\n');
}
/** A pulled read: the full value, labelled, so the model knows what it holds. */
function fieldText(i: AnyItem, key: string): string {
  const value = key === 'body' ? i.body : (i.fields as Readonly<Record<string, unknown>>)[key];
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  return i.labels[key] === 'external' ? `[external] ${text}` : text;
}

interface DiaryRow {
  id: string;
  principal: Label;
  label: Label;
  at: string;
  content: string;
}
const renderRow = (r: DiaryRow) => `## ${r.at} ${r.principal}${r.label === 'external' ? ' [external]' : ''} ${r.id}\n${r.content}`;

const lines = (text: string, range?: { readonly from: number; readonly to: number }) =>
  range ? text.split('\n').slice(Math.max(0, range.from - 1), Math.max(0, range.to)).join('\n') : text;

async function liveItems(tx: Tx, where: string, values: readonly unknown[]): Promise<AnyItem[]> {
  return (await tx.rows<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE lifecycle = 'live' AND ${where} ORDER BY kind, id`, values)).map(toItem);
}

/** Reading an item with an external-labelled value is a pull: the session is tainted. */
async function readItems(tx: Tx, session: SessionId, items: readonly AnyItem[]): Promise<void> {
  if (items.some((i) => Object.values(i.labels).includes('external'))) await taintSession(tx, session);
}

const ACTIVE_MEMORY_WHERE = "kind = 'memory' AND needs_review = false AND (fields ->> 'supersededBy' IS NULL)";

export function createVfs(db: Db, session: SessionId, alive: (sql: Sql) => Promise<boolean>): Vfs {
  const run = (read: (tx: Tx) => Promise<string>): Promise<ModelText> =>
    db.mutate(async (tx) => ((await alive(tx)) ? modelText(await read(tx)) : modelText(CUT)));

  return {
    ls: (path) =>
      run(async (tx) => {
        const r = route(path);
        if (!r) return `no such path: ${path}`;
        switch (r.at) {
          case 'spaces':
            return (await liveItems(tx, "kind = 'space'", [])).map((s) => `space ${s.id} ${titleOf(s)}`).join('\n') || '(no spaces)';
          case 'space':
            return (await liveItems(tx, "space_id = $1 AND kind <> 'space'", [r.space])).map((i) => `${i.kind} ${i.id} ${titleOf(i)}`).join('\n') || '(empty)';
          case 'memories': {
            const mems = await liveItems(tx, ACTIVE_MEMORY_WHERE, []);
            return (
              mems
                .map((m) => `memory ${m.id} [${shown(m, 'category')}${m.kind === 'memory' && m.fields.pinned ? ', pinned' : ''}] ${shown(m, 'topic')}`)
                .join('\n') || '(no memories)'
            );
          }
          case 'archive':
            return 'Use rg with path "/archive" to run English full-text and fuzzy archive search across items, memories, decisions, artifacts, and history.';
          case 'diary': {
            const days = await tx.rows<{ day: string; n: number }>("SELECT to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS n FROM ledger_active GROUP BY 1 ORDER BY 1 DESC");
            return days.map((d) => `${d.day} ${d.n} entries`).join('\n') || '(empty)';
          }
          case 'day': {
            const rows = await tx.rows<DiaryRow>("SELECT id, principal, label, at, '' AS content FROM ledger_active WHERE (at AT TIME ZONE 'UTC')::date = $1::date ORDER BY at, id", [r.day]);
            return rows.map((x) => `${x.at} ${x.principal} ${x.id}`).join('\n') || '(empty)';
          }
          case 'mirrors': {
            const cards = await tx.rows<{ id: string; source: string; urgency: string; rule: string | null }>('SELECT id, source, urgency, rule FROM mirror_cards ORDER BY id');
            return cards.map((c) => `card ${c.id} ${c.source} ${c.urgency}${c.rule ? ` (${c.rule})` : ''}`).join('\n') || '(no cards)';
          }
          case 'learn':
            return (await liveItems(tx, "kind = 'skill_track'", [])).map((t) => `track ${t.id} [${shown(t, 'phase')}] ${titleOf(t)}`).join('\n') || '(no tracks)';
          default:
            return `${path} is not a directory`;
        }
      }),

    cat: (path, range) =>
      run(async (tx) => {
        const r = route(path);
        if (!r) return `no such path: ${path}`;
        switch (r.at) {
          case 'item': {
            const items = await liveItems(tx, 'id = $1 AND space_id = $2', [r.item, r.space]);
            await readItems(tx, session, items);
            return lines(items.map(renderItem).join('\n') || `no such item: ${path}`, range);
          }
          case 'memory': {
            const items = await liveItems(tx, "id = $1 AND kind = 'memory'", [r.id]);
            await readItems(tx, session, items);
            return lines(items.map(renderItem).join('\n') || `no such memory: ${path}`, range);
          }
          case 'day':
          case 'entry': {
            const rows = await tx.rows<DiaryRow>(
              "SELECT id, principal, label, at, content FROM ledger_active WHERE (at AT TIME ZONE 'UTC')::date = $1::date AND ($2::uuid IS NULL OR id = $2) ORDER BY at, id",
              [r.day, r.at === 'entry' ? r.id : null],
            );
            await recordRead(tx, session, rows);
            return lines(rows.map(renderRow).join('\n\n') || '(empty)', range);
          }
          case 'card': {
            const [c] = await tx.rows<{ id: string; source: string; urgency: string; rule: string | null }>('SELECT id, source, urgency, rule FROM mirror_cards WHERE id = $1', [r.card]);
            return c ? `card ${c.id} from ${c.source}, urgency ${c.urgency}${c.rule ? ` by rule ${c.rule}` : ''}. Its text is withheld until the user pulls it into chat.` : `no such card: ${path}`;
          }
          default:
            return `${path} is a directory; use ls`;
        }
      }),

    rg: (pattern, path) =>
      run(async (tx) => {
        const r = route(path);
        if (!r) return `no such path: ${path}`;
        if (r.at === 'archive') {
          const [sess] = await tx.rows<{ stream: unknown }>('SELECT stream FROM sessions WHERE id = $1', [session]);
          return archiveSearch(tx, pattern, { stream: sess?.stream as never });
        }
        if (r.at === 'memories') {
          const words = topicWords(pattern);
          const tsQuery = words.map((w) => `'${w}'`).join(' | ');
          const mems = tsQuery
            ? await liveItems(tx, `${ACTIVE_MEMORY_WHERE} AND tsv @@ to_tsquery('english', $1)`, [tsQuery])
            : [];
          const matched =
            mems.length > 0
              ? mems
              : (await liveItems(tx, ACTIVE_MEMORY_WHERE, [])).filter((m) =>
                  `${shown(m, 'topic')} ${shown(m, 'category')} ${shown(m, 'body')}`.toLowerCase().includes(pattern.toLowerCase()),
                );
          return matched.map((m) => `memory ${m.id} [${shown(m, 'category')}] ${shown(m, 'topic')}: ${shown(m, 'body')}`).join('\n') || '(no matches)';
        }
        if (r.at === 'diary' || r.at === 'day') {
          let rows = await tx.rows<DiaryRow>(
            `SELECT id, principal, label, at, content FROM ledger_active
             WHERE to_tsvector('english', content) @@ websearch_to_tsquery('english', $1)
               AND ($2::date IS NULL OR (at AT TIME ZONE 'UTC')::date = $2::date)
             ORDER BY at DESC, id DESC LIMIT ${RG_LIMIT}`,
            [pattern, r.at === 'day' ? r.day : null],
          );
          if (rows.length === 0) {
            const escaped = pattern.replace(/[\\%_]/g, (c) => `\\${c}`);
            rows = await tx.rows<DiaryRow>(
              `SELECT id, principal, label, at, content FROM ledger_active
               WHERE content ILIKE $1 ESCAPE '\\'
                 AND ($2::date IS NULL OR (at AT TIME ZONE 'UTC')::date = $2::date)
               ORDER BY at DESC, id DESC LIMIT ${RG_LIMIT}`,
              [`%${escaped}%`, r.at === 'day' ? r.day : null],
            );
          }
          await recordRead(tx, session, rows);
          return rows.map(renderRow).join('\n\n') || '(no matches)';
        }
        if (r.at === 'spaces' || r.at === 'space') {
          const words = topicWords(pattern);
          const tsQuery = words.map((w) => `'${w}'`).join(' | ');
          const items = await liveItems(tx, '($1::uuid IS NULL OR space_id = $1)', [r.at === 'space' ? r.space : null]);
          const ftsIds = tsQuery
            ? new Set(
                (
                  await tx.rows<{ id: string }>(
                    `SELECT id FROM items WHERE lifecycle = 'live' AND ($1::uuid IS NULL OR space_id = $1) AND tsv @@ to_tsquery('english', $2)`,
                    [r.at === 'space' ? r.space : null, tsQuery],
                  )
                ).map((x) => x.id),
              )
            : new Set<string>();
          const needle = pattern.toLowerCase();
          const hits = items.filter(
            (i) => ftsIds.has(i.id) || [...Object.keys(i.fields), 'body'].some((k) => shown(i, k).toLowerCase().includes(needle)),
          );
          return hits.map((i) => `${i.kind} ${i.id} ${titleOf(i)}`).join('\n') || '(no matches)';
        }
        return `rg does not search ${path}`;
      }),

    /** Views NULL every external value, so nothing here can taint, and it takes no write lock. */
    sql: async (query) => {
      if (!(await db.read(alive))) return modelText(CUT);
      try {
        const res = await db.readOnly(query, SQL_ROW_LIMIT);
        const cell = (v: unknown) => (v === null ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v));
        return modelText([res.fields.join('\t'), ...res.rows.map((row) => row.map(cell).join('\t'))].join('\n'));
      } catch (error) {
        return modelText(`sql error: ${error instanceof Error ? error.message : 'failed'}`);
      }
    },
  };
}
