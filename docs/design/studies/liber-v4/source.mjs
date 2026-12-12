// Builds index.html (run here: node source.mjs). Greys, sidebar and tiles come from ../clean-v3; style.css and app.js are this study's own.
import fs from 'node:fs';
const R = new URL('../../../../', import.meta.url);
const ic = async (n) => {
  const m = (await import(new URL(`packages/ds/node_modules/@hugeicons/core-free-icons/dist/esm/${n}Icon.js`, R).href)).default;
  const k = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
  return `<svg class="i" viewBox="0 0 24 24" fill="none" aria-hidden="true">${m.map(([t, a]) => `<${t} ${Object.entries(a).filter(([x]) => x !== 'key').map(([x, v]) => `${k(x)}="${x === 'strokeWidth' ? 1.75 : v}"`).join(' ')}/>`).join('')}</svg>`;
};
const names = { chat: 'BubbleChat', search: 'Search01', plus: 'PlusSign', more: 'MoreHorizontal', up: 'ArrowUp02', turn: 'ArrowTurnForward', right: 'ArrowRight01', pen: 'PencilEdit02', check: 'CheckmarkCircle02', tick: 'Tick02', temp: 'BubbleChatTemporary', file: 'File01', table: 'Table', globe: 'Globe', cube: 'Cube', chart: 'ChartColumn', link: 'Link01', book: 'BookOpen01', cal: 'Calendar03', x: 'Cancel01', expand: 'ArrowExpand01', copy: 'Copy01', redo: 'Refresh', rocket: 'Rocket01', sent: 'Sent', spark: 'Sparkles', mail: 'Mail01', upl: 'Upload01', home: 'Home03', inbox: 'Inbox', spaces: 'DashboardSquare01', lock: 'SquareLock02', gear: 'Settings01' };
const I = {};
for (const [k, v] of Object.entries(names)) I[k] = await ic(v);
const v3 = fs.readFileSync('../clean-v3/index.html', 'utf8');
const base = v3.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/url\(data:image[^)]*\)/, 'none');
const tiles = [...v3.matchAll(/<span class="t m-\w+">.*?<\/svg><\/span>/g)].map((m) => m[0]);
const T = Object.fromEntries(['activity', 'library', 'resp', 'auto', 'skills', 'life', 'mine', 'start', 'zite'].map((k, i) => [k, tiles[i]]));
const LIBER = v3.match(/<span class="lm">(.*?<\/svg>)/)[1];
const LOGO = v3.match(/<span class="logo">(.*?<\/svg>)/)[1];
const lg = (n) => 'data:image/svg+xml;base64,' + fs.readFileSync(new URL(`packages/surfaces/src/shell/logos/${n}.svg`, R)).toString('base64');
const LG = { gmail: lg('gmail'), cal: lg('google-calendar'), dc: lg('discord') };
const b = (i, l, on) => `<button class="ib${on ? ' on' : ''}" aria-label="${l}">${i}</button>`;
const rail = `<div class="rail"><button class="ib" aria-label="Expand sidebar"><span class="logo">${LOGO}</span></button><hr>${b(I.home, 'Today')}${b(I.inbox, 'Inbox')}${b(`<span class="lm">${LIBER}</span>`, 'Liber', 1)}${b(I.spaces, 'Spaces')}${b(I.book, 'Learn')}${b(I.lock, 'Lockdown')}<span style="margin-top:auto"></span>${b(I.search, 'Search')}${b(I.gear, 'Settings')}</div>`;
const sw = [['new', 'New chat'], ['audit', 'Research'], ['day', 'Day'], ['rust', 'Learn'], ['mail', 'Permission'], ['skills', 'Skills']];
fs.writeFileSync('index.html', `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Liber, proposed</title><style>${base}${fs.readFileSync('style.css', 'utf8')}</style><body><div class="app">${rail}<div class="pane"><div class="sub"></div><div class="main"></div><div class="pn"></div></div></div><div class="sw">${sw.map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('')}</div><script>const I=${JSON.stringify(I)},T=${JSON.stringify(T)},LG=${JSON.stringify(LG)},LIBER=${JSON.stringify(LIBER)};${fs.readFileSync('app.js', 'utf8')}</script></body></html>`);
