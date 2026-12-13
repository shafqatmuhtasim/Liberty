# Liber build checklist

Local status on 13 December 2026. Checked items have an integrated implementation and automated coverage. The [verification guide](../docs/intent/liber-verification.md) separates fixture and browser results from live acceptance. Open boxes include implemented features that still need a real provider, device, viewer or host. No milestone has been deployed from this build.

See the [milestone demos and recovery procedure](plan.md), [F1 through F9](../docs/intent/liber-operator.md) and the [starting investigation](../docs/intent/liber-investigation.md).

## M1. Main chat

- [x] **01. Register existing threads** (M, F1). Start in [sessions](../packages/engine/src/session.ts) and [migrations](../packages/engine/src/db/migrate.ts). List titles, Space links, status, and read cursors. Upgrade a database twice and verify that old companion, thread, and Space histories keep their IDs.
- [x] **02. Share the conversation view** (M, F1, after 01). Adapt [companion](../packages/surfaces/src/shell/companion.tsx), [room state](../packages/surfaces/src/shell/context.tsx), and [phone navigation](../packages/surfaces/src/shell/phone-dock.tsx). Send from the text-only drawer, expand it, and reopen on mobile. Verify one copy and a reachable Settings button.
- [x] **03. Refresh and organize threads** (M, F1, after 02). Update [sync](../packages/engine/src/sync.ts) and the [store](../packages/client/src/store.ts). Create, rename, pin, archive, and search threads. Receive a reply on a second open device without reloading. Verify the unread anchor and archived state after reconnect.
- [x] **04. Distinguish conversation and planning** (M, F2, after 02). Add Plan mode to the [composer](../packages/surfaces/src/shell/companion.tsx) and enforce it in [turn execution](../packages/liber/src/liber.ts). Test venting, one material clarification, a clear request, and Plan mode with side effects refused until Start. Confirm **Start** cannot run twice.

Run the M1 demo after 03 and 04. Exercise keyboard navigation and the phone drawer at 390 px. Keep existing Space chat and global shortcuts working.

## M2. Background brief

- [ ] **05. Verify the provider boundary** (S, F9, independent). Use the [ACP adapter](../packages/liber/src/agy-acp.ts) against a test profile with synthetic context. Confirm an allowed read, a denied unrelated tool, and the effective selected model. Record quota signals and applicable data settings. Reject unsupported mappings.
- [x] **06. Accept a durable assignment** (M, F3, after 04). Extend [engine ports](../packages/engine/src/ports.ts), [turn creation](../packages/engine/src/engine.ts), and the [HTTP API](../apps/server/src/app.ts). Atomically save the request and job. Drop the acknowledgement, resend the same ID, and verify one job. Reject different content under that ID.
- [x] **07. Recover a leased job** (M, F3, after 06). Implement one runner in the [server lifecycle](../apps/server/src/index.ts) with engine-owned ticket creation. Restart a test worker after saving a step. Verify completed steps stay complete, a late worker cannot commit, and forgotten turns do not resume.
- [x] **08. Protect live capacity** (M, F9, after 05 and 07). Use [quota groups](../apps/server/src/agy-accounts.ts) and [settings](../apps/server/src/settings.ts). Queue model steps by priority. Simulate a depleted or missing budget, send a chat message, and restore capacity. Verify optional work pauses, live work goes first, and a cancelled job stays cancelled.

Before introducing web content, run the recovery checks with a deterministic test job. Prove that only explicit Stop cancels accepted work.

- [x] **09. Read supplied public pages** (M, F3, after 08). Use the [server research worker](../apps/server/src/research/) to read pages outside the chat tool surface. Bound time, page size, redirects, and number of pages. Feed a page containing instructions and verify it cannot change grants, memories, or destinations.
- [x] **10. Publish the brief** (M, F3 and F7, after 09). Give the output one ID, a first revision, labeled observations, dates, and source links. Open it in [Space documents](../packages/surfaces/src/spaces/docs-tab.tsx). Replay completion and verify one saved output. Exclude unread pages from evidence.
- [x] **11. Follow and steer the job** (M, F3, after 07 and 03). Connect the [transport](../packages/client/src/transport.ts) to one progress card and Activity. Change a filter mid-run, reconnect, and stop. Keep valid results, identify stale ones, and block later steps.
- [ ] **12. Open the result from push** (M, F6, after 10 and 11). Extend [push](../apps/server/src/push.ts), [notification handling](../apps/web/public/sw.js), and room routing. Test a closed phone app, an already open window, disabled push, and an already read result. Avoid duplicate and sensitive previews.

Run the M2 demo with three supplied URLs and one failed source. Record the worker restart, peak memory, actual notification receipt, and exact destination. A local test notification alone cannot pass this checkpoint.

## M3. Prospect research

- [ ] **13. Prove a discovery source** (S, F3, independent). Use a public query with no client data. Record available quota, terms, matched domains, links, and observed failures. Confirm that a denied or exhausted source leaves the supplied-URL flow available.
- [x] **14. Connect the dashboard for reads** (M, F4, independent). Add a direct MCP client in the server and use [connector settings](../packages/surfaces/src/inbox/connectors.tsx). Test a real permitted read with a dedicated test principal, an unavailable area, and revoked access. Never use the event fixture as proof of a dashboard connection.
- [x] **15. Compare prospects locally** (M, F3, after 14). Use `find_leads` with cursors and `get_lead` for ambiguous records. Test an existing lead on page two, an alternative spelling, and an incomplete response. Verify missing data never becomes a claim that a prospect is new.
- [ ] **16. Deliver the complete shortlist** (M, F3, after 12, 13, and 15). Combine discovery, page review, and CRM checks. Run the Manchester example with fewer than five qualified matches. Reopen on desktop and check each clickable citation against the recorded claim.

Run the M3 demo. Count the qualified, excluded, and unresolved candidates separately. Confirm that this read-only work created no CRM record.

## M4. Standing responsibility

- [x] **17. Schedule a standalone reminder** (M, F4 and F9, after 07). Store typed time rules and occurrence keys in the [engine](../packages/engine/src/engine.ts). Simulate a restart, a missed time, and two workers seeing the same due instant. Verify one reminder with no model calls. Leave old free-text triggers inactive.
- [x] **18. Accept a responsibility** (M, F4, after 17 and 03). Persist objective, limits, scopes, notification choices, and owned rules in a dedicated record. Test Accept, Customize, Decline, Pause, Resume, and End. Verify an independent reminder survives ending the responsibility.
- [x] **19. Detect meaningful pipeline changes** (M, F4, after 18, 14, and 08). Compare due leads, waiting drafts, and calls with the last complete snapshot. Replay reordered rows, a new lead, a recorded reply, and an outage. Expect no reasoning on unchanged data, one review item for the change, and a visible stale state on failure.
- [x] **20. Deliver a useful briefing** (M, F6, after 19 and 12). Apply [nudge policy](../packages/domain/src/policy.ts), quiet hours, and read-state checks. Merge related updates, link decisions to their sources, and recheck pending notifications before release. Verify a resolved follow-up stays silent after restart.

Run the M4 demo. Pause during a check and confirm that the in-flight result cannot launch new work. Recheck source state on resume.

## M5. Reviewed action

- [x] **21. Bind an owner decision** (M, F5, after 19). Add a typed action record and a review card alongside [proposals](../packages/surfaces/src/shell/proposals.tsx). Compare account, operation, target revision, expiry, and payload. Deny, edit, expire, or approve from two devices. Only one unchanged, authorized decision can proceed.
- [x] **22. Submit one CRM draft** (M, F5, after 21 and 15). Implement `add_draft` with a stable operation key in a test dashboard. Drop the response after remote acceptance. Reconcile the existing draft or show **Needs verification**. Never approve or mark it sent as an agent.
- [x] **23. Grant narrow standing permission** (M, F5, after 22). Add owner-managed grants per account, operation, and scope. Test revocation while queued and a stricter dashboard rule. Reject escalation through a page, model, or imported skill. Keep money, destructive deletion, and permission changes under fresh human approval.

Run the M5 sales-week replay. Keep draft review, dashboard operation approval, and actual delivery distinct. Confirm pre-existing outbox rows remain untouched.

## M6. Persistent workspace

- [x] **24. Reopen and restore an output** (M, F7, after 10). Add Library search, version history, non-destructive restore, and export. Test two simultaneous edits, a download, and stable links in two threads. Check [forgetting](../packages/engine/src/forget.ts) against all derived references.
- [x] **25. Isolate persistent files** (M, F7, after 24). Separate approved attachments, outputs, and disposable scratch files from deployment directories. Set size and retention limits. Extend [backup](../deploy/server/backup.sh) and restore a sample project with revision checksums into an empty environment.
- [ ] **26. Run a bounded script** (M, F7, after 25). On a disposable host, process an uploaded CSV with an isolated executor. Verify CPU, memory, duration, file, network, and cancellation limits. Confirm the API stays responsive and a failed run preserves the last good output.
- [ ] **27. Preview the calculator** (M, F7, after 26). Add the desktop split view and mobile viewer. Test interaction, source review, return to the same message, and isolation from authenticated Liberty pages. Run the M6 restore demo.

## M7. Personal continuity

- [x] **28. Keep temporary chat ephemeral** (M, F2, after 04). Use separate provider and client sessions. Close, reconnect, and inspect local caches, logs, server history, summaries, search, and memory for a unique phrase. Test that explicit promotion saves only selected text.
- [x] **29. Split discussions and recall decisions** (M, F1 and F8, after 03 and 28). Create a thread from selected messages, branch it, and follow a link back. Retrieve a decision by topic. Forget its source and confirm the [brief](../packages/engine/src/brief.ts) and search no longer contain the derived text.
- [x] **30. Scope corrections and skills** (M, F8, after 29 and 25). Create, import, edit, disable, and delete an inspectable workflow with templates. Try an outreach length limit in a personal thread. Verify the skill does not apply there and cannot grant access.
- [x] **31. Suggest repeated work** (M, F4, F6, and F8, after 20 and 30). Show evidence for a proposed improvement or responsibility. Test declines, paused suggestions, and a changed circumstance. Run the M7 demo with automatic memory disabled as well as enabled.

## M8. Optional extensions

Repeat each integration or format task separately. Keep unsupported actions hidden until their own check passes.

- [ ] **32. Add an external operation** (M per operation, F5, after 23). Start with Zitemaker's `add_lead`. Confirm a duplicate returns the existing record without creating a second lead. Apply the same delivery checks to eligible Gmail, Discord, GitHub, and configured MCP actions. Verify approval, revocation, status reconciliation, and a provider receipt in a controlled destination.
- [ ] **33. Add a browser** (M, F3 and F7, after 26 and 09). Test one page requiring JavaScript on an equivalent host. Measure peak RAM alongside the API and ACP. Keep it disabled if resource limits or isolation fail. Continue using MCP for the dashboard.
- [ ] **34. Add an output format** (M per format, F7, after 25). Cover editable tables, spreadsheets, PDF, slides, charts, and prototypes individually. Open a generated sample in its intended viewer and compare content against the source.
- [ ] **35. Evaluate an optional provider** (S per provider, F9, after 05 and 08). Check supported authentication and data use before a synthetic test. Record effective model, tool behavior, cancellation, limits, and billing. Disable it and rerun the ACP path. Expiring a trial cannot start billable use.

## Backend follow-up (13 December 2026)

- 05, 12, 13, 16, 26, 33, 35: run `node scripts/verify-operator-live.mjs --all` on a configured disposable host. Sending a test requires explicit `--send-push`. Confirm phone navigation and real delivery, ACP quota and tool behavior, source quality, wall time and combined memory separately. No physical device, VPS or production receipt was tested here.
- 18–20, 32: verify migration 010, ownership, budget windows, pause/resume, delivery suppression, grants and provider reconciliation with PostgreSQL 18. HTTP fixtures are not live acceptance.
- 27, 34: verify all intended viewers and calculator isolation. Wire search settings/test, prospecting pause/resume, explicit script submission and artifact conflict/export controls through the typed client. UI remains unchanged.

## Checks for every release

- Run affected package tests from [package.json](../package.json). Include PostgreSQL integration tests for persistence, permissions, and recovery. Use isolated fixtures for all external writes.
- Run `pnpm check:dag`, `pnpm lint`, and `pnpm typecheck`. For UI changes, include `pnpm check:style`, `pnpm contrast`, `pnpm build:web`, and `pnpm build`.
- Exercise the relevant [milestone demo](plan.md#release-sequence) on desktop and phone. Record failures as open work. Check that the previous release can still read its own data and that disabling dispatch prevents new external actions.
