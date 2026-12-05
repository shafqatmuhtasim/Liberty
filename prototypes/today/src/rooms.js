/* Room contents. Each variant frames these its own way. */
const boardHtml = (space) => `<div class="board" data-key="board-${space}">
  ${COLUMNS.map((name, col) => {
    const cards = S.cards[space].filter((c) => c.col === col);
    return `<section class="col" data-col="${col}">
      <h3>${name}<span>${cards.length}</span></h3>
      <ul>${cards.map((c) => `<li class="appear" data-key="card-${c.id}"><button type="button" class="bcard" data-action="advance" data-drag="card" data-space="${space}" data-id="${c.id}" aria-label="${esc(c.title)}. Drag to move, or press to send to ${COLUMNS[(col + 1) % 3]}">
        <span class="bcard-title">${c.title}</span><span class="bcard-meta">${c.meta}</span></button></li>`).join('')}
      </ul>
      ${cards.length ? '' : '<p class="col-empty">Nothing here, and that’s fine.</p>'}
    </section>`;
  }).join('')}
</div>`;

function spaceExtras(space) {
  const b = BOARDS[space];
  const special = {
    minecraft: `<section class="panel"><h3 class="label">Release checklist, VaultShop 2.4</h3>${releaseList()}</section>`,
    startup: `<section class="panel"><h3 class="label">Roadmap</h3><ol class="road">
      <li data-now><span>Now</span>Talk to five owners who have this problem</li>
      <li><span>Next</span>Clickable prototype, no backend</li>
      <li><span>Later</span>Waitlist, only if three of five ask</li></ol></section>`,
    zitemaker: `<section class="panel"><h3 class="label">From your dashboard</h3><div class="stack">${S.signals.filter((s) => s.id === 'invoice' || s.id === 'nadia').map((s) => mirrorCard(s, { actions: false })).join('') || '<p class="muted">Quiet. Nothing new.</p>'}</div></section>`,
  }[space] || '';
  return `<div class="extras">
    ${special}
    <section class="panel"><h3 class="label">Decisions</h3><ul class="facts">${b.decisions.map(([t, m]) => `<li><p>${t}</p><p class="sub">${m}</p></li>`).join('')}</ul></section>
    <section class="panel"><h3 class="label">People</h3><ul class="facts">${b.people.map(([n, m]) => `<li class="person"><span class="avatar">${n[0]}</span><div><p>${n}</p><p class="sub">${m}</p></div></li>`).join('')}</ul></section>
  </div>`;
}

const spaceRoom = (space) => `${boardHtml(space)}${spaceExtras(space)}`;

function lifeRoom() {
  const habits = [
    ['Asleep before midnight', '11001010011000'],
    ['Gym', '10101001010100'],
    ['One deep work block', '11101111011110'],
    ['No X before noon', '01101110111010'],
  ];
  return `<div class="life">
    <section class="panel"><h3 class="label">Rhythm, last two weeks</h3>
      <ul class="rhythm">${habits.map(([name, bits]) => `<li><span>${name}</span><span class="pips" aria-label="${bits.replace(/0/g, '').length} of 14 days">${[...bits].map((b, i) => `<i data-on="${b === '1'}" ${i === 13 ? 'data-today' : ''}></i>`).join('')}</span></li>`).join('')}</ul>
    </section>
    <section class="panel"><h3 class="label">Sleep</h3>${sleepChart()}</section>
    <section class="panel"><h3 class="label">Loops you’re breaking</h3><ul class="facts">
      <li><p>Late scrolling on X</p><p class="sub">Two slips this week, both after 00:30</p></li>
      <li><p>Gaming instead of starting</p><p class="sub">None since Sunday</p></li></ul></section>
    <section class="panel"><h3 class="label">Journal</h3>
      ${S.journal ? `<div class="journal"><p>“Felt stuck on the startup again. The gym helped more than I wanted to admit.”</p>
        <p class="sub">Voice ramble, last night 00:52</p>
        ${S.confirmForget
    ? '<div class="row appear" data-key="confirm"><span class="sub">Erase it for good? No copy is kept.</span><button type="button" class="btn btn-danger btn-xs" data-action="forget" data-v="yes">Forget it</button><button type="button" class="btn btn-ghost btn-xs" data-action="forget" data-v="no">Keep</button></div>'
    : '<div class="row" data-key="ask"><button type="button" class="btn btn-secondary btn-xs" data-action="forget" data-v="ask">Forget this</button></div>'}
      </div>` : '<p class="muted gone">Removed. Liber no longer knows it.</p>'}
    </section>
  </div>`;
}

function skillGraph() {
  const at = Object.fromEntries(SKILLS.map((s) => [s.id, s]));
  const R = 27, C = 2 * Math.PI * R;
  return `<svg class="graph" viewBox="0 0 500 350" role="group" aria-label="Skill map">
    ${EDGES.map(([a, b]) => `<line x1="${at[a].x}" y1="${at[a].y}" x2="${at[b].x}" y2="${at[b].y}"/>`).join('')}
    ${SKILLS.map((s) => `<g class="node" data-action="skill" data-id="${s.id}" tabindex="0" role="button" aria-pressed="${S.skill === s.id}" aria-label="${s.label}, mastery ${s.level} of 5">
      <circle class="node-bg" cx="${s.x}" cy="${s.y}" r="${R}"/>
      ${[0, 1, 2, 3, 4].map((i) => `<circle class="node-seg" data-on="${i < s.level}" cx="${s.x}" cy="${s.y}" r="${R}" stroke-dasharray="${C / 5 - 5} ${C - C / 5 + 5}" stroke-dashoffset="${-(C / 5) * i}" transform="rotate(-90 ${s.x} ${s.y})"/>`).join('')}
      <text class="node-level" x="${s.x}" y="${s.y + 5}">${s.level}</text>
      <text class="node-label" x="${s.x}" y="${s.y + 47}">${s.label}</text>
    </g>`).join('')}
  </svg>`;
}

function learnRoom() {
  const skill = SKILLS.find((s) => s.id === S.skill);
  const [q, ...follow] = DRILLS[S.skill];
  const asked = S.attempts.length ? follow[Math.min(S.attempts.length - 1, follow.length - 1)] : q;
  return `<div class="learn">
    <div class="slots">
      <div class="slot" data-on><p>Java concurrency for plugins</p><p class="sub">Active slot 1 of 2</p></div>
      <div class="slot"><p>Sales calls without freezing</p><p class="sub">Active slot 2 of 2</p></div>
    </div>
    <div class="learn-main">
      <section class="panel graph-panel"><h3 class="label">Skill map</h3>${skillGraph()}</section>
      <section class="panel drill" data-key="drill-${S.skill}">
        <h3 class="label">${skill.label}, mastery ${skill.level} of 5</h3>
        <p class="drill-q appear" data-key="q-${S.attempts.length}">${asked}</p>
        ${S.attempts.map((a, i) => `<p class="attempt appear" data-key="a-${i}"><span>You said</span>${esc(a)}</p>`).join('')}
        ${S.revealed ? '<p class="reveal appear" data-key="reveal">Read the world on the main thread, copy what you need, then write the file off-thread from that copy.</p>' : ''}
        <form class="answer" data-submit="answer" data-key="answer-form"><input data-input="answer" value="${esc(S.answer)}" placeholder="Your answer, rough is fine" aria-label="Your answer" autocomplete="off"><button type="submit" class="btn btn-primary btn-sm">Answer</button></form>
        <div class="row"><button type="button" class="btn btn-ghost btn-xs" data-action="reveal" ${S.attempts.length < 2 ? 'disabled' : ''}>Reveal</button><span class="sub">${S.attempts.length < 2 ? `Unlocks after ${2 - S.attempts.length} more ${S.attempts.length === 1 ? 'try' : 'tries'}` : 'You earned it'}</span></div>
      </section>
    </div>
    <section class="panel"><h3 class="label">Curiosity parking lot</h3>
      <ul class="parked">${S.parked.map((p, i) => `<li class="appear" data-key="park-${i}">${icon('book-open', 15)}${esc(p)}</li>`).join('')}</ul>
      <form class="answer" data-submit="park" data-key="park-form"><input data-input="park" value="${esc(S.park)}" placeholder="Drop a link or an idea" aria-label="Park an idea" autocomplete="off"><button type="submit" class="btn btn-secondary btn-sm">Park it</button></form>
    </section>
  </div>`;
}

const FILTERS = [{ v: 'all', label: 'All' }, { v: 'urgent', label: 'Needs you' }, { v: 'github', label: 'GitHub' }, { v: 'discord', label: 'Discord' }, { v: 'gmail', label: 'Mail' }];
const filtered = () => S.signals.filter((s) => S.filter === 'all' || (S.filter === 'urgent' ? s.urgent : s.src === S.filter));

function inboxRoom({ filters = true } = {}) {
  const list = filtered();
  return `<div class="inbox">
    ${filters ? segmented('filter', FILTERS, S.filter, 'Filter signals') : ''}
    <div class="stack" data-key="list">${list.map((s) => mirrorCard(s)).join('') || `<div class="empty appear" data-key="empty">${orb(ROOMS.inbox.scene, 44)}<p>Nothing needs you here.</p><p class="sub">Go build something.</p></div>`}</div>
    <p class="muted small">Cards are read-only copies. Links inside them never open, and Liber only acts on one if you pull it in.</p>
  </div>`;
}

const lockRoom = () => `<div class="lockroom">
  <section class="panel breaker-panel">
    <div class="breaker" data-breaker role="switch" tabindex="0" aria-checked="${!!S.lock}" aria-label="Lockdown breaker. Drag down or press to lock.">
      <span class="breaker-word top">Open</span><span class="breaker-word bottom">Locked</span>
      <span class="knob" style="transform:translateY(${S.lock ? 118 : 0}px)">${icon(S.lock ? 'lock-simple-fill' : 'lock-simple-open', 28)}<i></i><i></i><i></i></span>
    </div>
    <div class="breaker-copy">
      <p class="big">${S.lock ? 'You’re locked in.' : 'Pull it down when you mean it.'}</p>
      <p class="sub">Unlocking early is slow and a little humiliating, on purpose.</p>
      ${S.lock ? '<button type="button" class="btn btn-primary" data-action="show-lock">Open the control room</button>' : segmented('preset', PRESETS, S.preset, 'How long')}
    </div>
  </section>
  <section class="panel"><h3 class="label">Goes dark</h3><ul class="blocked">${BLOCKED.map((b) => `<li>${icon('eye-slash', 15)}${b}</li>`).join('')}</ul>
    <p class="muted small">Your plugin test server stays allowed.</p></section>
</div>`;

function roomContent(room, opts) {
  if (room === 'life') return lifeRoom();
  if (room === 'learn') return learnRoom();
  if (room === 'inbox') return inboxRoom(opts);
  if (room === 'lockdown') return lockRoom();
  return spaceRoom(room);
}

const ROOM_TITLE = {
  zitemaker: ['Zitemaker', 'One draft waiting on you. Nothing else is on fire.'],
  minecraft: ['Minecraft', 'Red build, two tickets, one bug behind both.'],
  startup: ['Startup', 'One conversation down. Four to go before any code.'],
  life: ['Life', 'Three short nights. Be kind to tonight.'],
  learn: ['Learn', 'Two tracks, no dabbling.'],
  inbox: ['Inbox', 'Two things need you. The rest can sit.'],
  lockdown: ['Lockdown', 'For when you can’t trust the next hour.'],
};
const greeting = () => (S.room === 'today' ? ['Good morning.', ENERGY_LINE[S.energy]] : ROOM_TITLE[S.room]);
const roomSub = (room) => (room === 'lockdown' ? (S.lock ? 'Locked' : 'Off') : ROOMS[room].sub);
const urgentCount = () => S.signals.filter((s) => s.urgent).length;
