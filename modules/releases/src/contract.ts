import type { AnyOp, Item, ItemReader, NonEmpty, SpaceId } from '@liberty/module-sdk';
import { bound, create, defineModule, f } from '@liberty/module-sdk';

export const RELEASE_CHECK = 'releases/release_check';
export type ReleaseCheck = Item<typeof RELEASE_CHECK>;

export const PHASES = ['build', 'test', 'publish', 'announce'] as const;
export type Phase = (typeof PHASES)[number];

/** A Paper/Spigot plugin release, start to finish. Seeded into a Space; each step is then a real item. */
export const MINECRAFT_PLUGIN_STEPS: NonEmpty<{ readonly title: string; readonly phase: Phase }> = [
  { title: 'Bump the version in plugin.yml and build.gradle', phase: 'build' },
  { title: 'Update api-version and the supported Minecraft range', phase: 'build' },
  { title: 'Build the shaded jar with ./gradlew shadowJar', phase: 'build' },
  { title: 'Run the unit tests on MockBukkit', phase: 'test' },
  { title: 'Boot on Paper 1.21.4 with a fresh world', phase: 'test' },
  { title: 'Smoke-test on Spigot and Folia', phase: 'test' },
  { title: 'Check that last release’s config migrates cleanly', phase: 'test' },
  { title: 'Write the changelog', phase: 'publish' },
  { title: 'Tag the release on GitHub and attach the jar', phase: 'publish' },
  { title: 'Upload to Modrinth and Hangar', phase: 'publish' },
  { title: 'Update the SpigotMC resource page', phase: 'publish' },
  { title: 'Announce it in #releases on Discord', phase: 'announce' },
];

export const contract = defineModule({
  id: 'releases',
  version: '1.0.0',
  kinds: {
    release_check: {
      fields: { title: f.text, phase: f.oneOf(...PHASES), order: f.number, done: f.bool },
      appendOnly: false,
    },
  },
  blocks: {
    checklist: bound({ spaceId: f.ref('space') }, (p, read) => releaseChecks(read, p.spaceId)),
  },
});

/** Module kinds read back as plain records; these narrow the four fields the block uses. */
export const titleOf = (c: ReleaseCheck) => (typeof c.fields['title'] === 'string' ? c.fields['title'] : '');
export const isDone = (c: ReleaseCheck) => c.fields['done'] === true;
export const phaseOf = (c: ReleaseCheck): Phase => (PHASES as readonly unknown[]).includes(c.fields['phase']) ? (c.fields['phase'] as Phase) : 'build';
const orderOf = (c: ReleaseCheck) => (typeof c.fields['order'] === 'number' ? c.fields['order'] : Number.MAX_SAFE_INTEGER);

export function releaseChecks(read: ItemReader, spaceId: SpaceId): readonly ReleaseCheck[] {
  return read
    .list(RELEASE_CHECK, spaceId)
    .filter((c) => c.lifecycle === 'live')
    .toSorted((a, b) => orderOf(a) - orderOf(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function progressOf(checks: readonly ReleaseCheck[]): { readonly done: number; readonly total: number; readonly percent: number } {
  const done = checks.filter(isDone).length;
  return { done, total: checks.length, percent: checks.length === 0 ? 0 : (done / checks.length) * 100 };
}

/** One atomic change set that creates every step, unchecked, in the Space. */
export function seedChecklist(spaceId: SpaceId): NonEmpty<AnyOp> {
  const [head, ...rest] = MINECRAFT_PLUGIN_STEPS;
  const step = (s: (typeof MINECRAFT_PLUGIN_STEPS)[number], order: number): AnyOp =>
    create(RELEASE_CHECK, spaceId, { title: s.title, phase: s.phase, order, done: false });
  return [step(head, 0), ...rest.map((s, i) => step(s, i + 1))];
}
