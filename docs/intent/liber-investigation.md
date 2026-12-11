# Liber technical investigation

12 December 2026, Asia/Dhaka. Liberty `86e83dc` and Zitemaker Dashboard NEW `6377de0`. This is a snapshot of the source, isolated tests, and live checks. See the [product flows](liber-operator.md) and [release sequence](../../tasks/plan.md).

## What the first release depends on

Liberty already has durable messages, a working Antigravity connection, and push delivery. The missing link is ownership of the work after the phone disconnects. Start with a job that can finish on the server and publish a sourced brief. Add proactive checks once the same job can survive retries and restarts.

Two integrations need proof before promising the full prospecting example. Liberty has no general web search source. Its current Zitemaker connector expects a different API from the dashboard in this checkout. A report from supplied URLs is a useful first test. It cannot prove discovery or CRM duplicate checks.

## Live measurements

The first VPS reading was at 21:54:52 UTC on 11 December, or 03:54:52 on 12 December in Dhaka. A second reading at 21:56:32 UTC confirmed the idle memory range. Neither reading measured a working browser or model under load.

| Check | Observed | What it supports |
| --- | --- | --- |
| CPU and memory | 2 vCPUs, 1.86 GiB total RAM, 1.23 to 1.24 GiB available, 2 GiB swap almost unused | Try one model assignment at a time. Measure peak usage before deciding concurrency. |
| Service | Active. Second reading showed 87,502,848 bytes in the service group. No systemd memory ceiling. | The [640 MiB setting](../../deploy/server/liberty.service) limits the Node old generation only. Child processes and PostgreSQL also need RAM. |
| Storage | 23 GiB free on the root volume | Set an output budget and retention policy. [Nightly backup](../../deploy/server/backup.sh) includes the database and JSON settings. Add workspace files before relying on them. |
| Runtime | Node 24.24.0 and `agy` 1.5.29. No Docker, system browser on the checked path, or default Playwright cache for the service account. | Start with HTTP and readable text. Prove isolation and memory limits separately before scripts or browser sessions. |
| Live API | Health returned OK with no quarantined backends. Settings reported Auto, ACP first, one profile, and `gemini-4-hydrogen` selected. | The code supports multiple profiles. Only one was present for this check. |
| Provider check | [Test backend](../../apps/server/src/settings.ts) completed ACP initialization and session creation in 1,264 ms. Eight model IDs were advertised. [Usage](../../apps/server/src/agy-accounts.ts) returned five-hour and weekly buckets for two groups. | The handshake used no inference prompt or external tool. Advertised models and reported windows do not prove entitlement, throughput, or remaining jobs. |

No one changed service settings, installed a browser, or deployed code. No client records went to a model as part of this investigation. We did not measure peak memory, coding contention, cost per job, phone push receipt, or live dashboard access.

## What exists in Liberty

| Area | Evidence | Engineering consequence |
| --- | --- | --- |
| Main chat and threads | [StreamRef](../../packages/domain/src/blocks.ts), [session keys](../../packages/engine/src/codec.ts), and the [client store](../../packages/client/src/store.ts) already handle companion, Space, and thread streams. The [companion](../../packages/surfaces/src/shell/companion.tsx) also has voice controls. | Preserve the companion stream and existing thread IDs. Add a registry, titles, unread state, and navigation. Use a text-only composer for Liber. |
| Sync | [changesSince](../../packages/engine/src/sync.ts) forwards ledger purges but skips message upserts. The [schema](../../packages/engine/src/db/001_core.sql) restricts feed and lineage entity types. | A reconnect needs an explicit history refresh or targeted invalidation. Adding a job ID to an event without schema and client support will lose updates. |
| Disconnect and recovery | [Chat streaming](../../apps/server/src/app.ts) wires `sse.onAbort` to the signal passed into `liber.respond`. [UserPort.say](../../packages/engine/src/engine.ts) deduplicates a message by client ID. [Turn tickets](../../packages/engine/src/session.ts) live in a process-local WeakSet. | A durable input alone cannot restart execution. Revalidate the turn and mint a fresh ticket inside the engine after a worker claim. Explicit Stop and lost connections need separate signals. |
| Tools and trust | [Eight tools](../../packages/liber/src/tools.ts) are checked by the [runner](../../packages/liber/src/liber.ts), [ACP host](../../packages/liber/src/agy-acp.ts), [hook](../../packages/liber/src/pre-tool-guard.mjs), and [bridge](../../packages/liber/src/mcp-stdio-bridge.mjs). Unknown tools can quarantine a backend. | Add a narrow reviewed set of job operations across all checks. Keep other tools denied. The existing bridge lets ACP call Liberty. It cannot call the dashboard by itself. |
| Outside material | [Session reads](../../packages/engine/src/session.ts) keep external status for the session. [Drafting](../../packages/engine/src/engine.ts) refuses privileged intents in such sessions. | Give research its own session and preserve source labels. Main chat receives a system-generated reference. Opening a source retains its provenance. Privileged actions use a separate owner decision. |
| Memory | [History](../../packages/engine/src/history-window.ts) selects recent messages with a 48,000-character budget. [Brief generation](../../packages/engine/src/brief.ts) includes live memories. [Extraction](../../apps/server/src/memory-extractor.ts) yields to chat. | Reuse the editor and scheduling pattern. Temporary chat needs a separate path that avoids ledger writes, cached sessions, summaries, and extraction. Avoid sending the full personal brief to background jobs. |
| Scheduling and push | [Scheduler](../../apps/server/src/scheduler.ts) covers Lockdown. [Brief notices](../../apps/server/src/push.ts) use server-local time. [Notification clicks](../../apps/web/public/sw.js) can navigate to a URL. [Device reports](../../packages/engine/src/engine.ts) use unique occurrence keys. | Reuse the occurrence pattern and push transport. Persist time zone, next run, per-event deduplication, and a destination the app can resolve. A unique database event cannot guarantee receipt on a device. |
| Delivery | [Confirmation](../../packages/engine/src/engine.ts) inserts trigger specs and queued outbox messages. [Current types](../../packages/domain/src/lockdown.ts) use a free-text schedule and a message addressed to a card. | No general scheduler or sender consumes those rows. Model an external operation and its receipt explicitly. Leave historical unexecuted rows inert. |
| Outputs | [Space documents](../../packages/surfaces/src/spaces/docs-tab.tsx), [lineage](../../packages/engine/src/lineage.ts), and [forgetting](../../packages/engine/src/forget.ts) supply a starting point. | Item undo alone cannot restore an arbitrary version. Track stable identity, revisions, links to sources, and deletion of derived content. |

## Zitemaker contract

The [Liberty connector](../../modules/connectors/zitemaker/src/server.ts) polls `/v1/events` and accepts signed events. The dashboard's [route list](file:///E:/Development/Zitemaker/Zitemaker%20Dashboard%20NEW/server/app.ts) exposes `/mcp` and no matching event feed. Keep any existing event integration separate. For this dashboard use a direct Streamable HTTP MCP client authenticated as a dedicated agent.

| Owner request | Dashboard operation | Authority and limit |
| --- | --- | --- |
| "How is the agency doing?" | [get_today](file:///E:/Development/Zitemaker/Zitemaker%20Dashboard%20NEW/server/modules/home/ops.ts) | Treat an unavailable area as unknown. Request only the areas needed for the task. |
| "Skip existing prospects" | [find_leads and get_lead](file:///E:/Development/Zitemaker/Zitemaker%20Dashboard%20NEW/server/modules/crm/ops/leads.ts) | Search by website and business identity. Follow cursors. A due-only list misses existing leads. Flag ambiguous matches. |
| "Who needs a follow-up?" | [list_due_followups](file:///E:/Development/Zitemaker/Zitemaker%20Dashboard%20NEW/server/modules/crm/ops/leads.ts) and [list_approval_queue](file:///E:/Development/Zitemaker/Zitemaker%20Dashboard%20NEW/server/modules/crm/ops/drafts.ts) | Recheck the current lead and any waiting draft before proposing work. Use the dashboard's dates. |
| "Save this prospect" | [add_lead](file:///E:/Development/Zitemaker/Zitemaker%20Dashboard%20NEW/server/modules/crm/ops/leads.ts) | A new lead requires a separate authorized write. Preserve the dashboard's duplicate check. Stop and show the existing record on a duplicate result. |
| "Prepare this reply" | [add_draft](file:///E:/Development/Zitemaker/Zitemaker%20Dashboard%20NEW/server/modules/crm/ops/drafts.ts) | Requires CRM write permission and Liberty authorization. Only one waiting draft per lead. The owner approves, sends in Zoho, then marks it sent. |
| "Did that run?" | [get_approval_status](file:///E:/Development/Zitemaker/Zitemaker%20Dashboard%20NEW/server/modules/agents/ops.ts) for gated operations | A pending operation has an approval ID. This is distinct from CRM draft review. Check the result before reporting success. |

The [MCP adapter](file:///E:/Development/Zitemaker/Zitemaker%20Dashboard%20NEW/server/adapters/mcp.ts) advertises even human-only tools. The [dispatcher](file:///E:/Development/Zitemaker/Zitemaker%20Dashboard%20NEW/server/dispatch.ts) decides what the agent can do. Filter tools locally by the agreed scope. A listed tool or a read-only hint does not confer permission.

## Provider choices

- **Antigravity.** Use the unmodified [ACP runtime](https://antigravity.google/docs/ide/extensions/acp/) with reviewed tools. Google's [terms, sections 3 to 6](https://antigravity.google/terms/) cover ACP, headless use, data handling, and limits on using the runtime as a raw inference proxy. The [plan description](https://antigravity.google/docs/plans/) ties consumption to work performed. A smaller model does not guarantee an independent quota.
- **Client data.** [ModelBackend](../../packages/liber/src/liber.ts) requires `trainingFree: true` and the ACP adapter supplies it. That flag does not verify account settings or data handling. Check the actual data policy before sending confidential context. Keep CRM comparison local and send only approved fields to an eligible provider. If the policy cannot be established, use local rules and show the limitation.
- **Shared capacity.** The ACP turn lock serializes requests within one backend instance. Other coding clients draw on the same account independently. Read the relevant quota group, bound job steps, prioritize chat, and reserve capacity. Treat missing usage as unknown. Avoid relying on profile switching for capacity.
- **Claude Pro.** Anthropic describes [plan-based Agent SDK and CLI use](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) and [integration restrictions](https://code.claude.com/docs/en/legal-and-compliance). Liberty's [Anthropic adapter](../../packages/liber/src/anthropic.ts) uses the Messages API. A separate supported integration would need its own eligibility and usage test.
- **ChatGPT Plus trial.** [Codex access](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) and [API billing](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform) are separate. The [OpenAI-compatible adapter](../../packages/liber/src/openai.ts) does not consume Plus. Neither optional subscription was exercised on the VPS. A Claude model name in ACP does not establish a Claude Pro connection.

## Verification record

All 148 selected tests passed. The database suites used disposable local PostgreSQL 18 clusters. The dashboard's [development compose file](file:///E:/Development/Zitemaker/Zitemaker%20Dashboard%20NEW/compose.yaml) specifies PostgreSQL 17. These checks establish behavior in the isolated test setup only.

| Scope | Tests | Selection |
| --- | ---: | --- |
| Liber | 30 | `pnpm --filter @liberty/liber test`, including the mock ACP process and real local tool bridge |
| Zitemaker event connector | 7 | `pnpm --filter @liberty/module-zitemaker test`, using event fixtures |
| Server | 18 | `agy-accounts.test.ts` and `memory-extractor.test.ts` |
| Engine | 21 | `liber.pg.test.ts`, `device-sync.pg.test.ts`, and `history-window.test.ts` |
| Server | 31 | `server.pg.test.ts` and `push.test.ts` |
| Dashboard | 41 | `mcp-oauth.test.ts`, `approvals.test.ts`, and `crm.test.ts` against a temporary database with local test principals |

For a Liberty subset, run `pnpm --filter @liberty/server exec vitest run` or `pnpm --filter @liberty/engine exec vitest run` with the listed files under `src/__tests__`. For the dashboard, point both test database roles at a disposable cluster and use a unique test template. Its setup recreates the template. Run `pnpm exec vitest run test/mcp-oauth.test.ts test/approvals.test.ts test/crm.test.ts` there.

These tests exercise both projects separately. A live ACP session with a permitted tool, real search, authenticated Liberty-to-dashboard reads, and a phone-closed recovery drill remain release checks.
