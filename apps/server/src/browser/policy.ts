import dns from 'node:dns';
import { isIP } from 'node:net';
import { FetchError, isPublicAddress, parsePublicUrl, type Resolved } from '../research/net';

export class BrowserPolicyError extends Error {
  constructor(
    readonly code: 'invalid_url' | 'blocked_url' | 'blocked_domain' | 'dns_blocked',
    message: string,
  ) {
    super(message);
    this.name = 'BrowserPolicyError';
  }
}

export interface BrowserDomainPolicy {
  readonly allowedDomains?: readonly string[];
  readonly blockedDomains?: readonly string[];
}

export interface BrowserUrlGuardOptions {
  readonly policy?: BrowserDomainPolicy;
  readonly allowAddress?: (ip: string) => boolean;
  readonly allowAnyPort?: boolean;
  readonly resolve?: (hostname: string) => Promise<readonly Resolved[]>;
}

export interface ElementRefMeta {
  readonly ref: string;
  readonly role: string;
  readonly name: string;
  readonly tag: string;
  readonly inputType: string;
  readonly isSubmit: boolean;
  readonly autocomplete: string;
  readonly disabled: boolean;
  readonly value?: string;
  readonly checked?: boolean;
}

export type SensitiveClassification =
  | { readonly sensitive: false }
  | { readonly sensitive: true; readonly reason: string; readonly targetLabel: string };

const ALWAYS_BLOCKED_HOSTS: ReadonlySet<string> = new Set([
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
  '100.100.100.200',
  'fd00:ec2::254',
]);

const SENSITIVE_SUBMIT_RE =
  /\b(?:submit|pay(?: now)?|purchase|buy(?: now)?|complete checkout|place order|confirm(?: order| booking| purchase| transfer| payment| deletion)?|book now|complete(?: order| payment| purchase)?|send(?: money| email| message| payment)?|transfer|wire|delete|remove account|destroy|close account|deactivate|sign in|log in|login|authorize|grant access|publish|post reply|apply now)\b/i;

const SENSITIVE_INPUT_RE =
  /\b(?:password|passcode|current-password|new-password|one-time-code|otp|2fa|cvv|cvc|cc-number|cc-csc|cc-exp|card number|security code|routing number|account number|ssn|secret|api key|token)\b/i;

function bareHostOf(url: URL): string {
  return url.hostname.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0] ?? '';
}

function domainMatches(hostname: string, rule: string): boolean {
  const clean = rule.trim().toLowerCase().replace(/^\*\./, '').replace(/^\.+/, '');
  if (!clean) return false;
  return hostname === clean || hostname.endsWith(`.${clean}`);
}

/** Validates a browser destination URL against SSRF rules, metadata hosts, domain allow/block lists, and resolved IPs. */
export async function checkBrowserUrl(rawUrl: string, opts: BrowserUrlGuardOptions = {}): Promise<URL> {
  const allowAddress = opts.allowAddress ?? isPublicAddress;
  const allowAnyPort = opts.allowAnyPort ?? false;
  let url: URL;
  try {
    url = parsePublicUrl(rawUrl, allowAddress, allowAnyPort);
  } catch (err) {
    if (err instanceof FetchError) {
      throw new BrowserPolicyError(err.code === 'invalid_url' ? 'invalid_url' : 'blocked_url', err.message);
    }
    throw err;
  }

  const host = bareHostOf(url);
  if (ALWAYS_BLOCKED_HOSTS.has(host)) {
    throw new BrowserPolicyError('blocked_url', `Blocked internal metadata host "${host}".`);
  }

  const blocked = opts.policy?.blockedDomains ?? [];
  if (blocked.some((rule) => domainMatches(host, rule))) {
    throw new BrowserPolicyError('blocked_domain', `Domain "${host}" is blocked by browser policy.`);
  }

  const allowed = opts.policy?.allowedDomains ?? [];
  if (allowed.length > 0 && !allowed.some((rule) => domainMatches(host, rule))) {
    throw new BrowserPolicyError('blocked_domain', `Domain "${host}" is not in allowed browser domains.`);
  }

  if (isIP(host) === 0) {
    const resolve =
      opts.resolve ?? ((hostname: string) => dns.promises.lookup(hostname, { all: true, verbatim: true }));
    let answers: readonly Resolved[];
    try {
      answers = await resolve(host);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new BrowserPolicyError('dns_blocked', `DNS lookup failed for "${host}": ${msg}`);
    }
    if (answers.length === 0 || !answers.every((ans) => allowAddress(ans.address))) {
      throw new BrowserPolicyError('dns_blocked', `Host "${host}" resolved to a private or blocked address.`);
    }
  }

  return url;
}

/** Checks a browser subresource request using a bounded per-context DNS verdict cache. */
export async function isAllowedSubresourceUrl(
  rawUrl: string,
  opts: BrowserUrlGuardOptions,
  dnsCache: Map<string, { readonly allowed: boolean; readonly expiresAt: number }>,
  nowMs = Date.now(),
): Promise<boolean> {
  if (rawUrl === 'about:blank' || rawUrl.startsWith('data:image/')) return true;
  if (!/^https?:\/\//i.test(rawUrl)) return false;

  let parsed: URL;
  try {
    parsed = parsePublicUrl(rawUrl, opts.allowAddress ?? isPublicAddress, opts.allowAnyPort ?? false);
  } catch {
    return false;
  }

  const host = bareHostOf(parsed);
  if (ALWAYS_BLOCKED_HOSTS.has(host)) return false;
  const blocked = opts.policy?.blockedDomains ?? [];
  if (blocked.some((rule) => domainMatches(host, rule))) return false;
  const allowed = opts.policy?.allowedDomains ?? [];
  if (allowed.length > 0 && !allowed.some((rule) => domainMatches(host, rule))) return false;

  const cached = dnsCache.get(host);
  if (cached && cached.expiresAt > nowMs) return cached.allowed;

  try {
    await checkBrowserUrl(parsed.href, opts);
    dnsCache.set(host, { allowed: true, expiresAt: nowMs + 60_000 });
    return true;
  } catch {
    dnsCache.set(host, { allowed: false, expiresAt: nowMs + 10_000 });
    return false;
  }
}

/** Classifies whether an interactive browser action submits a form, enters secrets, or triggers a high-impact action. */
export function classifyBrowserAction(input: {
  readonly action: 'click' | 'type' | 'select';
  readonly target?: Partial<ElementRefMeta>;
  readonly pressEnter?: boolean;
  readonly text?: string;
}): SensitiveClassification {
  const target = input.target ?? {};
  const labelText = (target.name || input.text || target.tag || input.action).trim();

  if (input.action === 'select') return { sensitive: false };

  if (input.action === 'type') {
    const typeLower = (target.inputType ?? '').toLowerCase();
    const acLower = (target.autocomplete ?? '').toLowerCase();
    if (typeLower === 'password') {
      return {
        sensitive: true,
        reason: 'Entering text into a password field requires owner approval',
        targetLabel: labelText || 'password field',
      };
    }
    const hintText = `${acLower} ${target.name ?? ''}`.trim();
    if (SENSITIVE_INPUT_RE.test(hintText)) {
      return {
        sensitive: true,
        reason: 'Entering sensitive credential or payment information requires owner approval',
        targetLabel: labelText || 'sensitive field',
      };
    }
    if (input.pressEnter === true && typeLower !== 'search' && target.role !== 'searchbox') {
      return {
        sensitive: true,
        reason: 'Submitting a non-search form with Enter requires owner approval',
        targetLabel: labelText || 'form input',
      };
    }
    return { sensitive: false };
  }

  if (target.isSubmit === true || (target.inputType ?? '').toLowerCase() === 'submit') {
    return {
      sensitive: true,
      reason: 'Form submission requires owner approval',
      targetLabel: labelText || 'submit button',
    };
  }

  const combined = `${target.name ?? ''} ${input.text ?? ''}`.trim();
  if (SENSITIVE_SUBMIT_RE.test(combined)) {
    return {
      sensitive: true,
      reason: `High-impact browser action "${labelText}" requires owner approval`,
      targetLabel: labelText,
    };
  }

  return { sensitive: false };
}

/** Formats interactive element refs and bounded visible page text into an LLM-ready snapshot block. */
export function formatA11ySnapshot(input: {
  readonly sessionId: string;
  readonly url: string;
  readonly title: string;
  readonly refs: readonly ElementRefMeta[];
  readonly text: string;
  readonly maxTextChars?: number;
}): string {
  const maxChars = input.maxTextChars ?? 8_000;
  const refLines = input.refs.slice(0, 60).map((r) => {
    const attrs: string[] = [];
    if (r.isSubmit) attrs.push('submit');
    if (r.inputType && r.inputType !== 'text') attrs.push(`type=${r.inputType}`);
    if (r.value) attrs.push(`value=${JSON.stringify(r.value.slice(0, 80))}`);
    if (r.checked !== undefined) attrs.push(`checked=${String(r.checked)}`);
    if (r.disabled) attrs.push('disabled');
    const suffix = attrs.length > 0 ? ` (${attrs.join(', ')})` : '';
    const label = r.name ? ` ${JSON.stringify(r.name.slice(0, 120))}` : '';
    return `[${r.ref}] ${r.role || r.tag}${label}${suffix}`;
  });
  const body = input.text.replace(/\r\n/g, '\n').trim();
  const clipped = body.length > maxChars ? `${body.slice(0, maxChars)}\n…[truncated ${String(body.length - maxChars)} chars]` : body;

  return [
    `Session: ${input.sessionId}`,
    `URL: ${input.url}`,
    `Title: ${input.title || '(untitled)'}`,
    '',
    'Interactive Elements:',
    refLines.length > 0 ? refLines.join('\n') : '(none)',
    '',
    'Visible Text:',
    clipped || '(empty)',
  ].join('\n');
}
