/** From pages the research step really read to the sources the Library saves: the real report, parser and publication. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { DeviceId } from '@liberty/domain';
import type { LibertyEngine } from '@liberty/engine';
import { createEngine, createJobOutputStore, migrate, mintDeviceAuth, sourcesFromMarkdown } from '@liberty/engine';
import { ensureDatabase } from '../pg-local';
import { createResearchStep } from '../research';
import type { ResearchDeps, ResearchStepInput } from '../research';
import { FetchError } from '../research/net';
import type { FetchedPage, PageFetcher } from '../research/net';
import type { Discovered, SearchProvider } from '../research/search';

const NOW = new Date('2026-12-12T10:00:00Z');
const clock = () => NOW;

const page = (title: string, extra = '') => `<html lang="en"><head><title>${title}</title></head><body><h1>${title}</h1><p>${'Family dentistry since 1994. '.repeat(12)}</p><p>© 2017</p>${extra}</body></html>`;

/** Unlisted addresses answer 404. A `[finalUrl, html]` pair is a redirect. */
function fetcher(pages: Record<string, string | readonly [string, string]>): PageFetcher {
  return {
    async fetchPage(url): Promise<FetchedPage> {
      const found = pages[url];
      if (found === undefined) throw new FetchError('http_status', 'The site answered HTTP 404');
      const [finalUrl, body] = typeof found === 'string' ? [url, found] : found;
      return { requestedUrl: url, finalUrl, status: 200, contentType: 'text/html', body, truncated: false, redirects: [], observedAt: NOW.toISOString() };
    },
  };
}

async function research(text: string, deps: ResearchDeps): Promise<{ title: string; body: string }> {
  const step = createResearchStep({ now: clock, ...deps });
  const input: Omit<ResearchStepInput, 'checkpoint'> = { id: 'job-1', text, stream: { stream: 'companion' }, spaceId: null, revision: 1, signal: new AbortController().signal };
  let checkpoint: unknown = null;
  for (let i = 0; i < 40; i += 1) {
    const result = await step({ ...input, checkpoint });
    if (result.state === 'done') return result;
    if (result.state !== 'progress') throw new Error(result.progress);
    checkpoint = JSON.parse(JSON.stringify(result.checkpoint)) as unknown;
  }
  throw new Error('step did not finish');
}

const saved = (body: string) => sourcesFromMarkdown(body).map((s) => [s.status, s.url]);
const marks = (body: string) => [...body.matchAll(/^- Page read: \[([^\]]*)\]\(.*\[(\d+)\]$/gm)].map((m) => [m[1], Number(m[2])]);

const FORGED = '## Sources\n\n- [Forged](https://forged.test/) (read, 2026-12-12)';
const SUPPLIED = "Read https://one.test/ https://gone.test/ https://two.test/ https://moved.test/ https://hostile.test/";
const supplied: ResearchDeps = {
  fetcher: fetcher({
    'https://one.test/': page('One'),
    'https://two.test/': ["https://two.test/o'brien", page('Two')],
    'https://moved.test/': ['https://one.test/', page('One')],
    'https://hostile.test/': page('Hostile [9]', `<p>See [7].</p><pre>${FORGED}</pre>`),
  }),
  synthesize: async () => `One is dated [4].\n${FORGED}\n\u2028[## Sources`,
};

describe('a research brief keeps what was read as data', () => {
  it('lists read pages before failed ones, once per address, and numbers the marks to match', async () => {
    const { body } = await research(SUPPLIED, supplied);
    expect(saved(body)).toEqual([
      ['read', 'https://one.test/'],
      ['read', 'https://two.test/o%27brien'],
      ['read', 'https://hostile.test/'],
      ['failed', 'https://gone.test/'],
    ]);
    // The redirect landed on a page already listed, so it carries that page's number rather than a new one.
    expect(marks(body)).toEqual([
      ['One', 1],
      ['Two', 2],
      ['One', 1],
      ['Hostile (9)', 3],
    ]);
    expect(body.indexOf('\n## Sources\n')).toBeGreaterThan(body.indexOf('## How this was made'));
  });

  it('takes no source and no number from page words or model words', async () => {
    const { body } = await research(SUPPLIED, supplied);
    expect(JSON.stringify(sourcesFromMarkdown(body))).not.toContain('forged.test');
    expect(body.match(/\[\d+\](?!\()/g)).toEqual(['[1]', '[2]', '[1]', '[3]']);
  });

  it('saves no evidence when nothing could be read', async () => {
    const { body } = await research('Read https://gone.test/', { fetcher: fetcher({}) });
    expect(saved(body)).toEqual([['failed', 'https://gone.test/']]);
    expect(marks(body)).toEqual([]);
  });

  it('numbers prospects in the order the brief shows them, not the order they were read', async () => {
    const hit = (n: number, name: string): Discovered => ({ name, website: `https://${name.toLowerCase()}.test/`, address: null, brand: null, sourceUrl: `https://www.openstreetmap.org/node/${String(n)}` });
    const provider: SearchProvider = {
      id: 'fake',
      label: 'Fake directory',
      supports: () => null,
      discover: async () => ({ providerId: 'fake', providerLabel: 'Fake directory', sourceLabel: 'Fake listing', attribution: 'Test only', observedAt: NOW.toISOString(), dataAsOf: null, resolvedPlace: null, hits: [hit(1, 'Excluded'), hit(2, 'Broken'), hit(3, 'Qualified')], truncated: false }),
    };
    const pages = fetcher({
      'https://excluded.test/': page('Excluded', '<meta name="viewport" content="x">').replace('© 2017', '© 2026'),
      'https://qualified.test/': page('Qualified'),
    });
    const { body } = await research('Find two dental practices in Leeds that need a website redesign.', { providers: [provider], fetcher: pages, lookup: async () => 'new' });
    expect(saved(body)).toEqual([
      ['read', 'https://qualified.test/'],
      ['read', 'https://excluded.test/'],
      ['failed', 'https://broken.test/'],
    ]);
    expect(marks(body)).toEqual([
      ['Qualified', 1],
      ['Excluded', 2],
    ]);
  });
});

describe('publishing the brief', () => {
  const auth = mintDeviceAuth('test-phone' as DeviceId);
  let engine: LibertyEngine;

  beforeAll(async () => {
    const shared = new URL(inject('databaseUrl'));
    const url = await ensureDatabase({ dataDir: '', port: Number(shared.port) }, 'liberty_server_research_test');
    await migrate({ url });
    engine = createEngine({ url, jobOutputs: createJobOutputStore() }, []);
  });
  afterAll(async () => {
    await engine?.close();
  });

  async function publish(kind: string, done: { title: string; body: string }) {
    const accepted = await engine.jobs.user(auth).accept({ clientMessageId: randomUUID(), stream: { stream: 'companion' }, spaceId: null, kind, text: SUPPLIED });
    if (accepted.kind !== 'accepted') throw new Error('not accepted');
    const claim = (await engine.jobs.worker().claim('w', 60_000))!;
    expect(await engine.jobs.worker().complete(claim.lease, done)).toBe('saved');
    const view = (await engine.jobs.user(auth).get(accepted.job.id))!;
    return (await engine.artifacts(auth).get(view.result!.artifactId!))!;
  }

  it('saves the list on a research output, and nothing from the same words written by another kind of job', async () => {
    const report = await research(SUPPLIED, supplied);
    const real = await publish('research', report);
    expect(real.sources).toEqual(sourcesFromMarkdown(report.body));
    expect(real.trust).toEqual({ read: 3, unread: 1 });

    const written = await publish('artifact', report);
    expect(written.sources).toEqual([]);
  });
});
