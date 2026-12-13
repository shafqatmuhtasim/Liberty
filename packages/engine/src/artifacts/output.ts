import { unsealExternalText, validateBody } from '@liberty/domain';
import { uuidv5 } from '../codec';
import type { Tx } from '../db/pool';
import { insertFile } from './files';
import type { JobOutputStore, JobPublication } from '../job-ports';
import { isUuid } from './links';
import { sourcesFromMarkdown } from './sources';
import type { ArtifactRow } from './store';
import { appendRevision, insertArtifact, isTombstoned, loadRow, revisionWithKey } from './store';

/** Fixed namespace: the same job always names the same output, so a replay can never make a second one. */
const NAMESPACE = '6f1c2b8a-4d3e-5a79-9c0b-2a7e41d5b3c8';

/** Thrown inside the publishing transaction, so the job result and the output are both rolled back and the step retries. */
export class OutputRejected extends Error {}

const clipTitle = (title: string): string => title.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Untitled output';

interface Words {
  readonly title: string;
  readonly body: string;
}

function wordsOf(pub: JobPublication): Words {
  const words = { title: clipTitle(unsealExternalText(pub.title)), body: unsealExternalText(pub.body) };
  const verdict = validateBody(pub.format, words.body);
  if (!verdict.ok) throw new OutputRejected(verdict.error);
  return words;
}

/**
 * Only a research brief's list is written by the executor from pages it fetched. In any other job's words the same
 * Markdown is a model's claim, so it is never saved as evidence.
 */
const evidenceOf = (pub: JobPublication, words: Words) => (pub.kind === 'research' && pub.format === 'document' ? sourcesFromMarkdown(words.body) : []);

/** Lineage: the output hangs off the messages that asked for it, so forgetting one flags the output for review. */
async function deriveFromInputs(tx: Tx, id: string, jobId: string): Promise<void> {
  await tx.rows(
    `INSERT INTO derives (child_kind, child_id, root_ledger_id)
     SELECT 'artifact', $1, ledger_id FROM job_inputs WHERE job_id = $2 AND ledger_id IS NOT NULL
     ON CONFLICT (child_kind, child_id, root_ledger_id) WHERE root_ledger_id IS NOT NULL DO NOTHING`,
    [id, jobId],
  );
}

async function revise(tx: Tx, row: ArtifactRow, pub: JobPublication, words: Words): Promise<string> {
  if (row.kind !== pub.format) throw new OutputRejected('The step changed the format of an existing output.');
  const key = `job:${pub.jobId}:${String(pub.revision)}`;
  if (!(await revisionWithKey(tx, row.id, key))) {
    await appendRevision(tx, row, {
      ...words,
      author: 'assistant',
      label: 'external',
      sources: evidenceOf(pub, words),
      note: 'Revised by background work',
      revisionKey: key,
      stream: pub.stream,
    });
  }
  await deriveFromInputs(tx, row.id, pub.jobId);
  return row.id;
}

async function create(tx: Tx, pub: JobPublication, words: Words): Promise<string> {
  const id = uuidv5(NAMESPACE, `job:${pub.jobId}`);
  if (await isTombstoned(tx, id)) throw new OutputRejected('This output was deleted and is not recreated.');
  if (!(await loadRow(tx, id))) {
    await insertArtifact(tx, {
      ...words,
      id,
      kind: pub.format,
      spaceId: pub.spaceId,
      origin: 'job',
      jobId: pub.jobId,
      author: 'assistant',
      label: 'external',
      sources: evidenceOf(pub, words),
      stream: pub.stream,
    });
  }
  await deriveFromInputs(tx, id, pub.jobId);
  return id;
}

/** An existing output the step named, or null when it was deleted meanwhile and the words should be kept as a new output. */
async function claimed(tx: Tx, id: string | null): Promise<ArtifactRow | null> {
  if (id === null) return null;
  if (!isUuid(id)) throw new OutputRejected('The step named an output that does not exist.');
  const row = await loadRow(tx, id, true);
  if (row) return row;
  if (await isTombstoned(tx, id)) return null;
  throw new OutputRejected('The step named an output that does not exist.');
}

async function persist(tx: Tx, pub: JobPublication): Promise<{ readonly artifactId: string }> {
  const words = wordsOf(pub);
  const row = await claimed(tx, pub.artifactId);
  if (pub.expectedRevision !== undefined && (!row || row.head_rev !== pub.expectedRevision || row.lifecycle !== 'live' || row.needs_review)) {
    throw new OutputRejected('Artifact conflict: reopen the current revision before trying again.');
  }
  const artifactId = row ? await revise(tx, row, pub, words) : await create(tx, pub, words);
  if (pub.scriptRecord) {
    const saved = await insertFile(tx, artifactId, { name: `script-${pub.jobId}.json`, mime: 'application/json', data: Buffer.from(pub.scriptRecord) });
    if (saved.kind !== 'saved') throw new OutputRejected('error' in saved ? saved.error : 'Output unavailable');
  }
  return { artifactId };
}

/**
 * Saves each published result as a Library output inside the publishing transaction. The output id comes from the job,
 * the words are labeled external, and a named existing output gets a new revision instead of a copy.
 */
export function createJobOutputStore(): JobOutputStore {
  return { persist };
}
