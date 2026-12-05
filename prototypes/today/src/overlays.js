/* Surfaces that sit above every variant: command bar, Lockdown takeover, toasts. */
function spotItems() {
  const q = S.spot.q.trim().toLowerCase();
  const items = [
    { icon: 'chat-circle', label: 'Ramble to Liber', hint: 'Chat', run: () => openChat(streamFor(S.room)) },
    { icon: 'timer', label: 'Start 25 minutes of focus', hint: 'Focus', run: () => startTimer('Focus') },
    { icon: 'lock-simple', label: 'Lock in for 45 minutes', hint: 'Lockdown', run: () => { S.preset = '45'; engage(); } },
    { icon: 'image', label: 'Change scenery', hint: 'Atmosphere', run: () => { S.popover = 'scenery'; } },
    { icon: 'drop', label: 'Give me a 2-minute win', hint: 'While you wait', run: () => offerMicro() },
    ...Object.entries(ROOMS).map(([id, r]) => ({ icon: r.icon, label: `Go to ${r.name}`, hint: 'Room', run: () => setRoom(id) })),
  ].filter((i) => i.label.toLowerCase().includes(q));
  if (q) {
    const text = S.spot.q.trim();
    items.push({ icon: 'arrow-up', label: `Tell Liber “${text}”`, hint: 'Send', run: () => { const id = streamFor(S.room); openChat(id); send(text, id); } });
  }
  return items.slice(0, 7);
}

function spotlight() {
  if (!S.spot) return '';
  const items = spotItems();
  return `<div class="spot-wrap" data-key="spot" data-via="${S.spot.via}" data-action="spot-close">
    <div class="spot" role="dialog" aria-label="Commands">
      <form data-submit="spot-run">${icon('magnifying-glass', 18)}<input data-input="spot" value="${esc(S.spot.q)}" placeholder="Jump somewhere, lock in, or tell Liber" aria-label="Command" autocomplete="off"><kbd>Esc</kbd></form>
      <ul role="listbox">${items.map((it, i) => `<li data-key="spot-${esc(it.label)}"><button type="button" role="option" aria-selected="${i === S.spot.index}" data-action="spot-pick" data-i="${i}">${icon(it.icon, 17)}<span>${esc(it.label)}</span><span class="hint">${it.hint}</span></button></li>`).join('')}</ul>
    </div>
  </div>`;
}

const SENTENCE = 'I am choosing X over my startup.';

function lockStage() {
  const l = S.lock;
  const stay = '<button type="button" class="btn btn-light btn-xl" data-action="stay">Stay locked in</button>';
  if (l.stage === 'cooldown') {
    return `<p class="lock-kicker">Step 1 of 4, cool off</p><p class="lock-count px" data-until="${l.cooldownUntil}">${clock((l.cooldownUntil - Date.now()) / 1000)}</p>
      <p class="lock-voice">Most urges die in five minutes. This preview only makes you wait five seconds.</p>
      <div class="lock-actions">${stay}<button type="button" class="btn btn-quiet" data-action="to-confess" ${l.ready ? '' : 'disabled'}>Keep going</button></div>`;
  }
  if (l.stage === 'confess') {
    const ok = l.confess === SENTENCE;
    return `<p class="lock-kicker">Step 2 of 4, say it</p><p class="lock-sentence">${SENTENCE}</p>
      <form data-submit="confess"><input class="lock-input" data-input="confess" value="${esc(l.confess)}" placeholder="Type it exactly. No pasting." aria-label="Type the sentence" autocomplete="off" spellcheck="false"></form>
      <div class="lock-meter" aria-hidden="true"><i style="transform:scaleX(${matched(l.confess)})"></i></div>
      <div class="lock-actions">${stay}<button type="button" class="btn btn-quiet" data-action="to-roast" ${ok ? '' : 'disabled'}>Keep going</button></div>`;
  }
  if (l.stage === 'roast') {
    return `<p class="lock-kicker">Step 3 of 4, hear it</p>
      <p class="lock-roast">This morning you said the sign bug scares you. So you’d like to go read strangers being confident instead. Bold. The bug will wait, and X will be exactly as useless at three.</p>
      <div class="lock-actions">${stay}<button type="button" class="btn btn-quiet" data-action="to-hold">I heard you. Continue</button></div>`;
  }
  if (l.stage === 'hold') {
    return `<p class="lock-kicker">Step 4 of 4, mean it</p><p class="lock-sentence">Hold for five seconds. Let go and it resets.</p>
      <div class="lock-actions column">${stay}<button type="button" class="hold" data-hold><span>Hold to unlock</span><span class="hold-fill" aria-hidden="true">Hold to unlock</span></button></div>`;
  }
  return `<p class="lock-kicker">${icon('lock-simple-fill', 16)}Locked in</p>
    <p class="lock-count px" data-until="${l.until}">${clock((l.until - Date.now()) / 1000)}</p>
    <p class="lock-voice">Everything noisy is dark. Open the listener and read the save method. That’s the whole job.</p>
    <ul class="lock-blocked">${BLOCKED.map((b) => `<li>${b}</li>`).join('')}</ul>
    <div class="lock-actions"><button type="button" class="btn btn-light btn-xl" data-action="back-to-work">Back to work</button><button type="button" class="btn btn-quiet" data-action="quit">I want to quit early</button></div>`;
}

const matched = (typed) => {
  let n = 0;
  while (n < typed.length && typed[n] === SENTENCE[n]) n++;
  return n / SENTENCE.length;
};

function overlays() {
  return `${S.lock && S.lock.show ? `<div class="lock" data-key="lock" role="dialog" aria-label="Lockdown">
      <div class="lock-art" style="--img:var(--scene-${ROOMS.lockdown.scene})" aria-hidden="true"></div>
      <div class="lock-body appear" data-key="stage-${S.lock.stage}">${lockStage()}</div>
    </div>` : ''}
    ${S.lock && !S.lock.show ? `<button type="button" class="lock-pill appear" data-key="lock-pill" data-action="show-lock">${icon('lock-simple-fill', 15)}<span>Locked in</span><span class="px" data-until="${S.lock.until}">${clock((S.lock.until - Date.now()) / 1000)}</span></button>` : ''}
    ${spotlight()}
    <div class="toast" data-key="toast" role="status" ${S.toast ? 'data-open' : ''}>
      <span>${S.toast ? esc(S.toast.text) : ''}</span>
      ${S.toast && S.toast.undo ? '<button type="button" data-action="toast-undo">Undo</button>' : ''}
    </div>`;
}
