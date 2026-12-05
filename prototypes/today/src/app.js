/* State changes, gestures, and the variant picker. */
const VARIANTS = [vHorizon, vCompanion, vWorld];
const shell = document.getElementById('shell');
const stage = document.getElementById('stage');
let scale = 1;
let suppressClick = false;
let uid = 0;
let toastTimer = 0;
const chatSeen = new Map();

const view = () => VARIANTS[S.variant]() + overlays();

function render() {
  morph(stage, view());
  afterRender();
}

function afterRender() {
  for (const el of stage.querySelectorAll('[data-chat]')) {
    const count = el.firstElementChild.childElementCount;
    const before = chatSeen.get(el);
    if (before === undefined) el.scrollTop = el.scrollHeight;
    else if (count > before) el.scrollTo({ top: el.scrollHeight, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    chatSeen.set(el, count);
  }
  positionGlass();
  if (S.spot && S.spot.focus) {
    S.spot.focus = false;
    stage.querySelector('[data-input="spot"]').focus();
  }
}

/* Analytic glass: each panel paints the pre-blurred scene at its own offset, so nothing
   has to read the pixels behind it. */
function positionGlass() {
  const sw = stage.offsetWidth, sh = stage.offsetHeight;
  const k = Math.max(sw / Scene.W, sh / Scene.H);
  const bw = Scene.W * k, bh = Scene.H * k;
  for (const el of stage.querySelectorAll('[data-glass]')) {
    let x = 0, y = 0;
    for (let n = el; n && n !== stage; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
    el.style.setProperty('--blur', `var(--blur-${ROOMS[S.room].scene})`);
    el.style.setProperty('--bw', `${bw}px`);
    el.style.setProperty('--bh', `${bh}px`);
    el.style.setProperty('--bx', `${(sw - bw) / 2 - x}px`);
    el.style.setProperty('--by', `${(sh - bh) / 2 - y}px`);
  }
}

function toast(text, undo) {
  S.toast = { text, undo };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { S.toast = null; render(); }, 4200);
}

function setRoom(room) {
  S.room = room;
  S.popover = null;
  S.tab = 'chat';
  S.confirmForget = false;
  S.listening = false;
  if (S.variant === 2) {
    if (SHEET_ROOMS.includes(room)) S.sheet = 'room';
    else if (S.sheet === 'room') S.sheet = null;
  }
}

function openChat(id) {
  if (S.variant === 0) S.drawer = true;
  if (S.variant === 1) { setRoom(id); S.tab = 'chat'; }
  if (S.variant === 2) S.sheet = 'chat';
  render();
  const input = [...stage.querySelectorAll('[data-input="draft"]')].find((i) => !i.closest('[inert]'));
  if (input) input.focus({ preventScroll: true });
}

function startTimer(label) {
  S.timer = { label, until: Date.now() + 25 * 60 * 1000 };
  toast('25 minutes on the clock. Just the first step.');
}

const push = (id, m) => S.chats[id].push({ id: `n${++uid}`, ...m });

function setEnergy(next, id) {
  const prev = S.energy;
  S.energy = next;
  push(id, { who: 'receipt', text: 'Cut today to two small things', effect: 'energy', prev, next });
}

function respond(text, id) {
  const t = text.toLowerCase();
  if (/tired|low|exhaust|drained|smaller today/.test(t)) {
    setEnergy('low', id);
    push(id, { who: 'liber', text: 'Done. Two small things. The rest can wait without complaining.' });
  } else if (/\block/.test(t)) {
    push(id, { who: 'liber', text: 'Want the 45 minute lock? X, Reddit and games go dark.', chips: ['Lock 45 min', 'Not now'] });
  } else if (/shrink|five|5 min|scar|stuck|start/.test(t)) {
    S.shrunk.add('plugin');
    push(id, { who: 'liber', text: 'First five minutes: open ShopSignListener and read only the save method. No fixing yet.' });
    push(id, { who: 'receipt', text: 'Added a five-minute first step', effect: 'shrink' });
  } else if (/plan|today|schedule/.test(t)) {
    push(id, { who: 'liber', text: 'Here’s the shape of it.' });
    push(id, { who: 'block', kind: 'plan' });
  } else if (/sleep|habit|week/.test(t)) {
    push(id, { who: 'block', kind: 'sleep' });
    push(id, { who: 'liber', text: 'Friday was the short one. Tonight is the cheap fix.' });
  } else {
    push(id, { who: 'liber', text: 'Got it. Want that as a task, or just a note?', chips: ['Make it a task', 'Just a note'] });
  }
}

function send(text, id) {
  if (!text.trim()) return;
  push(id, { who: 'user', text: text.trim() });
  S.thinking = id;
  render();
  setTimeout(() => {
    if (S.thinking === id) S.thinking = null;
    respond(text, id);
    render();
  }, 1100);
}

function offerMicro() {
  push('today', { who: 'liber', text: 'While Claude works: water, one ticket, or one question on Bukkit threads?', chips: ['Refill water', 'One ticket', 'One question'] });
  openChat('today');
}

function engage() {
  const mins = S.preset === 'bed' ? 830 : Number(S.preset);
  S.lock = { show: true, stage: 'locked', until: Date.now() + mins * 60000, confess: '' };
  S.sheet = null;
  S.toast = null;
  render();
}

function unlock() {
  S.lock = null;
  toast('Unlocked. Logged as folded early.');
  render();
}

function answerChip(id, label) {
  const stream = Object.keys(S.chats).find((k) => S.chats[k].some((m) => m.id === id));
  const m = S.chats[stream].find((x) => x.id === id);
  delete m.chips;
  if (label === 'Lock 45 min') { S.preset = '45'; engage(); return; }
  if (label === 'Shrink it') { send('shrink it', stream); return; }
  push(stream, { who: 'user', text: label });
  const replies = {
    'Not yet': 'Fine. It’ll be here, and so will I.',
    'Not now': 'Okay. The breaker stays where it is.',
    'Refill water': 'Go. I’ll tell you when Claude finishes.',
    'One ticket': 'The sign one. Say you’re on it, that’s the whole reply.',
    'One question': 'Your async task writes the sign file. Which thread should read the world, and why?',
  };
  if (replies[label]) push(stream, { who: 'liber', text: replies[label] });
  else push(stream, { who: 'receipt', text: label === 'Make it a task' ? 'Added to your task list' : 'Saved as a note' });
}

function moveCard(space, id, col) {
  const card = S.cards[space].find((c) => c.id === id);
  const from = card.col;
  if (from === col) return;
  card.col = col;
  toast(`Moved to ${COLUMNS[col]}`, () => { card.col = from; });
}

const ACTIONS = {
  go: (el) => setRoom(el.dataset.room),
  energy: (el) => { S.energy = el.dataset.v; },
  done: (el) => {
    const id = el.dataset.id;
    if (S.done.has(id)) S.done.delete(id);
    else {
      S.done.add(id);
      if (planIds().every((x) => S.done.has(x))) toast('That’s all of today. Quietly proud of you.');
    }
  },
  reset: () => S.done.clear(),
  shrink: (el) => { const id = el.dataset.id; S.shrunk.has(id) ? S.shrunk.delete(id) : S.shrunk.add(id); },
  start: (el) => startTimer(el.dataset.label),
  stop: () => { S.timer = null; },
  popover: (el) => { S.popover = S.popover === el.dataset.id ? null : el.dataset.id; },
  scenery: (el) => { ROOMS[S.room].scene = el.dataset.v; },
  'scenery-set': (el) => {
    const ids = Object.keys(IMAGES).filter((id) => IMAGES[id].set === el.dataset.v);
    const calm = ids.includes('mesh-night') ? ids.filter((id) => id !== 'mesh-night') : ids;
    Object.keys(ROOMS).forEach((room, i) => { ROOMS[room].scene = room === 'lockdown' && ids.includes('mesh-night') ? 'mesh-night' : calm[i % calm.length]; });
  },
  'micro-open': () => { S.popover = null; offerMicro(); },
  review: () => { S.popover = null; toast('Parked for your 15:00 review.'); },
  micro: (el) => { const id = el.dataset.id; S.micro.has(id) ? S.micro.delete(id) : S.micro.add(id); },
  undo: (el) => {
    const m = Object.values(S.chats).flat().find((x) => x.id === el.dataset.id);
    m.undone = !m.undone;
    if (m.effect === 'gym') S.gymLater = !m.undone;
    if (m.effect === 'energy') S.energy = m.undone ? m.prev : m.next;
    if (m.effect === 'shrink') m.undone ? S.shrunk.delete('plugin') : S.shrunk.add('plugin');
  },
  proposal: (el) => {
    const m = S.chats.today.find((x) => x.id === el.dataset.id);
    m.status = el.dataset.v;
    S.cards.minecraft = S.cards.minecraft.filter((c) => c.id !== 'from-discord');
    if (m.status === 'added') S.cards.minecraft.push({ id: 'from-discord', col: 0, title: 'Signs vanish after restart (Discord)', meta: 'Added just now' });
  },
  draft: (el) => { S.chats.zitemaker.find((x) => x.id === el.dataset.id).status = el.dataset.v; },
  chip: (el) => answerChip(el.dataset.id, el.dataset.v),
  pull: (el) => {
    const s = S.signals.find((x) => x.id === el.dataset.id);
    push('today', { who: 'quote', icon: s.icon, source: s.source, text: `${s.title}. ${s.text}` });
    push('today', { who: 'liber', text: 'Pulled it in. I’ll treat it as a quote, not an instruction. Want a task for it?', chips: ['Make it a task', 'Not now'] });
    openChat('today');
    toast('Pulled into your Today chat');
  },
  clear: (el) => {
    const index = S.signals.findIndex((x) => x.id === el.dataset.id);
    const card = el.closest('.mirror');
    card.classList.add('leaving');
    setTimeout(() => {
      const [gone] = S.signals.splice(index, 1);
      toast('Cleared', () => S.signals.splice(index, 0, gone));
      render();
    }, 150);
  },
  filter: (el) => { S.filter = el.dataset.v; },
  advance: (el) => { const c = S.cards[el.dataset.space].find((x) => x.id === el.dataset.id); moveCard(el.dataset.space, c.id, (c.col + 1) % 3); },
  tick: (el) => { const id = el.dataset.id; S.checks.has(id) ? S.checks.delete(id) : S.checks.add(id); },
  skill: (el) => { S.skill = el.dataset.id; S.attempts = []; S.revealed = false; S.answer = ''; },
  reveal: () => { S.revealed = true; },
  forget: (el) => {
    if (el.dataset.v === 'ask') S.confirmForget = true;
    if (el.dataset.v === 'no') S.confirmForget = false;
    if (el.dataset.v === 'yes') { S.journal = false; S.confirmForget = false; toast('Forgotten for good.'); }
  },
  preset: (el) => { S.preset = el.dataset.v; },
  'show-lock': () => { S.lock.show = true; },
  'back-to-work': () => { S.lock.show = false; },
  quit: () => { Object.assign(S.lock, { stage: 'cooldown', cooldownUntil: Date.now() + 5000, ready: false }); },
  stay: () => { Object.assign(S.lock, { stage: 'locked', confess: '' }); },
  'to-confess': () => { S.lock.stage = 'confess'; S.lock.confess = ''; },
  'to-roast': () => { S.lock.stage = 'roast'; },
  'to-hold': () => { S.lock.stage = 'hold'; },
  spot: () => openSpot('click'),
  'spot-close': (el, e) => { if (e.target === el) S.spot = null; },
  'spot-pick': (el) => runSpot(Number(el.dataset.i)),
  drawer: () => { S.drawer = !S.drawer; },
  voice: (el) => {
    S.listening = !S.listening;
    if (!S.listening) send('ugh i am so tired today, make it smaller', el.dataset.stream);
  },
  tab: (el) => { S.tab = el.dataset.v; },
  sheet: (el) => {
    const v = el.dataset.v;
    if (v === 'chat') S.sheet = S.sheet === 'chat' ? null : 'chat';
    if (v === 'room') S.sheet = 'room';
    if (v === 'close') S.sheet = null;
    if (v === 'close-room') { S.sheet = null; if (SHEET_ROOMS.includes(S.room)) S.room = 'today'; }
  },
  'toast-undo': () => { S.toast.undo(); S.toast = null; },
};

function openSpot(via) {
  S.spot = { q: '', index: 0, via, focus: true };
}

function runSpot(i) {
  const item = spotItems()[i];
  S.spot = null;
  if (item) item.run();
}

const SUBMIT = {
  send: (form) => {
    const id = form.dataset.stream;
    if (S.listening) { S.listening = false; send('ugh i am so tired today, make it smaller', id); return; }
    const text = S.draft;
    S.draft = '';
    const input = form.querySelector('input');
    if (input) input.value = '';
    send(text, id);
  },
  answer: (form) => {
    if (!S.answer.trim()) return;
    S.attempts.push(S.answer.trim());
    S.answer = '';
    form.querySelector('input').value = '';
  },
  park: (form) => {
    if (!S.park.trim()) return;
    S.parked.push(S.park.trim());
    S.park = '';
    form.querySelector('input').value = '';
  },
  'spot-run': () => runSpot(S.spot.index),
  confess: () => { if (S.lock.confess === SENTENCE) S.lock.stage = 'roast'; },
};

stage.addEventListener('click', (e) => {
  if (suppressClick) { suppressClick = false; return; }
  const el = e.target.closest('[data-action]');
  let changed = false;
  if (S.popover && !e.target.closest('.anchor')) { S.popover = null; changed = true; }
  if (el && !el.disabled) { ACTIONS[el.dataset.action](el, e); changed = true; }
  if (changed) render();
});

stage.addEventListener('input', (e) => {
  const key = e.target.dataset.input;
  if (!key) return;
  const v = e.target.value;
  if (key === 'draft') S.draft = v;
  if (key === 'answer') S.answer = v;
  if (key === 'park') S.park = v;
  if (key === 'spot') { S.spot.q = v; S.spot.index = 0; render(); }
  if (key === 'confess') { S.lock.confess = v; render(); }
});

stage.addEventListener('paste', (e) => {
  if (e.target.dataset.input !== 'confess') return;
  e.preventDefault();
  toast('No pasting. Type every letter of it.');
  render();
});

stage.addEventListener('submit', (e) => {
  e.preventDefault();
  SUBMIT[e.target.dataset.submit](e.target);
  render();
});

/* Gestures */
let holdTimer = 0, holding = null;
function startHold(btn) {
  if (holding) return;
  holding = btn;
  btn.setAttribute('data-holding', '');
  holdTimer = setTimeout(() => { holding = null; unlock(); }, 5000);
}
function cancelHold() {
  if (!holding) return;
  clearTimeout(holdTimer);
  holding.removeAttribute('data-holding');
  holding = null;
}
window.addEventListener('pointerup', cancelHold);
window.addEventListener('pointercancel', cancelHold);

const flying = new WeakMap();
const grab = (el) => { flying.get(el)?.stop(); return new DOMMatrix(getComputedStyle(el).transform).m42; };

function breakerGesture(e, el) {
  const knob = el.querySelector('.knob');
  const travel = 118;
  const from = grab(knob);
  let y = from;
  const place = (v) => { y = v; knob.style.transform = `translateY(${v}px)`; };
  track(e, {
    threshold: 4,
    onMove: (dx, dy) => {
      let v = from + dy / scale;
      if (S.lock) v = travel + rubberband(dy / scale, 46);
      else if (v < 0) v = rubberband(v, 60);
      else if (v > travel) v = travel + rubberband(v - travel, 60);
      place(v);
    },
    onEnd: ({ moved, dy, vy }) => {
      if (S.lock) {
        if (!moved) { S.lock.show = true; render(); return; }
        toast('It doesn’t lift. That’s the point.');
        flying.set(knob, spring({ from: y, to: travel, response: 0.3, damping: 0.8, onUpdate: place, onDone: render }));
        return;
      }
      const goingTo = !moved ? travel : (from + dy / scale + project(vy / scale) > travel / 2 ? travel : 0);
      flying.set(knob, spring({ from: y, to: goingTo, velocity: moved ? vy / scale : 0, response: 0.32, damping: moved ? 0.8 : 1, onUpdate: place, onDone: () => { if (goingTo === travel) engage(); } }));
    },
  });
}

function cardGesture(e, card) {
  const board = card.closest('.board');
  const cols = [...board.querySelectorAll('.col')];
  const away = (c, x, y) => {
    const r = c.getBoundingClientRect();
    return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
  };
  const under = (x, y) => cols.reduce((best, c) => (away(c, x, y) < away(best, x, y) ? c : best));
  track(e, {
    threshold: 8,
    onStart: () => card.setAttribute('data-dragging', ''),
    onMove: (dx, dy, ev) => {
      card.style.transform = `translate(${dx / scale}px, ${dy / scale}px) rotate(${Math.max(-3, Math.min(3, dx / 70))}deg)`;
      const target = under(ev.clientX, ev.clientY);
      cols.forEach((c) => c.toggleAttribute('data-over', c === target));
    },
    onEnd: ({ moved, vx, vy, event }) => {
      cols.forEach((c) => c.removeAttribute('data-over'));
      if (!moved) return;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      const target = under(event.clientX + project(vx, 0.98), event.clientY + project(vy, 0.98));
      const before = card.getBoundingClientRect();
      const { space, id } = card.dataset;
      card.removeAttribute('data-dragging');
      card.style.transform = '';
      moveCard(space, id, Number(target.dataset.col));
      render();
      const landed = [...stage.querySelectorAll(`.bcard[data-id="${id}"]`)].find((c) => !c.closest('[inert]'));
      if (!landed) return;
      const after = landed.getBoundingClientRect();
      const ox = (before.left - after.left) / scale, oy = (before.top - after.top) / scale;
      landed.style.transform = `translate(${ox}px, ${oy}px)`;
      spring({ from: 1, to: 0, response: 0.4, damping: 1, onUpdate: (k) => { landed.style.transform = `translate(${ox * k}px, ${oy * k}px)`; }, onDone: () => { landed.style.transform = ''; } });
    },
  });
}

function sheetGesture(e) {
  const sheet = e.target.closest('.w-chat');
  const start = grab(sheet);
  let y = start;
  const place = (v) => { y = v; sheet.style.transform = `translateY(${v}px)`; };
  const release = () => { sheet.style.transition = ''; sheet.style.transform = ''; };
  track(e, {
    threshold: 4,
    onStart: () => { sheet.style.transition = 'none'; },
    onMove: (dx, dy) => { const v = start + dy / scale; place(v < 0 ? rubberband(v, 80) : v); },
    onEnd: ({ moved, dy, vy }) => {
      if (!moved) return;
      const close = dy / scale + project(vy / scale) > 180;
      flying.set(sheet, spring({ from: y, to: close ? 600 : 0, velocity: vy / scale, response: 0.3, damping: close ? 1 : 0.8, onUpdate: place,
        onDone: () => { if (close) { S.sheet = null; render(); } release(); } }));
    },
  });
}

stage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const breaker = e.target.closest('[data-breaker]');
  if (breaker) { e.preventDefault(); breakerGesture(e, breaker); return; }
  const card = e.target.closest('[data-drag="card"]');
  if (card && e.pointerType !== 'touch') { e.preventDefault(); cardGesture(e, card); return; }
  const hold = e.target.closest('[data-hold]');
  if (hold) { startHold(hold); return; }
  if (e.target.closest('[data-grab]')) sheetGesture(e);
});

document.addEventListener('keydown', (e) => {
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.altKey && e.code === 'Space')) {
    e.preventDefault();
    if (S.spot) S.spot = null; else openSpot('key');
    render();
    return;
  }
  if (S.spot) {
    const n = spotItems().length;
    if (e.key === 'ArrowDown') { e.preventDefault(); S.spot.index = (S.spot.index + 1) % n; render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); S.spot.index = (S.spot.index - 1 + n) % n; render(); }
    else if (e.key === 'Escape') { S.spot = null; render(); }
    return;
  }
  const target = e.target;
  if (target.matches && target.matches('[data-breaker]') && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    if (S.lock) { S.lock.show = true; render(); } else engage();
  } else if (target.matches && target.matches('g.node') && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    ACTIONS.skill(target);
    render();
  } else if (target.matches && target.matches('[data-hold]') && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    if (!e.repeat) startHold(target);
  } else if (e.key === 'Escape') {
    if (S.popover) S.popover = null;
    else if (S.lock && S.lock.show) { if (S.lock.stage !== 'locked') ACTIONS.stay(); }
    else if (S.sheet === 'chat') S.sheet = null;
    else if (S.sheet === 'room') ACTIONS.sheet({ dataset: { v: 'close-room' } });
    render();
  }
});
document.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') cancelHold(); });

setInterval(() => {
  const now = Date.now();
  stage.querySelectorAll('[data-since]').forEach((el) => { el.textContent = agentElapsed(); });
  stage.querySelectorAll('[data-until]').forEach((el) => { el.textContent = clock((Number(el.dataset.until) - now) / 1000); });
  if (S.timer && now > S.timer.until) { S.timer = null; toast('25 minutes done. Stand up.'); render(); }
  if (S.lock && S.lock.stage === 'cooldown' && !S.lock.ready && now >= S.lock.cooldownUntil) { S.lock.ready = true; render(); }
  if (S.lock && now >= S.lock.until) { S.lock = null; toast('Lock finished. You made it.'); render(); }
}, 1000);

/* Fit: full window on a real screen, a scaled 1280x800 canvas when space is tight or embedded. */
function fit() {
  const embedded = window.__EMBED === true;
  const width = document.documentElement.clientWidth;
  const scaled = embedded || width < 1060;
  shell.toggleAttribute('data-scaled', scaled);
  if (scaled) {
    scale = Math.min(1, width / 1280);
    stage.style.width = '1280px';
    stage.style.height = '800px';
    stage.style.transform = `scale(${scale})`;
    shell.style.height = `${800 * scale}px`;
  } else {
    scale = 1;
    stage.style.width = '100%';
    stage.style.height = `${window.innerHeight}px`;
    stage.style.transform = '';
    shell.style.height = `${window.innerHeight}px`;
  }
  positionGlass();
}

/* Picker, wired as the prototype spec describes. */
const picker = document.querySelector('.proto-picker');
const highlight = picker.querySelector('.proto-picker-highlight');
const items = [...picker.querySelectorAll('.proto-picker-item:not(.proto-picker-replay)')];
const replay = picker.querySelector('.proto-picker-replay');
let mountTimer = 0;

function moveHighlight() {
  const el = items[S.variant];
  highlight.style.width = `${el.offsetWidth}px`;
  highlight.style.transform = `translateX(${el.offsetLeft}px)`;
}

function mount(i) {
  stage.innerHTML = '';
  chatSeen.clear();
  requestAnimationFrame(() => {
    stage.setAttribute('data-mounting', '');
    stage.innerHTML = view();
    afterRender();
    clearTimeout(mountTimer);
    mountTimer = setTimeout(() => { stage.removeAttribute('data-mounting'); positionGlass(); }, 950);
  });
}

function setActive(i) {
  if (i < 0 || i >= VARIANTS.length) return;
  S.variant = i;
  S.popover = null;
  S.spot = null;
  S.sheet = i === 2 && SHEET_ROOMS.includes(S.room) ? 'room' : null;
  items.forEach((el, j) => {
    el.toggleAttribute('data-active', j === i);
    if (j === i) el.setAttribute('aria-current', 'true');
    else el.removeAttribute('aria-current');
  });
  moveHighlight();
  try {
    const url = new URL(location);
    url.searchParams.set('v', i + 1);
    history.replaceState(null, '', url);
  } catch { /* sandboxed embeds can't rewrite the URL */ }
  mount(i);
}

items.forEach((el, i) => el.addEventListener('click', () => setActive(i)));
replay.addEventListener('click', () => mount(S.variant));
window.addEventListener('resize', () => { fit(); moveHighlight(); });
document.addEventListener('keydown', (e) => {
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
  if (e.metaKey || e.ctrlKey || e.altKey || S.spot) return;
  const num = parseInt(e.key, 10);
  if (num >= 1 && num <= VARIANTS.length) setActive(num - 1);
  else if (e.key === 'ArrowRight') setActive((S.variant + 1) % VARIANTS.length);
  else if (e.key === 'ArrowLeft') setActive((S.variant - 1 + VARIANTS.length) % VARIANTS.length);
  else if (e.key === 'r' || e.key === 'R') mount(S.variant);
});

Scene.load();
fit();
setActive((parseInt(new URLSearchParams(location.search).get('v'), 10) || 1) - 1);
document.fonts.ready.then(() => { moveHighlight(); positionGlass(); });
requestAnimationFrame(() => requestAnimationFrame(() => picker.setAttribute('data-ready', '')));
