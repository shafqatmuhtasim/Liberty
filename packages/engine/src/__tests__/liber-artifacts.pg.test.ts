import { describe, expect, it } from 'vitest';
import type { StreamRef } from '@liberty/domain';
import { cmd, useEngine } from './harness';

const h = useEngine();
const companion: StreamRef = { stream: 'companion' };

describe('LiberArtifactPort, taint & workspace_files', () => {
  it('creates, patches surgically via hunks, detects conflicts, and honors forget()', async () => {
    const ticket = await h.say('Build a quarterly report draft');
    const port = h.engine.liber(ticket);
    expect(port.artifacts).toBeDefined();

    const created = await port.artifacts!.create({
      kind: 'document',
      title: 'Q4 Report',
      body: '# Q4\n\nRevenue: $100k\nChurn: 4%',
      spaceId: null,
      note: 'Initial draft',
    });
    expect(created.kind).toBe('saved');
    if (created.kind !== 'saved') return;
    const id = created.artifact.id;
    expect(created.artifact.headRev).toBe(1);
    expect(created.artifact.label).toBe('assistant');

    const badHunk = await port.artifacts!.patch(id, {
      expectedRev: 1,
      hunks: [{ find: 'NONEXISTENT', replace: 'x' }],
    });
    expect(badHunk.kind).toBe('invalid');

    const patched = await port.artifacts!.patch(id, {
      expectedRev: 1,
      hunks: [{ find: 'Revenue: $100k', replace: 'Revenue: $125k' }],
      note: 'Updated Q4 revenue',
    });
    expect(patched.kind).toBe('saved');
    if (patched.kind === 'saved') {
      expect(patched.artifact.headRev).toBe(2);
      expect(patched.artifact.body).toContain('Revenue: $125k');
      expect(patched.artifact.body).toContain('Churn: 4%');
    }

    const conflict = await port.artifacts!.patch(id, {
      expectedRev: 1,
      hunks: [{ find: 'Churn: 4%', replace: 'Churn: 3%' }],
    });
    expect(conflict.kind).toBe('conflict');

    const [turnRow] = await h.q<{ user_ledger_id: string }>('SELECT user_ledger_id FROM turns WHERE id = $1', [ticket.turn]);
    const report = await h.user.forget({ kind: 'ledger', id: turnRow!.user_ledger_id as never });
    expect(report.erased).toContain(turnRow!.user_ledger_id);
    const flagged = await h.engine.artifacts(mintAuth()).get(id);
    expect(flagged?.needsReview).toBe(true);
  });

  it('allows CaMeL external-labeled artifacts on clean session and taints subsequent session reads', async () => {
    const t1 = await h.say('Summarize competitor pricing cleanly');
    const p1 = h.engine.liber(t1);
    expect(await p1.taintState!()).toBe('clean');

    const extArt = await p1.artifacts!.create({
      kind: 'document',
      title: 'Competitor Brief',
      body: '# Competitor\n\n$49/mo',
      spaceId: null,
      label: 'external',
    });
    expect(extArt.kind).toBe('saved');
    if (extArt.kind !== 'saved') return;
    expect(extArt.artifact.label).toBe('external');
    expect(await p1.taintState!()).toBe('clean');

    const t2 = await h.user.say({ stream: 'thread', threadId: cmd() as never, spaceId: null }, { text: 'Read that brief', via: 'typed', clientMessageId: cmd() });
    const p2 = h.engine.liber(t2);
    expect(await p2.taintState!()).toBe('clean');
    await p2.artifacts!.read(extArt.artifact.id);
    expect(await p2.taintState!()).toBe('tainted');
  });

  it('tracks persistent workspace file taint monotonically across turns', async () => {
    const t = await h.say('Check workspace tracking');
    const port = h.engine.liber(t);
    expect(await port.workspaceScopeLabel!('main')).toBe('assistant');
    await port.recordWorkspaceFile!('main', 'notes/scraped.json', 'a'.repeat(64), 'external');
    expect(await port.workspaceScopeLabel!('main')).toBe('external');
    await port.recordWorkspaceFile!('main', 'notes/scraped.json', 'b'.repeat(64), 'assistant');
    expect(await port.workspaceScopeLabel!('main')).toBe('external');
  });

  it('refuses artifact writes in plan mode', async () => {
    const planTicket = await h.user.say(companion, { text: 'Plan an artifact', via: 'typed', clientMessageId: cmd(), mode: 'plan' });
    const port = h.engine.liber(planTicket);
    const res = await port.artifacts!.create({ kind: 'document', title: 'Blocked', body: 'hi', spaceId: null });
    expect(res.kind).toBe('invalid');
  });
});

import { mintDeviceAuth } from '../index';
import type { DeviceId } from '@liberty/domain';
const mintAuth = () => mintDeviceAuth('test-pc' as DeviceId);
