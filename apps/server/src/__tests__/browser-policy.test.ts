import { describe, expect, it } from 'vitest';
import {
  BrowserPolicyError,
  checkBrowserUrl,
  classifyBrowserAction,
  createBrowserApprovalGate,
  formatA11ySnapshot,
  isAllowedSubresourceUrl,
} from '../browser';

describe('browser SSRF and domain policy', () => {
  const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];

  it('blocks internal IPs, localhost, metadata endpoints, non-http schemes, and DNS rebinding', async () => {
    for (const url of [
      'http://127.0.0.1:4180/api/v1/health',
      'http://localhost:4174/',
      'http://169.254.169.254/latest/meta-data',
      'http://10.0.0.5/',
      'http://[::1]/',
      'file:///etc/passwd',
      'javascript:alert(1)',
    ]) {
      await expect(checkBrowserUrl(url, { resolve: publicDns })).rejects.toThrow(BrowserPolicyError);
    }

    await expect(
      checkBrowserUrl('https://rebind.evil.test/', {
        resolve: async () => [{ address: '127.0.0.1', family: 4 }],
      }),
    ).rejects.toMatchObject({ code: 'dns_blocked' });

    await expect(
      checkBrowserUrl('https://metadata.google.internal/computeMetadata/v1', {
        allowAnyPort: true,
        allowAddress: () => true,
        resolve: async () => [{ address: '169.254.169.254', family: 4 }],
      }),
    ).rejects.toMatchObject({ code: 'blocked_url' });
  });

  it('enforces domain allowlists, blocklists, and subresource filtering', async () => {
    const allowedUrl = await checkBrowserUrl('https://docs.example.org/guide', {
      policy: { allowedDomains: ['example.org'], blockedDomains: ['bad.example.org'] },
      resolve: publicDns,
    });
    expect(allowedUrl.hostname).toBe('docs.example.org');

    await expect(
      checkBrowserUrl('https://bad.example.org/phish', {
        policy: { allowedDomains: ['example.org'], blockedDomains: ['bad.example.org'] },
        resolve: publicDns,
      }),
    ).rejects.toMatchObject({ code: 'blocked_domain' });

    await expect(
      checkBrowserUrl('https://other.org/', {
        policy: { allowedDomains: ['example.org'] },
        resolve: publicDns,
      }),
    ).rejects.toMatchObject({ code: 'blocked_domain' });

    const dnsCache = new Map<string, { readonly allowed: boolean; readonly expiresAt: number }>();
    expect(await isAllowedSubresourceUrl('data:image/png;base64,AAAA', {}, dnsCache)).toBe(true);
    expect(await isAllowedSubresourceUrl('file:///etc/shadow', {}, dnsCache)).toBe(false);
    expect(await isAllowedSubresourceUrl('http://127.0.0.1/secret.js', {}, dnsCache)).toBe(false);
    expect(await isAllowedSubresourceUrl('https://cdn.example.org/app.js', { resolve: publicDns }, dnsCache)).toBe(true);
  });
});

describe('browser sensitive action classifier', () => {
  it('flags submit buttons, payment/delete/auth clicks, passwords, and form Enter while allowing safe navigation and search', () => {
    expect(
      classifyBrowserAction({
        action: 'click',
        target: { role: 'tab', name: 'Pricing', tag: 'button', inputType: 'button', isSubmit: false },
      }),
    ).toEqual({ sensitive: false });

    expect(
      classifyBrowserAction({
        action: 'click',
        target: { role: 'tab', name: 'Checkout', tag: 'button', inputType: 'button', isSubmit: false },
      }),
    ).toEqual({ sensitive: false });

    expect(
      classifyBrowserAction({
        action: 'click',
        target: { role: 'button', name: 'Confirm Order', tag: 'button', inputType: 'submit', isSubmit: true },
      }),
    ).toMatchObject({ sensitive: true });

    expect(
      classifyBrowserAction({
        action: 'click',
        target: { role: 'button', name: 'Pay £49 now', tag: 'button', inputType: 'button', isSubmit: false },
      }),
    ).toMatchObject({ sensitive: true });

    expect(
      classifyBrowserAction({
        action: 'type',
        target: { role: 'textbox', name: 'Password', tag: 'input', inputType: 'password', autocomplete: 'current-password' },
      }),
    ).toMatchObject({ sensitive: true });

    expect(
      classifyBrowserAction({
        action: 'type',
        target: { role: 'textbox', name: 'Card CVV', tag: 'input', inputType: 'text', autocomplete: 'cc-csc' },
      }),
    ).toMatchObject({ sensitive: true });

    expect(
      classifyBrowserAction({
        action: 'type',
        target: { role: 'searchbox', name: 'Filter plans', tag: 'input', inputType: 'search' },
        pressEnter: true,
      }),
    ).toEqual({ sensitive: false });

    expect(
      classifyBrowserAction({
        action: 'type',
        target: { role: 'textbox', name: 'Recipient email', tag: 'input', inputType: 'email' },
        pressEnter: true,
      }),
    ).toMatchObject({ sensitive: true });
  });

  it('formats bounded a11y snapshots with masked values and interactive refs', () => {
    const snap = formatA11ySnapshot({
      sessionId: 'br-test',
      url: 'https://example.org/app',
      title: 'Pricing App',
      refs: [
        {
          ref: 'e1',
          role: 'tab',
          name: 'Annual',
          tag: 'button',
          inputType: 'button',
          isSubmit: false,
          autocomplete: '',
          disabled: false,
        },
        {
          ref: 'e2',
          role: 'textbox',
          name: 'Password',
          tag: 'input',
          inputType: 'password',
          isSubmit: false,
          autocomplete: 'current-password',
          disabled: false,
          value: '••••',
        },
      ],
      text: 'Annual plan selected.',
    });
    expect(snap).toContain('[e1] tab "Annual"');
    expect(snap).toContain('[e2] textbox "Password" (type=password, value="••••")');
    expect(snap).toContain('Annual plan selected.');
  });
});

describe('browser single-use approval gate', () => {
  it('supports approve, deny, conflict rejection on double-resolve, timeout, and abort', async () => {
    const gate = createBrowserApprovalGate({ defaultTimeoutMs: 5_000 });
    const req1 = gate.request({
      sessionId: 'br-1',
      action: 'click',
      reason: 'Submit order',
      url: 'https://shop.example.org/checkout',
      targetLabel: 'Confirm Order',
    });
    expect(gate.listPending()).toHaveLength(1);
    const resolved1 = gate.resolve(req1.approvalId, 'approved');
    expect(resolved1).toMatchObject({ ok: true, record: { status: 'approved' } });
    expect(await req1.wait).toBe('approved');
    expect(gate.resolve(req1.approvalId, 'denied')).toMatchObject({ ok: false, code: 'already_resolved' });
    expect(gate.listPending()).toHaveLength(0);

    const req2 = gate.request({
      sessionId: 'br-1',
      action: 'click',
      reason: 'Delete project',
      url: 'https://app.example.org',
      targetLabel: 'Delete',
    });
    expect(gate.resolve(req2.approvalId, 'denied')).toMatchObject({ ok: true, record: { status: 'denied' } });
    expect(await req2.wait).toBe('denied');

    const req3 = gate.request(
      {
        sessionId: 'br-1',
        action: 'click',
        reason: 'Timeout test',
        url: 'https://app.example.org',
        targetLabel: 'Submit',
      },
      undefined,
      20,
    );
    expect(await req3.wait).toBe('timeout');

    const ac = new AbortController();
    const req4 = gate.request(
      {
        sessionId: 'br-1',
        action: 'click',
        reason: 'Abort test',
        url: 'https://app.example.org',
        targetLabel: 'Submit',
      },
      ac.signal,
    );
    ac.abort();
    expect(await req4.wait).toBe('aborted');

    gate.dispose();
  });
});
