import type { Db, Tx } from '../db/pool';
import type { DeviceAuth } from '../ports';
import { artifactsPort } from './port';
import type { ArtifactsPort } from './types';

export interface ArtifactsService {
  /** What an authenticated device may do with Library outputs. */
  (auth: DeviceAuth): ArtifactsPort;
}

export function createArtifacts(db: Db, assertAuth: (auth: DeviceAuth) => void): ArtifactsService {
  const port = artifactsPort(db);
  return (auth) => {
    assertAuth(auth);
    return port;
  };
}

/** Marks every output made from a forgotten message for review. The words stay; the owner decides. */
export async function flagForgottenArtifacts(tx: Tx, rootLedgerIds: readonly string[]): Promise<void> {
  if (rootLedgerIds.length === 0) return;
  await tx.rows(
    `UPDATE artifacts SET needs_review = true
     WHERE id IN (SELECT child_id FROM derives WHERE child_kind = 'artifact' AND root_ledger_id = ANY($1::uuid[]))`,
    [rootLedgerIds],
  );
}

export { createJobOutputStore, OutputRejected } from './output';
export { artifactLink } from './links';
export { normalizeSources, sourcesFromMarkdown } from './sources';
export type * from './types';
