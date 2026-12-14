import { randomUUID } from 'node:crypto';
import type { BrowserManager } from '../browser';
import type { WorkspaceService } from '../workspace';
import { extractPage } from './html';
import { createPublicFetcher, type FetchedPage, type PageFetcher } from './net';
import { needsBrowser } from './observe';

type Renderer = Pick<WorkspaceService, 'capability' | 'renderPage'>;
type LiveBrowser = Pick<BrowserManager, 'available' | 'renderPublicPage'>;

function needsRender(page: FetchedPage): boolean {
  if (page.truncated || !/html/i.test(page.contentType)) return false;
  const extracted = extractPage(page.body, new URL(page.finalUrl));
  return needsBrowser(extracted) || (extracted.text.length < 200 && /<div\b[^>]*\bid\s*=\s*["']?(?:root|app|__next)["']?(?=[\s>])/i.test(page.body));
}

/** Prefers the isolated Playwright worker for JS-heavy public pages, falling back to offline `--dump-dom` when configured. */
export function researchFetcher(
  workspace: Renderer,
  reader: PageFetcher = createPublicFetcher(),
  browser?: LiveBrowser,
): PageFetcher {
  let remaining = 5;
  const reserve = async () => remaining-- > 0;
  return {
    async fetchPage(url, signal, reserveRender = reserve) {
      const page = await reader.fetchPage(url, signal);
      const useBrowser = Boolean(browser?.available());
      const useWorkspace = workspace.capability().render.state === 'ready';
      if ((!useBrowser && !useWorkspace) || !needsRender(page)) return page;
      signal.throwIfAborted();
      if (!(await reserveRender())) return page;
      if (useBrowser && browser) {
        const live = await browser.renderPublicPage(page.finalUrl, signal).catch(() => null);
        signal.throwIfAborted();
        if (live?.dom.trim()) return { ...page, rendered: true, body: live.dom };
        if (!useWorkspace) return page;
      }
      const source = { url: page.finalUrl, fetchedAt: page.observedAt, approvalRef: randomUUID() };
      const output = await workspace.renderPage({ html: page.body, source }, { signal }).catch(() => null);
      signal.throwIfAborted();
      if (!output?.ok || !output.value.dom.trim()) return page;
      return { ...page, rendered: true, body: output.value.dom };
    },
  };
}
