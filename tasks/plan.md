# Liber implementation roadmap

Updated 12 December 2026. The local build spans M1 through M8. [Verification and setup](../docs/intent/liber-verification.md) records the tested flows and open release checks. The [product specification](../docs/intent/liber-operator.md) defines the intended behavior. The [investigation](../docs/intent/liber-investigation.md) describes the starting point. See the [checklist](todo.md) for individual items.

## Release sequence

Ship the smallest usable Liber room first. Put the next effort into a job that finishes while the phone is closed. This gives the owner a working research assistant before investing in unattended writes or a browser.

| Milestone | What the owner can do | Depends on | Release proof |
| --- | --- | --- | --- |
| M1. Main chat | Move between the companion, full page, and phone. Start a focused thread or discuss a plan. | Current chat and history | The same message appears once on each device. Expanding and returning preserves the conversation. Plan mode waits for Start. |
| M2. Background brief | Give Liber three public URLs, close the phone, and return to one sourced brief in a Space. | M1, ACP tool check, basic quota handling | Restart during the run. One job and result survive. A notification opens the original message. With notifications off, Activity still has it. |
| M3. Prospect research | Ask for five Manchester practices, discover websites, and skip existing leads. | M2, validated search source, read-only Zitemaker MCP | The test set includes an existing lead outside the due list, a duplicate domain, and an ambiguous match. None appears as a verified new prospect. |
| M4. Standing responsibility | Accept "Keep my pipeline healthy." See the first briefing and an actionable follow-up when a lead becomes due. | M2 and M3's CRM reads. Independent of public search. | Unchanged data costs zero model calls. Pausing halts pending actions. An outage shows stale information. A resolved issue never wakes the phone. |
| M5. Reviewed action | Review a draft for an existing lead on the phone, submit it to Zitemaker, and see the real review status. | M4, CRM write access, verified data policy | Two devices approve once. A changed lead blocks the write. A timeout after remote acceptance results in a single reconciled draft. Sending remains manual in Zoho. |
| M6. Persistent workspace | Reopen a report, revise a calculator from a different thread, restore a version, and download it. | M2 output identity. Interactive work also needs isolation and a resource test. | Both devices see the same revision history. Recover files and metadata together from a test backup. |
| M7. Personal continuity | Retrieve a relevant decision, use a private conversation, and turn a successful workflow into a scoped skill. | M1. Suggestions use M4. Importing templates uses M6. | A forgotten decision stays out of future context. Temporary text leaves no Liberty record. A disabled skill does nothing. |
| M8. More tools | Connect additional MCP services and perform approved actions through supported services. Add browser and document formats as each passes its own checks. | M5 for writes, M6 for executable content | Each connector demonstrates a real receipt in a test destination, a denied operation, and an ambiguous outcome. Optional providers can be removed. |

**First product checkpoint.** Run the [opening request](../docs/intent/liber-operator.md#what-success-looks-like) after M3. Close the app and reopen the checked brief on both devices. M4's read-only checks can proceed if search is the sole blocker. Label a list from supplied URLs as such.

**First autonomous checkpoint.** After M5, replay an entire sales week with a test clock and fixture leads. Include a holiday or skipped day, a reply before a scheduled follow-up, a paused responsibility, a lost connection, and a duplicate approval. Review the exact model calls and notifications against actual changes.

## Implementation decisions

### Keep the current conversation

Use `companion` as Main chat. Retain Space streams and the existing `threadId` shape. Add metadata and a read cursor for each device. Keep the selected conversation separate from attached page context. A notification resolves an exact thread, message, and job before applying the default Main chat route.

Use one conversation component in the drawer and room. Keep a text composer, explicit attachment chips, and one progress card per assignment. Remove Liber's microphone affordance when migrating that component. Leave unrelated capture controls alone.

### Separate accepting work from watching work

For ordinary chat, keep streaming. For delegated work, save the owner request, its destination, and a job in one PostgreSQL transaction. Return the existing job for a matching client message ID and reject conflicting reuse. Acknowledge only after commit. If the connection drops before the acknowledgement, retry with the same ID.

The server runs one lightweight job loop initially. Use the existing database, server lifecycle, and model queue. A separate process for untrusted scripts comes later. The job is durable even when the loop stops.

1. Claim a runnable row with a lease, attempt number, and expiry. Reclaim only expired work. Verify the current attempt before each write so a late worker cannot commit over a new one.
2. Recheck cancellation, source deletion, responsibility status, target revision, permission, and budget. Recreate the ticket inside the engine for the active session. Never deserialize a ticket.
3. Run one bounded step. Save its input revision, source references, outcome, and next step. Steering increments the input revision and invalidates affected results. Prevent stale summaries from being published.
4. At a safe boundary, let foreground chat run first. Wait for a decision or capacity without holding a model session open for the job. Recover from completed checkpoints after a restart.
5. Publish the result reference and the unique completion event in one transaction. Reconnect by reading the job snapshot and later changes. The feed must signal history refreshes explicitly. Closing a stream only stops observation.

A stopped job stays stopped. An ambiguous external effect goes to **Needs verification**. Reconcile it before any further attempt. Database deduplication alone cannot guarantee a single network delivery.

### Keep web research separate from authority

Use a dedicated execution session for material from public pages, uploads, and MCP. Preserve external labels and links to sources when making summaries. Post a reference card in the conversation. Render the brief from saved observations, URLs, dates, and clearly labeled judgments. Keep the existing restriction on privileged actions after exposure to external content.

Authorize the requested Space and new output when accepting a job. The server may attach that output to the chosen destination. Research content cannot select a new destination, update unrelated items, change memory, or authorize an external operation. Edits to existing work still follow the applicable review policy.

Start with bounded public HTTP reads. Test a supported search source against known queries, result quality, pricing, and rate limits before enabling discovery. If no source fits the budget, preserve the URL workflow and show discovery as unavailable. A page that requires a browser stays marked unread until the optional browser passes its tests.

### Keep Zitemaker authoritative

Configure the dashboard in **Settings > Connectors**. Authenticate a dedicated agent and confirm access with an actual permitted read. Use the [dashboard contract](../docs/intent/liber-investigation.md#zitemaker-contract) to map a small set of known operations. Validate returned schemas, pagination, and permissions per operation. Keep matching and change detection local. Never infer the entire pipeline from the due list.

Check each responsibility against its accepted time zone, schedule, event filters, cost limit, and notification policy. Store one occurrence key per rule and scheduled instant or source revision. Compare meaningful fields against the last successful snapshot. Ignore ordering and fetch timestamps. Failed or incomplete reads preserve the previous baseline. After downtime, reconcile current state before creating a task.

For an external write, an owner-controlled decision record binds the exact operation, account, target version, payload, expiry, and request ID. Recheck before dispatch. The model can propose a change but cannot approve it. Use the same operation key for retries where the provider supports it. For an uncertain outcome, read back the target or ask the owner to verify. Never treat a draft disappearing from a queue as proof of sending.

### Control quota, interruptions, and storage

Prefer local rules for reminders, arithmetic, polling, and repeated preparation. Queue short model steps behind live chat. Choose only eligible models and check the selected model took effect. Reserve capacity for coding and conversation. Start with configurable conservative limits and derive thresholds from the first measured runs. Avoid invented per-prompt cost estimates.

A user can turn off background reasoning or a provider without losing work. Show the reason for waiting, the last successful step, and the next known opportunity to retry. Keep settings for credits, account use, and data access separate. No automatic paid fallback.

Persist notification decisions by event and device. Respect focus time, quiet hours, user exceptions, and read state across devices. Recheck before delivery. Keep lock-screen copy generic and the explanation in Liberty.

Store durable outputs outside release directories. Version their metadata and files together. Keep drafts outside the reach of untrusted previews. A workspace directory alone cannot isolate scripts. Prove process, data, network, and resource boundaries on a disposable environment before enabling them.

## Deployment and recovery

1. Add schema changes through [migrate.ts](../packages/engine/src/db/migrate.ts). Exercise a clean database and an upgrade twice. Keep existing chat, Lockdown, memory, and push paths working throughout.
2. Stage new work behind independently disabled admission, scheduling, and delivery controls. Start in a test environment with synthetic clients and destinations. Do not execute historical triggers or queued outbox rows on upgrade.
3. Before enabling a live slice, test backup restoration, inspect memory under the slice's workload, and run the milestone demo. Record the build, device, source, provider, peak memory, model calls, delivery evidence, and unresolved gaps.
4. To roll back, stop new admissions and scheduled checks first. Disable outbound dispatch, finish or checkpoint active work, and reconcile uncertain effects. Keep accepted jobs visible and parked. Switch back to the previous compatible release only after this check. Keep additive data for recovery.
5. Re-enable one capability at a time. Re-read current permissions, sources, and cancellation state. A restored database must never send old messages automatically.

## Work that can proceed independently

Investigate search availability and test dashboard access while building the chat room. Build version history after the first brief has an identity. Develop temporary chat independently of CRM writes. Keep worker claims, recovery, and quota scheduling under one owner. Coordinate feed changes across the engine, client, and server before enabling phone notifications.
