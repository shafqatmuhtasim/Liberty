import type { AnyOp, CommandId, Instant, IsoDate, NonEmpty, SpaceId, StateVersion } from '@liberty/domain';
import { create, instantFromMs, isSkillGraph, newItemId, parseSkillGraph } from '@liberty/domain';
import type { UserPort } from '@liberty/engine';

/** Fixed, so two servers booting at once replay one command instead of seeding twice. */
export const SEED_COMMAND_ID = '5eed5eed-0000-4000-8000-000000000001' as CommandId;

const localDate = (d: Date): IsoDate => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` as IsoDate;
const plusDays = (d: Date, n: number) => localDate(new Date(d.getTime() + n * 86_400_000));

const RUST_GRAPH = {
  subskills: [
    { id: 'ownership', name: 'Ownership & moves' },
    { id: 'borrowing', name: 'Shared & mutable borrows' },
    { id: 'lifetimes', name: 'Lifetimes' },
    { id: 'smart_pointers', name: 'Box, Rc & RefCell' },
  ],
  edges: [
    { from: 'ownership', to: 'borrowing', encompass: 0.6 },
    { from: 'borrowing', to: 'lifetimes', encompass: 0.5 },
    { from: 'ownership', to: 'smart_pointers', encompass: 0.4 },
    { from: 'borrowing', to: 'smart_pointers', encompass: 0.3 },
  ],
};

/** Each space opens on its own task board. */
function space(name: string, accentHue: number, texture: 'plain' | 'grain' | 'dither' | 'glass' | 'gradient') {
  const id = newItemId<'space'>();
  const layout = [{ block: 'task_board', slot: 'main', order: 0, params: { spaceId: id } }] as const;
  return { op: 'create', kind: 'space', id, spaceId: null, fields: { name, accentHue, texture, icon: null, effect: null, layout }, body: '' } as const satisfies AnyOp;
}

function task(spaceId: SpaceId, title: string, state: 'todo' | 'doing', due: IsoDate | null, size: 'micro' | 'normal' = 'normal') {
  return create('task', spaceId, { title, state, size, due, parent: null });
}

/** First boot only: a no-op whenever any live space exists. */
export async function seedInitialData(user: UserPort, now: Date = new Date()): Promise<'seeded' | 'skipped'> {
  const delta = await user.changes(0 as StateVersion);
  if (delta.upserts.some((e) => e.e === 'item' && e.v.kind === 'space' && e.v.lifecycle === 'live')) return 'skipped';

  const zitemaker = space('Zitemaker', 265, 'grain');
  const minecraft = space('Minecraft', 135, 'dither');
  const startup = space('Startup', 28, 'gradient');
  const life = space('Life', 205, 'plain');

  const tasks = [
    task(zitemaker.id, 'Ship the template gallery', 'doing', plusDays(now, 1)),
    task(zitemaker.id, 'Fix the PDF export bug', 'todo', localDate(now)),
    task(minecraft.id, 'Finish the redstone item sorter', 'todo', plusDays(now, 3)),
    task(startup.id, 'Write the investor update', 'todo', plusDays(now, 2)),
    task(startup.id, 'Call three beta users', 'todo', null),
    task(life.id, 'Book the dentist appointment', 'todo', null, 'micro'),
  ] as const;

  const habits = ['Sleep by 11:30 PM', 'Deep work block', 'Walk outside'].map((title) => create('habit', life.id, { title, direction: 'build', perWeek: 7 }));
  const plan = create('day_plan', null, { on: localDate(now), priorities: [tasks[0].id, tasks[1].id, tasks[3].id] as const });

  const graph = parseSkillGraph(RUST_GRAPH);
  if (!isSkillGraph(graph)) throw new Error(`seed skill graph is invalid: ${graph.join('; ')}`);
  const track = create('skill_track', null, { goal: 'Rust Ownership & Borrowing', graph, phase: 'diagnosing' });
  const slots = create('learn_slots', null, { first: track.id, second: null });

  const ops: NonEmpty<AnyOp> = [zitemaker, minecraft, startup, life, ...tasks, ...habits, plan, track, slots];
  const outcome = await user.submit({ commandId: SEED_COMMAND_ID, ops });
  if (outcome.kind !== 'committed') throw new Error(`seeding failed: ${JSON.stringify(outcome)}`);
  return 'seeded';
}

export const WORKBENCH_SEED_COMMAND_ID = '5eed5eed-0000-4000-8000-000000000002' as CommandId;

const SYSTEMS_GRAPH = {
  subskills: [
    { id: 'clocks', name: 'Logical Clocks & Lamport Timestamps' },
    { id: 'replication', name: 'Leader-Follower Replication' },
    { id: 'quorums', name: 'Read/Write Quorums & Sloppy Quorums' },
    { id: 'raft_election', name: 'Raft Leader Election & Split Votes' },
    { id: 'raft_log', name: 'Log Replication & Safety Property' },
    { id: 'linearizability', name: 'Linearizability vs Serializability' },
    { id: 'partition_proof', name: 'Network Partition Capstone Proof' },
  ],
  edges: [
    { from: 'clocks', to: 'replication', encompass: 0.45 },
    { from: 'replication', to: 'quorums', encompass: 0.55 },
    { from: 'replication', to: 'raft_election', encompass: 0.6 },
    { from: 'raft_election', to: 'raft_log', encompass: 0.7 },
    { from: 'quorums', to: 'linearizability', encompass: 0.5 },
    { from: 'raft_log', to: 'linearizability', encompass: 0.6 },
    { from: 'linearizability', to: 'partition_proof', encompass: 0.75 },
    { from: 'raft_log', to: 'partition_proof', encompass: 0.65 },
  ],
};

function atTime(base: Date, hour: number, minute: number): Instant {
  const d = new Date(base);
  d.setHours(hour, minute, 0, 0);
  return instantFromMs(d.getTime());
}

/**
 * Enriches an existing workspace once with starter Markdown Docs, Decisions (ADRs), People,
 * Curiosities, Today Timeline events, and a second multi-tier Mastery Track so every tab feels alive.
 */
export async function seedRichWorkbenchData(user: UserPort, now: Date = new Date()): Promise<'seeded' | 'skipped'> {
  const delta = await user.changes(0 as StateVersion);
  const liveItems = delta.upserts.flatMap((e) => (e.e === 'item' && e.v.lifecycle === 'live' ? [e.v] : []));
  if (liveItems.some((i) => i.kind === 'note' || i.kind === 'decision' || i.kind === 'event')) return 'skipped';

  const byName = new Map<string, SpaceId>();
  for (const item of liveItems) {
    if (item.kind === 'space') byName.set(item.fields.name.toLowerCase(), item.id);
  }
  const zitemaker = byName.get('zitemaker') ?? null;
  const minecraft = byName.get('minecraft') ?? null;
  const startup = byName.get('startup') ?? null;
  const life = byName.get('life') ?? null;
  if (!zitemaker || !minecraft || !startup || !life) return 'skipped';

  const ops: AnyOp[] = [
    create(
      'note',
      zitemaker,
      { title: 'Template Gallery Architecture Spec' },
      `# Template Gallery v2\n\n## Goal\nLet creators browse, preview, and fork production-ready site templates in under 3 seconds without leaving the editor.\n\n## Key Constraints\n- Zero layout shift on preview cards (16:10 locked aspect ratio)\n- Deterministic thumbnail generation via headless Chromium worker\n- Clean token swap so brand accent applies live on hover\n\n## Open Questions\n- Should paid marketplace templates unlock per-site or per-account?\n- How aggressively should we cache compiled CSS chunks at the edge?`,
    ),
    create(
      'note',
      zitemaker,
      { title: 'PDF Export Pipeline Postmortem' },
      `# PDF Export Bug Notes\n\n## Root Cause\nPrint stylesheet collided with Tailwind container queries when a section used \`@container\` width breakpoints.\n\n## Fix Plan\n1. Force explicit \`1200px\` print viewport in Chromium renderer\n2. Inline custom font subsets before invoking \`page.pdf()\`\n3. Add golden screenshot diff test in CI`,
    ),
    create(
      'decision',
      zitemaker,
      {
        title: 'Use server-rendered preview snapshots instead of live iframes in gallery grid',
        state: 'decided',
        choice: 'Pre-rendered WebP snapshots at 2x DPI with instant iframe upgrade on click',
        rejected: ['Live embedded iframes on every card (too heavy on RAM)', 'Static hand-drawn mockups (drifts from real templates)'],
      },
      'Measured 14x faster initial scroll and 80% lower memory overhead across 24 templates.',
    ),
    create('person', zitemaker, { name: 'Maya Chen', role: 'Design Partner · Brightlane' }, 'Prefers crisp Loom walkthroughs before major template drops.'),
    create('curiosity', zitemaker, { title: 'CSS Subgrid & Container Query Layout Patterns', url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_containment/Container_queries' }),

    create(
      'note',
      minecraft,
      { title: 'Paper 1.21.4 Chunk-Safe Economy Design' },
      `# Async Economy Ledger\n\n## Invariants\n- Never perform JDBC queries on the main tick thread\n- Queue balance transfers in an atomic lock-free ring buffer\n- Flush write-ahead journal every 40 ticks with graceful shutdown drain`,
    ),
    create(
      'decision',
      minecraft,
      {
        title: 'Target Paper 1.21.4 + Folia region scheduler from v2.0 onward',
        state: 'open',
        choice: null,
        rejected: ['Legacy Spigot 1.16 compatibility shim'],
      },
      'Evaluating whether Folia regionized threading is worth dropping Spigot 1.19 support.',
    ),
    create('person', minecraft, { name: 'Kieran Voss', role: 'Server Network Admin' }, 'Runs a 400-player survival server; great beta tester for release candidates.'),

    create(
      'note',
      startup,
      { title: 'Q4 Investor Update Draft' },
      `# Q4 Update — Momentum & Focus\n\n## Highlights\n- Shipped core template engine + live customizer\n- Cut P95 publish time from 6.4s down to 1.1s\n- 3 design partners actively migrating client portfolios\n\n## Next 30 Days\n- Close PDF export reliability\n- Launch public template gallery\n- Convert 5 beta teams to annual plans`,
    ),
    create(
      'decision',
      startup,
      {
        title: 'Price Zitemaker Pro at $29/mo flat rather than usage-metered credits',
        state: 'decided',
        choice: '$29/mo flat Pro tier with generous publish limits + $99/mo Studio',
        rejected: ['Credit-metered exports (creates friction right before the aha moment)'],
      },
      'Beta interviews unanimously flagged credit anxiety as a blocker to experimenting.',
    ),
    create('person', startup, { name: 'Elena Alvarez', role: 'Partner · Northbeam VC' }, 'Monthly sync on first Tuesday; values crisp retention numbers.'),

    create(
      'note',
      life,
      { title: 'Weekly Reset Protocol' },
      `# Sunday Evening Reset\n\n1. Clear desktop & Downloads folder\n2. Review all 4 Spaces and archive finished work\n3. Pick the top 3 needle-movers for Monday morning\n4. Arm Bedtime Lockdown by 11:30 PM`,
    ),

    // Today Timeline Events
    create('event', zitemaker, { title: 'Deep Build: Template Gallery & PDF Export', start: atTime(now, 9, 30), minutes: 90, flex: 'fixed' }, 'Protected morning focus block.'),
    create('event', startup, { title: 'Beta User Walkthrough — Brightlane', start: atTime(now, 13, 0), minutes: 45, flex: 'fixed' }, 'Demo gallery & collect export feedback.'),
    create('event', null, { title: 'Mastery Study Block: Rust & Distributed Systems', start: atTime(now, 16, 0), minutes: 60, flex: 'movable' }, 'Active recall + Socratic drill reps.'),
    create('event', life, { title: 'Evening Walk & Wind-Down', start: atTime(now, 18, 30), minutes: 45, flex: 'movable' }, 'No screens after walk.'),
  ];

  // Add second rich 7-node Distributed Systems mastery track so Learn has multiple tracks + deep DAG immediately
  const sysGraph = parseSkillGraph(SYSTEMS_GRAPH);
  if (isSkillGraph(sysGraph)) {
    const sysTrack = create(
      'skill_track',
      null,
      { goal: 'Distributed Systems & Consensus', graph: sysGraph, phase: 'learning' },
      'Build rock-solid intuition for replication, quorums, Raft safety proofs, and partition-tolerant architectures.',
    );
    ops.push(sysTrack);
    ops.push(
      create(
        'note',
        null,
        { title: `Feynman Note · ${sysTrack.id} · clocks` },
        `# Logical Clocks (Own Words)\n\nPhysical wall clocks drift across machines, so timestamps alone cannot prove causality. Lamport clocks enforce a strict invariant: if event A causally happens-before B (A -> B), then L(A) < L(B). Note the converse does NOT hold — L(A) < L(B) does not imply causality (that requires vector clocks).`,
      ),
    );
  }

  const [head, ...tail] = ops;
  if (!head) throw new Error('workbench seed has nothing to commit');
  const outcome = await user.submit({ commandId: WORKBENCH_SEED_COMMAND_ID, ops: [head, ...tail] });
  if (outcome.kind !== 'committed') throw new Error(`workbench seeding failed: ${JSON.stringify(outcome)}`);
  return 'seeded';
}
