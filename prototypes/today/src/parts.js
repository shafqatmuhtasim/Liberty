/* Components shared by every variant. */
function orb(scene, size, extra = '') {
  const { focus: [fx, fy], zoom } = IMAGES[scene];
  const at = (f, z) => `${(Math.min(1, Math.max(0, (0.5 - z * f) / (1 - z))) * 100).toFixed(1)}%`;
  return `<span class="orb ${extra}" style="--s:${size}px;--img:var(--scene-${scene});--zoom:${zoom * 100}%;--focus:${at(fx, zoom)} ${at(fy, zoom * Scene.H / Scene.W)}" aria-hidden="true"></span>`;
}

const presence = (scene, size, thinking) =>
  `<span class="presence" style="--s:${size}px" ${thinking ? 'data-thinking' : ''}>${orb(scene, size)}<span class="dots" aria-hidden="true">${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `<i style="--k:${k}"></i>`).join('')}</span></span>`;

const segmented = (action, options, value, label) => {
  const index = Math.max(0, options.findIndex((o) => o.v === value));
  return `<div class="seg" role="group" aria-label="${label}" data-key="seg-${action}" style="--n:${options.length};--i:${index}">
    <span class="seg-thumb" aria-hidden="true"></span>
    ${options.map((o) => `<button type="button" data-action="${action}" data-v="${o.v}" aria-pressed="${o.v === value}">${o.label}</button>`).join('')}
  </div>`;
};

const check = (action, id, on, label) =>
  `<button type="button" class="check" data-action="${action}" data-id="${id}" aria-pressed="${on}" aria-label="${esc(label)}"><span class="check-box">${icon('check', 14)}</span></button>`;

const planIds = () => PLAN[S.energy];
const gymTime = () => (S.gymLater ? '18:00' : '17:00');
const dayPlan = () => TIMELINE.map((t) => (t.gym ? { ...t, at: S.gymLater ? 18 : 17, time: gymTime() } : t));
const doneCount = () => planIds().filter((id) => S.done.has(id)).length;

function priority(id, i, { start = true } = {}) {
  const p = PRIORITIES[id];
  const done = S.done.has(id);
  const meta = id === 'gym' ? `${gymTime()}, ${S.gymLater ? 'moved after your short night' : 'your usual slot'}` : p.meta;
  const first = planIds().find((x) => !S.done.has(x)) === id;
  return `<li class="prio appear" data-key="p-${id}" data-done="${done}" data-stagger style="--i:${i + 2}">
    ${check('done', id, done, `Mark done: ${p.title}`)}
    <div class="prio-body">
      <p class="prio-title">${p.title}</p>
      <p class="prio-meta">${orb(ROOMS[p.space].scene, 14)}<span>${ROOMS[p.space].name}</span><span class="sep">${meta}</span></p>
      ${S.shrunk.has(id) ? `<p class="prio-first appear"><strong>First five minutes</strong> ${p.first}</p>` : ''}
    </div>
    <div class="prio-actions">
      ${done ? '' : `<button type="button" class="icon-btn" data-action="shrink" data-id="${id}" aria-pressed="${S.shrunk.has(id)}" aria-label="Make it smaller" title="Make it smaller">${icon('scissors', 17)}</button>`}
      ${start && first ? `<button type="button" class="btn btn-primary btn-sm" data-action="start" data-label="${esc(p.title)}">${icon('play-fill', 12)}Start</button>` : ''}
    </div>
  </li>`;
}

const planList = (opts) => `<ul class="plan" data-key="plan">${planIds().map((id, i) => priority(id, i, opts)).join('')}</ul>`;

function sleepChart() {
  const nights = [['Sat', 7.4], ['Sun', 6.9], ['Mon', 5.8], ['Tue', 7.1], ['Wed', null], ['Thu', 6.2], ['Fri', 5.5]];
  return `<figure class="sleep" aria-label="Sleep over seven nights, hours">
    <div class="sleep-bars">${nights.map(([d, h]) => `<div class="sleep-col">
      <span class="sleep-val">${h === null ? '' : h}</span>
      ${h === null ? '<span class="sleep-gap" title="No data"></span>' : `<span class="sleep-bar ${h < 6.5 ? 'short' : ''}" style="--h:${(h / 8) * 100}%"></span>`}
      <span class="sleep-day">${d}</span></div>`).join('')}</div>
    <figcaption>Hours slept. Wednesday has no data, so it stays a gap.</figcaption>
  </figure>`;
}

const RELEASE = [['r1', 'Reproduce the sign bug'], ['r2', 'Fix and add a test'], ['r3', 'Test on the 1.21 server'], ['r4', 'Write the changelog'], ['r5', 'Upload and announce']];
const releaseList = () => `<ul class="ticks">${RELEASE.map(([id, label]) => `<li data-done="${S.checks.has(id)}">${check('tick', id, S.checks.has(id), label)}<span>${label}</span></li>`).join('')}</ul>`;

function message(m) {
  const key = `data-key="m-${m.id}"`;
  if (m.who === 'user') return `<div class="msg msg-user appear" ${key}><p>${esc(m.text)}</p></div>`;
  if (m.who === 'liber') return `<div class="msg msg-liber appear" ${key}>
    <p>${esc(m.text)}</p>
    ${m.chips ? `<div class="chips">${m.chips.map((c) => `<button type="button" class="chip-btn" data-action="chip" data-id="${m.id}" data-v="${c}">${c}</button>`).join('')}</div>` : ''}
  </div>`;
  if (m.who === 'thought') return `<div class="thought appear" ${key}>${orb(ROOMS.today.scene, 22)}<span>Thought for ${m.secs}s</span></div>`;
  if (m.who === 'receipt') return `<div class="receipt appear" ${key} data-undone="${!!m.undone}">
    ${icon(m.undone ? 'arrow-counter-clockwise' : 'check', 15)}<span>${m.undone ? 'Undone' : esc(m.text)}</span>
    <button type="button" class="btn btn-ghost btn-xs" data-action="undo" data-id="${m.id}">${m.undone ? 'Redo' : 'Undo'}</button>
  </div>`;
  if (m.who === 'proposal') {
    if (m.status !== 'open') return `<div class="receipt appear" ${key}>${icon(m.status === 'added' ? 'check' : 'x', 15)}<span>${m.status === 'added' ? 'Added to Minecraft' : 'Dismissed'}</span><button type="button" class="btn btn-ghost btn-xs" data-action="proposal" data-id="${m.id}" data-v="open">Undo</button></div>`;
    return `<div class="proposal appear" ${key}>
      <p class="proposal-src">${icon('discord-logo', 14)}${m.source}</p>
      <p class="proposal-title">${m.text}</p>
      <div class="row"><button type="button" class="btn btn-primary btn-sm" data-action="proposal" data-id="${m.id}" data-v="added">Add task</button>
      <button type="button" class="btn btn-ghost btn-sm" data-action="proposal" data-id="${m.id}" data-v="dismissed">Dismiss</button></div>
    </div>`;
  }
  if (m.who === 'quote') return `<blockquote class="quote appear" ${key}><p class="proposal-src">${icon(m.icon, 14)}${m.source}</p><p>${esc(m.text)}</p></blockquote>`;
  if (m.who === 'draft') return `<div class="proposal appear" ${key}>
    <p class="proposal-src">${icon('envelope-simple', 14)}Draft to ${m.to}</p>
    <p class="proposal-title plain">${m.text}</p>
    <div class="row">${m.status === 'sent' ? `<span class="sent">${icon('check-circle-fill', 16)}Sent at 09:42</span>`
      : m.status === 'confirm' ? `<button type="button" class="btn btn-primary btn-sm" data-action="draft" data-id="${m.id}" data-v="sent">Yes, send to ${m.to}</button><button type="button" class="btn btn-ghost btn-sm" data-action="draft" data-id="${m.id}" data-v="draft">Not yet</button>`
        : `<button type="button" class="btn btn-secondary btn-sm" data-action="draft" data-id="${m.id}" data-v="confirm">Review and send</button>`}</div>
  </div>`;
  if (m.who === 'block') {
    if (m.kind === 'sleep') return `<div class="block appear" ${key}><h4>This week’s sleep</h4>${sleepChart()}</div>`;
    if (m.kind === 'release') return `<div class="block appear" ${key}><h4>VaultShop 2.4 release</h4>${releaseList()}</div>`;
    return `<div class="block appear" ${key}><h4>Today, ${doneCount()} of ${planIds().length} done</h4>${planList({ start: false })}</div>`;
  }
  return '';
}

const streamFor = (room) => (STREAM_IDS.includes(room) ? room : 'today');

function stream(id, inject = '') {
  const list = S.chats[id].map(message);
  if (inject) list.splice(SEED_LENGTH[id], 0, inject);
  return `<div class="stream" data-chat="${id}" data-key="stream-${id}">
    <div class="stream-inner">
      ${list.join('')}
      ${S.thinking === id ? `<div class="thinking appear" data-key="thinking">${presence(ROOMS[id].scene, 26, true)}<span>Thinking</span></div>` : ''}
    </div>
  </div>`;
}

const composer = (id, placeholder = 'Ramble to Liber') => `<form class="composer" data-submit="send" data-stream="${id}" data-key="composer-${id}">
  <button type="button" class="icon-btn" data-action="voice" data-stream="${id}" aria-pressed="${S.listening}" aria-label="${S.listening ? 'Stop recording' : 'Talk instead'}">${icon(S.listening ? 'stop-fill' : 'microphone', 18)}</button>
  ${S.listening
    ? `<div class="listening" data-key="listening"><span class="wave" aria-hidden="true">${Array.from({ length: 22 }, (_, i) => `<i style="--k:${i}"></i>`).join('')}</span><span>Listening</span></div>`
    : `<input data-key="input" data-input="draft" value="${esc(S.draft)}" placeholder="${placeholder}" aria-label="Message Liber" autocomplete="off">`}
  <button type="submit" class="send" aria-label="Send">${icon('arrow-up', 17)}</button>
</form>`;

const mirrorCard = (s, { actions = true } = {}) => `<article class="mirror appear" data-key="sig-${s.id}">
  <span class="mirror-icon">${icon(s.icon, 17)}</span>
  <div class="mirror-body">
    <p class="mirror-src"><span>${s.source}</span><span class="time">${s.time}</span></p>
    <h4>${s.urgent ? '<i class="dot" title="Needs you"></i>' : ''}${s.title}</h4>
    <p class="inert">${s.text}</p>
    ${actions ? `<div class="row"><button type="button" class="btn btn-secondary btn-xs" data-action="pull" data-id="${s.id}">Pull into chat</button><button type="button" class="btn btn-ghost btn-xs" data-action="clear" data-id="${s.id}">Done</button></div>` : ''}
  </div>
</article>`;

const timeline = () => `<ol class="tl">${dayPlan().map((t, i) => `<li data-past="${t.at < 9.68}">
  <span class="tl-time">${t.time}</span><span class="tl-mark" aria-hidden="true"></span>
  <span class="tl-body"><span class="tl-title">${t.space ? orb(ROOMS[t.space].scene, 14) : ''}${t.title}</span>${t.note ? `<span class="tl-note">${t.note}</span>` : ''}</span>
</li>${i === 0 ? '<li class="tl-now"><span class="tl-time">09:41</span><span class="tl-mark"></span><span class="tl-body">Now</span></li>' : ''}`).join('')}</ol>`;

const agentElapsed = () => clock((Date.now() - S.agentStart) / 1000);

const microQueue = () => `<div class="micro">
  <div class="micro-agent">
    <span class="live" aria-hidden="true"></span>
    <p><strong>Claude Code</strong> is tracing the sign save path</p>
    <span class="px" data-since>${agentElapsed()}</span>
  </div>
  <ul>${MICRO.map((m) => `<li data-done="${S.micro.has(m.id)}">${check('micro', m.id, S.micro.has(m.id), m.title)}<span>${m.title}</span><span class="time">${m.time}</span></li>`).join('')}</ul>
</div>`;

const sceneryButton = (glass = '') => `<div class="anchor" data-key="scenery">
  <button type="button" class="pill-btn ${glass}" data-action="popover" data-id="scenery" aria-expanded="${S.popover === 'scenery'}">${icon('image', 16)}<span>Scenery</span></button>
  <div class="pop scenery" ${S.popover === 'scenery' ? 'data-open' : ''} role="dialog" aria-label="Scenery for ${ROOMS[S.room].name}">
    <p class="pop-head"><span>Scenery for ${ROOMS[S.room].name}</span></p>
    ${SETS.map(([set, title]) => `<div class="set">
      <p class="set-head"><span>${title}</span><button type="button" class="btn btn-ghost btn-xs" data-action="scenery-set" data-v="${set}">Use on every room</button></p>
      <div class="thumbs">${Object.entries(IMAGES).filter(([, m]) => m.set === set).map(([id, m]) => `<button type="button" class="thumb" data-action="scenery" data-v="${id}" aria-pressed="${ROOMS[S.room].scene === id}" aria-label="${m.name}" title="${m.name}" style="--img:var(--scene-${id});--pos:${m.set === 'halftone' ? '100% 100%' : 'center'}"></button>`).join('')}</div>
    </div>`).join('')}
  </div>
</div>`;

const agentButton = (glass = '') => `<div class="anchor" data-key="agents">
  <button type="button" class="agent-btn ${glass}" data-action="popover" data-id="agents" aria-expanded="${S.popover === 'agents'}">
    <span class="ring" style="--p:62" aria-hidden="true"></span><span>2 agents</span><span class="px" data-since>${agentElapsed()}</span>
  </button>
  <div class="pop" ${S.popover === 'agents' ? 'data-open' : ''} role="dialog" aria-label="Coding agents">
    <p class="pop-head"><span>Coding agents</span><span class="time">1 of 2 done</span></p>
    <div class="pop-row"><span class="ring" style="--p:62"></span><div><p>Claude Code in vaultshop</p><p class="sub">Tracing the sign save path</p></div><button type="button" class="btn btn-ghost btn-xs" data-action="micro-open">While I wait</button></div>
    <div class="pop-row"><span class="done-mark">${icon('check-circle-fill', 22)}</span><div><p>Codex in zitemaker-site</p><p class="sub">4 files changed, ready for review</p></div><button type="button" class="btn btn-ghost btn-xs" data-action="review">Review later</button></div>
  </div>
</div>`;

const timerPill = (glass = '') => (S.timer ? `<div class="timer ${glass} appear" data-key="timer">
  <span class="px" data-until="${S.timer.until}">${clock((S.timer.until - Date.now()) / 1000)}</span><span class="timer-label">${esc(S.timer.label)}</span>
  <button type="button" class="icon-btn" data-action="stop" aria-label="Stop focus timer">${icon('stop-fill', 13)}</button>
</div>` : '');

const energyControl = () => segmented('energy', ENERGY, S.energy, 'Energy today');
