/* World: focus first. The scenery is the room; one next thing floats on it; Liber rises from the dock. */
const SHEET_ROOMS = ['learn', 'inbox', 'lockdown'];

function worldHero() {
  const room = SHEET_ROOMS.includes(S.room) ? 'today' : S.room;
  let kicker, title, voice, actions, then = '';
  if (room === 'today') {
    const open = planIds().filter((id) => !S.done.has(id));
    const id = open[0];
    if (!id) {
      kicker = 'All done';
      title = 'That’s the day.';
      voice = 'Close the laptop while you’re ahead.';
      actions = '<button type="button" class="btn btn-secondary btn-lg" data-action="reset">Show the plan again</button>';
    } else {
      const p = PRIORITIES[id];
      kicker = `${orb(ROOMS[p.space].scene, 16)}${ROOMS[p.space].name}, ${id === 'gym' ? gymTime() : p.when}`;
      title = p.title;
      voice = S.shrunk.has(id) ? `Just this: ${p.first}` : ENERGY_LINE[S.energy];
      actions = `<button type="button" class="btn btn-primary btn-lg" data-action="start" data-label="${esc(p.title)}">${icon('play-fill', 13)}Start 25 minutes</button>
        <button type="button" class="btn btn-secondary btn-lg" data-action="shrink" data-id="${id}" aria-pressed="${S.shrunk.has(id)}">Make it smaller</button>
        <button type="button" class="btn btn-ghost btn-lg" data-action="done" data-id="${id}">${icon('check', 16)}Done</button>`;
    }
    const rest = planIds().filter((x) => x !== open[0]);
    then = rest.length ? `<div class="w-then"><h3 class="label">Also today</h3><ul class="plan compact" data-key="plan">${rest.map((x, i) => priority(x, i, { start: false })).join('')}</ul></div>` : '';
    then += `<div class="w-energy">${energyControl()}</div>`;
  } else if (room === 'life') {
    kicker = 'Tonight';
    title = 'Lights out by 23:30';
    voice = ROOM_TITLE.life[1];
    actions = '<button type="button" class="btn btn-primary btn-lg" data-action="sheet" data-v="room">Open Life</button>';
    then = `<div class="w-then">${sleepChart()}</div>`;
  } else {
    const cards = S.cards[room];
    const next = cards.find((c) => c.col === 1) || cards.find((c) => c.col === 0) || cards[0];
    kicker = `Next in ${ROOMS[room].name}`;
    title = next.title;
    voice = ROOM_TITLE[room][1];
    actions = `<button type="button" class="btn btn-primary btn-lg" data-action="start" data-label="${esc(next.title)}">${icon('play-fill', 13)}Start 25 minutes</button>
      <button type="button" class="btn btn-secondary btn-lg" data-action="sheet" data-v="room">Open the board</button>`;
    then = `<div class="w-then"><h3 class="label">After that</h3><ul class="facts">${cards.filter((c) => c !== next && c.col < 2).slice(0, 3).map((c) => `<li><p>${c.title}</p><p class="sub">${c.meta}</p></li>`).join('')}</ul></div>`;
  }
  return `<section class="w-hero" data-glass data-key="hero-${room}">
    <p class="w-kicker" data-stagger style="--i:0">${kicker}</p>
    <h1 class="appear" data-key="t-${esc(title)}" data-stagger style="--i:1">${title}</h1>
    <p class="w-voice" data-stagger style="--i:2">${voice}</p>
    <div class="row wrap" data-stagger style="--i:3">${actions}</div>
    ${then}
  </section>`;
}

function worldRibbon() {
  const day = dayPlan();
  const blocks = day.slice(0, -1).map((t, i) => ({ ...t, len: day[i + 1].at - t.at }));
  return `<div class="w-ribbon" data-glass data-key="ribbon" aria-label="The day">
    ${blocks.map((b, i) => `<div class="seg-day" style="flex-grow:${Math.sqrt(b.len).toFixed(2)}" ${i === 0 ? 'data-now' : ''}><span class="time">${b.time}</span><span class="what">${b.title}</span>${i === 0 ? '<i class="nowline" style="--at:36%" aria-label="Now, 09:41"></i>' : ''}</div>`).join('')}
    <div class="seg-day end"><span class="time">23:30</span><span class="what">Lights out</span></div>
  </div>`;
}

function vWorld() {
  const sheetRoom = SHEET_ROOMS.includes(S.room) ? S.room : (S.room === 'today' ? null : S.room);
  const sheetOpen = S.sheet === 'room' && !!sheetRoom;
  const chat = streamFor(S.room);
  const scene = ROOMS[S.room].scene;
  const dockItem = (id) => `<button type="button" class="dock-item" data-action="go" data-room="${id}" aria-current="${S.room === id ? 'page' : 'false'}" aria-label="${ROOMS[id].name}">
    ${SPACE_IDS.includes(id) ? orb(ROOMS[id].scene, 28) : roomIcon(id, 21)}${id === 'inbox' && urgentCount() ? `<span class="badge">${urgentCount()}</span>` : ''}<span class="tip" aria-hidden="true">${ROOMS[id].name}</span></button>`;
  return `<div class="w-root" data-key="root-world" data-sheet="${sheetOpen ? 'room' : ''}">
    ${sceneLayers(scene)}
    <div class="w-clock" data-glass data-key="clock"><span class="w-time">09:41</span><span class="sub">Friday, 4 December</span></div>
    <div class="w-tr" data-key="tr">${timerPill('solid')}<button type="button" class="pill-btn solid" data-action="go" data-room="inbox">${icon('tray', 16)}<span>${urgentCount() ? `${urgentCount()} need you` : 'All quiet'}</span></button>${sceneryButton('solid')}${agentButton('solid')}</div>
    ${worldHero()}
    ${S.room === 'today' ? worldRibbon() : ''}
    <nav class="w-dock" data-glass data-key="dock" aria-label="Rooms">
      ${['today', 'zitemaker', 'minecraft', 'startup'].map(dockItem).join('')}
      <button type="button" class="dock-liber" data-action="sheet" data-v="chat" aria-expanded="${S.sheet === 'chat'}" aria-label="Talk to Liber">${presence(ROOMS[chat].scene, 46, !!S.thinking)}</button>
      ${['life', 'learn', 'inbox', 'lockdown'].map(dockItem).join('')}
    </nav>
    <div class="w-chat" data-key="chat-sheet" ${S.sheet === 'chat' ? 'data-open' : 'inert'} role="dialog" aria-label="Liber">
      <div class="grab" data-grab><i></i></div>
      <header>${orb(ROOMS[chat].scene, 28)}<div><p class="name">Liber</p><p class="sub">${ROOMS[chat].name}</p></div><button type="button" class="icon-btn" data-action="sheet" data-v="close" aria-label="Close chat">${icon('caret-down', 16)}</button></header>
      ${stream(chat)}
      <div class="drawer-foot">${composer(chat)}</div>
    </div>
    <div class="w-sheet" data-key="room-sheet" ${sheetOpen ? 'data-open' : 'inert'} role="dialog" aria-label="${sheetRoom ? ROOMS[sheetRoom].name : 'Room'}">
      ${sheetRoom ? `<header><div><h2>${ROOM_TITLE[sheetRoom][0]}</h2><p class="sub">${ROOM_TITLE[sheetRoom][1]}</p></div><button type="button" class="icon-btn" data-action="sheet" data-v="close-room" aria-label="Close">${icon('x', 17)}</button></header>
      <div class="w-sheet-body" data-key="sheet-${sheetRoom}">${roomContent(sheetRoom)}</div>` : ''}
    </div>
  </div>`;
}
