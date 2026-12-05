/* Small helpers: icons, escaping, DOM morphing (so CSS transitions survive re-renders),
   and a velocity-aware spring for anything the pointer can grab. */
const ICONS = __ICONS__;

const icon = (name, size = 18) =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${ICONS[name] || ''}</svg>`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function morph(el, html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  morphChildren(el, t.content);
}

function morphChildren(from, to) {
  const keyOf = (n) => (n && n.nodeType === 1 ? n.getAttribute('data-key') : null);
  const next = Array.from(to.childNodes);
  const wanted = new Set(next.map(keyOf).filter(Boolean));
  const keyed = new Map();
  for (const c of from.childNodes) if (keyOf(c)) keyed.set(keyOf(c), c);
  let cursor = from.firstChild;
  const dropStale = () => {
    while (cursor && keyOf(cursor) && !wanted.has(keyOf(cursor))) {
      const dead = cursor;
      cursor = cursor.nextSibling;
      from.removeChild(dead);
    }
  };
  for (const n of next) {
    dropStale();
    const key = keyOf(n);
    let match = null;
    if (key) {
      match = keyed.get(key) || null;
      if (match && match.nodeName !== n.nodeName) match = null;
    } else if (cursor && !keyOf(cursor) && cursor.nodeName === n.nodeName) {
      match = cursor;
    }
    if (match) {
      if (match === cursor) cursor = cursor.nextSibling;
      else from.insertBefore(match, cursor);
      morphNode(match, n);
    } else {
      from.insertBefore(n, cursor);
    }
  }
  while (cursor) {
    const dead = cursor;
    cursor = cursor.nextSibling;
    from.removeChild(dead);
  }
}

function morphNode(a, b) {
  if (a.nodeType !== 1) {
    if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
    return;
  }
  for (const { name, value } of Array.from(b.attributes)) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  for (const { name } of Array.from(a.attributes)) if (!b.hasAttribute(name)) a.removeAttribute(name);
  if (a.tagName === 'INPUT') {
    const v = b.getAttribute('value') ?? '';
    if (document.activeElement !== a && a.value !== v) a.value = v;
    return;
  }
  morphChildren(a, b);
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/* damping 1 = no overshoot; response = how quickly it gets there, in seconds. */
function spring({ from, to, velocity = 0, response = 0.35, damping = 1, onUpdate, onDone }) {
  if (reducedMotion.matches) {
    onUpdate(to);
    onDone && onDone();
    return { stop() {} };
  }
  const k = (2 * Math.PI / response) ** 2;
  const c = 4 * Math.PI * damping / response;
  let x = from, v = velocity, last = performance.now(), raf = 0;
  const step = (now) => {
    const h = Math.min((now - last) / 1000, 0.032) / 4;
    last = now;
    for (let i = 0; i < 4; i++) {
      v += (-k * (x - to) - c * v) * h;
      x += v * h;
    }
    if (Math.abs(v) < 4 && Math.abs(x - to) < 0.4) {
      onUpdate(to);
      onDone && onDone();
      return;
    }
    onUpdate(x);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return { stop: () => cancelAnimationFrame(raf), get value() { return x; } };
}

const project = (velocity, rate = 0.99) => (velocity / 1000) * rate / (1 - rate);
const rubberband = (over, dim, c = 0.55) => (over * dim * c) / (dim + c * Math.abs(over));

/* 1:1 pointer tracking with a short history so release velocity can be handed to a spring. */
function track(event, { threshold = 6, onStart, onMove, onEnd }) {
  const target = event.currentTarget || event.target;
  const x0 = event.clientX, y0 = event.clientY;
  const history = [[x0, y0, event.timeStamp]];
  let started = false;
  const move = (e) => {
    if (e.pointerId !== event.pointerId) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (!started) {
      if (Math.hypot(dx, dy) < threshold) return;
      started = true;
      onStart && onStart(e);
    }
    history.push([e.clientX, e.clientY, e.timeStamp]);
    if (history.length > 5) history.shift();
    onMove(dx, dy, e);
  };
  const up = (e) => {
    if (e.pointerId !== event.pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    const [ax, ay, at] = history[0];
    const [bx, by, bt] = history[history.length - 1];
    const dt = Math.max(bt - at, 1) / 1000;
    const stale = e.timeStamp - bt > 80;
    onEnd({
      moved: started, dx: e.clientX - x0, dy: e.clientY - y0,
      vx: stale ? 0 : (bx - ax) / dt, vy: stale ? 0 : (by - ay) / dt, event: e, target,
    });
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

const clock = (secs) => {
  const s = Math.max(0, Math.round(secs));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(r)}` : `${two(m)}:${two(r)}`;
};
