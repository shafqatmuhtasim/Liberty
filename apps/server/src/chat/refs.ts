/**
 * Turns the owner's `@` picks into read-only reference text for one turn. Each pick is looked up by id on the server;
 * one that is missing, waiting for review or (for a connector) not connected is left out without saying why. Nothing
 * here changes the owner's message, and external material is either withheld or reported so the session gets tainted.
 */
import type { AnyItem, ChatRef, Item, LedgerId, LedgerMessage, StateVersion, ThreadSummary } from '@liberty/domain';
import type { ArtifactsPort, TurnReference, UserPort } from '@liberty/engine';
import type { ConnectorStatus } from '../desktop';

export interface RefSources {
  readonly user: Pick<UserPort, 'changes' | 'threads' | 'history' | 'cards'>;
  /** Absent when the Library is not mounted; artifact picks then resolve to nothing. */
  readonly artifacts?: Pick<ArtifactsPort, 'get'>;
  readonly connectors: readonly ConnectorStatus[];
}

export interface ResolvedRefs {
  /** Empty when nothing resolved. */
  readonly text: string;
  readonly reference: TurnReference;
}

interface Block {
  readonly heading: string;
  readonly lines: readonly string[];
  readonly external?: boolean;
  readonly reads?: readonly LedgerId[];
}

const MAX_TASKS = 12;
const MAX_MESSAGES = 6;
const MAX_MESSAGE_CHARS = 400;
const MAX_SNIPPET_CHARS = 1_500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WITHHELD = '[external text withheld]';

const clip = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
const oneLine = (text: string): string => clip(text.replace(/\s+/g, ' ').trim(), 200);

/** Stored values follow the brief's rule: an external-labelled field is named, never repeated. */
const fieldOf = (item: AnyItem, key: 'name' | 'title', value: string): string => (item.labels[key] === 'external' ? WITHHELD : oneLine(value));
const usable = (item: AnyItem): boolean => item.lifecycle === 'live' && !item.needsReview;

function spaceBlock(ref: ChatRef, items: readonly AnyItem[]): Block | null {
  const space = items.find((i): i is Item<'space'> => i.kind === 'space' && i.id === ref.id && usable(i));
  if (!space) return null;
  const open = items.filter(
    (i): i is Item<'task'> => i.kind === 'task' && i.spaceId === space.id && usable(i) && (i.fields.state === 'todo' || i.fields.state === 'doing'),
  );
  const tasks = open
    .toSorted((a, b) => Number(b.fields.state === 'doing') - Number(a.fields.state === 'doing') || (a.fields.due ?? '9999').localeCompare(b.fields.due ?? '9999'))
    .slice(0, MAX_TASKS)
    .map((t) => `- [${t.fields.state}] ${fieldOf(t, 'title', t.fields.title)}${t.fields.due ? ` (due ${t.fields.due})` : ''}`);
  return { heading: `Space ${space.id}: ${fieldOf(space, 'name', space.fields.name)}`, lines: [`Open tasks: ${String(open.length)}`, ...tasks] };
}

async function artifactBlock(ref: ChatRef, artifacts: RefSources['artifacts']): Promise<Block | null> {
  if (!artifacts || !UUID.test(ref.id)) return null;
  const found = await artifacts.get(ref.id);
  if (!found || found.needsReview) return null;
  const external = found.label === 'external';
  return {
    heading: `Library ${found.kind} ${found.id}${external ? ' [external]' : ''}: ${oneLine(found.title)}`,
    lines: clip(found.body, MAX_SNIPPET_CHARS).split('\n'),
    external,
  };
}

const spoken = (message: LedgerMessage): string => message.parts.flatMap((p) => (p.part === 'text' ? [p.text] : [])).join(' ');

async function threadBlock(ref: ChatRef, threads: readonly ThreadSummary[], user: RefSources['user']): Promise<Block | null> {
  const thread = threads.find((t) => t.key === ref.id || t.key === `thread:${ref.id}`);
  if (!thread) return null;
  const recent = (await user.history(thread.stream, null)).slice(-MAX_MESSAGES).filter((m) => spoken(m).trim() !== '');
  return {
    heading: `Conversation ${thread.key}: ${thread.title === null ? 'untitled' : oneLine(thread.title)}`,
    lines: recent.map((m) => `${m.principal}${m.label === 'external' ? ' [external]' : ''}: ${clip(spoken(m).replace(/\s+/g, ' '), MAX_MESSAGE_CHARS)}`),
    external: recent.some((m) => m.label === 'external'),
    reads: recent.map((m) => m.id),
  };
}

/** Counts and times only. Card senders, subjects and summaries stay withheld until the owner pulls one into chat. */
async function connectorBlock(ref: ChatRef, sources: RefSources): Promise<Block | null> {
  const status = sources.connectors.find((s) => s.id === ref.id && s.mode === 'live');
  if (!status) return null;
  const count = (await sources.user.cards()).filter((card) => card.source === status.id).length;
  return { heading: `Connector ${status.id}: connected`, lines: [`Last synced: ${status.lastSyncAt ?? 'not yet'}`, `Items in the inbox: ${String(count)}`] };
}

/** Every content line is quoted, so stored text can never pass for a heading or for the owner speaking. */
const render = (block: Block, ordinals: readonly number[]): string => {
  const tag = ordinals.map((n) => `[ref:${String(n)}]`).join(' ');
  return [`### ${tag} ${block.heading}`, ...block.lines.map((line) => `> ${line}`)].join('\n');
};

export async function resolveRefs(refs: readonly ChatRef[], sources: RefSources): Promise<ResolvedRefs> {
  const pickedMap = new Map<string, { readonly ref: ChatRef; readonly ordinals: number[] }>();
  refs.forEach((ref, index) => {
    const key = `${ref.kind}:${ref.id}`;
    const existing = pickedMap.get(key);
    if (existing) existing.ordinals.push(index + 1);
    else pickedMap.set(key, { ref, ordinals: [index + 1] });
  });
  const picked = [...pickedMap.values()];
  const has = (kind: ChatRef['kind']) => picked.some((entry) => entry.ref.kind === kind);
  const items = has('space') ? (await sources.user.changes(0 as StateVersion)).upserts.flatMap((e) => (e.e === 'item' ? [e.v] : [])) : [];
  const threads = has('thread') ? await sources.user.threads() : [];
  const lookup: Readonly<Record<ChatRef['kind'], (ref: ChatRef) => Block | null | Promise<Block | null>>> = {
    space: (ref) => spaceBlock(ref, items),
    artifact: (ref) => artifactBlock(ref, sources.artifacts),
    thread: (ref) => threadBlock(ref, threads, sources.user),
    connector: (ref) => connectorBlock(ref, sources),
  };
  const rendered: string[] = [];
  const blocks: Block[] = [];
  for (const entry of picked) {
    const block = await lookup[entry.ref.kind](entry.ref);
    if (!block) continue;
    blocks.push(block);
    rendered.push(render(block, entry.ordinals));
  }
  return {
    text: rendered.join('\n\n'),
    reference: { external: blocks.some((b) => b.external === true), reads: blocks.flatMap((b) => b.reads ?? []) },
  };
}
