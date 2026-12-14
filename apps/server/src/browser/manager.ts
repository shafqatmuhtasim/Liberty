import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from 'playwright-core';
import type { BrowserApprovalGate, BrowserApprovalOutcome } from './approvals';
import { createBrowserApprovalGate } from './approvals';
import {
  BrowserPolicyError,
  checkBrowserUrl,
  classifyBrowserAction,
  formatA11ySnapshot,
  isAllowedSubresourceUrl,
  type BrowserDomainPolicy,
  type BrowserUrlGuardOptions,
  type ElementRefMeta,
} from './policy';

export interface BrowserFramePayload {
  readonly sessionId: string;
  readonly url: string;
  readonly title: string;
  readonly imageBase64: string;
  readonly approval?: {
    readonly approvalId: string;
    readonly action: string;
    readonly reason: string;
    readonly url: string;
    readonly targetLabel: string;
    readonly status: 'pending' | 'approved' | 'denied';
  };
}

export type BrowserOp = 'open' | 'snapshot' | 'click' | 'type' | 'select' | 'scroll' | 'wait' | 'back' | 'close';

export interface BrowserActionRequest {
  readonly op: BrowserOp;
  readonly sessionId?: string;
  readonly url?: string;
  readonly ref?: string;
  readonly selector?: string;
  readonly text?: string;
  readonly value?: string;
  readonly direction?: 'up' | 'down';
  readonly pixels?: number;
  readonly ms?: number;
  readonly clear?: boolean;
  readonly pressEnter?: boolean;
}

export interface BrowserActionContext {
  readonly signal?: AbortSignal;
  readonly onFrame?: (frame: BrowserFramePayload) => void;
  readonly onSessionOpened?: (sessionId: string) => void;
  readonly sensitiveMode?: 'approve' | 'block';
}

export interface BrowserActionResult {
  readonly ok: boolean;
  readonly sessionId: string;
  readonly url: string;
  readonly title: string;
  readonly refs: readonly ElementRefMeta[];
  readonly text: string;
  readonly snapshotText: string;
  readonly closed?: boolean;
  readonly blocked?: 'approval_denied' | 'approval_timeout' | 'policy_blocked' | 'aborted';
  readonly error?: string;
}

export interface BrowserManagerOptions {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly executablePath?: string;
  readonly domainPolicy?: BrowserDomainPolicy;
  readonly urlGuard?: BrowserUrlGuardOptions;
  readonly maxSessions?: number;
  readonly idleTtlMs?: number;
  readonly approvalTimeoutMs?: number;
  readonly onFrame?: (frame: BrowserFramePayload) => void;
}

export interface BrowserManager {
  readonly approvals: BrowserApprovalGate;
  available(): boolean;
  run(action: BrowserActionRequest, ctx?: BrowserActionContext): Promise<BrowserActionResult>;
  renderPublicPage(url: string, signal: AbortSignal): Promise<{ readonly finalUrl: string; readonly dom: string }>;
  closeSession(sessionId: string): Promise<void>;
  closeSessions(sessionIds: Iterable<string>): Promise<void>;
  dispose(): Promise<void>;
}

interface SessionState {
  readonly id: string;
  readonly context: BrowserContext;
  readonly page: Page;
  lastRefs: readonly ElementRefMeta[];
  lastText: string;
  lastActiveMs: number;
  queue: Promise<unknown>;
}

const DEFAULT_MAX_SESSIONS = 3;
const DEFAULT_IDLE_TTL_MS = 5 * 60_000;
const NAV_TIMEOUT_MS = 20_000;
const ACTION_TIMEOUT_MS = 8_000;

const STANDARD_BROWSER_PATHS = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/snap/bin/chromium',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
] as const;

export function resolveBrowserExecutable(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const configured = [env['LIBERTY_BROWSER_EXECUTABLE'], env['LIBERTY_WORKSPACE_BROWSER']]
    .map((p) => p?.trim() ?? '')
    .filter(Boolean);
  for (const candidate of configured) {
    if (existsSync(candidate)) return candidate;
  }
  try {
    const pwPath = chromium.executablePath();
    if (pwPath && existsSync(pwPath)) return pwPath;
  } catch {
    // Ignore Playwright path resolution errors when fallback system binaries exist.
  }
  for (const candidate of STANDARD_BROWSER_PATHS) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

const settle = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function waitPageSettled(page: Page, networkMs = 1_500, settleMs = 120): Promise<void> {
  await page.waitForLoadState('domcontentloaded', { timeout: 5_000 }).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: networkMs }).catch(() => undefined);
  await settle(settleMs);
}

async function collectDomSnapshot(page: Page): Promise<{ readonly refs: readonly ElementRefMeta[]; readonly text: string }> {
  return page.evaluate(() => {
    for (const old of document.querySelectorAll('[data-liberty-ref]')) {
      old.removeAttribute('data-liberty-ref');
    }

    const candidates = document.querySelectorAll(
      'a[href], button, input, select, textarea, [role="button"], [role="link"], [role="tab"], [role="textbox"], [role="searchbox"], [role="checkbox"], [role="radio"], [tabindex]:not([tabindex="-1"])',
    );
    const seen = new Set<Element>();
    const refs: Array<{
      ref: string;
      role: string;
      name: string;
      tag: string;
      inputType: string;
      isSubmit: boolean;
      autocomplete: string;
      disabled: boolean;
      value?: string;
      checked?: boolean;
    }> = [];

    let count = 0;
    for (const el of candidates) {
      if (seen.has(el) || count >= 80) continue;
      seen.add(el);

      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      if (rect.width <= 0 || rect.height <= 0 || style.display === 'none' || style.visibility === 'hidden') continue;

      count += 1;
      const ref = `e${String(count)}`;
      el.setAttribute('data-liberty-ref', ref);

      const tag = el.tagName.toLowerCase();
      const input = el as HTMLInputElement;
      const inputType = tag === 'input' || tag === 'button' ? (input.type || '').toLowerCase() : '';
      const role =
        el.getAttribute('role') ||
        (tag === 'a'
          ? 'link'
          : tag === 'button'
            ? 'button'
            : tag === 'select'
              ? 'combobox'
              : tag === 'textarea'
                ? 'textbox'
                : tag === 'input'
                  ? inputType === 'checkbox'
                    ? 'checkbox'
                    : inputType === 'radio'
                      ? 'radio'
                      : inputType === 'search'
                        ? 'searchbox'
                        : 'textbox'
                  : tag);
      const aria = el.getAttribute('aria-label') || '';
      const labelled = input.labels?.[0]?.innerText?.trim() || '';
      const rawText = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const placeholder = el.getAttribute('placeholder') || '';
      const name = (aria || labelled || rawText || placeholder || el.getAttribute('name') || '').slice(0, 140);
      const isSubmit =
        (tag === 'input' && (inputType === 'submit' || inputType === 'image')) ||
        (tag === 'button' && inputType === 'submit' && el.closest('form') !== null);

      const entry: {
        ref: string;
        role: string;
        name: string;
        tag: string;
        inputType: string;
        isSubmit: boolean;
        autocomplete: string;
        disabled: boolean;
        value?: string;
        checked?: boolean;
      } = {
        ref,
        role,
        name,
        tag,
        inputType,
        isSubmit,
        autocomplete: (el.getAttribute('autocomplete') || '').toLowerCase(),
        disabled: 'disabled' in el ? Boolean((el as HTMLButtonElement).disabled) : false,
      };
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        if (inputType === 'checkbox' || inputType === 'radio') {
          entry.checked = Boolean(input.checked);
        } else if (inputType === 'password') {
          entry.value = input.value ? '••••' : '';
        } else if (typeof input.value === 'string' && input.value !== '') {
          entry.value = input.value.slice(0, 120);
        }
      }
      refs.push(entry);
    }

    const bodyText = (document.body?.innerText || document.documentElement?.textContent || '').slice(0, 24_000);
    return { refs, text: bodyText };
  });
}

async function inspectLocatorMeta(locator: Locator): Promise<Partial<ElementRefMeta>> {
  return locator.evaluate((el) => {
    const tag = el.tagName.toLowerCase();
    const input = el as HTMLInputElement;
    const inputType = tag === 'input' || tag === 'button' ? (input.type || '').toLowerCase() : '';
    const role =
      el.getAttribute('role') ||
      (tag === 'a'
        ? 'link'
        : tag === 'button'
          ? 'button'
          : tag === 'select'
            ? 'combobox'
            : tag === 'textarea'
              ? 'textbox'
              : tag === 'input'
                ? inputType === 'search'
                  ? 'searchbox'
                  : 'textbox'
                : tag);
    const aria = el.getAttribute('aria-label') || '';
    const labelled = input.labels?.[0]?.innerText?.trim() || '';
    const rawText = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const placeholder = el.getAttribute('placeholder') || '';
    const name = (aria || labelled || rawText || placeholder || el.getAttribute('name') || '').slice(0, 140);
    const isSubmit =
      (tag === 'input' && (inputType === 'submit' || inputType === 'image')) ||
      (tag === 'button' && inputType === 'submit' && el.closest('form') !== null);
    return {
      ref: el.getAttribute('data-liberty-ref') || '',
      role,
      name,
      tag,
      inputType,
      isSubmit,
      autocomplete: (el.getAttribute('autocomplete') || '').toLowerCase(),
      disabled: 'disabled' in el ? Boolean((el as HTMLButtonElement).disabled) : false,
    };
  });
}

function resolveTargetLocator(page: Page, req: BrowserActionRequest): Locator {
  if (req.ref?.trim()) {
    const cleanRef = req.ref.trim().replace(/^\[|\]$/g, '');
    return page.locator(`[data-liberty-ref="${cleanRef}"]`).first();
  }
  if (req.selector?.trim()) {
    return page.locator(req.selector.trim()).first();
  }
  if (req.text?.trim()) {
    const needle = req.text.trim();
    return page
      .getByRole('button', { name: needle })
      .or(page.getByRole('link', { name: needle }))
      .or(page.getByRole('tab', { name: needle }))
      .or(page.getByLabel(needle))
      .or(page.getByText(needle))
      .first();
  }
  throw new Error(`Browser ${req.op} requires ref, selector, or text to locate a target element.`);
}

/** Creates an isolated Playwright/Chromium browser session manager with SSRF routing, a11y refs, frame streaming, and approval pauses. */
export function createBrowserManager(options: BrowserManagerOptions = {}): BrowserManager {
  const env = options.env ?? process.env;
  const approvals = createBrowserApprovalGate(
    options.approvalTimeoutMs !== undefined ? { defaultTimeoutMs: options.approvalTimeoutMs } : undefined,
  );
  const urlGuard: BrowserUrlGuardOptions = {
    ...options.urlGuard,
    ...(options.domainPolicy ? { policy: options.domainPolicy } : {}),
  };
  const maxSessions = Math.max(1, options.maxSessions ?? DEFAULT_MAX_SESSIONS);
  const idleTtlMs = Math.max(1_000, options.idleTtlMs ?? DEFAULT_IDLE_TTL_MS);

  const sessions = new Map<string, SessionState>();
  let browserPromise: Promise<Browser> | null = null;
  let disposed = false;

  const findExecutable = (): string | null => {
    if (options.executablePath && existsSync(options.executablePath)) return options.executablePath;
    return resolveBrowserExecutable(env);
  };

  const getBrowser = async (): Promise<Browser> => {
    if (disposed) throw new Error('Browser manager has been disposed.');
    if (!browserPromise) {
      const executablePath = findExecutable();
      if (!executablePath) {
        throw new Error('No Chromium executable found (set LIBERTY_BROWSER_EXECUTABLE or install Playwright Chromium).');
      }
      browserPromise = chromium
        .launch({
          headless: true,
          executablePath,
          args: [
            '--no-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-extensions',
            '--disable-background-networking',
            '--disable-sync',
            '--no-first-run',
          ],
        })
        .catch((err: unknown) => {
          browserPromise = null;
          throw err;
        });
    }
    return browserPromise;
  };

  const installGuards = async (context: BrowserContext): Promise<void> => {
    const dnsCache = new Map<string, { readonly allowed: boolean; readonly expiresAt: number }>();
    context.on('page', (newPage) => {
      // Single-page isolation per session; deny secondary popups opened by untrusted sites.
      const existing = context.pages();
      if (existing.length > 1 && existing[0] !== newPage) {
        void newPage.close().catch(() => undefined);
      }
    });
    await context.route('**/*', async (route) => {
      try {
        const req = route.request();
        const url = req.url();
        if (req.isNavigationRequest()) {
          await checkBrowserUrl(url, urlGuard);
          await route.continue();
          return;
        }
        const ok = await isAllowedSubresourceUrl(url, urlGuard, dnsCache);
        if (ok) await route.continue();
        else await route.abort('blockedbyclient');
      } catch {
        await route.abort('blockedbyclient').catch(() => undefined);
      }
    });
  };

  const closeSession = async (sessionId: string): Promise<void> => {
    const session = sessions.get(sessionId);
    if (!session) return;
    sessions.delete(sessionId);
    await session.context.close().catch(() => undefined);
  };

  const closeSessions = async (ids: Iterable<string>): Promise<void> => {
    await Promise.all([...ids].map((id) => closeSession(id)));
  };

  const evictStaleAndOverflow = async (): Promise<void> => {
    const now = Date.now();
    for (const [id, s] of sessions.entries()) {
      if (now - s.lastActiveMs > idleTtlMs) await closeSession(id);
    }
    while (sessions.size >= maxSessions) {
      let oldest: SessionState | null = null;
      for (const s of sessions.values()) {
        if (!oldest || s.lastActiveMs < oldest.lastActiveMs) oldest = s;
      }
      if (!oldest) break;
      await closeSession(oldest.id);
    }
  };

  const createSession = async (): Promise<SessionState> => {
    await evictStaleAndOverflow();
    const browser = await getBrowser();
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      acceptDownloads: false,
      permissions: [],
      ignoreHTTPSErrors: false,
    });
    await installGuards(context);
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(NAV_TIMEOUT_MS);
    page.setDefaultTimeout(ACTION_TIMEOUT_MS);

    const session: SessionState = {
      id: `br-${randomUUID().slice(0, 12)}`,
      context,
      page,
      lastRefs: [],
      lastText: '',
      lastActiveMs: Date.now(),
      queue: Promise.resolve(),
    };
    sessions.set(session.id, session);
    return session;
  };

  const captureFrame = async (
    page: Page,
    sessionId: string,
    emit?: (frame: BrowserFramePayload) => void,
    approval?: BrowserFramePayload['approval'],
  ): Promise<void> => {
    if (!emit) return;
    try {
      const buf = await page.screenshot({ type: 'jpeg', quality: 55, timeout: 5_000 });
      const url = page.url();
      const title = await page.title().catch(() => '');
      emit({
        sessionId,
        url,
        title,
        imageBase64: buf.toString('base64'),
        ...(approval ? { approval } : {}),
      });
    } catch {
      // Best-effort frame streaming; closing/navigating pages never abort actions.
    }
  };

  const snapshotAndEmit = async (
    session: SessionState,
    emit?: (frame: BrowserFramePayload) => void,
  ): Promise<BrowserActionResult> => {
    const collected = await collectDomSnapshot(session.page);
    session.lastRefs = collected.refs;
    session.lastText = collected.text;
    session.lastActiveMs = Date.now();
    const url = session.page.url();
    const title = await session.page.title().catch(() => '');
    await captureFrame(session.page, session.id, emit);
    return {
      ok: true,
      sessionId: session.id,
      url,
      title,
      refs: collected.refs,
      text: collected.text,
      snapshotText: formatA11ySnapshot({
        sessionId: session.id,
        url,
        title,
        refs: collected.refs,
        text: collected.text,
      }),
    };
  };

  const awaitApproval = async (
    session: SessionState,
    op: BrowserOp,
    reason: string,
    targetLabel: string,
    ctx: BrowserActionContext,
    emit?: (frame: BrowserFramePayload) => void,
  ): Promise<{ readonly outcome: BrowserApprovalOutcome; readonly approvalId: string }> => {
    if (ctx.sensitiveMode === 'block') {
      return { outcome: 'denied', approvalId: 'blocked' };
    }
    const url = session.page.url();
    const { approvalId, wait } = approvals.request(
      { sessionId: session.id, action: op, reason, url, targetLabel },
      ctx.signal,
    );
    await captureFrame(session.page, session.id, emit, {
      approvalId,
      action: op,
      reason,
      url,
      targetLabel,
      status: 'pending',
    });
    const outcome = await wait;
    await captureFrame(session.page, session.id, emit, {
      approvalId,
      action: op,
      reason,
      url,
      targetLabel,
      status: outcome === 'approved' ? 'approved' : 'denied',
    });
    return { outcome, approvalId };
  };

  const executeOnSession = async (
    session: SessionState,
    req: BrowserActionRequest,
    ctx: BrowserActionContext,
  ): Promise<BrowserActionResult> => {
    const emit = ctx.onFrame ?? options.onFrame;
    ctx.signal?.throwIfAborted();

    switch (req.op) {
      case 'open': {
        const rawUrl = req.url?.trim();
        if (!rawUrl) throw new Error('browser open requires url');
        const checked = await checkBrowserUrl(rawUrl, urlGuard);
        await session.page.goto(checked.href, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT_MS });
        await waitPageSettled(session.page, 2_500, 150);
        return snapshotAndEmit(session, emit);
      }

      case 'snapshot': {
        return snapshotAndEmit(session, emit);
      }

      case 'click': {
        const locator = resolveTargetLocator(session.page, req);
        if ((await locator.count()) === 0) throw new Error('Target element not found on current page.');
        const domMeta = await inspectLocatorMeta(locator);
        const refMeta = domMeta.ref ? session.lastRefs.find((r) => r.ref === domMeta.ref) : undefined;
        const target = { ...refMeta, ...domMeta };
        const verdict = classifyBrowserAction({ action: 'click', target, text: req.text });

        await locator.scrollIntoViewIfNeeded().catch(() => undefined);
        if (verdict.sensitive) {
          const { outcome } = await awaitApproval(
            session,
            'click',
            verdict.reason,
            verdict.targetLabel,
            ctx,
            emit,
          );
          if (outcome !== 'approved') {
            const url = session.page.url();
            const title = await session.page.title().catch(() => '');
            return {
              ok: false,
              sessionId: session.id,
              url,
              title,
              refs: session.lastRefs,
              text: session.lastText,
              snapshotText: formatA11ySnapshot({
                sessionId: session.id,
                url,
                title,
                refs: session.lastRefs,
                text: session.lastText,
              }),
              blocked: outcome === 'timeout' ? 'approval_timeout' : outcome === 'aborted' ? 'aborted' : 'approval_denied',
              error: `Action paused and ${outcome}: ${verdict.reason}`,
            };
          }
        }
        await locator.click({ timeout: ACTION_TIMEOUT_MS });
        await waitPageSettled(session.page);
        return snapshotAndEmit(session, emit);
      }

      case 'type': {
        const textValue = req.text ?? req.value;
        if (textValue === undefined) throw new Error('browser type requires text');
        const locator = resolveTargetLocator(session.page, { ...req, text: undefined });
        if ((await locator.count()) === 0) throw new Error('Target input element not found on current page.');
        const domMeta = await inspectLocatorMeta(locator);
        const refMeta = domMeta.ref ? session.lastRefs.find((r) => r.ref === domMeta.ref) : undefined;
        const target = { ...refMeta, ...domMeta };
        const verdict = classifyBrowserAction({ action: 'type', target, pressEnter: req.pressEnter });

        await locator.scrollIntoViewIfNeeded().catch(() => undefined);
        if (verdict.sensitive) {
          const { outcome } = await awaitApproval(
            session,
            'type',
            verdict.reason,
            verdict.targetLabel,
            ctx,
            emit,
          );
          if (outcome !== 'approved') {
            const url = session.page.url();
            const title = await session.page.title().catch(() => '');
            return {
              ok: false,
              sessionId: session.id,
              url,
              title,
              refs: session.lastRefs,
              text: session.lastText,
              snapshotText: formatA11ySnapshot({
                sessionId: session.id,
                url,
                title,
                refs: session.lastRefs,
                text: session.lastText,
              }),
              blocked: outcome === 'timeout' ? 'approval_timeout' : outcome === 'aborted' ? 'aborted' : 'approval_denied',
              error: `Typing paused and ${outcome}: ${verdict.reason}`,
            };
          }
        }
        if (req.clear !== false) {
          await locator.fill(textValue, { timeout: ACTION_TIMEOUT_MS });
        } else {
          await locator.click({ timeout: ACTION_TIMEOUT_MS });
          await session.page.keyboard.type(textValue);
        }
        if (req.pressEnter) {
          await locator.press('Enter', { timeout: ACTION_TIMEOUT_MS });
        }
        await waitPageSettled(session.page);
        return snapshotAndEmit(session, emit);
      }

      case 'select': {
        const value = req.value ?? req.text;
        if (value === undefined) throw new Error('browser select requires value');
        const locator = resolveTargetLocator(session.page, { ...req, text: undefined });
        if ((await locator.count()) === 0) throw new Error('Target select element not found on current page.');
        await locator.selectOption(value, { timeout: ACTION_TIMEOUT_MS });
        await waitPageSettled(session.page);
        return snapshotAndEmit(session, emit);
      }

      case 'scroll': {
        const delta = (req.direction === 'up' ? -1 : 1) * (req.pixels ?? 600);
        await session.page.evaluate((dy) => window.scrollBy(0, dy), delta);
        await settle(150);
        return snapshotAndEmit(session, emit);
      }

      case 'wait': {
        const ms = Math.min(30_000, Math.max(50, req.ms ?? 1_000));
        await settle(ms);
        return snapshotAndEmit(session, emit);
      }

      case 'back': {
        await session.page.goBack({ waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT_MS }).catch(() => undefined);
        await waitPageSettled(session.page);
        return snapshotAndEmit(session, emit);
      }

      case 'close':
        await closeSession(session.id);
        return {
          ok: true,
          sessionId: session.id,
          url: '',
          title: '',
          refs: [],
          text: '',
          snapshotText: `Closed browser session ${session.id}.`,
          closed: true,
        };
    }
  };

  const run: BrowserManager['run'] = async (req, ctx = {}) => {
    if (req.op === 'close') {
      if (req.sessionId) await closeSession(req.sessionId);
      return {
        ok: true,
        sessionId: req.sessionId ?? '',
        url: '',
        title: '',
        refs: [],
        text: '',
        snapshotText: req.sessionId ? `Closed browser session ${req.sessionId}.` : 'No active session specified.',
        closed: true,
      };
    }

    let session = req.sessionId ? sessions.get(req.sessionId) : undefined;
    let newlyOpened = false;
    if (!session) {
      if (req.op !== 'open') {
        throw new Error(
          req.sessionId
            ? `Unknown or expired browser session "${req.sessionId}". Call browser open first.`
            : 'No browser sessionId provided. Call browser open first.',
        );
      }
      session = await createSession();
      newlyOpened = true;
      ctx.onSessionOpened?.(session.id);
    }

    const active = session;
    const queued = active.queue.then(() => executeOnSession(active, req, ctx));
    active.queue = queued.catch(() => undefined);

    try {
      return await queued;
    } catch (err) {
      if (newlyOpened && err instanceof BrowserPolicyError) {
        await closeSession(active.id);
      }
      throw err;
    }
  };

  const renderPublicPage: BrowserManager['renderPublicPage'] = async (rawUrl, signal) => {
    signal.throwIfAborted();
    const checked = await checkBrowserUrl(rawUrl, urlGuard);
    const browser = await getBrowser();
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      acceptDownloads: false,
      permissions: [],
      ignoreHTTPSErrors: false,
    });
    await installGuards(context);
    try {
      const page = await context.newPage();
      page.setDefaultNavigationTimeout(NAV_TIMEOUT_MS);
      page.setDefaultTimeout(ACTION_TIMEOUT_MS);
      await page.goto(checked.href, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT_MS });
      await waitPageSettled(page, 2_500, 150);
      signal.throwIfAborted();
      const dom = (await page.content()).slice(0, 1_000_000);
      return { finalUrl: page.url(), dom };
    } finally {
      await context.close().catch(() => undefined);
    }
  };

  return {
    approvals,
    available: () => findExecutable() !== null,
    run,
    renderPublicPage,
    closeSession,
    closeSessions,
    dispose: async () => {
      disposed = true;
      approvals.dispose();
      await Promise.all([...sessions.keys()].map((id) => closeSession(id)));
      const b = browserPromise;
      browserPromise = null;
      if (b) {
        const inst = await b.catch(() => null);
        await inst?.close().catch(() => undefined);
      }
    },
  };
}
