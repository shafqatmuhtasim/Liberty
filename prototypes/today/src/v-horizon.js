/* Horizon: page first. The plan is the page, scenery is a banner, Liber is a side drawer. */
function railButton(room, inner, extra = '') {
  return `<button type="button" class="rail-item ${extra}" data-action="go" data-room="${room}" aria-current="${S.room === room ? 'page' : 'false'}" aria-label="${ROOMS[room].name}">${inner}<span class="tip" aria-hidden="true">${ROOMS[room].name}</span></button>`;
}
const roomIcon = (room, size = 20) => icon(S.room === room ? `${ROOMS[room].icon}-fill` : ROOMS[room].icon, size);

function horizonToday() {
  const urgent = S.signals.filter((s) => s.urgent);
  return `<div class="h-today">
    <section class="h-col">
      <div class="sec-head" data-stagger style="--i:1"><h2>Today’s plan</h2><span class="muted">${doneCount()} of ${planIds().length} done</span></div>
      ${planList()}
      <div class="sec-head gap" data-stagger style="--i:5"><h2>The day</h2></div>
      <div data-stagger style="--i:5">${timeline()}</div>
    </section>
    <section class="h-col" data-stagger style="--i:3">
      <div class="sec-head"><h2>While you wait</h2></div>
      ${microQueue()}
      <div class="sec-head gap"><h2>Wants you</h2><button type="button" class="btn btn-ghost btn-xs" data-action="go" data-room="inbox">Open inbox</button></div>
      <div class="stack" data-key="urgent">${urgent.map((s) => mirrorCard(s)).join('') || '<p class="muted">Nothing urgent. Nice.</p>'}</div>
      <div class="sec-head gap"><h2>Sleep</h2></div>
      <div class="panel">${sleepChart()}</div>
    </section>
  </div>`;
}

function vHorizon() {
  const [title, line] = greeting();
  const chat = streamFor(S.room);
  const scene = ROOMS[S.room].scene;
  return `<div class="h-root" data-key="root-horizon" data-drawer="${S.drawer ? 'open' : 'closed'}">
    <nav class="h-rail" aria-label="Rooms">
      ${railButton('today', roomIcon('today'))}
      <span class="rail-rule" aria-hidden="true"></span>
      ${SPACE_IDS.map((id) => railButton(id, orb(ROOMS[id].scene, 30), 'is-space')).join('')}
      <span class="rail-rule" aria-hidden="true"></span>
      ${railButton('learn', roomIcon('learn'))}
      ${railButton('inbox', `${roomIcon('inbox')}${urgentCount() ? `<span class="badge">${urgentCount()}</span>` : ''}`)}
      ${railButton('lockdown', roomIcon('lockdown'))}
      <span class="grow"></span>
      <button type="button" class="rail-item" data-action="spot" aria-label="Search and commands">${icon('magnifying-glass', 20)}<span class="tip" aria-hidden="true">Search, Ctrl K</span></button>
      <button type="button" class="rail-item" data-action="drawer" aria-pressed="${S.drawer}" aria-label="Show or hide Liber">${icon('sidebar-simple', 20)}<span class="tip" aria-hidden="true">${S.drawer ? 'Hide Liber' : 'Show Liber'}</span></button>
    </nav>
    <main class="h-main" data-key="h-main">
      <div class="h-scroll" data-key="room-${S.room}">
        <header class="h-banner" data-ink="${IMAGES[scene].ink}">
          <div class="h-art" data-key="art-${scene}" style="--img:var(--scene-${scene});--pos:${IMAGES[scene].banner}" aria-hidden="true"><i></i><i></i></div>
          <div class="h-top">
            <span class="pill glass">Friday, 4 December</span>${sceneryButton('glass')}
            <div class="end">${timerPill('glass')}${agentButton('glass')}</div>
          </div>
          <div class="h-head">
            <div data-stagger style="--i:0"><h1>${title}</h1><p>${line}</p></div>
            ${S.room === 'today' ? `<div data-stagger style="--i:1">${energyControl()}</div>` : ''}
          </div>
        </header>
        <div class="h-body">${S.room === 'today' ? horizonToday() : roomContent(S.room)}</div>
      </div>
    </main>
    <aside class="h-drawer" aria-label="Liber" ${S.drawer ? '' : 'inert'}>
      <header>
        ${presence(ROOMS[chat].scene, 30, S.thinking === chat)}
        <div><p class="name">Liber</p><p class="sub">Looking at ${ROOMS[S.room].name} with you</p></div>
        <button type="button" class="icon-btn" data-action="drawer" aria-label="Hide Liber">${icon('x', 16)}</button>
      </header>
      ${stream(chat)}
      <div class="drawer-foot">${composer(chat)}</div>
    </aside>
    ${S.drawer ? '' : `<button type="button" class="liber-fab appear" data-key="fab" data-action="drawer">${orb(ROOMS[chat].scene, 28)}<span>Liber</span></button>`}
  </div>`;
}
