// Interactive sample prototype for Spaces & Inbox v1. Pure in-memory state; zero backend mutations.
(() => {
  const esc = (s) =>
    String(s ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');

  const safeHref = (u) => (/^https?:\/\//i.test(u) ? u : '#');

  // Minimal safe Markdown renderer matching Liberty's native-Inter DocumentProse
  function inlineMd(text) {
    let out = esc(text);
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, (_, l, u) => `<a href="${esc(safeHref(u))}" target="_blank" rel="noopener">${l}</a>`);
    return out;
  }

  function renderMd(md) {
    const lines = String(md || '').split('\n');
    let html = '';
    let inUl = false;
    let inOl = false;
    let inCode = false;
    let codeBuf = [];
    const closeLists = () => {
      if (inUl) { html += '</ul>'; inUl = false; }
      if (inOl) { html += '</ol>'; inOl = false; }
    };
    for (const raw of lines) {
      if (raw.startsWith('```')) {
        closeLists();
        if (inCode) {
          html += `<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`;
          codeBuf = [];
          inCode = false;
        } else inCode = true;
        continue;
      }
      if (inCode) { codeBuf.push(raw); continue; }
      const line = raw.trim();
      if (!line) { closeLists(); continue; }
      if (line === '---') { closeLists(); html += '<hr>'; continue; }
      if (line.startsWith('### ')) { closeLists(); html += `<h3>${inlineMd(line.slice(4))}</h3>`; continue; }
      if (line.startsWith('## ')) { closeLists(); html += `<h2>${inlineMd(line.slice(3))}</h2>`; continue; }
      if (line.startsWith('# ')) { closeLists(); html += `<h1>${inlineMd(line.slice(2))}</h1>`; continue; }
      if (line.startsWith('> ')) { closeLists(); html += `<blockquote>${inlineMd(line.slice(2))}</blockquote>`; continue; }
      if (/^[-*] /.test(line)) {
        if (inOl) { html += '</ol>'; inOl = false; }
        if (!inUl) { html += '<ul>'; inUl = true; }
        html += `<li>${inlineMd(line.slice(2))}</li>`;
        continue;
      }
      if (/^\d+\. /.test(line)) {
        if (inUl) { html += '</ul>'; inUl = false; }
        if (!inOl) { html += '<ol>'; inOl = true; }
        html += `<li>${inlineMd(line.replace(/^\d+\. /, ''))}</li>`;
        continue;
      }
      closeLists();
      html += `<p>${inlineMd(line)}</p>`;
    }
    closeLists();
    if (inCode) html += `<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`;
    return html || '<p class="empty-txt">Empty document.</p>';
  }

  const CONNECTOR = {
    gmail: { name: 'Gmail', img: LG.gmail },
    github: { name: 'GitHub', svg: I.github },
    cal: { name: 'Calendar', img: LG.cal },
    discord: { name: 'Discord', img: LG.discord },
  };

  function connMark(key) {
    const c = CONNECTOR[key] || CONNECTOR.gmail;
    const inner = c.img ? `<img src="${c.img}" alt="${esc(c.name)}">` : c.svg;
    return `<span class="cicon">${inner}</span>`;
  }

  function spaceMarkHtml(sp, size = 'md') {
    const icon = sp.logo ? `<img src="${sp.logo}" alt="">` : (I[sp.icon] || I.spaces);
    return `<span class="smark ${size} hue-${sp.hue}">${icon}</span>`;
  }

  const initialData = () => ({
    view: 'spaces',
    spacesMode: 'table',
    makingSpace: false,
    newSpace: { name: '', brief: '', hue: 'blue' },
    spaceId: 'zite',
    briefEditing: false,
    briefDraft: '',
    taskFilter: 'all',
    taskView: 'list',
    quickTask: '',
    laneAdds: { todo: '', doing: '', done: '' },
    docId: 'd-launch',
    docQuery: '',
    docMode: 'preview',
    sourcesOpen: false,
    newDocOpen: false,
    newDocTitle: '',
    newDocKind: 'doc',
    filterOpen: false,
    lens: { urgency: 'all', source: null, space: null, query: '' },
    signalId: 's1',
    mobileReaderOpen: false,
    draftReplyOpen: false,
    draftReplyText: '',
    makingRule: false,
    newRule: { name: '', connector: 'gmail', match: '', urgency: 'soon', spaceId: 'zite' },

    spaces: [
      {
        id: 'zite',
        name: 'Zitemaker',
        hue: 'blue',
        logo: LG.zitemaker,
        icon: 'rocket',
        brief: '# Zitemaker v2.4\n\nShip the template gallery, PDF invoice export, and onboarding flow for **December launch**.\n\n## Current focus\n- Keep zero layout shift on mobile PDF previews\n- Close beta pricing question with **Brightlane** before Friday\n- Verify webhook retries in staging',
        statusBadge: { tone: 'blue', label: '2 in progress' },
        needsReview: false,
      },
      {
        id: 'liberty',
        name: 'Liberty',
        hue: 'violet',
        icon: 'spark',
        brief: '# Liberty Tactile Workbench\n\nDaily-driver personal OS across **Today**, **Inbox**, **Liber**, **Spaces**, **Learn**, and **Lockdown**.\n\n- Crisp 6px geometry and cool-slate palette\n- Native Inter Markdown docs and Skills',
        statusBadge: { tone: 'amber', label: '1 decision' },
        needsReview: false,
      },
      {
        id: 'bright',
        name: 'Brightlane',
        hue: 'emerald',
        icon: 'table',
        brief: '# Brightlane Pilot\n\nB2B design partner walkthrough and Q1 contract renewal.\n\n## Goals\n- Deliver signed SOC-2 summary and sandbox link\n- Confirm weekly office hours cadence',
        statusBadge: { tone: 'pink', label: 'Needs review' },
        needsReview: true,
      },
      {
        id: 'mc',
        name: 'Minecraft Lab',
        hue: 'amber',
        icon: 'rocket',
        brief: '# Falco Plugin Suite\n\nMeasure tick-loop overhead across Paper 1.21.4 servers and prepare **Modrinth** release notes.',
        statusBadge: { tone: 'blue', label: '1 in progress' },
        needsReview: false,
      },
      {
        id: 'home',
        name: 'Life & Home',
        hue: 'rose',
        icon: 'home',
        brief: '# Home & Logistics\n\nYear-end travel, dental checkup, and apartment lease renewal paperwork.',
        statusBadge: { tone: 'emerald', label: 'Clear' },
        needsReview: false,
      },
    ],

    tasks: [
      { id: 't1', spaceId: 'zite', title: 'Template gallery empty-state + filter polish', state: 'doing', due: 'Today', micro: false },
      { id: 't2', spaceId: 'zite', title: 'Fix PDF page break on multi-line invoice notes', state: 'doing', due: 'Tomorrow', micro: false },
      { id: 't3', spaceId: 'zite', title: 'Send Brightlane staging login', state: 'todo', due: 'Today', micro: true },
      { id: 't4', spaceId: 'zite', title: 'Audit webhook signature header check', state: 'todo', due: 'Dec 16', micro: false },
      { id: 't5', spaceId: 'zite', title: 'Add keyboard shortcut for quick duplicate', state: 'done', due: null, micro: true },
      { id: 't6', spaceId: 'liberty', title: 'Finalize Inbox & Spaces study before wave 1', state: 'doing', due: 'Today', micro: false },
      { id: 't7', spaceId: 'liberty', title: 'Verify Lockdown dark-mode contrast on 5px tags', state: 'todo', due: null, micro: true },
      { id: 't8', spaceId: 'bright', title: 'Prepare Brightlane walkthrough script', state: 'todo', due: 'Tomorrow', micro: false },
      { id: 't9', spaceId: 'mc', title: 'Profile redstone chunk cache under 100 players', state: 'doing', due: 'Dec 15', micro: false },
      { id: 't10', spaceId: 'home', title: 'Renew annual travel insurance policy', state: 'done', due: null, micro: true },
    ],

    decisions: [
      { id: 'dc1', spaceId: 'zite', title: 'Default PDF export to single-page fit for <=12 line items', status: 'open', rationale: 'Prevents orphan signature footers reported by 3 beta teams.' },
      { id: 'dc2', spaceId: 'zite', title: 'Gate custom domains behind Pro tier at $19/mo', status: 'decided', rationale: 'Matches Brightlane and solo agency survey willingness-to-pay.' },
      { id: 'dc3', spaceId: 'liberty', title: 'Keep Inbox cards read-only until pulled in', status: 'decided', rationale: 'Prevents external prompt injection from modifying local state.' },
      { id: 'dc4', spaceId: 'liberty', title: 'Adopt 6px radii & cool-slate palette across all rooms', status: 'open', rationale: 'Reviewed against Liber v4 and Spaces table density.' },
    ],

    docs: [
      {
        id: 'd-launch',
        spaceId: 'zite',
        kind: 'doc',
        title: 'December Launch Checklist & Copy',
        updated: 'Today, 05:10 AM',
        body: '# December Launch Checklist & Copy\n\nEverything needed before flipping the public toggle on **Zitemaker v2.4**.\n\n## Hero Positioning\nFast, pixel-accurate PDF invoices and client templates without bloated spreadsheets.\n\n## Pre-flight checks\n- Verify `POST /api/invoices/export` timeout under 3G throttling\n- Confirm Stripe webhook replay protection in production\n- Publish **Brightlane** case-study quote after sign-off',
      },
      {
        id: 'd-arch',
        spaceId: 'zite',
        kind: 'doc',
        title: 'PDF Renderer Notes',
        updated: 'Dec 11',
        body: '# PDF Renderer Notes\n\nUse fixed `16mm` page margins and `break-inside: avoid` on summary totals.\n\n```css\n@page { margin: 16mm; }\n.totals { break-inside: avoid; }\n```',
      },
      {
        id: 'd-report',
        spaceId: 'zite',
        kind: 'output',
        title: 'Competitor Pricing Brief (Liber)',
        updated: 'Dec 12 · Rev 2',
        sources: [
          { title: 'Harvest Pricing 2026', url: 'https://getharvest.com/pricing', status: 'read' },
          { title: 'FreshBooks Plans', url: 'https://freshbooks.com/pricing', status: 'read' },
          { title: 'Stripe Invoicing Fees', url: 'https://stripe.com/invoicing', status: 'read' },
          { title: 'Wave Legacy Gate', url: 'https://waveapps.com/pricing', status: 'failed' },
        ],
        body: 'Researched three direct invoicing benchmarks ahead of Zitemaker Pro launch.\n\n## Key takeaways\n- **Seat pricing** hurts small studios; flat workspace pricing at **$19/mo** wins conversion\n- **Custom PDF templates** are locked behind $29+ tiers elsewhere\n- Keep free tier generous on drafts, metered only on custom domains',
      },
      {
        id: 'd-ds',
        spaceId: 'liberty',
        kind: 'doc',
        title: 'Tactile System Notes',
        updated: 'Today',
        body: '# Tactile System Notes\n\nCrisp **6px** radii on controls and nav rows, **5px** pastel tags, **#1E1E2E / #434356 / #838693** cool-slate ink ladder, and light **#F3F4F6** dividers.',
      },
    ],

    signals: [
      {
        id: 's1',
        connector: 'gmail',
        sender: 'Maya Lin · Brightlane',
        subject: 'Re: Zitemaker PDF export & Friday walkthrough',
        preview: 'Can we move tomorrow’s walkthrough to 2:00 PM? Also attached two invoice edge cases.',
        body: 'Hey!\n\nWe tested the latest Zitemaker PDF export build with our finance team. Everything renders cleanly except when an invoice has a 4-line footer note — the signature shifts onto page 2.\n\nCan we move tomorrow’s walkthrough to 2:00 PM, and could you send the staging link before lunch?\n\nBest,\nMaya',
        urgency: 'now',
        spaceId: 'zite',
        rule: 'Brightlane partner mail',
        time: '12m',
        pulled: false,
        event: { label: 'Today, 14:00–14:45 · Brightlane Walkthrough' },
      },
      {
        id: 's2',
        connector: 'github',
        sender: 'liberty/core · CI',
        subject: 'PR #418: artifacts native prose — 1 flaky font check',
        preview: 'Check check-liber-workspace failed on slower runner timeout; rerun queued.',
        body: 'Workflow `ci / browser-checks` reported one timeout on `phone: research auto-open` when fonts loaded cold.\n\nSuggested next step: verify the cached build passes cleanly or inspect the job logs in Activity.',
        urgency: 'now',
        spaceId: 'liberty',
        rule: 'PR CI failures',
        time: '34m',
        pulled: false,
      },
      {
        id: 's3',
        connector: 'cal',
        sender: 'Google Calendar',
        subject: 'Dentist & travel paperwork buffer',
        preview: 'Starts in 3 hours · Downtown Clinic (35 min transit).',
        body: 'Calendar reminder for your afternoon appointment at 16:30.\n\nLocation: 420 Elm Street · Notes: bring insurance card.',
        urgency: 'soon',
        spaceId: 'home',
        rule: 'Today calendar blocks',
        time: '1h',
        pulled: true,
      },
      {
        id: 's4',
        connector: 'discord',
        sender: '#falco-beta · KovaDev',
        subject: 'Paper 1.21.4 spark profiler report on 90 players',
        preview: 'Chunk entity cache dropped tick time from 41ms to 27ms, one warning in console.',
        body: 'Ran the nightly build for 4 hours with 90 players online.\n\nSpark profiler shows tick P95 dropped from 41ms down to 27ms. Only warning was an async chunk lookup when a player teleported across dimensions.',
        urgency: 'soon',
        spaceId: 'mc',
        rule: 'Falco Discord mentions',
        time: '2h',
        pulled: false,
      },
      {
        id: 's5',
        connector: 'gmail',
        sender: 'Stripe Notifications',
        subject: 'Domain verification ready for zitemaker.app',
        preview: 'DNS records propagated. SSL certificate active.',
        body: 'Your custom sending domain `mail.zitemaker.app` has passed DKIM and SPF verification. Automated receipts are ready whenever you flip production traffic.',
        urgency: 'fyi',
        spaceId: 'zite',
        rule: 'Ops & DNS updates',
        time: '5h',
        pulled: false,
      },
      {
        id: 's6',
        connector: 'gmail',
        sender: 'Figma Digest',
        subject: 'Weekly comments on Design System v4',
        preview: '3 resolved threads, 1 new comment on button radius tokens.',
        body: 'Summary of comments across your shared Figma files over the past 7 days.\n\n- Button radius updated from 10px to 6px\n- Cool-slate ink tokens approved',
        urgency: 'fyi',
        spaceId: null,
        rule: 'Unrouted digest',
        time: 'Yesterday',
        pulled: false,
      },
    ],

    rules: [
      { id: 'r1', name: 'Brightlane partner mail', connector: 'gmail', match: 'from:@brightlane.io', urgency: 'now', spaceId: 'zite', hits: 14, enabled: true },
      { id: 'r2', name: 'PR CI failures', connector: 'github', match: 'repo:liberty/core · label:ci-fail', urgency: 'now', spaceId: 'liberty', hits: 9, enabled: true },
      { id: 'r3', name: 'Today calendar blocks', connector: 'cal', match: 'window:today · status:accepted', urgency: 'soon', spaceId: 'home', hits: 22, enabled: true },
      { id: 'r4', name: 'Falco Discord mentions', connector: 'discord', match: 'channel:#falco-beta · @falco', urgency: 'soon', spaceId: 'mc', hits: 18, enabled: true },
      { id: 'r5', name: 'Ops & DNS updates', connector: 'gmail', match: 'from:stripe.com OR subject:DNS', urgency: 'fyi', spaceId: 'zite', hits: 6, enabled: true },
      { id: 'r6', name: 'Newsletter & digests', connector: 'gmail', match: 'list-unsubscribe:*', urgency: 'fyi', spaceId: null, hits: 41, enabled: false },
    ],
  });

  let state = initialData();
  const root = document.querySelector('.ws');
  const toastEl = document.querySelector('.toast');
  let toastTimer = null;

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), 2200);
  }

  function currentSpace() {
    return state.spaces.find((s) => s.id === state.spaceId) || state.spaces[0];
  }

  function filteredSignals() {
    return state.signals.filter((s) => {
      if (state.lens.urgency !== 'all' && s.urgency !== state.lens.urgency) return false;
      if (state.lens.source && s.connector !== state.lens.source) return false;
      if (state.lens.space === 'unrouted' && s.spaceId !== null) return false;
      if (state.lens.space && state.lens.space !== 'unrouted' && s.spaceId !== state.lens.space) return false;
      if (state.lens.query.trim()) {
        const q = state.lens.query.toLowerCase();
        const hay = `${s.sender} ${s.subject} ${s.preview} ${s.rule}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  const URGENCY_LABEL = { now: 'Now', soon: 'Soon', fyi: 'FYI' };
  const URGENCY_TAG = { now: 'pink', soon: 'amber', fyi: 'blue' };

  function syncChrome() {
    const isInbox = state.view === 'inbox' || state.view === 'rules';
    document.querySelectorAll('.rail [data-rail]').forEach((btn) => {
      const r = btn.dataset.rail;
      btn.classList.toggle('on', (isInbox && r === 'inbox') || (!isInbox && r === 'spaces'));
    });
    document.querySelectorAll('.sw [data-v]').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.v === state.view);
    });
  }

  function go(view) {
    state.view = view;
    state.filterOpen = false;
    state.newDocOpen = false;
    if (view === 'inbox' && !state.signals.some((s) => s.id === state.signalId)) {
      state.signalId = state.signals[0]?.id || null;
    }
    render();
  }

  function spaceHeader(activeTab) {
    const sp = currentSpace();
    const openCount = state.tasks.filter((t) => t.spaceId === sp.id && t.state !== 'done').length;
    return `
      <header class="wb-head">
        <div class="wb-title-wrap">
          <button type="button" class="crumb" data-act="go" data-to="spaces">${I.left}<span>Spaces</span></button>
          <span class="crumb-sep" aria-hidden="true">/</span>
          ${spaceMarkHtml(sp, 'sm')}
          <h1 class="wb-title">${esc(sp.name)}</h1>
        </div>
        <nav class="wb-tabs" aria-label="${esc(sp.name)} sections">
          <button type="button" class="wb-tab ${activeTab === 'overview' ? 'on' : ''}" data-act="go" data-to="overview">Overview</button>
          <button type="button" class="wb-tab ${activeTab === 'tasks' ? 'on' : ''}" data-act="go" data-to="tasks">Tasks <span class="cnt">${openCount}</span></button>
          <button type="button" class="wb-tab ${activeTab === 'docs' ? 'on' : ''}" data-act="go" data-to="docs">Docs</button>
        </nav>
        <div class="wb-acts">
          <button type="button" class="btn btn-p" data-act="ask-space">${I.spark}<span>Ask Liber</span></button>
        </div>
      </header>
    `;
  }

  function renderSpaces() {
    const totalOpen = state.tasks.filter((t) => t.state !== 'done').length;
    const creator = state.makingSpace ? `
      <form class="creator ar" data-form="new-space">
        <input class="inp" style="flex:1;min-width:180px" name="name" placeholder="Space name (e.g. Q1 Fundraising)" value="${esc(state.newSpace.name)}" autofocus>
        <input class="inp" style="flex:1.4;min-width:220px" name="brief" placeholder="One-line brief" value="${esc(state.newSpace.brief)}">
        <div class="hue-pick" aria-label="Color">
          ${['blue', 'violet', 'emerald', 'amber', 'rose'].map((h) => `<button type="button" class="hue-dot hue-${h} ${state.newSpace.hue === h ? 'on' : ''}" data-act="pick-hue" data-hue="${h}" aria-label="${h}"></button>`).join('')}
        </div>
        <button type="submit" class="btn btn-p">Create</button>
        <button type="button" class="btn btn-g" data-act="cancel-space">Cancel</button>
      </form>` : '';

    const rowsHtml = state.spaces.map((sp) => {
      const spTasks = state.tasks.filter((t) => t.spaceId === sp.id);
      const open = spTasks.filter((t) => t.state !== 'done');
      const doing = open.filter((t) => t.state === 'doing').length;
      const openDecs = state.decisions.filter((d) => d.spaceId === sp.id && d.status === 'open').length;
      const next = open[0]?.title || null;
      const plainBrief = sp.brief.replace(/^\s*#.*$/gm, '').replace(/[*`]/g, '').trim() || 'No brief yet';
      let tag = sp.needsReview
        ? `<span class="tag tag-pink"><span class="dot"></span>Needs review</span>`
        : doing > 0
          ? `<span class="tag tag-blue">${doing} in progress</span>`
          : openDecs > 0
            ? `<span class="tag tag-amber">${openDecs} decision</span>`
            : `<span class="tag tag-emerald">Clear</span>`;
      if (state.spacesMode === 'cards') {
        return `
          <article class="scard" data-act="open-space" data-id="${sp.id}" tabindex="0">
            <div class="scard-top">${spaceMarkHtml(sp, 'md')}${tag}</div>
            <div>
              <div class="scard-title">${esc(sp.name)}</div>
              <div class="scard-brief">${esc(plainBrief)}</div>
            </div>
            <div class="scard-foot">${next ? `Next: ${esc(next)}` : `${open.length} open tasks`}</div>
          </article>`;
      }
      return `
        <tr data-act="open-space" data-id="${sp.id}" tabindex="0">
          <td>
            <div class="sp-cell">
              ${spaceMarkHtml(sp, 'md')}
              <div class="sp-info">
                <div class="sp-name">${esc(sp.name)}</div>
                <div class="sp-brief">${esc(plainBrief)}</div>
              </div>
            </div>
          </td>
          <td><div class="sp-next ${next ? '' : 'empty'}">${next ? esc(next) : 'Everything done'}</div></td>
          <td>${tag}</td>
          <td class="num"><span class="sp-open">${open.length}</span></td>
        </tr>`;
    }).join('');

    const content = state.spacesMode === 'table'
      ? `<div class="dtbl-wrap"><table class="dtbl">
          <colgroup><col class="c-space"><col class="c-next"><col class="c-status"><col class="c-open"></colgroup>
          <thead><tr><th>Space</th><th>Next up</th><th>Status</th><th class="num">Open</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table></div>`
      : `<div class="cards-grid">${rowsHtml}</div>`;

    return `
      <header class="wb-head">
        <div class="wb-title-wrap">
          ${I.spaces}
          <h1 class="wb-title">Spaces</h1>
          <span class="wb-meta">${totalOpen} open tasks</span>
        </div>
        <div class="wb-acts">
          <div class="seg" role="group" aria-label="Spaces layout">
            <button type="button" class="${state.spacesMode === 'table' ? 'on' : ''}" data-act="sp-mode" data-mode="table">${I.table}<span>Table</span></button>
            <button type="button" class="${state.spacesMode === 'cards' ? 'on' : ''}" data-act="sp-mode" data-mode="cards">${I.grid}<span>Cards</span></button>
          </div>
          <button type="button" class="btn btn-p" data-act="start-space">${I.plus}<span>New space</span></button>
        </div>
      </header>
      <div class="wb-body"><div class="wb-max">${creator}${content}</div></div>
    `;
  }

  function renderOverview() {
    const sp = currentSpace();
    const tasks = state.tasks.filter((t) => t.spaceId === sp.id && t.state !== 'done').slice(0, 6);
    const decs = state.decisions.filter((d) => d.spaceId === sp.id);
    const sigs = state.signals.filter((s) => s.spaceId === sp.id);

    return `${spaceHeader('overview')}
      <div class="wb-body">
        <div class="wb-max ov-grid">
          <div>
            <section class="ov-sec">
              <div class="sec-hd">
                <h2 class="sec-title">Brief</h2>
                ${state.briefEditing
                  ? `<div style="display:flex;gap:6px"><button type="button" class="btn btn-g btn-xs" data-act="brief-cancel">Cancel</button><button type="button" class="btn btn-p btn-xs" data-act="brief-save">Save</button></div>`
                  : `<button type="button" class="btn btn-g btn-xs" data-act="brief-edit">${I.pen}<span>Edit</span></button>`}
              </div>
              ${state.briefEditing
                ? `<textarea class="ta" data-field="brief">${esc(state.briefDraft)}</textarea>`
                : `<div class="prose">${renderMd(sp.brief)}</div>`}
            </section>
            <section class="ov-sec">
              <div class="sec-hd">
                <h2 class="sec-title">In flight</h2>
                <button type="button" class="btn btn-g btn-xs" data-act="go" data-to="tasks">All tasks</button>
              </div>
              <ul class="tlist">
                ${tasks.length ? tasks.map((t) => `
                  <li class="trow">
                    <button type="button" class="chk ${t.state}" data-act="toggle-task" data-id="${t.id}" aria-label="Toggle ${esc(t.title)}">${I.tick}</button>
                    <span class="t-ttl">${esc(t.title)}</span>
                    ${t.due ? `<span class="tag ${t.due === 'Today' ? 'tag-amber' : 'tag-neutral'}">${esc(t.due)}</span>` : ''}
                  </li>`).join('') : '<p style="font-size:13.5px;color:var(--ink3);padding:8px 0">No open tasks.</p>'}
              </ul>
              <form class="qadd" data-form="quick-task">
                <input class="inp" name="title" placeholder="Add a task to ${esc(sp.name)}…" value="${esc(state.quickTask)}">
                <button type="submit" class="btn btn-s">Add</button>
              </form>
            </section>
          </div>
          <div>
            <section class="ov-sec">
              <div class="sec-hd"><h2 class="sec-title">Decisions</h2></div>
              ${decs.length ? decs.map((d) => `
                <div class="drow" data-act="toggle-dec" data-id="${d.id}" tabindex="0">
                  <div>
                    <div class="drow-ttl">${esc(d.title)}</div>
                    <div class="drow-sub">${esc(d.rationale)}</div>
                  </div>
                  <span class="tag ${d.status === 'open' ? 'tag-amber' : 'tag-emerald'}">${d.status === 'open' ? 'Open' : 'Decided'}</span>
                </div>`).join('') : '<p style="font-size:13.5px;color:var(--ink3)">No recorded decisions.</p>'}
            </section>
            <section class="ov-sec">
              <div class="sec-hd">
                <h2 class="sec-title">Recent signals</h2>
                <button type="button" class="btn btn-g btn-xs" data-act="go" data-to="inbox">Open Inbox</button>
              </div>
              ${sigs.length ? sigs.map((s) => `
                <button type="button" class="srow-mini" data-act="jump-signal" data-id="${s.id}">
                  <span class="cwell">${connMark(s.connector)}</span>
                  <span style="flex:1;min-width:0">
                    <span style="display:block;font-size:13.5px;font-weight:500;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.subject)}</span>
                    <span style="display:block;font-size:12.5px;color:var(--ink3)">${esc(s.sender)} · ${esc(s.time)}</span>
                  </span>
                  <span class="tag tag-${URGENCY_TAG[s.urgency]}">${URGENCY_LABEL[s.urgency]}</span>
                </button>`).join('') : '<p style="font-size:13.5px;color:var(--ink3)">No signals routed here.</p>'}
            </section>
          </div>
        </div>
      </div>`;
  }

  function renderTasks() {
    const sp = currentSpace();
    const all = state.tasks.filter((t) => t.spaceId === sp.id);
    const keep = (t) => {
      if (state.taskFilter === 'open') return t.state !== 'done';
      if (state.taskFilter === 'doing') return t.state === 'doing';
      if (state.taskFilter === 'micro') return t.micro;
      if (state.taskFilter === 'done') return t.state === 'done';
      return true;
    };
    const filtered = all.filter(keep);
    const filters = [['all', 'All'], ['open', 'Open'], ['doing', 'In progress'], ['micro', 'Small'], ['done', 'Done']];

    let bodyHtml = '';
    if (state.taskView === 'list') {
      const groups = [['doing', 'In progress'], ['todo', 'To do'], ['done', 'Done']];
      bodyHtml = groups.map(([st, label]) => {
        const items = filtered.filter((t) => t.state === st);
        if (!items.length && state.taskFilter !== 'all') return '';
        return `
          <div style="margin-bottom:22px">
            <div class="sec-hd"><h2 class="sec-title">${label} · ${items.length}</h2></div>
            <ul class="tlist">
              ${items.length ? items.map((t) => `
                <li class="trow ${t.state === 'done' ? 'done' : ''}">
                  <button type="button" class="chk ${t.state}" data-act="toggle-task" data-id="${t.id}" aria-label="Toggle ${esc(t.title)}">${I.tick}</button>
                  <span class="t-ttl">${esc(t.title)}</span>
                  ${t.micro ? '<span class="tag tag-neutral">Micro</span>' : ''}
                  ${t.due ? `<span class="tag ${t.due === 'Today' ? 'tag-amber' : 'tag-neutral'}">${esc(t.due)}</span>` : ''}
                  ${t.state === 'todo' ? `<button type="button" class="btn btn-s btn-xs t-act" data-act="move-task" data-id="${t.id}" data-state="doing">Start</button>` : ''}
                  ${t.state === 'doing' ? `<button type="button" class="btn btn-p btn-xs t-act" data-act="move-task" data-id="${t.id}" data-state="done">Finish</button>` : ''}
                  ${t.state === 'done' ? `<button type="button" class="btn btn-g btn-xs t-act" data-act="move-task" data-id="${t.id}" data-state="todo">Reopen</button>` : ''}
                </li>`).join('') : '<li style="font-size:13px;color:var(--ink3);padding:8px 4px">Nothing here.</li>'}
            </ul>
          </div>`;
      }).join('') + `
        <form class="qadd" style="max-width:520px" data-form="quick-task">
          <input class="inp" name="title" placeholder="Add a task to ${esc(sp.name)}…" value="${esc(state.quickTask)}">
          <button type="submit" class="btn btn-p">Add task</button>
        </form>`;
    } else {
      const lanes = [['todo', 'To do', 'neutral'], ['doing', 'In progress', 'blue'], ['done', 'Done', 'emerald']];
      bodyHtml = `<div class="board">${lanes.map(([st, label, tone]) => {
        const items = filtered.filter((t) => t.state === st);
        return `
          <div class="lane">
            <div class="lane-hd">
              <span class="tag tag-${tone}">${label}</span>
              <span class="wb-meta">${items.length}</span>
            </div>
            ${items.map((t) => `
              <div class="bcard ${t.state === 'done' ? 'done' : ''}">
                <div class="bcard-ttl">${esc(t.title)}</div>
                ${(t.due || t.micro) ? `<div style="display:flex;gap:6px;flex-wrap:wrap">${t.due ? `<span class="tag ${t.due === 'Today' ? 'tag-amber' : 'tag-neutral'}">${esc(t.due)}</span>` : ''}${t.micro ? '<span class="tag tag-neutral">Micro</span>' : ''}</div>` : ''}
                <div class="bcard-ft">
                  ${st === 'todo' ? `<button type="button" class="btn btn-s btn-xs" data-act="move-task" data-id="${t.id}" data-state="doing">Start</button><button type="button" class="btn btn-g btn-xs" data-act="move-task" data-id="${t.id}" data-state="done">Done</button>` : ''}
                  ${st === 'doing' ? `<button type="button" class="btn btn-p btn-xs" data-act="move-task" data-id="${t.id}" data-state="done">Finish</button><button type="button" class="btn btn-g btn-xs" data-act="move-task" data-id="${t.id}" data-state="todo">Pause</button>` : ''}
                  ${st === 'done' ? `<button type="button" class="btn btn-s btn-xs" data-act="move-task" data-id="${t.id}" data-state="todo">Reopen</button>` : ''}
                </div>
              </div>`).join('')}
            <form class="qadd" data-form="lane-add" data-state="${st}">
              <input class="inp" name="title" placeholder="+ Add to ${label}" value="${esc(state.laneAdds[st])}">
            </form>
          </div>`;
      }).join('')}</div>`;
    }

    return `${spaceHeader('tasks')}
      <div class="wb-body">
        <div class="wb-max">
          <div class="ttoolbar">
            <div class="fpills">
              ${filters.map(([id, lbl]) => `<button type="button" class="btn btn-g btn-xs ${state.taskFilter === id ? 'on' : ''}" data-act="t-filter" data-id="${id}">${lbl}</button>`).join('')}
            </div>
            <div class="seg" role="group" aria-label="Task view">
              <button type="button" class="${state.taskView === 'list' ? 'on' : ''}" data-act="t-view" data-mode="list">${I.list}<span>List</span></button>
              <button type="button" class="${state.taskView === 'board' ? 'on' : ''}" data-act="t-view" data-mode="board">${I.kanban}<span>Board</span></button>
            </div>
          </div>
          ${bodyHtml}
        </div>
      </div>`;
  }

  function renderDocs() {
    const sp = currentSpace();
    const spaceDocs = state.docs.filter((d) => d.spaceId === sp.id);
    const activeDoc = spaceDocs.find((d) => d.id === state.docId) || spaceDocs[0] || state.docs[0];
    if (activeDoc && state.docId !== activeDoc.id) state.docId = activeDoc.id;

    const needle = state.docQuery.trim().toLowerCase();
    const shown = needle ? spaceDocs.filter((d) => `${d.title}\n${d.body}`.toLowerCase().includes(needle)) : spaceDocs;
    const plainDocs = shown.filter((d) => d.kind === 'doc');
    const outputs = shown.filter((d) => d.kind === 'output');

    const newPop = state.newDocOpen ? `
      <form class="pop" style="inset-inline-start:12px;inset-inline-end:auto;top:48px" data-form="new-doc">
        <div class="pop-hd">New doc</div>
        <div style="padding:4px 6px 6px;display:flex;flex-direction:column;gap:8px">
          <input class="inp" name="title" placeholder="Title (e.g. Launch Notes)" value="${esc(state.newDocTitle)}" autofocus>
          <button type="submit" class="btn btn-p" style="width:100%">Create doc</button>
        </div>
      </form>` : '';

    const words = activeDoc ? activeDoc.body.trim().split(/\s+/).filter(Boolean).length : 0;
    const bodyWithoutDupH1 = activeDoc ? activeDoc.body.replace(new RegExp(`^#\\s+${activeDoc.title.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}\\s*\\n+`), '') : '';

    let docCanvas = '';
    if (!activeDoc) {
      docCanvas = '<div class="empty"><h3>No documents yet</h3><p>Create a Markdown doc or save a Liber report here.</p></div>';
    } else if (state.docMode === 'write') {
      docCanvas = `<textarea class="ta" style="min-height:420px" data-field="doc-body">${esc(activeDoc.body)}</textarea>`;
    } else if (state.docMode === 'split') {
      docCanvas = `
        <div class="split-edit">
          <textarea class="ta" style="min-height:420px" data-field="doc-body">${esc(activeDoc.body)}</textarea>
          <div class="prose">${renderMd(bodyWithoutDupH1)}</div>
        </div>`;
    } else {
      docCanvas = `<div class="prose">${renderMd(bodyWithoutDupH1)}</div>`;
    }

    const srcSummary = activeDoc?.sources?.length ? (() => {
      const readN = activeDoc.sources.filter((x) => x.status === 'read').length;
      const failN = activeDoc.sources.length - readN;
      return `
        <button type="button" class="src-toggle" data-act="toggle-sources">
          <span>${activeDoc.sources.length} sources${failN ? ` · ${failN} unread` : ''}</span>${state.sourcesOpen ? I.up : I.down}
        </button>`;
    })() : '';

    const srcDrawer = activeDoc?.sources?.length && state.sourcesOpen ? `
      <div class="src-drawer ar">
        ${activeDoc.sources.map((s) => `<div><strong style="color:${s.status === 'read' ? 'var(--emerald-fg)' : 'var(--amber-fg)'}">${s.status === 'read' ? 'Read' : 'Could not read'}</strong> · ${esc(s.title)}</div>`).join('')}
      </div>` : '';

    return `${spaceHeader('docs')}
      <div class="wb-body flush">
        <div class="docs-split">
          <aside class="docs-lib" aria-label="Docs library">
            <div class="docs-lib-hd" style="position:relative">
              <div style="display:flex;align-items:center;justify-content:space-between">
                <span style="font-size:13px;font-weight:600;color:var(--ink)">Library <span class="wb-meta" style="margin-inline-start:4px">${spaceDocs.length}</span></span>
                <button type="button" class="ibtn" data-act="toggle-new-doc" aria-label="New doc">${I.plus}</button>
              </div>
              <div class="inp-search">${I.search}<input class="inp" placeholder="Search docs…" data-field="doc-query" value="${esc(state.docQuery)}"></div>
              ${newPop}
            </div>
            <div class="docs-lib-list">
              ${plainDocs.length ? `<div class="docs-grp">Docs</div>${plainDocs.map((d) => `
                <button type="button" class="n ${d.id === activeDoc?.id ? 'on' : ''}" data-act="pick-doc" data-id="${d.id}">${I.file}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.title)}</span></button>`).join('')}` : ''}
              ${outputs.length ? `<div class="docs-grp">Saved outputs</div>${outputs.map((d) => `
                <button type="button" class="n ${d.id === activeDoc?.id ? 'on' : ''}" data-act="pick-doc" data-id="${d.id}">${I.spark}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.title)}</span></button>`).join('')}` : ''}
            </div>
          </aside>
          <div class="docs-canvas">
            <div class="wb-max" style="max-width:780px">
              ${activeDoc ? `
                <div class="doc-head">
                  <div style="flex:1;min-width:220px">
                    <input class="doc-title-inp" data-field="doc-title" value="${esc(activeDoc.title)}" aria-label="Document title">
                    <div class="doc-meta">
                      <span class="tag tag-neutral">${activeDoc.kind === 'output' ? 'Report' : 'Markdown'}</span>
                      <span>${esc(activeDoc.updated)}</span>
                      <span>· ${words} words</span>
                      ${srcSummary}
                    </div>
                    ${srcDrawer}
                  </div>
                  <div class="seg" role="group" aria-label="Editor mode">
                    ${[['preview', 'Preview'], ['write', 'Write'], ['split', 'Split']].map(([m, l]) => `<button type="button" class="${state.docMode === m ? 'on' : ''}" data-act="doc-mode" data-mode="${m}">${l}</button>`).join('')}
                  </div>
                </div>
                ${docCanvas}` : docCanvas}
            </div>
          </div>
        </div>
      </div>`;
  }

  function renderInbox() {
    const queue = filteredSignals();
    const selected = queue.find((s) => s.id === state.signalId) || queue[0] || null;
    if (selected && state.signalId !== selected.id) state.signalId = selected.id;
    const nowCount = state.signals.filter((s) => s.urgency === 'now').length;
    const filteredOn = state.lens.source !== null || state.lens.space !== null;

    const filterPop = state.filterOpen ? `
      <div class="pop ar">
        <div class="pop-hd">Connectors</div>
        ${Object.entries(CONNECTOR).map(([k, v]) => `
          <button type="button" class="n ${state.lens.source === k ? 'on' : ''}" data-act="f-src" data-val="${k}">
            ${v.img ? `<img src="${v.img}" alt="" style="width:15px;height:15px">` : v.svg}<span>${v.name}</span>
          </button>`).join('')}
        <div class="pop-hd">Spaces</div>
        ${state.spaces.map((sp) => `
          <button type="button" class="n ${state.lens.space === sp.id ? 'on' : ''}" data-act="f-sp" data-val="${sp.id}">
            ${spaceMarkHtml(sp, 'sm')}<span>${esc(sp.name)}</span>
          </button>`).join('')}
        <button type="button" class="n ${state.lens.space === 'unrouted' ? 'on' : ''}" data-act="f-sp" data-val="unrouted"><span>Unrouted</span></button>
      </div>` : '';

    const activeChips = [
      state.lens.source ? `<button type="button" class="tag tag-neutral" style="cursor:pointer" data-act="clear-src">${CONNECTOR[state.lens.source].name} ×</button>` : '',
      state.lens.space ? `<button type="button" class="tag tag-neutral" style="cursor:pointer" data-act="clear-sp">${state.lens.space === 'unrouted' ? 'Unrouted' : (state.spaces.find((x) => x.id === state.lens.space)?.name || 'Space')} ×</button>` : '',
    ].filter(Boolean).join('');

    const spOf = (id) => state.spaces.find((x) => x.id === id);

    const readerHtml = !selected ? `
      <div class="empty">
        <h3>${state.signals.length ? 'Nothing matches that filter' : 'Inbox is clear'}</h3>
        <p>${state.signals.length ? 'Try widening the search or clearing the active urgency filter.' : 'All triaged cards are settled or filed.'}</p>
        <button type="button" class="btn btn-s" data-act="reset-inbox">${state.signals.length ? 'Clear filters' : 'Reset sample inbox'}</button>
      </div>` : `
      <div class="in-rmax">
        <button type="button" class="btn btn-g btn-xs mob-only" style="margin-bottom:10px" data-act="mob-back">${I.left}<span>Back to Inbox</span></button>
        <div class="in-rhead">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="tag tag-${URGENCY_TAG[selected.urgency]}">${URGENCY_LABEL[selected.urgency]}</span>
            ${selected.spaceId ? `<span class="tag tag-neutral">${esc(spOf(selected.spaceId)?.name || 'Space')}</span>` : '<span class="tag tag-neutral">Unrouted</span>'}
            <span style="margin-inline-start:auto;font-size:12.5px;color:var(--ink3)">Rule: ${esc(selected.rule)}</span>
          </div>
          <h2 class="in-rsubj">${esc(selected.subject)}</h2>
          <div class="in-rby">
            <span style="display:inline-flex;align-items:center;gap:6px;color:var(--ink);font-weight:500">${connMark(selected.connector)} ${esc(selected.sender)}</span>
            <span>· ${esc(selected.time)}</span>
            <label style="margin-inline-start:auto;display:inline-flex;align-items:center;gap:6px;font-size:12.5px">
              <span>Space</span>
              <select class="sel-ctl" style="height:28px;font-size:12.5px" data-act="route-space" data-id="${selected.id}">
                <option value="">Unrouted</option>
                ${state.spaces.map((sp) => `<option value="${sp.id}" ${selected.spaceId === sp.id ? 'selected' : ''}>${esc(sp.name)}</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="in-trust ${selected.pulled ? 'live' : ''}">
            <span>${selected.pulled ? 'Pulled into Liberty — available to your Spaces and Liber.' : 'Read-only preview from connector metadata until you pull it in.'}</span>
            ${selected.pulled ? I.check : I.shield}
          </div>
          ${selected.event ? `<div class="in-event">${I.cal}<span>${esc(selected.event.label)}</span></div>` : ''}
        </div>
        <div class="in-rprose">${selected.body.split('\n\n').map((p) => `<p>${esc(p).replaceAll('\n', '<br>')}</p>`).join('')}</div>
        <div class="in-racts">
          ${selected.pulled
            ? `<span class="tag tag-emerald">${I.tick} Pulled in</span>`
            : `<button type="button" class="btn btn-p" data-act="pull-signal" data-id="${selected.id}">${I.check}<span>Pull in</span></button>`}
          <button type="button" class="btn btn-s" data-act="make-task" data-id="${selected.id}">${I.plus}<span>Make task</span></button>
          <button type="button" class="btn btn-s" data-act="snooze-signal" data-id="${selected.id}">${I.clock}<span>Snooze</span></button>
          <button type="button" class="btn btn-g" data-act="toggle-reply">${I.pen}<span>Draft reply</span></button>
          <button type="button" class="btn btn-g" style="margin-inline-start:auto" data-act="dismiss-signal" data-id="${selected.id}">Dismiss</button>
        </div>
        ${state.draftReplyOpen ? `
          <form class="in-draft ar" data-form="send-reply">
            <div style="font-size:13px;font-weight:500;color:var(--ink)">Reply draft to ${esc(selected.sender)}</div>
            <textarea class="ta" style="min-height:92px" data-field="reply">${esc(state.draftReplyText)}</textarea>
            <div style="display:flex;gap:8px">
              <button type="submit" class="btn btn-p">Send reply</button>
              <button type="button" class="btn btn-g" data-act="toggle-reply">Discard</button>
            </div>
          </form>` : ''}
      </div>`;

    return `
      <header class="wb-head">
        <div class="wb-title-wrap">
          ${I.inbox}
          <h1 class="wb-title">Inbox</h1>
          <span class="wb-meta">${nowCount} now · ${state.signals.length} waiting</span>
        </div>
        <div class="wb-acts">
          <button type="button" class="ibtn" data-act="sync-inbox" aria-label="Sync sources">${I.refresh}</button>
          <button type="button" class="btn btn-s" data-act="go" data-to="rules">${I.filter}<span>Rules</span></button>
          <button type="button" class="btn btn-p desk-hide-sm" data-act="triage-liber">${I.spark}<span>Triage with Liber</span></button>
        </div>
      </header>
      <div class="wb-body flush">
        <div class="in-split ${state.mobileReaderOpen ? 'mobile-detail' : ''}">
          <section class="in-queue" aria-label="Inbox queue">
            <div class="in-qtop">
              <div class="in-qrow1">
                <div class="seg" role="group" aria-label="Urgency">
                  ${[['all', 'All'], ['now', 'Now'], ['soon', 'Soon'], ['fyi', 'FYI']].map(([u, l]) => `<button type="button" class="${state.lens.urgency === u ? 'on' : ''}" data-act="u-filter" data-val="${u}">${l}</button>`).join('')}
                </div>
                <div class="pop-wrap">
                  <button type="button" class="ibtn ${filteredOn ? 'on' : ''}" data-act="toggle-filter" aria-label="Filter by connector or Space">${I.sliders}</button>
                  ${filterPop}
                </div>
              </div>
              <div class="inp-search">${I.search}<input class="inp" placeholder="Filter queue…" data-field="in-query" value="${esc(state.lens.query)}"></div>
              ${activeChips ? `<div style="display:flex;gap:6px;flex-wrap:wrap">${activeChips}</div>` : ''}
            </div>
            <ul class="in-qlist" role="listbox" aria-label="Signals">
              ${queue.length ? queue.map((s) => `
                <li class="qitem ${s.id === selected?.id ? 'on' : ''}" role="option" aria-selected="${s.id === selected?.id}" data-act="pick-signal" data-id="${s.id}" tabindex="0">
                  <span class="cmark">${connMark(s.connector)}</span>
                  <span class="qitem-body">
                    <span class="qitem-top">
                      <span class="qitem-sender">${esc(s.sender)}</span>
                      <span class="qitem-time">${esc(s.time)}</span>
                    </span>
                    <span class="qitem-subj">${esc(s.subject)}</span>
                    <span class="qitem-meta">
                      <span class="tag tag-${URGENCY_TAG[s.urgency]}" style="height:20px;padding:0 6px;font-size:11.5px">${URGENCY_LABEL[s.urgency]}</span>
                      ${s.spaceId ? `<span class="tag tag-neutral" style="height:20px;padding:0 6px;font-size:11.5px">${esc(spOf(s.spaceId)?.name || '')}</span>` : ''}
                      <span class="qitem-rule">${esc(s.rule)}</span>
                    </span>
                  </span>
                </li>`).join('') : '<li style="padding:32px 16px;text-align:center;color:var(--ink3);font-size:13.5px">No signals in this filter.</li>'}
            </ul>
          </section>
          <section class="in-reader" aria-label="Signal reader">${readerHtml}</section>
        </div>
      </div>`;
  }

  function renderRules() {
    const newForm = state.makingRule ? `
      <form class="creator ar" data-form="new-rule">
        <input class="inp" style="flex:1;min-width:160px" name="name" placeholder="Rule name" value="${esc(state.newRule.name)}" autofocus>
        <select class="sel-ctl" name="connector">
          ${Object.entries(CONNECTOR).map(([k, v]) => `<option value="${k}" ${state.newRule.connector === k ? 'selected' : ''}>${v.name}</option>`).join('')}
        </select>
        <input class="inp" style="flex:1.2;min-width:180px" name="match" placeholder="Match (e.g. from:@acme.com)" value="${esc(state.newRule.match)}">
        <select class="sel-ctl" name="urgency">
          <option value="now" ${state.newRule.urgency === 'now' ? 'selected' : ''}>Now</option>
          <option value="soon" ${state.newRule.urgency === 'soon' ? 'selected' : ''}>Soon</option>
          <option value="fyi" ${state.newRule.urgency === 'fyi' ? 'selected' : ''}>FYI</option>
        </select>
        <select class="sel-ctl" name="spaceId">
          <option value="">Unrouted</option>
          ${state.spaces.map((sp) => `<option value="${sp.id}" ${state.newRule.spaceId === sp.id ? 'selected' : ''}>${esc(sp.name)}</option>`).join('')}
        </select>
        <button type="submit" class="btn btn-p">Save rule</button>
        <button type="button" class="btn btn-g" data-act="cancel-rule">Cancel</button>
      </form>` : '';

    return `
      <header class="wb-head">
        <div class="wb-title-wrap">
          <button type="button" class="crumb" data-act="go" data-to="inbox">${I.left}<span>Inbox</span></button>
          <span class="crumb-sep" aria-hidden="true">/</span>
          <h1 class="wb-title">Rules</h1>
          <span class="wb-meta">${state.rules.filter((r) => r.enabled).length} active</span>
        </div>
        <div class="wb-acts">
          <button type="button" class="btn btn-p" data-act="start-rule">${I.plus}<span>New rule</span></button>
        </div>
      </header>
      <div class="wb-body">
        <div class="wb-max">
          ${newForm}
          <div class="dtbl-wrap">
            <table class="rtbl">
              <thead><tr><th>Rule</th><th>Condition</th><th>Route</th><th style="text-align:end">Matched</th><th style="text-align:end">Active</th></tr></thead>
              <tbody>
                ${state.rules.map((r) => {
                  const sp = r.spaceId ? state.spaces.find((x) => x.id === r.spaceId) : null;
                  return `
                    <tr>
                      <td>
                        <div style="display:flex;align-items:center;gap:10px">
                          <span class="cwell">${connMark(r.connector)}</span>
                          <span style="font-size:14px;font-weight:500;color:${r.enabled ? 'var(--ink)' : 'var(--ink3)'}">${esc(r.name)}</span>
                        </div>
                      </td>
                      <td><code class="cond">${esc(r.match)}</code></td>
                      <td>
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                          <span class="tag tag-${URGENCY_TAG[r.urgency]}">${URGENCY_LABEL[r.urgency]}</span>
                          ${sp ? `<span class="tag tag-neutral">${esc(sp.name)}</span>` : '<span style="font-size:12.5px;color:var(--ink3)">Unrouted</span>'}
                        </div>
                      </td>
                      <td style="text-align:end;font-size:13px;color:var(--ink3);font-variant-numeric:tabular-nums">${r.hits}</td>
                      <td style="text-align:end">
                        <button type="button" role="switch" aria-checked="${r.enabled}" class="swt ${r.enabled ? 'on' : ''}" data-act="toggle-rule" data-id="${r.id}" aria-label="Toggle ${esc(r.name)}"></button>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;
  }

  function render() {
    syncChrome();
    if (state.view === 'spaces') root.innerHTML = renderSpaces();
    else if (state.view === 'overview') root.innerHTML = renderOverview();
    else if (state.view === 'tasks') root.innerHTML = renderTasks();
    else if (state.view === 'docs') root.innerHTML = renderDocs();
    else if (state.view === 'inbox') root.innerHTML = renderInbox();
    else if (state.view === 'rules') root.innerHTML = renderRules();
  }

  // Global delegated event handlers
  document.addEventListener('click', (e) => {
    const railBtn = e.target.closest('.rail [data-rail]');
    if (railBtn) {
      const r = railBtn.dataset.rail;
      if (r === 'spaces') go('spaces');
      else if (r === 'inbox') go('inbox');
      else toast(`In the full app this opens ${railBtn.getAttribute('aria-label')}`);
      return;
    }

    const swBtn = e.target.closest('.sw [data-v]');
    if (swBtn) { go(swBtn.dataset.v); return; }

    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const id = el.dataset.id;

    if (act === 'go') { go(el.dataset.to); return; }
    if (act === 'sp-mode') { state.spacesMode = el.dataset.mode; render(); return; }
    if (act === 'start-space') { state.makingSpace = true; render(); return; }
    if (act === 'cancel-space') { state.makingSpace = false; render(); return; }
    if (act === 'pick-hue') { state.newSpace.hue = el.dataset.hue; render(); return; }
    if (act === 'open-space') { state.spaceId = id; state.briefEditing = false; go('overview'); return; }
    if (act === 'ask-space') { toast(`Asked Liber about ${currentSpace().name}`); return; }
    if (act === 'triage-liber') { toast('Asked Liber to triage queue metadata'); return; }
    if (act === 'brief-edit') { state.briefEditing = true; state.briefDraft = currentSpace().brief; render(); return; }
    if (act === 'brief-cancel') { state.briefEditing = false; render(); return; }
    if (act === 'brief-save') { currentSpace().brief = state.briefDraft; state.briefEditing = false; toast('Brief saved'); render(); return; }
    if (act === 'toggle-task') {
      const t = state.tasks.find((x) => x.id === id);
      if (t) { t.state = t.state === 'done' ? 'todo' : 'done'; render(); }
      return;
    }
    if (act === 'move-task') {
      const t = state.tasks.find((x) => x.id === id);
      if (t) { t.state = el.dataset.state; toast(`Moved to ${t.state === 'doing' ? 'In progress' : t.state === 'done' ? 'Done' : 'To do'}`); render(); }
      return;
    }
    if (act === 'toggle-dec') {
      const d = state.decisions.find((x) => x.id === id);
      if (d) { d.status = d.status === 'open' ? 'decided' : 'open'; render(); }
      return;
    }
    if (act === 'jump-signal') { state.signalId = id; state.mobileReaderOpen = true; go('inbox'); return; }
    if (act === 't-filter') { state.taskFilter = id; render(); return; }
    if (act === 't-view') { state.taskView = el.dataset.mode; render(); return; }
    if (act === 'pick-doc') { state.docId = id; state.sourcesOpen = false; render(); return; }
    if (act === 'doc-mode') { state.docMode = el.dataset.mode; render(); return; }
    if (act === 'toggle-sources') { state.sourcesOpen = !state.sourcesOpen; render(); return; }
    if (act === 'toggle-new-doc') { state.newDocOpen = !state.newDocOpen; render(); return; }
    if (act === 'sync-inbox') { toast('Synced Gmail, GitHub, Calendar, and Discord'); return; }
    if (act === 'u-filter') { state.lens.urgency = el.dataset.val; render(); return; }
    if (act === 'toggle-filter') { state.filterOpen = !state.filterOpen; render(); return; }
    if (act === 'f-src') { state.lens.source = state.lens.source === el.dataset.val ? null : el.dataset.val; state.filterOpen = false; render(); return; }
    if (act === 'f-sp') { state.lens.space = state.lens.space === el.dataset.val ? null : el.dataset.val; state.filterOpen = false; render(); return; }
    if (act === 'clear-src') { state.lens.source = null; render(); return; }
    if (act === 'clear-sp') { state.lens.space = null; render(); return; }
    if (act === 'pick-signal') { state.signalId = id; state.mobileReaderOpen = true; state.draftReplyOpen = false; render(); return; }
    if (act === 'mob-back') { state.mobileReaderOpen = false; render(); return; }
    if (act === 'pull-signal') {
      const s = state.signals.find((x) => x.id === id);
      if (s) { s.pulled = true; toast('Pulled card into Liberty'); render(); }
      return;
    }
    if (act === 'make-task') {
      const s = state.signals.find((x) => x.id === id);
      if (s) {
        const spId = s.spaceId || state.spaces[0].id;
        state.tasks.unshift({ id: `t${Date.now()}`, spaceId: spId, title: s.subject, state: 'todo', due: 'Today', micro: false });
        const spName = state.spaces.find((x) => x.id === spId)?.name || 'Space';
        toast(`Added task to ${spName}`);
      }
      return;
    }
    if (act === 'snooze-signal' || act === 'dismiss-signal') {
      const idx = state.signals.findIndex((x) => x.id === id);
      if (idx !== -1) {
        state.signals.splice(idx, 1);
        state.signalId = state.signals[Math.min(idx, state.signals.length - 1)]?.id || null;
        state.mobileReaderOpen = false;
        toast(act === 'snooze-signal' ? 'Snoozed until tomorrow morning' : 'Dismissed from queue');
        render();
      }
      return;
    }
    if (act === 'toggle-reply') {
      const s = state.signals.find((x) => x.id === state.signalId);
      state.draftReplyOpen = !state.draftReplyOpen;
      if (state.draftReplyOpen && s) state.draftReplyText = `Hi ${s.sender.split(' ')[0]},\n\nSounds good — 2:00 PM works cleanly and I'll send the link shortly.`;
      render();
      return;
    }
    if (act === 'reset-inbox') {
      if (state.signals.length === 0) state.signals = initialData().signals;
      else state.lens = { urgency: 'all', source: null, space: null, query: '' };
      state.signalId = state.signals[0]?.id || null;
      render();
      return;
    }
    if (act === 'toggle-rule') {
      const r = state.rules.find((x) => x.id === id);
      if (r) { r.enabled = !r.enabled; toast(`${r.name} ${r.enabled ? 'enabled' : 'paused'}`); render(); }
      return;
    }
    if (act === 'start-rule') { state.makingRule = true; render(); return; }
    if (act === 'cancel-rule') { state.makingRule = false; render(); return; }
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.act === 'route-space') {
      const s = state.signals.find((x) => x.id === el.dataset.id);
      if (s) {
        s.spaceId = el.value || null;
        const name = state.spaces.find((x) => x.id === s.spaceId)?.name || 'Unrouted';
        toast(`Routed to ${name}`);
        render();
      }
    }
  });

  document.addEventListener('input', (e) => {
    const f = e.target.dataset.field;
    if (!f) return;
    if (f === 'brief') state.briefDraft = e.target.value;
    else if (f === 'doc-title') {
      const d = state.docs.find((x) => x.id === state.docId);
      if (d) d.title = e.target.value;
    } else if (f === 'doc-body') {
      const d = state.docs.find((x) => x.id === state.docId);
      if (d) {
        d.body = e.target.value;
        const previewEl = root.querySelector('.split-edit .prose');
        if (previewEl) previewEl.innerHTML = renderMd(d.body);
      }
    } else if (f === 'doc-query') {
      state.docQuery = e.target.value;
      render();
      const inp = root.querySelector('[data-field="doc-query"]');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    } else if (f === 'in-query') {
      state.lens.query = e.target.value;
      render();
      const inp = root.querySelector('[data-field="in-query"]');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    } else if (f === 'reply') {
      state.draftReplyText = e.target.value;
    }
  });

  document.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target.dataset.form;
    const fd = new FormData(e.target);
    if (form === 'new-space') {
      const name = String(fd.get('name') || '').trim();
      if (!name) return;
      const brief = String(fd.get('brief') || '').trim() || `# ${name}\n\nGoals and open work.`;
      const id = `sp-${Date.now()}`;
      state.spaces.push({ id, name, hue: state.newSpace.hue, icon: 'spaces', brief, statusBadge: { tone: 'emerald', label: 'Clear' }, needsReview: false });
      state.makingSpace = false;
      state.newSpace = { name: '', brief: '', hue: 'blue' };
      toast(`Created ${name}`);
      render();
    } else if (form === 'quick-task') {
      const title = String(fd.get('title') || '').trim();
      if (!title) return;
      state.tasks.unshift({ id: `t-${Date.now()}`, spaceId: currentSpace().id, title, state: 'todo', due: null, micro: false });
      state.quickTask = '';
      render();
    } else if (form === 'lane-add') {
      const title = String(fd.get('title') || '').trim();
      const st = e.target.dataset.state || 'todo';
      if (!title) return;
      state.tasks.push({ id: `t-${Date.now()}`, spaceId: currentSpace().id, title, state: st, due: null, micro: false });
      state.laneAdds[st] = '';
      render();
    } else if (form === 'new-doc') {
      const title = String(fd.get('title') || '').trim() || 'Untitled doc';
      const id = `d-${Date.now()}`;
      state.docs.unshift({ id, spaceId: currentSpace().id, kind: 'doc', title, updated: 'Just now', body: `# ${title}\n\nStart writing here.` });
      state.docId = id;
      state.newDocOpen = false;
      state.newDocTitle = '';
      state.docMode = 'split';
      render();
    } else if (form === 'send-reply') {
      state.draftReplyOpen = false;
      toast('Reply queued with permission guard');
      render();
    } else if (form === 'new-rule') {
      const name = String(fd.get('name') || '').trim();
      const match = String(fd.get('match') || '').trim();
      if (!name || !match) return;
      state.rules.unshift({
        id: `r-${Date.now()}`,
        name,
        connector: String(fd.get('connector') || 'gmail'),
        match,
        urgency: String(fd.get('urgency') || 'soon'),
        spaceId: String(fd.get('spaceId') || '') || null,
        hits: 0,
        enabled: true,
      });
      state.makingRule = false;
      toast(`Saved rule “${name}”`);
      render();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (state.view !== 'inbox') return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
    if (e.key !== 'j' && e.key !== 'k' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const queue = filteredSignals();
    if (!queue.length) return;
    e.preventDefault();
    const cur = queue.findIndex((s) => s.id === state.signalId);
    const delta = e.key === 'j' || e.key === 'ArrowDown' ? 1 : -1;
    const next = queue[Math.max(0, Math.min(queue.length - 1, (cur === -1 ? 0 : cur) + delta))];
    if (next) { state.signalId = next.id; render(); }
  });

  render();
})();
