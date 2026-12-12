# Liber Operator

Product specification for the owner of Liberty, 12 December 2026. The product boundaries record the interview decisions. The examples, screen details, and acceptance checks describe the proposed experience. The [local verification guide](liber-verification.md) tracks implemented behavior, setup, and remaining release checks.

[Technical investigation](liber-investigation.md) · [Implementation roadmap](../../tasks/plan.md) · [Build checklist](../../tasks/todo.md)

## What success looks like

> Find five independent dental practices in Manchester that could use a website redesign. Skip anyone already in Zitemaker. Save the evidence and tell me when you're done.

Send this from your phone and close Liberty. Later, tap one notification to open the original thread. Each prospect has a source, a specific observation, and a suggested approach. Open the same brief on your PC. Ask Liber to draft an introduction for one prospect. You decide whether to add the lead to Zitemaker.

The ongoing version is "Keep my pipeline healthy." Agree once on what that means. Liber checks for changes, prepares the next useful action, and tells you when a decision matters. If the pipeline is quiet, your phone stays quiet.

## Product boundaries

- One person uses one Liber across the phone web app and Windows. Chat is text only. File and image attachments provide context. Voice, bots on external messaging services, and a roster of assistants are outside this scope.
- Liberty holds your personal plans, Spaces, conversations, and work in progress. Liber can consider agency deadlines, Falcona releases, learning goals, and available time together.
- Zitemaker remains the authority for the agency's leads, drafts, clients, finances, and projects. Use its Model Context Protocol (MCP) server directly. Do not build a second CRM or operate the dashboard through a browser.
- Run web search, page reads, an on-demand browser, and bounded shell commands in an isolated workspace on the existing AWS VPS. Keep files across sessions. The workspace has no access to personal PC files or host administration. Consumer errands and hosting a mail service are out of scope.
- Start with a single agent and the existing Antigravity account shared with coding. No required paid API, new subscription, or extra Google account. The Plus trial can expire without interrupting the core flows.

## F1. Pick up the conversation

Open **Liber** to the same **Main chat** every day. The newest unread message anchors your return. Keep date separators and a way to jump to the latest message. On desktop, `Ctrl+L` opens the companion over the current room. Expand it into the same conversation. On mobile, the conversation fills the screen and a drawer holds navigation.

The composer shows any attached Space, page, selection, file, or referenced conversation. Remove context before sending. Use **New thread** for focused work, or split selected messages into a named thread with a link back. Liber can suggest a split. Main chat stays available while the work runs.

| Destination | What you can do |
| --- | --- |
| Main chat and threads | Search, pin, rename, archive, delete, branch, and group work by Space. Resume from either device. |
| Responsibilities | Review an objective, its conversation, decisions, permissions, next check, and recent results. |
| Automations | Inspect, edit, pause, run, or remove a schedule or event rule. See who created it and why. |
| Activity | Inspect progress, sources, pending decisions, delivery receipts, errors, and retries. Return to the originating message. |
| Library | Find and reopen an output by title, type, Space, or conversation. |

**Acceptance.** Send a message in the companion. Expand it and open Liber on the phone. All three views show one copy. Split a discussion, continue it, and reopen Main chat. Its history and scroll position survive. Opening a result link takes precedence over the default destination.

## F2. Talk, plan, or delegate

Liber speaks like a familiar companion. It can disagree, explain a trade-off, and admit uncertainty. It adapts to your tone and the existing Persona settings. It can listen when you vent without creating a task or inferring a lasting preference.

- A clear request starts immediately within existing permissions. For involved work, show a short editable plan and start the first safe step.
- If the answer changes the outcome, ask one focused question. For example, decide whether a pricing review should prioritize recurring income or revenue per project.
- In **Plan mode**, discuss options and inspect explicitly selected context. Wait for **Start** before scheduling work, changing records, or executing the plan.
- **Temporary chat** uses a separate session. On close, Liberty keeps no transcript, summary, search entry, or learned preference from it. Explain provider retention separately. Continuing as durable work requires an explicit choice to save selected context.

**Acceptance.** "I'm tired of chasing clients" creates no assignment. "Find a better acquisition strategy" can start research. The same instruction in Plan mode creates no job until you start it. A unique phrase from a closed temporary chat cannot be retrieved later.

## F3. Leave a job running

1. Send the research request above. Liber confirms when the server has saved the assignment. Before that point, the composer shows any delivery failure and offers retry.
2. One progress card shows completed steps, current work, useful counts, and **View activity**. Inspect source links and tool outcomes. A count appears only when measured.
3. Close the app or switch threads. Reopen **Activity** on another device. Send "only include practices with online booking problems" to steer the remaining work. Flag earlier results that no longer qualify.
4. Use **Stop** to cancel explicitly. Show completed work and any action already taken. Resume a recoverable failure from the last safe step. If capacity runs out, show what is waiting and why.
5. Open the final brief in the requested Space. Each finding links to its source and observation date. Distinguish observed facts, judgments, and missing evidence. Offer a next step without starting an unrequested campaign.

**Acceptance.** Disconnect after acceptance and restart the worker during research. Recover one job, one result, and one completion event. A retry cannot duplicate the assignment. If push is disabled, the result remains visible in Activity. If only three prospects qualify, report three. If the CRM is unavailable, label duplicate checking incomplete.

## F4. Hand over a responsibility

> Keep the Zitemaker pipeline healthy. Don't let promising leads go cold. Prepare follow-ups and let me know where I need to step in.

Liber proposes an agreement you can **Accept**, **Customize**, or **Decline**. It names the objective, measures, permitted sources and actions, schedule and time zone, resource limits, notification rules, and reasons to ask for help. Use the dashboard's follow-up dates and targets. Ask for a missing target only when the decision requires it.

| Example agreement | Proposed behavior |
| --- | --- |
| Each working morning | Read due follow-ups, queued drafts, and booked calls. Check for changes since the last successful read. |
| A follow-up becomes due | Check for a reply or an existing draft. Prepare one suggestion with the lead history. |
| Pipeline falls below an agreed threshold | Research prospects within the agreed budget or ask to extend it. |
| You say "We're at capacity" | Pause prospecting, keep agreed client follow-ups, and show what changed. |
| You say "Stop managing sales" | Stop new runs, cancel pending work owned by this responsibility, and preserve completed history. Leave independent rules alone. |

A **task** finishes once. An **automation** runs on a schedule or event. A **responsibility** owns an outcome and can create or adjust tasks and automations inside the accepted agreement. Changes to scope, permissions, or budget require fresh consent. A standalone "review my week on Friday" works without a responsibility.

**Acceptance.** A suggested responsibility remains inactive until accepted. A repeated read of unchanged data creates no draft, alert, or model call. A new due lead produces one review item. Pausing blocks further actions even if a check was already queued. Resuming reconciles current state before acting.

## F5. Review a decision on the phone

Open **Needs attention** in Activity or tap a notification. See the exact account, destination, proposed change, supporting evidence, and reason. Edit, deny, or allow once. A changed payload or stale target needs a new decision. An approval applies once across all devices.

| Action | Rule |
| --- | --- |
| Read an authorized source, research, or create internal work | Run inside the accepted scope and budget. |
| Create a Zitemaker draft or change another external record | Ask first. Allow a revocable standing grant for an eligible operation, account, and scope. |
| Send or publish through a supported connector | Show recipients and content. Require approval unless an explicit narrow grant covers that exact action. |
| Spend money, delete important external data, or expand permissions | Require a fresh human decision every time. Enforce any stricter service rule. |

For Zitemaker outreach, Liber can prepare a draft in Liberty. A new prospect needs a separate decision to create the lead. With write access and your permission, Liber can submit a draft against the lead. You approve it in Zitemaker, send in Zoho, and mark it sent in Zitemaker. A human-only action stays with you.

For other services, connect an account in **Settings > Connectors**. Review which reads and writes it supports. An approved action can send a Gmail message, post a Discord reply, comment on GitHub, or invoke a configured MCP tool. Return the service's receipt or show what still needs checking.

**Acceptance.** Double-tapping Approve produces one effect. A revoked grant, changed record, or dashboard denial blocks the action. A submitted draft is labeled **Awaiting review**. An uncertain delivery stays **Needs verification** until reconciled. Never infer delivery from a queued request.

## F6. Receive useful updates

Combine routine developments into a briefing with links to the underlying work. Notify promptly for requested completions and time-sensitive decisions. Open the right thread or approval on tap. Respect quiet hours, focus sessions, batching, and per-responsibility preferences. Keep sensitive details off the lock screen by default.

Liber can start a conversation when it has context, such as a neglected launch decision or a meeting worth following up on. It can suggest taking over repeated work. Declining a suggestion suppresses repeats unless the circumstances change. Quiet, Balanced, and Proactive are proposed presets.

**Acceptance.** Replaying an event or restarting during quiet hours creates no duplicate alerts. A deferred notification disappears if the issue resolves. A source outage shows the last successful check and never counts as a healthy pipeline.

## F7. Make something and keep working on it

Ask for a Zitemaker pricing calculator. Review the assumptions, open the interactive preview, then ask for monthly maintenance. Reopen it from another thread next month, add currency selection, and restore an earlier version.

- On desktop, edit beside the conversation. On mobile, open a full-screen viewer with a way back to the exact message.
- Support source-backed reports, editable documents and plans, tables, spreadsheets, presentations, PDFs, charts, scripts, prototypes, and small interactive apps. Offer preview, source, direct editing, and export where each format supports them.
- Keep one output identity across Library, saved Space links, and chat. Show version history, inputs, and downloads. Restoring a version preserves later work. Sharing or publishing needs its own decision.
- Keep interactive previews separate from Liberty's authenticated pages. Access to external services requires a permitted tool operation.

**Acceptance.** Edit the same calculator from two threads, then restore and download a previous version. Both devices show the same history. A concurrent edit preserves both versions or asks you to resolve the conflict.

## F8. Learn without overstepping

Keep preferences in **Settings > Memories**. Show when something changes and let the owner edit, forget, or disable automatic capture. Retrieve relevant prior decisions with links to their threads. Retrieve current client and financial facts from Zitemaker. Keep accepted responsibilities and permissions separate from inferred memories.

A correction such as "keep my outreach under 100 words" applies to future outreach within its scope. A repeated workflow can become an inspectable skill with instructions, examples, and templates. Create, import, edit, disable, or delete a skill. A skill grants no access. Suggest changes from observed outcomes with evidence and uncertainty.

**Acceptance.** A new thread can pick up an older pricing decision. An unrelated personal chat does not inherit the outreach style. Forgetting a fact removes it from future retrieval and summaries. Disabling a skill stops its use. An external document cannot change a preference or grant.

## F9. Keep capacity for conversation

Prefer an available smaller model for routine work. Reserve capacity for live chat and coding. Keep simple checks, reminders, data preparation, and repeated calculations in ordinary code. Run one model assignment at a time initially. Work in other threads can queue. Let the owner choose an authorized Google profile and model or use automatic selection. Show the provider and model that handled the work.

When usage is low or unknown, defer optional reasoning first. Keep deterministic checks running. Explain the pause, retain progress, and recheck relevance and permissions before resuming. Never switch to a paid API or send business data to a new provider without permission.

**Acceptance.** Simulate depleted quota during research. A scheduled reminder still fires. The job resumes once when capacity returns, unless cancelled or stale. Removing optional providers leaves the main Antigravity flow usable.
