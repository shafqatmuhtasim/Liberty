/* Companion: chat first. One endless stream per area; plans and blocks live inside the conversation. */
const sceneLayers = (current) => `<div class="scenes" data-key="scenes" aria-hidden="true">${
  Object.keys(IMAGES).map((s) => `<i data-key="layer-${s}" style="background-image:var(--scene-${s})" ${s === current ? 'data-on' : ''}></i>`).join('')
}</div>`;

function preview(id) {
  const list = S.chats[id];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (m.who === 'user') return `You: ${esc(m.text)}`;
    if (m.who === 'liber') return esc(m.text);
    if (m.who === 'receipt') return esc(m.text);
  }
  return '';
}

function companionNow() {
  if (S.room === 'today') {
    return `<section class="now-card" data-stagger style="--i:2">
        <p class="muted">Up next, in 19 minutes</p>
        <h2>Deep work on VaultShop</h2>
        <p class="sub">10:00 to 12:30</p>
        <button type="button" class="btn btn-primary wide" data-action="start" data-label="Deep work">${icon('play-fill', 12)}Start 25 minutes</button>
      </section>
      <section data-stagger style="--i:3"><h3 class="label">While you wait</h3>${microQueue()}</section>
      <section data-stagger style="--i:4"><h3 class="label">The day</h3>${timeline()}</section>`;
  }
  if (S.cards[S.room] && S.tab === 'chat') {
    const doing = S.cards[S.room].filter((c) => c.col === 1);
    return `<section class="now-card" data-key="now-${S.room}"><p class="muted">In progress</p><h2>${doing[0] ? doing[0].title : 'Nothing started'}</h2>
        <button type="button" class="btn btn-primary wide" data-action="start" data-label="${esc(doing[0] ? doing[0].title : ROOMS[S.room].name)}">${icon('play-fill', 12)}Start 25 minutes</button></section>
      <section><h3 class="label">Decisions</h3><ul class="facts">${BOARDS[S.room].decisions.map(([t, m]) => `<li><p>${t}</p><p class="sub">${m}</p></li>`).join('')}</ul></section>
      <section><h3 class="label">People</h3><ul class="facts">${BOARDS[S.room].people.map(([n, m]) => `<li class="person"><span class="avatar">${n[0]}</span><div><p>${n}</p><p class="sub">${m}</p></div></li>`).join('')}</ul></section>`;
  }
  return `<section data-key="now-signals"><h3 class="label">Wants you</h3><div class="stack">${S.signals.filter((s) => s.urgent).map((s) => mirrorCard(s, { actions: false })).join('') || '<p class="muted">Nothing urgent.</p>'}</div></section>
    <section><h3 class="label">While you wait</h3>${microQueue()}</section>`;
}

function vCompanion() {
  const room = S.room;
  const isStream = STREAM_IDS.includes(room);
  const showChat = isStream && (room === 'today' || S.tab === 'chat');
  const [title, line] = greeting();
  const planBlock = `<div class="block plan-block appear" data-key="m-plan">
    <div class="block-head"><h4>Today, ${doneCount()} of ${planIds().length} done</h4>${energyControl()}</div>
    <p class="voice">${ENERGY_LINE[S.energy]}</p>
    ${planList()}
  </div>`;
  return `<div class="c-root" data-key="root-companion">
    ${sceneLayers(ROOMS[room].scene)}
    <div class="c-win">
      <nav class="c-list" aria-label="Streams">
        <button type="button" class="c-search" data-action="spot">${icon('magnifying-glass', 15)}<span>Search or jump</span><kbd>Ctrl K</kbd></button>
        <ul>${STREAM_IDS.map((id, i) => `<li data-stagger style="--i:${i}"><button type="button" class="c-item" data-action="go" data-room="${id}" aria-current="${room === id ? 'page' : 'false'}">
          ${presence(ROOMS[id].scene, 38, S.thinking === id)}
          <span class="c-text"><span class="c-name">${ROOMS[id].name}</span><span class="c-prev">${preview(id)}</span></span></button></li>`).join('')}</ul>
        <ul class="c-rooms">${['learn', 'inbox', 'lockdown'].map((id) => `<li><button type="button" class="c-room-item" data-action="go" data-room="${id}" aria-current="${room === id ? 'page' : 'false'}">${roomIcon(id, 18)}<span>${ROOMS[id].name}</span>${id === 'inbox' && urgentCount() ? `<span class="count">${urgentCount()}</span>` : ''}</button></li>`).join('')}</ul>
      </nav>
      <section class="c-center" aria-label="${ROOMS[room].name}">
        <header class="c-head">
          <div class="c-title"><h1>${ROOMS[room].name}</h1><p class="sub">${roomSub(room)}</p></div>
          <div class="end">
            ${isStream && room !== 'today' ? segmented('tab', [{ v: 'chat', label: 'Chat' }, { v: 'board', label: room === 'life' ? 'Overview' : 'Board' }], S.tab, 'View') : ''}
            ${timerPill()}${sceneryButton()}${agentButton()}
          </div>
        </header>
        ${showChat
    ? `${stream(room, room === 'today' ? planBlock : '')}<div class="c-foot">${composer(room, `Message Liber about ${ROOMS[room].name}`)}</div>`
    : `<div class="c-roombody" data-key="body-${room}"><div class="c-roomhead">${STREAM_IDS.includes(room) ? "" : `<h2>${title}</h2>`}<p>${line}</p></div>${roomContent(room)}</div>`}
      </section>
      <aside class="c-now" aria-label="Right now">${companionNow()}</aside>
    </div>
  </div>`;
}
