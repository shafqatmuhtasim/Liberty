// Builds index.html (run here: node source.mjs). Greys, Inter font, tiles and rail chrome come from ../clean-v3; style.css and app.js are this study's own.
import fs from 'node:fs';

const R = new URL('../../../../', import.meta.url);

const ic = async (n) => {
  const m = (await import(new URL(`packages/ds/node_modules/@hugeicons/core-free-icons/dist/esm/${n}Icon.js`, R).href)).default;
  const k = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
  return `<svg class="i" viewBox="0 0 24 24" fill="none" aria-hidden="true">${m
    .map(([t, a]) => `<${t} ${Object.entries(a).filter(([x]) => x !== 'key').map(([x, v]) => `${k(x)}="${x === 'strokeWidth' ? 1.75 : v}"`).join(' ')}/>`)
    .join('')}</svg>`;
};

const names = {
  home: 'Home03',
  inbox: 'Inbox',
  spaces: 'DashboardSquare01',
  book: 'BookOpen01',
  lock: 'SquareLock02',
  search: 'Search01',
  gear: 'Settings01',
  plus: 'PlusSign',
  spark: 'Sparkles',
  filter: 'FilterHorizontal',
  refresh: 'Refresh',
  plug: 'Plug01',
  link: 'Link01',
  left: 'ArrowLeft01',
  right: 'ArrowRight01',
  down: 'ArrowDown01',
  up: 'ArrowUp01',
  more: 'MoreHorizontal',
  tick: 'Tick02',
  check: 'CheckmarkCircle02',
  x: 'Cancel01',
  file: 'File01',
  table: 'Table',
  kanban: 'Kanban',
  grid: 'LayoutGrid',
  list: 'ListView',
  cal: 'Calendar03',
  github: 'Github',
  clock: 'Clock01',
  archive: 'Archive02',
  pen: 'PencilEdit02',
  rocket: 'Rocket01',
  shield: 'Shield01',
  sliders: 'SlidersHorizontal',
  checklist: 'CheckList',
};

const I = {};
for (const [k, v] of Object.entries(names)) I[k] = await ic(v);

const v3 = fs.readFileSync('../clean-v3/index.html', 'utf8');
const base = v3.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/url\(data:image[^)]*\)/, 'none');
const tiles = [...v3.matchAll(/<span class="t m-\w+">.*?<\/svg><\/span>/g)].map((m) => m[0]);
const T = Object.fromEntries(['activity', 'library', 'resp', 'auto', 'skills', 'life', 'mine', 'start', 'zite'].map((k, i) => [k, tiles[i]]));
const LIBER = v3.match(/<span class="lm">(.*?<\/svg>)/)[1];
const LOGO = v3.match(/<span class="logo">(.*?<\/svg>)/)[1];

const lg = (n) => 'data:image/svg+xml;base64,' + fs.readFileSync(new URL(`packages/surfaces/src/shell/logos/${n}.svg`, R)).toString('base64');
const LG = {
  gmail: lg('gmail'),
  cal: lg('google-calendar'),
  discord: lg('discord'),
  zitemaker: lg('zitemaker'),
};

const b = (icon, label, roomAttr) => `<button class="ib" data-rail="${roomAttr}" aria-label="${label}">${icon}</button>`;

const rail = `<div class="rail"><button class="ib" type="button" aria-label="Expand sidebar"><span class="logo">${LOGO}</span></button><hr>${b(I.home, 'Today', 'today')}${b(I.inbox, 'Inbox', 'inbox')}${b(`<span class="lm">${LIBER}</span>`, 'Liber', 'liber')}${b(I.spaces, 'Spaces', 'spaces')}${b(I.book, 'Learn', 'learn')}${b(I.lock, 'Lockdown', 'lockdown')}<span style="margin-top:auto"></span>${b(I.search, 'Search', 'search')}${b(I.gear, 'Settings', 'settings')}</div>`;

const sw = [
  ['spaces', 'Spaces'],
  ['overview', 'Space · Overview'],
  ['tasks', 'Space · Tasks'],
  ['docs', 'Space · Docs'],
  ['inbox', 'Inbox · Triage'],
  ['rules', 'Inbox · Rules'],
];

fs.writeFileSync(
  'index.html',
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Spaces &amp; Inbox, proposed</title><style>${base}${fs.readFileSync('style.css', 'utf8')}</style><body><div class="app on">${rail}<div class="pane"><div class="ws"></div></div></div><div class="sw">${sw.map(([v, l]) => `<button type="button" data-v="${v}">${l}</button>`).join('')}</div><div class="toast" aria-live="polite"></div><script>const I=${JSON.stringify(I)},T=${JSON.stringify(T)},LG=${JSON.stringify(LG)},LIBER=${JSON.stringify(LIBER)};${fs.readFileSync('app.js', 'utf8')}</script></body></html>`,
);
console.log('Built docs/design/studies/spaces-inbox-v1/index.html');
