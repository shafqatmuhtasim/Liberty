import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractPage } from '../research/html';
import { createPublicFetcher, FetchError, isPublicAddress, parsePublicUrl, robotsAllows } from '../research/net';

type Route = (req: IncomingMessage, res: ServerResponse) => void;

let server: Server;
let base: string;
const hits: string[] = [];
const routes = new Map<string, Route>();

beforeAll(async () => {
  server = createServer((req, res) => {
    hits.push(req.url ?? '');
    const route = routes.get((req.url ?? '').split('?')[0] ?? '');
    if (route) route(req, res);
    else {
      res.statusCode = 404;
      res.end('missing');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://fixture.test:${String((server.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const html = (body: string): Route => (_req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(body);
};

/** A fetcher that reaches the loopback fixture: names resolve to 127.0.0.1 and the port rule is lifted. Nothing else is relaxed. */
const fixtureFetcher = (limits = {}) =>
  createPublicFetcher({
    limits,
    now: () => new Date('2026-12-12T10:00:00Z'),
    resolve: async () => [{ address: '127.0.0.1', family: 4 }],
    allowAddress: () => true,
    allowAnyPort: true,
  });

describe('isPublicAddress', () => {
  it.each(['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111'])('allows %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });

  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '::ffff:127.0.0.1',
    '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2002:7f00:1::1', 'not-an-ip',
  ])('refuses %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });
});

describe('parsePublicUrl', () => {
  it('accepts an ordinary public page', () => {
    expect(parsePublicUrl('https://www.example.com/path?q=1').hostname).toBe('www.example.com');
  });

  it.each([
    ['file:///etc/passwd', 'invalid_url'],
    ['ftp://example.com/file', 'invalid_url'],
    ['javascript:alert(1)', 'invalid_url'],
    ['not a url', 'invalid_url'],
    ['https://user:pass@example.com/', 'blocked'],
    ['https://example.com:8443/', 'blocked'],
    ['http://localhost/', 'blocked'],
    ['http://app.localhost/', 'blocked'],
    ['http://printer.local/', 'blocked'],
    ['http://intranet/', 'blocked'],
    ['http://127.0.0.1/', 'blocked'],
    ['http://2130706433/', 'blocked'],
    ['http://0x7f.1/', 'blocked'],
    ['http://[::1]/', 'blocked'],
    ['http://[::ffff:10.0.0.1]/', 'blocked'],
    ['http://169.254.169.254/latest/meta-data/', 'blocked'],
  ])('refuses %s', (raw, code) => {
    expect(() => parsePublicUrl(raw)).toThrowError(expect.objectContaining({ code }));
  });
});

describe('createPublicFetcher', () => {
  it('reads a page and stamps the time it was observed', async () => {
    routes.set('/home', html('<html><head><title>Hello</title></head><body>Welcome</body></html>'));
    const page = await fixtureFetcher().fetchPage(`${base}/home`, new AbortController().signal);
    expect(page.status).toBe(200);
    expect(page.body).toContain('Welcome');
    expect(page.finalUrl).toBe(`${base}/home`);
    expect(page.observedAt).toBe('2026-12-12T10:00:00.000Z');
    expect(page.truncated).toBe(false);
  });

  it('follows redirects, records the chain, and reports the final address', async () => {
    routes.set('/old', (_req, res) => {
      res.statusCode = 301;
      res.setHeader('location', '/new');
      res.end();
    });
    routes.set('/new', html('<p>moved here</p>'));
    const page = await fixtureFetcher().fetchPage(`${base}/old`, new AbortController().signal);
    expect(page.finalUrl).toBe(`${base}/new`);
    expect(page.redirects).toEqual([`${base}/new`]);
  });

  it('stops after the configured number of redirects', async () => {
    routes.set('/loop', (_req, res) => {
      res.statusCode = 302;
      res.setHeader('location', '/loop');
      res.end();
    });
    await expect(fixtureFetcher({ maxRedirects: 3 }).fetchPage(`${base}/loop`, new AbortController().signal)).rejects.toMatchObject({ code: 'too_many_redirects' });
  });

  it('never follows a redirect to an internal destination', async () => {
    const before = hits.length;
    for (const target of ['http://169.254.169.254/latest/meta-data/', 'http://localhost/admin', 'http://10.0.0.5/', 'file:///etc/passwd']) {
      routes.set('/bounce', (_req, res) => {
        res.statusCode = 302;
        res.setHeader('location', target);
        res.end();
      });
      const fetcher = createPublicFetcher({ resolve: async () => [{ address: '127.0.0.1', family: 4 }], allowAddress: (ip) => ip === '127.0.0.1', allowAnyPort: true });
      await expect(fetcher.fetchPage(`${base}/bounce`, new AbortController().signal)).rejects.toBeInstanceOf(FetchError);
    }
    expect(hits.slice(before).every((h) => h === '/robots.txt' || h === '/bounce')).toBe(true);
  });

  it('refuses a name that resolves to a private address, and never connects', async () => {
    const before = hits.length;
    const fetcher = createPublicFetcher({ resolve: async () => [{ address: '10.0.0.5', family: 4 }], allowAnyPort: true });
    await expect(fetcher.fetchPage(`${base}/home`, new AbortController().signal)).rejects.toMatchObject({ code: expect.stringMatching(/blocked|robots/) });
    expect(hits.length).toBe(before);
  });

  it('refuses a name when any one of its answers is private (rebinding with a mixed answer)', async () => {
    const fetcher = createPublicFetcher({
      resolve: async () => [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }],
      allowAnyPort: true,
    });
    await expect(fetcher.fetchPage(`${base}/home`, new AbortController().signal)).rejects.toBeInstanceOf(FetchError);
  });

  it('keeps only the allowed number of bytes and says so', async () => {
    routes.set('/big', html(`<html><body>${'x'.repeat(200_000)}</body></html>`));
    const page = await fixtureFetcher({ maxBytes: 10_000 }).fetchPage(`${base}/big`, new AbortController().signal);
    expect(page.truncated).toBe(true);
    expect(page.body.length).toBeLessThanOrEqual(10_000);
  });

  it('caps decompressed size so a compression bomb cannot fill memory', async () => {
    const bomb = gzipSync(Buffer.alloc(30_000_000, 'a'));
    expect(bomb.length).toBeLessThan(100_000);
    routes.set('/bomb', (_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.setHeader('content-encoding', 'gzip');
      res.end(bomb);
    });
    const page = await fixtureFetcher({ maxBytes: 50_000 }).fetchPage(`${base}/bomb`, new AbortController().signal);
    expect(page.truncated).toBe(true);
    expect(page.body.length).toBeLessThanOrEqual(50_000);
  });

  it('decodes gzip pages', async () => {
    routes.set('/gz', (_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.setHeader('content-encoding', 'gzip');
      res.end(gzipSync('<p>compressed hello</p>'));
    });
    const page = await fixtureFetcher().fetchPage(`${base}/gz`, new AbortController().signal);
    expect(page.body).toContain('compressed hello');
  });

  it('enforces a deadline on a server that never answers', async () => {
    routes.set('/hang', () => undefined);
    const started = Date.now();
    await expect(fixtureFetcher({ timeoutMs: 300 }).fetchPage(`${base}/hang`, new AbortController().signal)).rejects.toMatchObject({ code: 'timeout' });
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('enforces the deadline on a body that drips forever', async () => {
    routes.set('/drip', (_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.write('<p>start</p>');
      const timer = setInterval(() => res.write('.'), 50);
      res.on('close', () => clearInterval(timer));
    });
    await expect(fixtureFetcher({ timeoutMs: 400 }).fetchPage(`${base}/drip`, new AbortController().signal)).rejects.toMatchObject({ code: 'timeout' });
  });

  it('reports cancellation separately from a timeout', async () => {
    routes.set('/hang2', () => undefined);
    const controller = new AbortController();
    const pending = fixtureFetcher({ timeoutMs: 10_000 }).fetchPage(`${base}/hang2`, controller.signal);
    setTimeout(() => controller.abort(), 100);
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });
  });

  it('refuses non-text content and failing statuses', async () => {
    routes.set('/pdf', (_req, res) => {
      res.setHeader('content-type', 'application/pdf');
      res.end('%PDF-1.4');
    });
    await expect(fixtureFetcher().fetchPage(`${base}/pdf`, new AbortController().signal)).rejects.toMatchObject({ code: 'unsupported_type' });
    await expect(fixtureFetcher().fetchPage(`${base}/nope`, new AbortController().signal)).rejects.toMatchObject({ code: 'http_status' });
  });

  it('respects robots.txt and does not request a disallowed page', async () => {
    routes.set('/robots.txt', (_req, res) => {
      res.setHeader('content-type', 'text/plain');
      res.end('User-agent: *\nDisallow: /private\nAllow: /private/open\n');
    });
    routes.set('/private/secret', html('<p>secret</p>'));
    routes.set('/private/open', html('<p>open</p>'));
    const before = hits.length;
    await expect(fixtureFetcher().fetchPage(`${base}/private/secret`, new AbortController().signal)).rejects.toMatchObject({ code: 'robots' });
    expect(hits.slice(before)).not.toContain('/private/secret');
    const open = await fixtureFetcher().fetchPage(`${base}/private/open`, new AbortController().signal);
    expect(open.body).toContain('open');
    routes.delete('/robots.txt');
  });

  it('treats an unreachable robots.txt as a refusal rather than guessing', async () => {
    routes.set('/robots.txt', (_req, res) => {
      res.statusCode = 503;
      res.end('down');
    });
    await expect(fixtureFetcher().fetchPage(`${base}/home`, new AbortController().signal)).rejects.toMatchObject({ code: 'robots' });
    routes.delete('/robots.txt');
  });
});

describe('robotsAllows', () => {
  const robots = ['User-agent: *', 'Disallow: /admin', 'Disallow: /*.pdf$', 'Allow: /admin/public', '', 'User-agent: LiberResearch', 'Disallow: /blocked'].join('\n');
  it('prefers the group that names this reader', () => {
    expect(robotsAllows(robots, '/blocked/x')).toBe(false);
    expect(robotsAllows(robots, '/admin')).toBe(true);
  });
  it('uses the longest matching rule, with Allow winning ties, and understands * and $', () => {
    const general = 'User-agent: *\nDisallow: /admin\nDisallow: /*.pdf$\nAllow: /admin/public\n';
    expect(robotsAllows(general, '/admin/users')).toBe(false);
    expect(robotsAllows(general, '/admin/public/page')).toBe(true);
    expect(robotsAllows(general, '/files/menu.pdf')).toBe(false);
    expect(robotsAllows(general, '/files/menu.pdf?x=1')).toBe(true);
    expect(robotsAllows('', '/anything')).toBe(true);
  });
});

describe('extractPage', () => {
  const page = `<!doctype html><html lang="en-GB"><head><title> Smile &amp; Co </title><meta name="description" content="Family dentist"><meta name="viewport" content="width=device-width"><script>var secret = "do not show";</script><style>.x{color:red}</style></head>
    <body><h1>Welcome</h1><p>Open&nbsp;Monday&ndash;Friday</p><a href="/book">Book online</a><a href="https://other.example/x">Other</a><a href="mailto:a@b.c">mail</a><a href="javascript:void(0)">js</a><!-- <a href="/hidden">hidden</a> --><noscript>Please enable JavaScript</noscript></body></html>`;
  const extracted = extractPage(page, new URL('https://smile.example/home'));

  it('reads head facts and visible text without script or style content', () => {
    expect(extracted.title).toBe('Smile & Co');
    expect(extracted.description).toBe('Family dentist');
    expect(extracted.lang).toBe('en-GB');
    expect(extracted.hasViewport).toBe(true);
    expect(extracted.text).toContain('Open Monday–Friday');
    expect(extracted.text).not.toContain('do not show');
    expect(extracted.text).not.toContain('color:red');
  });

  it('resolves links against the final address and skips non-web or commented links', () => {
    expect(extracted.links.map((l) => l.href)).toEqual(['https://smile.example/book', 'https://other.example/x']);
    expect(extracted.links[0]?.text).toBe('Book online');
  });

  it('keeps noscript text separately so script-only pages can be recognised', () => {
    expect(extracted.noscriptText).toContain('enable JavaScript');
  });
});
