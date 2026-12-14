import type { PublicConnectorConfig } from "./settings-api";

export interface ConnectorCommand {
  readonly slug: string;
  readonly description: string;
}

export interface ConnectorRecommendedSkill {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly prompt: string;
}

export interface ConnectorProfile {
  readonly subtitle: string;
  readonly overview: string;
  readonly prompts: readonly string[];
  readonly commands: readonly ConnectorCommand[];
  readonly recommendedSkills: readonly ConnectorRecommendedSkill[];
  readonly version: string;
}

const BASE_PROFILES: Readonly<Record<string, ConnectorProfile>> = {
  github: {
    subtitle: "Track issues, pull requests, and reviews.",
    overview:
      "Follow issues, pull requests, and review pings from your repositories. When you approve an action in Activity, Liberty can open issues or post comments in the repositories you allowlist.",
    prompts: [
      "Summarize the open pull requests waiting on my review",
      "List urgent GitHub issues across my routed Spaces",
      "Draft an issue describing the failing release check",
    ],
    commands: [
      { slug: "/github-sync", description: "Pull recent issues, pull requests, and review requests." },
      { slug: "/github-issue", description: "Open a new issue in an allowlisted repository after approval." },
      { slug: "/github-comment", description: "Comment on an issue or pull request after approval." },
    ],
    recommendedSkills: [
      {
        id: "release-checklist",
        title: "Release checklist",
        summary: "Checks changes, test results, migrations, config, release notes, and rollback plans before you ship.",
        prompt: "Run a release checklist for my upcoming GitHub release",
      },
    ],
    version: "1.0.0",
  },
  gmail: {
    subtitle: "Triage important email and prepare replies.",
    overview:
      "Bring priority email into your Inbox as sealed, read-only cards routed to your Spaces. When explicitly approved, Liberty can draft or send messages only to your allowlisted recipients.",
    prompts: [
      "Summarize unread client emails that need a reply today",
      "Draft a crisp follow-up email to the latest thread",
      "Find open commitments buried in recent inbox messages",
    ],
    commands: [
      { slug: "/gmail-sync", description: "Pull recent inbox threads into sealed Inbox cards." },
      { slug: "/gmail-draft", description: "Create a draft reply for an allowlisted recipient." },
      { slug: "/gmail-send", description: "Send an approved message to an allowlisted recipient." },
    ],
    recommendedSkills: [
      {
        id: "cold-outreach",
        title: "Cold outreach",
        summary: "Drafts a short, personalized first email grounded in one verifiable observation from an available source.",
        prompt: "Draft a personalized outreach email grounded in my notes",
      },
    ],
    version: "1.0.0",
  },
  gcal: {
    subtitle: "See upcoming events, invites, and conflicts.",
    overview:
      "Mirror upcoming Google Calendar events and pending invitations alongside your Today plan and Spaces. All calendar reads are sealed and never alter your schedule.",
    prompts: [
      "Prepare a brief for my next upcoming meeting",
      "Check today’s calendar for RSVP requests or scheduling conflicts",
      "Review this week’s deadlines alongside open tasks",
    ],
    commands: [
      { slug: "/gcal-sync", description: "Mirror events across your configured Google calendars." },
      { slug: "/gcal-brief", description: "Compile context and questions before a meeting." },
      { slug: "/gcal-rsvp", description: "Highlight calendar invitations waiting on your response." },
    ],
    recommendedSkills: [
      {
        id: "meeting-prep",
        title: "Meeting prep",
        summary: "Gathers calendar details, prior decisions, notes, and accessible messages into a concise brief.",
        prompt: "Prepare a meeting brief for my next Google Calendar event",
      },
    ],
    version: "1.0.0",
  },
  discord: {
    subtitle: "Monitor server messages and @mentions.",
    overview:
      "Pull messages and direct @mentions from selected Discord channels into your Inbox. Posting to an allowlisted channel requires explicit approval and disables role or mass pings.",
    prompts: [
      "Summarize active questions and mentions in my Discord channels",
      "List unread Discord alerts routed to my Spaces",
      "Draft a short status update to post in an approved channel",
    ],
    commands: [
      { slug: "/discord-sync", description: "Mirror messages and mentions from monitored channel IDs." },
      { slug: "/discord-post", description: "Post an approved message to an allowlisted channel." },
    ],
    recommendedSkills: [],
    version: "1.0.0",
  },
  "zitemaker-crm": {
    subtitle: "Pipeline research and CRM draft approval.",
    overview:
      "Connect directly to your dashboard’s /mcp endpoint with a dedicated agent key to look up leads, read due follow-ups, and submit new leads or drafts for human approval in Zoho.",
    prompts: [
      "Show today’s CRM summary and due follow-ups",
      "Find leads in the pipeline waiting for outreach",
      "Prepare a follow-up draft for an active lead",
    ],
    commands: [
      { slug: "/zitemaker-today", description: "Read today’s dashboard snapshot, due follow-ups, and approval queue." },
      { slug: "/zitemaker-leads", description: "Search leads and inspect deal details before outreach." },
      { slug: "/zitemaker-draft", description: "Submit a new lead or follow-up draft for dashboard approval." },
    ],
    recommendedSkills: [
      {
        id: "cold-outreach",
        title: "Cold outreach",
        summary: "Drafts a short, personalized first email grounded in one verifiable observation from an available source.",
        prompt: "Research a CRM lead and prepare an outreach draft",
      },
    ],
    version: "1.0.0",
  },
  zitemaker: {
    subtitle: "Optional legacy CRM event feed.",
    overview: "Mirrors external events from a separate Zitemaker REST endpoint into Inbox cards routed by project.",
    prompts: [
      "Summarize the latest Zitemaker events in my Inbox",
      "Flag any urgent customer events requiring attention",
      "Draft a weekly update from recent Zitemaker activity",
    ],
    commands: [{ slug: "/zitemaker-events", description: "Poll the events endpoint and route incoming cards." }],
    recommendedSkills: [],
    version: "1.0.0",
  },
  mcp: {
    subtitle: "Invoke approved actions on an external MCP server.",
    overview:
      "Connect any Streamable HTTP MCP endpoint and list explicit tools Liberty may request. Every action is reviewed and approved in Activity before execution.",
    prompts: [
      "List which external MCP tools are currently enabled",
      "Propose running an allowed MCP action for my review",
      "Check recent MCP execution receipts in Activity",
    ],
    commands: [{ slug: "/mcp", description: "Invoke an explicitly allowlisted tool on your configured MCP server." }],
    recommendedSkills: [],
    version: "1.0.0",
  },
};

export function connectorProfile(id: string, config?: PublicConnectorConfig | null): ConnectorProfile {
  const base = BASE_PROFILES[id];
  if (id === "mcp" && base) {
    const rawTools = config?.fields.find((f) => f.key === "MCP_ALLOWED_TOOLS")?.value ?? "";
    const tools = rawTools
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (tools.length > 0) {
      return {
        ...base,
        commands: tools.map((tool) => ({
          slug: `/${tool}`,
          description: "Approved external MCP tool from your allowlist.",
        })),
      };
    }
  }
  if (base) return base;
  return {
    subtitle: `Connect ${id} to bring updates into Liberty.`,
    overview: `Mirrors read-only updates from ${id} into sealed Inbox cards.`,
    prompts: [
      `Summarize recent updates from ${id}`,
      `Check if anything urgent arrived from ${id}`,
      `Review routed cards from ${id}`,
    ],
    commands: [{ slug: `/${id}`, description: `Sync updates from ${id}.` }],
    recommendedSkills: [],
    version: "1.0.0",
  };
}
