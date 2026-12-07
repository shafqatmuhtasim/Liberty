import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, inject } from 'vitest';
import type { AnyItem, CardId, CommandId, DeviceId, ItemId, Outcome, Proposal, Receipt, StreamRef } from '@liberty/domain';
import { sealExternalText } from '@liberty/domain';
import type { ConnectorDef, ExternalDelta } from '@liberty/module-sdk';
import type { LibertyEngine, TurnTicket, UserPort } from '../index';
import { createEngine, migrate, mintDeviceAuth } from '../index';

export const cmd = () => randomUUID() as CommandId;

export interface Harness {
  readonly engine: LibertyEngine;
  readonly user: UserPort;
  readonly url: string;
  /** Superuser access to this test database, for asserting on raw rows. */
  q<R = Record<string, unknown>>(text: string, values?: readonly unknown[]): Promise<R[]>;
  say(text: string, stream?: StreamRef): Promise<TurnTicket>;
}

/** One fresh, migrated database per test file on the shared PG18 cluster. */
export function useEngine(): Harness {
  const admin = inject('pgAdminUrl');
  const name = `liberty_${randomUUID().replaceAll('-', '')}`;
  const url = admin.replace(/\/postgres$/, `/${name}`);
  let engine!: LibertyEngine;
  let pool!: pg.Pool;

  beforeAll(async () => {
    const c = new pg.Client({ connectionString: admin });
    await c.connect();
    await c.query(`CREATE DATABASE ${name}`);
    await c.end();
    await migrate({ url });
    await migrate({ url });
    engine = createEngine({ url }, []);
    pool = new pg.Pool({ connectionString: url });
  });
  afterAll(async () => {
    await engine?.close();
    await pool?.end();
  });

  const h: Harness = {
    get engine() {
      return engine;
    },
    get user() {
      return engine.user(mintDeviceAuth('test-pc' as DeviceId));
    },
    url,
    q: async (text, values = []) => (await pool.query({ text, values: [...values] })).rows,
    say: (text, stream = { stream: 'companion' }) => h.user.say(stream, { text, via: 'typed', clientMessageId: cmd() }),
  };
  return h;
}

export function committed(o: Outcome): Receipt {
  if (o.kind !== 'committed') throw new Error(`expected committed, got ${JSON.stringify(o)}`);
  return o.receipt;
}
export function proposed(o: Outcome): Proposal {
  if (o.kind !== 'proposed') throw new Error(`expected proposed, got ${JSON.stringify(o)}`);
  return o.proposal;
}

export async function itemOf<K extends string>(h: Harness, id: ItemId<K>): Promise<AnyItem> {
  const [r] = await h.q<{ id: string; kind: string; space_id: string | null; version: number; lifecycle: string; fields: object; body: string; labels: object; needs_review: boolean }>(
    'SELECT id, kind, space_id, version::int, lifecycle, fields, body, labels, needs_review FROM items WHERE id = $1',
    [id],
  );
  if (!r) throw new Error(`no item ${id}`);
  return { id: r.id, kind: r.kind, spaceId: r.space_id, version: r.version, lifecycle: r.lifecycle, fields: r.fields, body: r.body, labels: r.labels, needsReview: r.needs_review } as unknown as AnyItem;
}

export const delta = (externalId: string, text: string, extra: Partial<ExternalDelta> = {}): ExternalDelta => ({
  externalId,
  revision: '1',
  routeKey: 'inbox',
  sender: sealExternalText('stranger@example.com'),
  subject: sealExternalText(`Re: ${text}`),
  raw: sealExternalText(text),
  facts: { mentionsMe: false, senderLists: [], tags: [], text: sealExternalText(text), deadline: null, awaitingMe: false },
  event: null,
  deleted: false,
  ...extra,
});

export const gmail: ConnectorDef = {
  id: 'gmail' as ConnectorDef['id'],
  sync: async () => ({ deltas: [], cursor: '' }),
  urgencyRules: [{ name: 'urgent word', when: { is: 'keyword_any', words: ['urgent'] }, urgency: 'now' }],
  spaceMapping: () => new Map(),
};

export async function ingestCard(h: Harness, externalId: string, text: string): Promise<CardId> {
  const port = h.engine.connector(gmail);
  await port.ingest([delta(externalId, text)], `cursor-${Date.now()}`);
  const [row] = await h.q<{ id: CardId }>('SELECT id FROM mirror_cards WHERE external_id = $1', [externalId]);
  if (!row) throw new Error('card not ingested');
  await port.attachSummary(row.id, sealExternalText(text));
  return row.id;
}

