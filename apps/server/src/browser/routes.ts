import type { Hono } from 'hono';
import type { Env } from '../app';
import type { BrowserApprovalGate } from './approvals';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mounts owner-authenticated 1-tap approval routes for live browser pauses (`/api/v1/browser/approvals`). */
export function mountBrowserRoutes(app: Hono<Env>, approvals: BrowserApprovalGate): void {
  app.get('/api/v1/browser/approvals', (c) => c.json({ pending: approvals.listPending() }));

  app.post('/api/v1/browser/approvals/:id/approve', (c) => {
    const id = c.req.param('id') ?? '';
    if (!UUID_RE.test(id)) return c.json({ error: 'invalid', issues: ['approval id must be a uuid'] }, 400);
    const out = approvals.resolve(id, 'approved');
    if (out.ok) return c.json({ status: 'approved', record: out.record });
    return c.json({ error: out.code }, out.code === 'not_found' ? 404 : 409);
  });

  app.post('/api/v1/browser/approvals/:id/deny', (c) => {
    const id = c.req.param('id') ?? '';
    if (!UUID_RE.test(id)) return c.json({ error: 'invalid', issues: ['approval id must be a uuid'] }, 400);
    const out = approvals.resolve(id, 'denied');
    if (out.ok) return c.json({ status: 'denied', record: out.record });
    return c.json({ error: out.code }, out.code === 'not_found' ? 404 : 409);
  });
}
