import { createIntegrations } from '../integrations';
import { AGENT_KEY, settingsOf, startDashboard, startDiscord, startGenericMcp, startGithub, startGmail } from './integrations-fixtures';

export const operations = [
  { provider: 'gmail', operation: 'send_message', payload: { to: ['a@example.org'], subject: 'Hello', body: 'Hi' }, recipients: ['a@example.org'] },
  { provider: 'gmail', operation: 'create_draft', payload: { to: ['a@example.org'], subject: 'Draft', body: 'Hi' }, recipients: ['a@example.org'] },
  { provider: 'discord', operation: 'post_message', payload: { channel_id: '123456789012345678', content: 'Hello' }, recipients: ['123456789012345678'] },
  { provider: 'github', operation: 'create_issue', payload: { repo: 'owner/project', title: 'Hello', body: 'Hi' }, targets: ['owner/project'] },
  { provider: 'github', operation: 'comment_issue', payload: { repo: 'owner/project', number: 1, body: 'Hi' }, targets: ['owner/project#1'] },
  { provider: 'mcp', operation: 'create_note', payload: { text: 'Hello' }, targets: ['Hello'] },
  { provider: 'zitemaker', operation: 'add_lead', payload: { business_name: 'A Dental', website: 'https://a.example.org' }, targets: ['site:a.example.org'] },
] as const;

export async function reviewedFixtures() {
  const [gmail, discord, github, mcp, zitemaker] = await Promise.all([startGmail('test-gmail'), startDiscord('test-discord'), startGithub('test-github'), startGenericMcp('test-mcp'), startDashboard({ crm: 'write' })]);
  const settings = settingsOf({
    GMAIL_ACCESS_TOKEN: 'test-gmail', GMAIL_SEND_TO: 'a@example.org', DISCORD_BOT_TOKEN: 'test-discord', DISCORD_WRITE_CHANNEL_IDS: '123456789012345678',
    GITHUB_TOKEN: 'test-github', GITHUB_WRITE_REPOS: 'owner/project', ZITEMAKER_AGENT_KEY: AGENT_KEY, ZITEMAKER_MCP_URL: `${zitemaker.url}/mcp`,
    MCP_SERVER_URL: `${mcp.url}/mcp`, MCP_SERVER_TOKEN: 'test-mcp', MCP_ALLOWED_TOOLS: 'create_note,post_status',
    MCP_DECISION_TOOLS: JSON.stringify(['create_note','post_status'].map(tool => ({tool, eligible:tool === 'create_note',targetProperty:'text',properties:{text:{type:'string',required:true}}}))),
  });
  const integrations = createIntegrations(settings, { endpoints: { gmail:gmail.url, github:github.url, discord:discord.url } });
  return { integrations, settings, mcp, zitemaker,
    count: () => gmail.sent.length + discord.messages.length + github.issues.length + github.comments.length + mcp.calls.length + zitemaker.leads.length,
    drop() {
      gmail.dropAfterApply = discord.dropAfterApply = github.dropAfterApply = true;
      mcp.mode = 'drop';
      zitemaker.options.dropAfterApply = ['add_lead'];
    },
    close: () => Promise.all([gmail, discord, github, mcp, zitemaker].map(server => server.close())),
  };
}
