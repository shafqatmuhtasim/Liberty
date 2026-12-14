import { createHash } from 'node:crypto';
import type { SpaceId, StateVersion, SyncEntity, SystemOnePort } from '@liberty/domain';
import type { ArtifactsPort, ClaimedCheck, DeviceAuth, Engine, RoutineCheckResult } from '@liberty/engine';
import { mintDeviceAuth } from '@liberty/engine';
import { verifyArtifactServer } from '../artifacts/verify';
import type { ConnectorReaders } from '../integrations';
import type { CompiledSkillRunResult } from '../runtime/compiled-skill';

export interface RoutineExecutorDeps {
  readonly runCompiledSkill?: (
    req: {
      readonly skillId: string;
      readonly input?: Readonly<Record<string, unknown>>;
      readonly spaceId?: SpaceId | null;
      readonly timeoutMs?: number;
    },
    signal: AbortSignal,
  ) => Promise<CompiledSkillRunResult>;
  readonly artifacts?: (auth: DeviceAuth) => ArtifactsPort;
  readonly engine?: Engine;
  readonly connectorReaders?: ConnectorReaders;
  readonly systemOne?: SystemOnePort;
  readonly now?: () => Date;
}

const DEVICE_ID = 'routine-worker' as never;

const sha256Hex = (text: string): string => createHash('sha256').update(text).digest('hex');

function asString(v: unknown, max = 240): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

async function saveVerifiedArtifact(
  deps: RoutineExecutorDeps,
  title: string,
  markdown: string,
  spaceId: SpaceId | null,
): Promise<string | null> {
  if (!deps.artifacts) return null;
  const verdict = verifyArtifactServer({ kind: 'document', body: markdown });
  if (!verdict.ok) {
    throw new Error(`Routine artifact verification failed: ${verdict.issues.map((i) => i.message).join('; ')}`);
  }
  const auth = mintDeviceAuth(DEVICE_ID);
  const res = await deps.artifacts(auth).create({
    kind: 'document',
    title: title.slice(0, 120),
    body: markdown,
    spaceId,
    stream: { stream: 'companion' },
    origin: 'liber',
    author: 'assistant',
  });
  return res.kind === 'saved' ? res.artifact.id : null;
}

async function collectWorkspaceSnapshot(
  deps: RoutineExecutorDeps,
  spaceId: SpaceId | null,
): Promise<{
  readonly spaces: readonly { readonly id: string; readonly name: string }[];
  readonly tasks: readonly { readonly id: string; readonly title: string; readonly state: string; readonly due: string | null }[];
  readonly decisions: readonly { readonly id: string; readonly title: string; readonly state: string }[];
  readonly urgentCards: readonly { readonly source: string; readonly summary: string }[];
}> {
  if (!deps.engine) {
    return { spaces: [], tasks: [], decisions: [], urgentCards: [] };
  }
  const auth = mintDeviceAuth(DEVICE_ID);
  const user = deps.engine.user(auth);
  const delta = await user.changes(0 as StateVersion);
  const items = delta.upserts.filter((u): u is Extract<SyncEntity, { readonly e: 'item' }> => u.e === 'item');
  const spaces = items
    .filter((u) => u.v.kind === 'space' && u.v.lifecycle === 'live')
    .map((u) => ({
      id: u.v.id,
      name: asString((u.v.fields as Record<string, unknown>)['name']) || 'Space',
    }))
    .slice(0, 20);
  const tasks = items
    .filter((u) => u.v.kind === 'task' && u.v.lifecycle === 'live' && (!spaceId || u.v.spaceId === spaceId))
    .map((u) => {
      const f = u.v.fields as Record<string, unknown>;
      return {
        id: u.v.id,
        title: asString(f['title']) || 'Untitled task',
        state: asString(f['state']) || 'todo',
        due: typeof f['due'] === 'string' ? f['due'] : null,
      };
    })
    .slice(0, 40);
  const decisions = items
    .filter((u) => u.v.kind === 'decision' && u.v.lifecycle === 'live' && (!spaceId || u.v.spaceId === spaceId))
    .map((u) => {
      const f = u.v.fields as Record<string, unknown>;
      return {
        id: u.v.id,
        title: asString(f['title']) || 'Decision',
        state: asString(f['state']) || 'open',
      };
    })
    .slice(0, 20);
  const cards = await user.cards(spaceId ?? undefined);
  const urgentCards = cards
    .filter((c) => c.urgency === 'now' || c.urgency === 'soon')
    .slice(0, 10)
    .map((c) => ({ source: c.source, summary: String(c.summary).slice(0, 140) }));

  return { spaces, tasks, decisions, urgentCards };
}

function isConnectorConfigured(readers: ConnectorReaders | undefined, provider: 'gmail' | 'gcal'): boolean {
  if (!readers) return false;
  return readers.status().some((s) => s.provider === provider && s.configured);
}

export function createRoutineExecutor(deps: RoutineExecutorDeps): (check: ClaimedCheck, signal: AbortSignal) => Promise<RoutineCheckResult> {
  const now = deps.now ?? (() => new Date());

  return async (check, signal) => {
    const kind = check.routineKind ?? 'morning_brief';
    const spaceId = (check.spaceId ?? null) as SpaceId | null;
    const quietWhenUnchanged = check.quietWhenUnchanged !== false;

    if (kind === 'compiled_watcher') {
      if (!deps.runCompiledSkill) throw new Error('Compiled skill runner is not configured');
      if (!check.skillId) throw new Error('compiled_watcher requires compiled_skill_id');
      const res = await deps.runCompiledSkill(
        {
          skillId: check.skillId,
          ...(check.eventPayload ? { input: check.eventPayload } : {}),
          spaceId,
        },
        signal,
      );
      if (res.refused || !res.ok) {
        throw new Error(res.error ?? `Compiled watcher failed (${res.reason ?? 'execution_error'})`);
      }
      const normalizedOutput = res.stdout.trim();
      const digest = sha256Hex(`compiled_watcher\u0000${check.skillId}\u0000${normalizedOutput}`);
      if (quietWhenUnchanged && check.lastDigestHash === digest) {
        return { digest, title: 'Watcher unchanged', summary: 'No changes detected.', notify: false, llmCalls: 0 };
      }
      const existingArtifactId = res.artifactsTouched[0]?.artifactId ?? null;
      const body = `# Compiled Watcher Digest\n\n**Skill**: \`${check.skillId}\`\n**Observed**: ${now().toISOString()}\n\n\`\`\`text\n${normalizedOutput || '(no output)'}\n\`\`\`\n`;
      const artifactId = existingArtifactId ?? (await saveVerifiedArtifact(deps, 'Compiled Watcher Update', body, spaceId));
      return {
        digest,
        title: 'Compiled watcher update',
        summary: normalizedOutput.slice(0, 320) || 'Compiled watcher detected a change.',
        artifactId,
        notify: true,
        llmCalls: 0,
      };
    }

    if (kind === 'pre_meeting_brief') {
      const payload = check.eventPayload ?? {};
      const eventTitle = asString(payload['eventTitle']) || asString(payload['title']) || 'Upcoming meeting';
      const attendee = asString(payload['attendee']) || asString(payload['contact']) || '';
      const startsAt = asString(payload['startsAt']) || asString(payload['start']) || now().toISOString();
      const meetingId = asString(payload['meetingId']) || asString(payload['id']) || eventTitle;

      const matchedEmails: string[] = [];
      if (isConnectorConfigured(deps.connectorReaders, 'gmail') && (attendee || eventTitle)) {
        try {
          const res = await deps.connectorReaders!.gmail.search({ query: attendee || eventTitle, maxResults: 3 }, signal);
          for (const m of res.messages) {
            matchedEmails.push(`- ${m.subject} (${m.from}, ${m.date}): ${m.snippet}`);
          }
        } catch {
          // Skip unavailable email lookup cleanly so the brief still builds from local state.
        }
      }

      const recallNotes: string[] = [];
      if (deps.engine && (attendee || eventTitle)) {
        const auth = mintDeviceAuth(DEVICE_ID);
        const query = attendee || eventTitle;
        const hits = await deps.engine.user(auth).recall(query, null);
        for (const h of hits.slice(0, 5)) {
          if (h.kind === 'decision') recallNotes.push(`- Decision: ${h.decision.title} (${h.decision.body.slice(0, 120)})`);
          else if (h.kind === 'message') recallNotes.push(`- Prior note: ${h.excerpt.slice(0, 120)}`);
        }
      }

      const digest = sha256Hex(
        JSON.stringify({ kind, meetingId, eventTitle, attendee, startsAt, matchedEmails, recallNotes }),
      );
      if (quietWhenUnchanged && check.lastDigestHash === digest) {
        return { digest, title: `Meeting Prep: ${eventTitle}`, summary: 'No changes detected.', notify: false, llmCalls: 0 };
      }

      const lines = [
        `# Meeting Prep: ${eventTitle}`,
        '',
        `- **Starts**: ${startsAt}`,
        ...(attendee ? [`- **With**: ${attendee}`] : []),
        '',
        '## Recent Email Context',
        ...(matchedEmails.length > 0 ? matchedEmails : ['- No matching email threads found.']),
        '',
        '## Workspace Context & Decisions',
        ...(recallNotes.length > 0 ? recallNotes : ['- No prior decisions matched this topic.']),
      ];
      const title = `Meeting Prep: ${eventTitle}`;
      const artifactId = await saveVerifiedArtifact(deps, title, lines.join('\n'), spaceId);
      return {
        digest,
        title,
        summary: `Prepared brief for "${eventTitle}"${attendee ? ` with ${attendee}` : ''}.`,
        artifactId,
        notify: true,
        llmCalls: 0,
        detail: { meetingId, eventTitle, attendee, startsAt },
      };
    }

    const snap = await collectWorkspaceSnapshot(deps, spaceId);
    const calendarEvents: string[] = [];
    if (kind === 'morning_brief' && isConnectorConfigured(deps.connectorReaders, 'gcal')) {
      try {
        const start = now();
        const end = new Date(start.getTime() + 24 * 3_600_000);
        const evs = await deps.connectorReaders!.gcal.listEvents(
          { timeMin: start.toISOString(), timeMax: end.toISOString(), maxResults: 8 },
          signal,
        );
        for (const e of evs.events) {
          calendarEvents.push(`- ${e.summary} (${e.start})`);
        }
      } catch {
        // Calendar lookup is best-effort.
      }
    }

    const digest = sha256Hex(JSON.stringify({ kind, snap, calendarEvents }));
    if (quietWhenUnchanged && check.lastDigestHash === digest) {
      return {
        digest,
        title: kind === 'weekly_review' ? 'Weekly Co-Founder Review' : 'Morning Command Brief',
        summary: 'No changes detected.',
        notify: false,
        llmCalls: 0,
      };
    }

    const openTasks = snap.tasks.filter((t) => t.state === 'todo' || t.state === 'doing');
    const doneTasks = snap.tasks.filter((t) => t.state === 'done');
    const title = kind === 'weekly_review' ? 'Weekly Co-Founder Review' : 'Morning Command Brief';
    const md = [
      `# ${title}`,
      '',
      `**Spaces**: ${String(snap.spaces.length)} active · **Open tasks**: ${String(openTasks.length)} · **Completed**: ${String(doneTasks.length)}`,
      '',
      ...(calendarEvents.length > 0 ? ['## Today Schedule', ...calendarEvents, ''] : []),
      '## Open Priorities',
      ...(openTasks.length > 0 ? openTasks.slice(0, 12).map((t) => `- [${t.state}] ${t.title}`) : ['- No open tasks.']),
      '',
      ...(kind === 'weekly_review'
        ? [
            '## Completed Work',
            ...(doneTasks.length > 0 ? doneTasks.slice(0, 12).map((t) => `- ${t.title}`) : ['- None recorded yet.']),
            '',
            '## Decisions',
            ...(snap.decisions.length > 0 ? snap.decisions.map((d) => `- ${d.title} (${d.state})`) : ['- No open or recent decisions.']),
            '',
          ]
        : []),
      '## Urgent Inbox Signals',
      ...(snap.urgentCards.length > 0 ? snap.urgentCards.map((c) => `- [${c.source}] ${c.summary}`) : ['- Inbox is quiet.']),
    ].join('\n');

    const artifactId = await saveVerifiedArtifact(deps, title, md, spaceId);
    let notify = true;
    if (deps.systemOne && openTasks.length === 0 && snap.urgentCards.length === 0 && calendarEvents.length === 0) {
      const verdict = await deps.systemOne
        .ask(
          {
            kind: 'noul',
            prompt: 'Should this routine notify the owner right now?',
            context: `${title}: ${String(openTasks.length)} open tasks, ${String(snap.urgentCards.length)} urgent cards, unchanged=${String(false)}.`,
          },
          signal,
        )
        .catch(() => null);
      if (verdict && verdict.kind === 'noul') notify = verdict.answer;
    }

    return {
      digest,
      title,
      summary: `${String(openTasks.length)} open tasks, ${String(snap.urgentCards.length)} urgent cards${calendarEvents.length > 0 ? `, ${String(calendarEvents.length)} calendar events` : ''}.`,
      artifactId,
      notify,
      llmCalls: 0,
    };
  };
}
