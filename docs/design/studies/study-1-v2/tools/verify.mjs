// Collects evidence for verify.py: computed + actually-rendered fonts (CDP),
// text boxes with their colours, control boxes, and three rasters per view:
// as shipped, with text hidden (true background), and with the art hidden.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { open } from './render.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const req = createRequire(path.resolve(here, '../../../../../apps/playground/package.json'));
const { chromium } = req('@playwright/test');
const out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });

const VIEWS = ['desktop', 'mood-dusk', 'mood-paper', 'mobile', 'lockdown'];
const CONTROLS = ['.check', '.meter i.on', '.tape .cells i.on', '.btn.primary', '.send', '.btn.stay', '.btn.soft', '.knob', '.field', '.week .days i.kept', '.week .days i.fold', '.week .days i.now', '.matrix'];

const browser = await chromium.launch({ channel: 'chrome' });
const report = {};
for (const name of VIEWS) {
  const { ctx, p, errors } = await open(browser, name);
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const view = await p.evaluate(() => document.documentElement.dataset.view);
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: `#${view} *` });
  const rendered = {};
  for (const nodeId of nodeIds) {
    try {
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      for (const f of fonts) rendered[f.familyName] = (rendered[f.familyName] || 0) + f.glyphCount;
    } catch {}
  }

  const dom = await p.evaluate(({ CONTROLS }) => {
    const v = document.getElementById(document.documentElement.dataset.view);
    const all = [v, ...v.querySelectorAll('*')];
    const fam = {}, styles = {};
    for (const el of all) {
      for (const pseudo of [null, '::before', '::after']) {
        const cs = getComputedStyle(el, pseudo);
        if (pseudo && (cs.content === 'none' || cs.content === 'normal')) continue;
        fam[cs.fontFamily] = (fam[cs.fontFamily] || 0) + 1;
        styles[cs.fontStyle] = (styles[cs.fontStyle] || 0) + 1;
      }
    }
    const texts = [];
    for (const el of all) {
      const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own.length) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const r = document.createRange();
      const rects = [];
      for (const n of own) { r.selectNodeContents(n); for (const b of r.getClientRects()) if (b.width > 1 && b.height > 1) rects.push([b.x, b.y, b.width, b.height]); }
      if (!rects.length) continue;
      let op = 1; for (let e = el; e; e = e.parentElement) op *= +getComputedStyle(e).opacity;
      texts.push({ text: own.map((n) => n.textContent.trim()).join(' ').slice(0, 48), cls: el.className && typeof el.className === 'string' ? el.className : el.tagName.toLowerCase(),
        color: cs.color, size: parseFloat(cs.fontSize), weight: +cs.fontWeight, opacity: op, rects,
        disabled: !!el.closest('[aria-disabled=true]') });
    }
    const controls = [];
    for (const sel of CONTROLS) v.querySelectorAll(sel).forEach((el, i) => { const b = el.getBoundingClientRect(); if (b.width) controls.push({ sel, i, box: [b.x, b.y, b.width, b.height] }); });
    return { fam, styles, texts, controls };
  }, { CONTROLS });

  await p.screenshot({ path: path.join(out, `${name}-full.png`) });
  const hide = await p.addStyleTag({ content: '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}.caret{visibility:hidden!important}' });
  await p.screenshot({ path: path.join(out, `${name}-notext.png`) });
  await hide.evaluate((n) => n.remove());
  await p.addStyleTag({ content: '[data-art]{visibility:hidden!important}' });
  await p.screenshot({ path: path.join(out, `${name}-noart.png`) });
  report[name] = { errors, rendered, ...dom };
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(out, 'evidence.json'), JSON.stringify(report, null, 1));
console.log('evidence written for', VIEWS.join(', '));
