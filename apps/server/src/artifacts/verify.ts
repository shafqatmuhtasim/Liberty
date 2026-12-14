import { Script } from 'node:vm';
import { verifyPureArtifact, type VerifyArtifactInput, type VerifyIssue, type VerifyOutcome } from '@liberty/domain';

const SCRIPT_TAG_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const SRC_ATTR_RE = /\bsrc\s*=/i;
const NON_JS_TYPE_RE =
  /\btype\s*=\s*(?:"(?:application\/(?:ld\+)?json|importmap)"|'(?:application\/(?:ld\+)?json|importmap)'|(?:application\/(?:ld\+)?json|importmap))\b/i;

function verifyPrototypeInlineScripts(body: string): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  let idx = 0;
  SCRIPT_TAG_RE.lastIndex = 0;
  for (const match of body.matchAll(SCRIPT_TAG_RE)) {
    const attrs = match[1] ?? '';
    const code = match[2] ?? '';
    if (SRC_ATTR_RE.test(attrs) || NON_JS_TYPE_RE.test(attrs)) continue;
    idx += 1;
    if (code.trim() === '') continue;
    try {
      // Compile-only syntax validation: never execute untrusted prototype code on the server.
      new Script(code, { filename: `prototype-script-${String(idx)}.js` });
    } catch (err) {
      issues.push({
        code: 'html_script_syntax',
        location: `script #${String(idx)}`,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return issues;
}

/**
 * Full Verify-Before-Surface gate combining pure domain checks (sheets, charts, CSV tables,
 * prototype structure & offline invariants, citation bounds) with server-side inline `<script>`
 * syntax compilation via `node:vm`.
 */
export function verifyArtifactServer(input: VerifyArtifactInput): VerifyOutcome {
  const pure = verifyPureArtifact(input);
  const issues: VerifyIssue[] = pure.ok ? [] : [...pure.issues];

  if (input.kind === 'prototype' && !issues.some((i) => i.code === 'size_or_format')) {
    issues.push(...verifyPrototypeInlineScripts(input.body));
  }

  return issues.length === 0 ? { ok: true } : { ok: false, issues };
}
