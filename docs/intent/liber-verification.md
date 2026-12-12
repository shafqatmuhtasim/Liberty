# Liber Operator • local build

12 December 2026. The implementation is on `feat/tactile-workbench`. It has not been deployed. The [specification](liber-operator.md) describes the intended experience. The [checklist](../../tasks/todo.md) includes the release checks still to run.

## Try it locally

With the workspace dependencies and local PostgreSQL prerequisites installed, run `pnpm start` from the repository root. Open [Liber](http://127.0.0.1:4180/?room=liber) on the same computer. The default server listens on loopback. A phone needs the updated build on a server it can reach over HTTPS.

1. Open **Liber** or press **Ctrl+L** for quick chat. The drawer and the full page share the conversation. The phone menu includes **Settings**, **Memories** is in Settings, and **Activity** shows work across threads.
2. Try **Plan** with “Find a better acquisition strategy.” Review the plan, then choose **Start**. A job appears in Activity when the server accepts an assignment. You can close the page, steer the job, or press **Stop**. Ordinary streaming chat can still be interrupted by a disconnect.
3. In **Chat**, say “Remind me tomorrow at 3 pm to review quotes.” Check the time in **Automations** and choose **Set reminder**. This reminder works independently of any pipeline agreement.
4. Try “Compare” followed by two public URLs. Read the sources and any missing evidence in **Library**. Open a saved result to edit it or restore a prior version. Restoring creates a new version.
5. Under **Skills**, review which instructions apply to the current chat. Imported skills start disabled. Under **Settings → Memories**, inspect saved memories. Temporary chat keeps its conversation in the open client unless you explicitly keep text. The chosen provider still receives the prompt.
6. Room, Space and page context can be removed before sending. Regular chat saves supplied text attachments inside the message. Images contribute only a name and optional caption. File contents cannot start an assignment.

Explicit commands are `/research`, `/artifact`, `/pipeline`, `/reminder` and `/responsibility`. Follow the command with the request. `/pipeline` also works alone. Requests that depend on previous conversation may stay in chat. Include the actual URLs or criteria in a new assignment.

## Connect Zitemaker

In **Settings → Connectors → Zitemaker Dashboard**, use the dashboard's HTTPS endpoint ending in `/mcp` and a dedicated dashboard agent key. Start with read access for the required dashboard areas. Add CRM write access only for reviewed lead and draft operations. The old events connector is separate. Use the direct dashboard connection for pipeline work.

- Ask “How’s my pipeline?” for a one-time read. Ask “Keep my pipeline healthy” for ongoing checks. Review the schedule, limits and notifications before accepting the agreement. A proposal does nothing until accepted.
- The monitor compares due follow-ups, waiting drafts and booked calls. An outage leaves the last good snapshot intact. Unchanged reads need no model. Quiet hours and daily limits apply to scheduled notices.
- Review a due lead in **Responsibilities**. The proposed draft goes to **Activity** for an owner decision. A changed lead, recent activity or existing unsent draft can block it. **Allow once** can put the draft into the dashboard review queue. **Awaiting review** still requires a person to approve it in Zitemaker, send it in Zoho and record the send.
- “Pause monitoring my sales pipeline” and “Stop managing sales” open the relevant controls. Choose the agreement and confirm. Pause blocks dispatch of its queued drafts. Resume requires a successful new read. End cancels pending and approved work that has not been claimed. Already submitted actions still need reconciliation. Independent reminders keep running.
- The current agreement covers pipeline monitoring and review. Low-pipeline thresholds do not launch prospecting automatically. “We're at capacity” explains what is running. Stop any separate research job from Activity.

## Model, research and delivery settings

Under **Settings → Models**, use **Background model** to pick a smaller model offered by the active Antigravity profile. Leaving it empty uses the chat model. An ambiguous or unavailable selection falls back to the chat model with an explanation. Live chat has priority between background steps. Unknown or reserved quota pauses unattended reasoning. On Windows, usage may be unavailable. Turn off **Background reasoning** to let deterministic research finish without model analysis. No new paid fallback or Plus or Pro subscription adapter was enabled.

Supplied public URLs need no search key. General web discovery can use `LIBERTY_BRAVE_SEARCH_KEY`. Supported location and business queries can use Photon and OpenStreetMap via Overpass. Set `LIBERTY_OVERPASS_URL` to an endpoint appropriate for the intended use. A public endpoint returned a runtime error during investigation. A separate public query found 46 records with only eight website fields. Neither result establishes reliable coverage. When discovery fails, steer the job with URLs. Missing CRM data must remain unresolved.

Set `LIBERTY_JOBS_RUN=0`, `LIBERTY_RESPONSIBILITIES_RUN=0` or `LIBERTY_DECISIONS_RUN=0` before server startup to pause the corresponding runner. Stopping responsibilities also pauses reminders. Disabling decisions stops automatic dispatch, including wake-ups after approval. Check pending work before re-enabling delivery.

## Evidence and release limits

- `pnpm test:operator` starts a disposable server and database and drives Chromium. It checks duplicate and conflicting submissions, restart recovery, explicit stop and database restore. Desktop and 390 px phone sessions share one chat message. Phone tests cover plan confirmation, steering, stopping, agreement acceptance, pause, end and an independent reminder opened through a simulated notification. At 390, 1440 and 1728 px it checks Settings, Library selection after reload, edit and restore, workspace navigation and skill persistence. The URL failure fixture deliberately avoids a live web request.
- `pnpm test:dashboard` runs the adjacent Zitemaker server with disposable data. It exercises MCP reads, duplicate lead handling, draft retry and reconciliation, and revocation. No production customer records or credentials are needed.
- Package tests exercise scheduler races, approvals, changed targets, recovery, quota matching, external text handling and version histories. Both builds, lint, type checking, package boundaries, style and contrast are separate checks. The web build has a large-chunk warning.
- Still needed for release are a physical phone push test, a live ACP profile and quota check, a complete real-source prospect shortlist, sustained resource measurements and controlled receipts for other providers. Viewer checks for all export formats and interactive prototypes remain open.
- Isolated script execution and optional browser rendering require the [Linux workspace checks](../../deploy/workspace/README.md). They remain disabled by default. No general browser automation or unrestricted shell is available to chat.
