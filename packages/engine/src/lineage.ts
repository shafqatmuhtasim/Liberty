import type { CardId, LedgerId, SessionId, SourceRef } from '@liberty/domain';
import type { Sql, Tx } from './db/pool';

declare const rootsTag: unique symbol;
/** Source ids already flattened to roots. Only `resolveRoots` and `rootsOf` mint it; only it reaches `derives`. */
export type RootSources = { readonly ledger: readonly LedgerId[]; readonly cards: readonly CardId[]; readonly [rootsTag]: true };

const roots = (ledger: Iterable<string>, cards: Iterable<string>): RootSources =>
  ({ ledger: [...new Set(ledger)].sort(), cards: [...new Set(cards)].sort() }) as unknown as RootSources;

export const NO_ROOTS = roots([], []);
/** A pulled card's ledger row hangs off the card itself. */
export const cardRoots = (card: CardId): RootSources => roots([], [card]);

const NGRAM = 4;
const SCAN_ROWS = 200;

function ngrams(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  const out = new Set<string>();
  for (let i = 0; i + NGRAM <= words.length; i++) out.add(words.slice(i, i + NGRAM).join(' '));
  return out;
}

interface Edge {
  root_ledger_id: string | null;
  root_card_id: string | null;
}

/**
 * closure = cited rows ∪ the turn's prompting row ∪ every external row the session read ∪ session
 * rows sharing a word 4-gram with the written text. A ledger cite brings its own edges too, which
 * keeps every edge set transitively closed, so forget() finds all descendants in one hop.
 */
export async function resolveRoots(
  tx: Tx,
  input: { readonly cites: readonly SourceRef[]; readonly prompt: LedgerId | null; readonly session: SessionId; readonly writtenText: string },
  strict: boolean,
): Promise<RootSources | 'source_forgotten'> {
  const ledger = new Set<string>();
  const cards = new Set<string>();
  const cited = input.cites.filter((c) => c.kind === 'ledger').map((c) => c.id as string);
  if (input.prompt) cited.push(input.prompt);
  const citedCards = input.cites.filter((c) => c.kind === 'card').map((c) => c.id as string);
  const citedItems = input.cites.filter((c) => c.kind === 'item').map((c) => c.id as string);

  const liveLedger = await tx.rows<{ id: string }>('SELECT id FROM ledger_active WHERE id = ANY($1::uuid[]) FOR KEY SHARE', [cited]);
  const liveCards = await tx.rows<{ id: string }>('SELECT id FROM mirror_cards WHERE id = ANY($1::uuid[]) FOR KEY SHARE', [citedCards]);
  const liveItems = await tx.rows<{ id: string }>('SELECT id FROM items WHERE id = ANY($1::uuid[])', [citedItems]);
  const allLive = liveLedger.length === new Set(cited).size && liveCards.length === new Set(citedCards).size && liveItems.length === new Set(citedItems).size;
  if (strict && !allLive) return 'source_forgotten';

  for (const r of liveLedger) ledger.add(r.id);
  for (const r of liveCards) cards.add(r.id);
  const edges = await tx.rows<Edge>(
    `SELECT root_ledger_id, root_card_id FROM derives
     WHERE (child_kind = 'ledger' AND child_id = ANY($1::uuid[])) OR (child_kind = 'item' AND child_id = ANY($2::uuid[]))`,
    [[...ledger], liveItems.map((r) => r.id)],
  );
  const external = await tx.rows<Edge & { id: string }>(
    `SELECT l.id, d.root_ledger_id, d.root_card_id FROM session_reads r
     JOIN ledger_active l ON l.id = r.ledger_id AND l.label = 'external'
     LEFT JOIN derives d ON d.child_kind = 'ledger' AND d.child_id = l.id
     WHERE r.session_id = $1`,
    [input.session],
  );
  for (const e of [...edges, ...external]) {
    if (e.root_ledger_id) ledger.add(e.root_ledger_id);
    if (e.root_card_id) cards.add(e.root_card_id);
  }
  for (const e of external) ledger.add(e.id);

  const written = ngrams(input.writtenText);
  if (written.size > 0) {
    const recent = await tx.rows<{ id: string; content: string }>(
      'SELECT id, content FROM ledger_active WHERE session_id = $1 ORDER BY at DESC, id DESC LIMIT $2',
      [input.session, SCAN_ROWS],
    );
    for (const r of recent) if ([...ngrams(r.content)].some((g) => written.has(g))) ledger.add(r.id);
  }
  return roots(ledger, cards);
}

export async function rootsOf(sql: Sql, childKind: 'item' | 'proposal' | 'ledger', childId: string): Promise<RootSources> {
  const edges = await sql.rows<Edge>('SELECT root_ledger_id, root_card_id FROM derives WHERE child_kind = $1 AND child_id = $2', [childKind, childId]);
  return roots(
    edges.flatMap((e) => (e.root_ledger_id ? [e.root_ledger_id] : [])),
    edges.flatMap((e) => (e.root_card_id ? [e.root_card_id] : [])),
  );
}

export async function writeDerives(tx: Tx, childKind: 'item' | 'proposal' | 'ledger' | 'artifact' | 'epoch_handoff', childId: string, r: RootSources): Promise<void> {
  if (r.ledger.length > 0) {
    await tx.rows(
      `INSERT INTO derives (child_kind, child_id, root_ledger_id) SELECT $1, $2, unnest($3::uuid[])
       ON CONFLICT (child_kind, child_id, root_ledger_id) WHERE root_ledger_id IS NOT NULL DO NOTHING`,
      [childKind, childId, r.ledger],
    );
  }
  if (r.cards.length > 0) {
    await tx.rows(
      `INSERT INTO derives (child_kind, child_id, root_card_id) SELECT $1, $2, unnest($3::uuid[])
       ON CONFLICT (child_kind, child_id, root_card_id) WHERE root_card_id IS NOT NULL DO NOTHING`,
      [childKind, childId, r.cards],
    );
  }
}

/** Text a write carries, for the n-gram guard. */
export function writtenText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || typeof value !== 'object') return '';
  return Object.values(value).map(writtenText).filter((s) => s !== '').join(' ');
}
