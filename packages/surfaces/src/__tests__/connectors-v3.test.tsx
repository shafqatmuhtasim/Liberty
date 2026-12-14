import { LibertyProvider } from "@liberty/client";
import type { LibertyStore } from "@liberty/client";
import { TooltipProvider } from "@liberty/ds";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { ConnectorDetail, ConnectorsTab } from "../shell/connectors";
import type { PublicConnectorConfig } from "../shell/settings-api";

function fakeStore(): LibertyStore {
  const none: readonly unknown[] = [];
  const status = { link: "live", unsent: 0, at: 1 };
  return {
    subscribe: () => () => undefined,
    list: () => none,
    get: () => undefined,
    status: () => status,
    thread: () => undefined,
    cards: () => none,
    cardViews: () => none,
  } as unknown as LibertyStore;
}

const render = (node: ReactNode) =>
  renderToStaticMarkup(
    <LibertyProvider store={fakeStore()}>
      <TooltipProvider>{node}</TooltipProvider>
    </LibertyProvider>,
  );

const NO_OP_SAVE = async () => undefined;
const NOW = Date.parse("2026-12-14T12:00:00.000Z");

const githubStarterConfig: PublicConnectorConfig = {
  id: "github",
  mode: "starter",
  fields: [
    { key: "GITHUB_TOKEN", label: "Personal access token", placeholder: "ghp_…", secret: true, requiredForLive: true, value: "", hasValue: false, preview: "", source: "none" },
    { key: "GITHUB_WRITE_REPOS", label: "Repositories Liberty may write to", placeholder: "owner/name", secret: false, requiredForLive: false, value: "", hasValue: false, preview: "", source: "none" },
  ],
  oauth: {
    flow: "github_device",
    ready: false,
    clientId: "",
    hasClientSecret: false,
    hasRefreshToken: false,
    expiresAt: null,
    account: null,
  },
};

const gmailLiveConfig: PublicConnectorConfig = {
  id: "gmail",
  mode: "live",
  fields: [
    { key: "GMAIL_ACCESS_TOKEN", label: "OAuth access token", placeholder: "ya29.…", secret: true, requiredForLive: true, value: "", hasValue: true, preview: "ya29…", source: "settings" },
  ],
  oauth: {
    flow: "google_pkce",
    ready: true,
    clientId: "123.apps.googleusercontent.com",
    hasClientSecret: true,
    hasRefreshToken: true,
    expiresAt: "2026-12-14T13:00:00.000Z",
    account: "founder@example.com",
    callbackPath: "/api/v1/connectors/oauth/callback",
  },
};

const discordConfig: PublicConnectorConfig = {
  id: "discord",
  mode: "starter",
  fields: [
    { key: "DISCORD_BOT_TOKEN", label: "Bot token", placeholder: "MTIz…", secret: true, requiredForLive: true, value: "", hasValue: false, preview: "", source: "none" },
  ],
  oauth: {
    flow: "discord_bot",
    ready: false,
    clientId: "",
    hasClientSecret: false,
    hasRefreshToken: false,
    expiresAt: null,
    account: null,
  },
};

const mcpConfig: PublicConnectorConfig = {
  id: "mcp",
  mode: "live",
  fields: [
    { key: "MCP_SERVER_URL", label: "MCP server URL", placeholder: "https://example.com/mcp", secret: false, requiredForLive: true, value: "https://mcp.example.com", hasValue: true, preview: "https://mcp.example.com", source: "settings" },
    { key: "MCP_ALLOWED_TOOLS", label: "Allowed tools", placeholder: "create_note", secret: false, requiredForLive: false, value: "create_note, sync_crm", hasValue: true, preview: "create_note, sync_crm", source: "settings" },
  ],
  oauth: {
    flow: "manual",
    ready: true,
    clientId: "",
    hasClientSecret: false,
    hasRefreshToken: false,
    expiresAt: null,
    account: null,
  },
};

describe("Wave 3 connector directory and detail view", () => {
  it("renders the Connectors directory with all known connectors", () => {
    const html = render(<ConnectorsTab signals={[]} />);
    expect(html).toContain("Connectors");
    expect(html).toContain("Sync all");
    expect(html).toContain("GitHub");
    expect(html).toContain("Gmail");
    expect(html).toContain("Google Calendar");
    expect(html).toContain("Discord");
    expect(html).toContain("Zitemaker Dashboard");
    expect(html).toContain("MCP server");
    expect(html).toContain("Track issues, pull requests, and reviews.");
  });

  it("renders the starter ConnectorDetail view with header, Connect button, 3 prompts, Overview, Commands, and Version footer", () => {
    const html = render(
      <ConnectorDetail
        id="github"
        status={null}
        config={githubStarterConfig}
        save={NO_OP_SAVE}
        signals={[]}
        spaces={[]}
        now={NOW}
        onClose={() => undefined}
      />,
    );
    expect(html).toContain('aria-label="GitHub connector"');
    expect(html).toContain("Connectors");
    expect(html).toContain(">Connect<");
    expect(html).not.toContain(">Test<");
    expect(html).toContain("Track issues, pull requests, and reviews.");
    expect(html).toContain("Summarize the open pull requests waiting on my review");
    expect(html).toContain("List urgent GitHub issues across my routed Spaces");
    expect(html).toContain("Draft an issue describing the failing release check");
    expect(html).toContain("Overview");
    expect(html).toContain("Skills");
    expect(html).toContain("Commands");
    expect(html).toContain("/github-sync");
    expect(html).toContain("/github-issue");
    expect(html).toContain("/github-comment");
    expect(html).toContain("Version");
    expect(html).toContain("1.0.0");
    expect(html).toContain("GitHub Device Flow");
  });

  it("renders connected Gmail detail with account, Test, Sync now, Manage, and Google OAuth refresh mode", () => {
    const html = render(
      <ConnectorDetail
        id="gmail"
        status={{ id: "gmail", mode: "live", cursor: "99", lastSyncAt: "2026-12-14T11:45:00.000Z" }}
        config={gmailLiveConfig}
        save={NO_OP_SAVE}
        signals={[]}
        spaces={[]}
        now={NOW}
        onClose={() => undefined}
        onSync={async () => undefined}
      />,
    );
    expect(html).toContain("founder@example.com");
    expect(html).toContain(">Test<");
    expect(html).toContain(">Sync now<");
    expect(html).toContain(">Manage<");
    expect(html).toContain("Google OAuth + refresh");
    expect(html).toContain("POST /api/v1/webhooks/gmail");
  });

  it("renders OAuth and Bot invite setup drawers cleanly when configuring", () => {
    const ghSetup = render(
      <ConnectorDetail
        id="github"
        status={null}
        config={githubStarterConfig}
        save={NO_OP_SAVE}
        signals={[]}
        spaces={[]}
        now={NOW}
        onClose={() => undefined}
        initialConfiguring
      />,
    );
    expect(ghSetup).toContain("GitHub Sign-In");
    expect(ghSetup).toContain("GitHub OAuth App Client ID");
    expect(ghSetup).toContain("Sign in with GitHub");
    expect(ghSetup).toContain("Manual token &amp; allowlists");

    const gmailSetup = render(
      <ConnectorDetail
        id="gmail"
        status={null}
        config={{ ...gmailLiveConfig, mode: "starter" }}
        save={NO_OP_SAVE}
        signals={[]}
        spaces={[]}
        now={NOW}
        onClose={() => undefined}
        initialConfiguring
      />,
    );
    expect(gmailSetup).toContain("Google Account");
    expect(gmailSetup).toContain("Google OAuth Client ID");
    expect(gmailSetup).toContain("/api/v1/connectors/oauth/callback");
    expect(gmailSetup).toContain("Continue with Google");

    const discordSetup = render(
      <ConnectorDetail
        id="discord"
        status={null}
        config={discordConfig}
        save={NO_OP_SAVE}
        signals={[]}
        spaces={[]}
        now={NOW}
        onClose={() => undefined}
        initialConfiguring
      />,
    );
    expect(discordSetup).toContain("Discord Bot Invite");
    expect(discordSetup).toContain("Get bot invite link");
    expect(discordSetup).toContain("Bot token");
  });

  it("renders dynamic MCP allowed tool slugs and Skills tab recommendations", () => {
    const mcpHtml = render(
      <ConnectorDetail
        id="mcp"
        status={null}
        config={mcpConfig}
        save={NO_OP_SAVE}
        signals={[]}
        spaces={[]}
        now={NOW}
        onClose={() => undefined}
      />,
    );
    expect(mcpHtml).toContain("/create_note");
    expect(mcpHtml).toContain("/sync_crm");

    const skillsHtml = render(
      <ConnectorDetail
        id="github"
        status={null}
        config={githubStarterConfig}
        save={NO_OP_SAVE}
        signals={[]}
        spaces={[]}
        skills={[
          {
            id: "sk-1",
            title: "GitHub triage helper",
            summary: "Triage incoming GitHub bugs fast.",
            enabled: true,
          },
        ]}
        now={NOW}
        onClose={() => undefined}
        initialTab="skills"
      />,
    );
    expect(skillsHtml).toContain("GitHub triage helper");
    expect(skillsHtml).toContain("Enabled");
    expect(skillsHtml).toContain("Release checklist");
    expect(skillsHtml).toContain("Try in chat");
  });
});
