import { randomUUID } from 'node:crypto';
import type { WorkspaceService } from '../workspace';
import { extractPage } from './html';
import { createPublicFetcher, type FetchedPage, type PageFetcher } from './net';
import { needsBrowser } from './observe';

type Renderer = Pick<WorkspaceService, 'capability' | 'renderPage'>;

function needsRender(page: FetchedPage): boolean {
  return !page.truncated && /html/i.test(page.contentType) && needsBrowser(extractPage(page.body, new URL(page.finalUrl)));
}

/** Only an already approved public response can reach the offline renderer. A refused
 * or inconclusive render leaves the original "needs JavaScript" evidence intact. */
export function researchFetcher(workspace: Renderer, reader: PageFetcher = createPublicFetcher()): PageFetcher {
  return {
    async fetchPage(url, signal) {
      const page = await reader.fetchPage(url, signal);
      if (workspace.capability().render.state !== 'ready' || !needsRender(page)) return page;
      signal.throwIfAborted();
      const source = { url: page.finalUrl, fetchedAt: page.observedAt, approvalRef: randomUUID() };
      const output = await workspace.renderPage({ html: page.body, source }, { signal });
      signal.throwIfAborted();
      if (!output.ok || !output.value.dom.trim()) return page;
      return { ...page, body: output.value.dom };
    },
  };
}
