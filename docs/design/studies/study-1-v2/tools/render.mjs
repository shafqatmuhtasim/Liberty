// Renders Study 1 v2 at deviceScaleFactor 2 with @playwright/test from apps/playground.
// Usage: node tools/render.mjs [names...]   (default: all)
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const study = path.resolve(here, '..');
const req = createRequire(path.resolve(study, '../../../../apps/playground/package.json'));
const { chromium } = req('@playwright/test');

const page = (q) => pathToFileURL(path.join(study, 'index.html')).href + '?shot=1&' + q;
export const SHOTS = {
  desktop: { q: 'view=desktop', w: 1440, h: 900 },
  lockdown: { q: 'view=lockdown', w: 1440, h: 900 },
  mobile: { q: 'view=mobile', w: 390, h: 844 },
  'mood-dawn': { q: 'view=desktop&mood=dawn', w: 1440, h: 900, dir: 'tools/out' },
  'mood-dusk': { q: 'view=desktop&mood=dusk', w: 1440, h: 900, dir: 'tools/out' },
  'mood-paper': { q: 'view=desktop&mood=paper', w: 1440, h: 900, dir: 'tools/out' },
};

export async function open(browser, name) {
  const s = SHOTS[name];
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('requestfailed', (r) => errors.push('failed ' + r.url()));
  await p.goto(page(s.q));
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(250);
  return { ctx, p, errors, s };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SHOTS);
  const browser = await chromium.launch({ channel: 'chrome' });
  for (const name of names) {
    const { ctx, p, errors, s } = await open(browser, name);
    const file = path.join(study, s.dir || '', s.dir ? `${name}.png` : `study-1-v2-${name}.png`);
    await p.screenshot({ path: file });
    console.log(name, '→', path.relative(study, file), errors.length ? errors : 'ok');
    await ctx.close();
  }
  await browser.close();
}
