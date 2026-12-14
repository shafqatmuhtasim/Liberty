import { expect, it, vi } from 'vitest';
import { researchFetcher } from '../research/render';
import type { FetchedPage } from '../research/net';
import type { RenderRequest } from '../workspace';

const page: FetchedPage = {
  requestedUrl: 'https://example.org', finalUrl: 'https://example.org/home', status: 200,
  observedAt: '2026-12-12T00:00:00Z', truncated: false, contentType: 'text/html',
  redirects: ['https://example.org/home'], body: '<html><body><div id="root"></div></body></html>',
};

function fixture(state: 'disabled' | 'ready' = 'ready') {
  const status = { state, reason: null };
  const renderPage = vi.fn(async ({ source }: RenderRequest) => ({
    ok: true as const, value: { source, dom: '<p>Rendered</p>', untrusted: true as const, durationMs: 2, requestId: null },
  }));
  const fetchPage = vi.fn(async () => page);
  const renderer = { capability: () => ({ state, script: status, render: status, checkedAt: null }), renderPage };
  return { read: researchFetcher(renderer, { fetchPage }), fetchPage, renderPage };
}

it('only passes the approved final page to rendering and preserves source provenance', async () => {
  const { read, renderPage } = fixture();
  const signal = new AbortController().signal;
  const result = await read.fetchPage(page.requestedUrl, signal);
  expect(renderPage).toHaveBeenCalledWith({
    html: page.body, source: { url: page.finalUrl, fetchedAt: page.observedAt, approvalRef: expect.any(String) },
  }, { signal });
  expect(result).toEqual({ ...page, rendered: true, body: '<p>Rendered</p>' });
});

it('never renders failed reads, partial responses or static pages', async () => {
  const { read, fetchPage, renderPage } = fixture();
  const signal = new AbortController().signal;
  fetchPage.mockRejectedValueOnce(new Error('refused'));
  await expect(read.fetchPage(page.requestedUrl, signal)).rejects.toThrow('refused');
  for (const sample of [{ ...page, truncated: true }, { ...page, body: '<html>Hello</html>' }]) {
    fetchPage.mockResolvedValueOnce(sample);
    expect(await read.fetchPage(page.requestedUrl, signal)).toBe(sample);
  }
  expect(renderPage).not.toHaveBeenCalled();
});

it('leaves a script-dependent page unread when rendering is off', async () => {
  const { read, renderPage } = fixture('disabled');
  expect(await read.fetchPage(page.requestedUrl, new AbortController().signal)).toBe(page);
  expect(renderPage).not.toHaveBeenCalled();
});

it('bounds offline renders and skips rich static content', async () => {
  const {read,renderPage,fetchPage} = fixture();
  const signal = AbortSignal.timeout(5000);
  fetchPage.mockResolvedValueOnce({...page,body:`<html><div id="app">${'static content '.repeat(50)}</div></html>`});
  await read.fetchPage(page.finalUrl, signal);
  for (const id of ['root','app','__next','app','root','root']) {
    fetchPage.mockResolvedValueOnce({...page,body:`<html><div id="${id}"></div></html>`});
    await read.fetchPage(page.finalUrl,signal);
  }
  expect(renderPage).toHaveBeenCalledTimes(5);
});

it('prefers the live Playwright browser worker over legacy --dump-dom when available', async () => {
  const { fetchPage, renderPage } = fixture('ready');
  const status = { state: 'ready' as const, reason: null };
  const renderer = { capability: () => ({ state: 'ready' as const, script: status, render: status, checkedAt: null }), renderPage };
  const renderPublicPage = vi.fn(async () => ({ finalUrl: page.finalUrl, dom: '<main>Playwright Live DOM</main>' }));
  const reader = researchFetcher(renderer, { fetchPage }, { available: () => true, renderPublicPage });
  const result = await reader.fetchPage(page.requestedUrl, new AbortController().signal);
  expect(renderPublicPage).toHaveBeenCalledWith(page.finalUrl, expect.any(AbortSignal));
  expect(renderPage).not.toHaveBeenCalled();
  expect(result).toEqual({ ...page, rendered: true, body: '<main>Playwright Live DOM</main>' });
});
