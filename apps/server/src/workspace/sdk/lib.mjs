import net from 'node:net';

export class BrokerRpcError extends Error {
  constructor(code, message) {
    super(code ? `[${code}] ${message}` : message);
    this.name = 'BrokerRpcError';
    this.code = code || 'rpc_error';
  }
}

export function createBrokerClient(socketPath = process.env['LIBERTY_BROKER_SOCK']) {
  let nextId = 1;
  let socket = null;
  let connecting = null;
  let buffer = '';
  const pending = new Map();

  function rejectAll(err) {
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  }

  function handleChunk(chunk) {
    buffer += chunk;
    let nl = buffer.indexOf('\n');
    while (nl !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) {
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          nl = buffer.indexOf('\n');
          continue;
        }
        const entry = pending.get(msg.id);
        if (entry) {
          pending.delete(msg.id);
          if (msg.ok) {
            entry.resolve(msg.result);
          } else {
            const code = msg.error?.code ?? 'rpc_error';
            const message = msg.error?.message ?? 'Broker request failed';
            entry.reject(new BrokerRpcError(code, message));
          }
        }
      }
      nl = buffer.indexOf('\n');
    }
  }

  function ensureSocket(targetPath) {
    const resolved = targetPath || socketPath || process.env['LIBERTY_BROKER_SOCK'];
    if (!resolved) {
      return Promise.reject(new BrokerRpcError('no_broker', 'LIBERTY_BROKER_SOCK is not configured'));
    }
    if (socket && !socket.destroyed) return Promise.resolve(socket);
    if (connecting) return connecting;

    connecting = new Promise((resolve, reject) => {
      const sock = net.createConnection(resolved);
      sock.setEncoding('utf8');
      const onError = (err) => {
        connecting = null;
        reject(new BrokerRpcError('broker_connect_failed', err.message));
      };
      sock.once('error', onError);
      sock.once('connect', () => {
        sock.removeListener('error', onError);
        socket = sock;
        connecting = null;
        sock.on('data', handleChunk);
        sock.on('error', (err) => {
          rejectAll(new BrokerRpcError('broker_io', err.message));
        });
        sock.on('close', () => {
          if (socket === sock) socket = null;
          rejectAll(new BrokerRpcError('broker_closed', 'Broker connection closed'));
        });
        resolve(sock);
      });
    });
    return connecting;
  }

  async function call(method, params = {}) {
    const sock = await ensureSocket();
    const id = nextId;
    nextId += 1;
    const payload = `${JSON.stringify({ id, method, params })}\n`;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      sock.write(payload, (err) => {
        if (err && pending.has(id)) {
          pending.delete(id);
          reject(new BrokerRpcError('broker_write', err.message));
        }
      });
    });
  }

  async function close() {
    rejectAll(new BrokerRpcError('broker_closed', 'Client closed'));
    if (socket) {
      const active = socket;
      socket = null;
      active.destroy();
    }
    connecting = null;
    buffer = '';
  }

  return {
    call,
    close,
    web: {
      search: (params) => call('web.search', typeof params === 'string' ? { query: params } : params),
      fetch: (params) => call('web.fetch', typeof params === 'string' ? { url: params } : params),
    },
    research: {
      deep: (params) => call('research.deep', typeof params === 'string' ? { goal: params } : params),
    },
    browser: {
      open: (params) => call('browser.open', typeof params === 'string' ? { url: params } : params),
      snapshot: (params) => call('browser.snapshot', typeof params === 'string' ? { sessionId: params } : params),
      click: (params) => call('browser.click', params),
      type: (params) => call('browser.type', params),
      select: (params) => call('browser.select', params),
      scroll: (params) => call('browser.scroll', params),
      wait: (params) => call('browser.wait', params),
      back: (params) => call('browser.back', typeof params === 'string' ? { sessionId: params } : params),
      extract: (params) => call('browser.extract', params),
      close: (params) => call('browser.close', typeof params === 'string' ? { sessionId: params } : params),
    },
    extract: (params) => call('extract', params),
    vfs: {
      ls: (params) => call('vfs.ls', typeof params === 'string' ? { path: params } : params),
      cat: (params) => call('vfs.cat', typeof params === 'string' ? { path: params } : params),
      rg: (params) => call('vfs.rg', params),
      sql: (params) => call('vfs.sql', typeof params === 'string' ? { query: params } : params),
      search: (params) => call('vfs.search', typeof params === 'string' ? { query: params } : params),
    },
    artifacts: {
      list: (params = {}) => call('artifacts.list', params),
      read: (params) => call('artifacts.read', typeof params === 'string' ? { id: params } : params),
      save: (params) => call('artifacts.save', params),
      patch: (params) => call('artifacts.patch', params),
    },
    propose: {
      action: (params) => call('propose.action', params),
      gmailSend: (params) => call('propose.gmail_send', params),
      gmailDraft: (params) => call('propose.gmail_draft', params),
      githubIssue: (params) => call('propose.github_issue', params),
      githubComment: (params) => call('propose.github_comment', params),
      discordPost: (params) => call('propose.discord_post', params),
      zitemakerLead: (params) => call('propose.zitemaker_lead', params),
      zitemakerDraft: (params) => call('propose.zitemaker_draft', params),
    },
    gmail: {
      search: (params) => call('gmail.search', typeof params === 'string' ? { query: params } : params),
      readThread: (params) => call('gmail.read_thread', typeof params === 'string' ? { threadId: params } : params),
    },
    gcal: {
      listEvents: (params = {}) => call('gcal.list_events', params),
      freeSlots: (params = {}) => call('gcal.free_slots', params),
    },
    github: {
      listIssues: (params) => call('github.list_issues', typeof params === 'string' ? { repo: params } : params),
      listPrs: (params) => call('github.list_prs', typeof params === 'string' ? { repo: params } : params),
      readItem: (params) => call('github.read_item', params),
    },
    discord: {
      listChannels: () => call('discord.list_channels', {}),
      readMessages: (params) => call('discord.read_messages', typeof params === 'string' ? { channelId: params } : params),
    },
    zitemaker: {
      getToday: () => call('zitemaker.get_today', {}),
      listDueFollowups: () => call('zitemaker.list_due_followups', {}),
      listApprovalQueue: () => call('zitemaker.list_approval_queue', {}),
      findLeads: (params = {}) => call('zitemaker.find_leads', params),
      getLead: (params) => call('zitemaker.get_lead', typeof params === 'string' ? { lead_id: params } : params),
      getApprovalStatus: (params) => call('zitemaker.get_approval_status', typeof params === 'string' ? { approval_id: params } : params),
    },
    mcp: {
      listTools: () => call('mcp.list_tools', {}),
      call: (tool, args = {}, opts = {}) => call('mcp.call_read', { tool, args, ...opts }),
      tool: (name) => (args = {}, opts = {}) => call('mcp.call_read', { tool: name, args, ...opts }),
    },
  };
}
