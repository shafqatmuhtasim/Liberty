// Builds every Liberty / Liber brand asset from the locked B1 (Tight Woven Bloom) geometry.
//   node assets/brand/build.mjs
// Writes the SVGs here and in packages/ds/src/assets/brand, the PNG and ICO exports, and the
// playground favicon and apple-touch-icon. Needs Chrome and the Playwright in apps/playground.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const { chromium } = await import(
  pathToFileURL(join(root, "apps/playground/node_modules/@playwright/test/index.mjs")).href
);

// ---------------------------------------------------------------- B1 geometry (64 x 64, pivot 32,32)
const PETAL_LIBERTY =
  "M27.6 23.0 C24.8 14.8 29.8 6.4 39.2 6.8 C44.2 13.8 41.2 22.8 33.4 25.0 C30.6 25.8 28.4 25.0 27.6 23.0 Z";
const PETAL_LIBER =
  "M27.4 26.2 C23.6 17.4 29.6 8.2 40.2 9.4 C45.4 16.8 41.4 26.2 33.2 27.8 C30.2 28.4 28.4 27.8 27.4 26.2 Z";

const BRANDS = {
  liberty: { name: "Liberty", d: PETAL_LIBERTY, angles: [0, 60, 120, 180, 240, 300], reach: 26.2 },
  liber: { name: "Liber", d: PETAL_LIBER, angles: [0, 120, 240], reach: 24.0 },
};

const petals = (b, extra = "") =>
  b.angles.map((a) => `<path${a ? ` transform="rotate(${a} 32 32)"` : ""} d="${b.d}"${extra}/>`).join("\n    ");

// ---------------------------------------------------------------- palette (calm obsidian / chalk)
const OBSIDIAN = ["#2a2825", "#171614", "#0b0a09"];
const CHALK = ["#fffdf8", "#ebe5d9", "#cdc6b8"];
const EMBER = "#ff7a45";

const f = (n) => +n.toFixed(2);

// Superellipse squircle, |x/r|^5 + |y/r|^5 = 1, as a closed Catmull-Rom cubic path.
function squircle(size = 1024, n = 5, steps = 96) {
  const r = size / 2;
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    pts.push([r + r * Math.sign(c) * Math.abs(c) ** (2 / n), r + r * Math.sign(s) * Math.abs(s) ** (2 / n)]);
  }
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < steps; i++) {
    const p0 = pts[(i - 1 + steps) % steps];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % steps];
    const p3 = pts[(i + 2) % steps];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + "Z";
}
const SQUIRCLE = squircle();

// ---------------------------------------------------------------- mono marks (currentColor)
function monoMark(brand) {
  const b = BRANDS[brand];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <title>${b.name}</title>
  <g fill="currentColor">
    ${petals(b)}
  </g>
</svg>
`;
}

// ---------------------------------------------------------------- the bloom in chalk (or ink) with a soft drop
// The gradient is painted through a mask so it runs across the whole bloom, not petal by petal.
function bloom(brand, { r, cy = 512, stops, shadow = true, id }) {
  const b = BRANDS[brand];
  const s = r / b.reach;
  const place = `translate(512 ${cy}) scale(${f(s)}) translate(-32 -32)`;
  return `
  <defs>
    <linearGradient id="${id}-fill" gradientUnits="userSpaceOnUse" x1="32" y1="4" x2="32" y2="60">
      <stop offset="0" stop-color="${stops[0]}"/>
      <stop offset="0.55" stop-color="${stops[1]}"/>
      <stop offset="1" stop-color="${stops[2]}"/>
    </linearGradient>
    <mask id="${id}-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
      <g fill="#fff">
    ${petals(b)}
      </g>
    </mask>${
      shadow
        ? `
    <filter id="${id}-drop" x="-30%" y="-30%" width="160%" height="170%" color-interpolation-filters="sRGB">
      <feGaussianBlur stdDeviation="${f(14 / s)}"/>
    </filter>`
        : ""
    }
  </defs>${
    shadow
      ? `
  <g transform="${place}">
    <g transform="translate(0 ${f(16 / s)})" fill="#000" fill-opacity="0.5" filter="url(#${id}-drop)">
    ${petals(b)}
    </g>
  </g>`
      : ""
  }
  <g transform="${place}">
    <rect width="64" height="64" fill="url(#${id}-fill)" mask="url(#${id}-mask)"/>
  </g>`;
}

// ---------------------------------------------------------------- app icon
// variant: "full" (squircle, tactile rim), "small" (squircle, bigger mark, no fine detail), "bleed" (opaque square)
function appIcon(brand, variant = "full") {
  const b = BRANDS[brand];
  const small = variant === "small";
  const bleed = variant === "bleed";
  const liber = brand === "liber";
  const shape = bleed ? `<rect id="sq" width="1024" height="1024"/>` : `<path id="sq" d="${SQUIRCLE}"/>`;
  const r = small ? (liber ? 372 : 362) : liber ? 332 : 312;
  const mark = bloom(brand, { r, stops: CHALK, shadow: !small, id: "m" });

  // Liber carries a soft luminous orb behind its bloom; Liberty is plain obsidian.
  const orb =
    liber && !small
      ? `
  <circle cx="512" cy="512" r="430" fill="url(#orb)"/>`
      : "";
  const glow = liber
    ? `
  <rect width="1024" height="1024" fill="url(#glow)"/>
  <rect width="1024" height="1024" fill="url(#ember)"/>`
    : `
  <rect width="1024" height="1024" fill="url(#sheen)"/>`;
  const rim =
    small || bleed
      ? ""
      : `
  <use href="#sq" fill="none" stroke="url(#rim)" stroke-width="6" clip-path="url(#clip)"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" fill="none">
  <title>${b.name} app icon</title>
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${OBSIDIAN[0]}"/>
      <stop offset="0.5" stop-color="${OBSIDIAN[1]}"/>
      <stop offset="1" stop-color="${OBSIDIAN[2]}"/>
    </linearGradient>
    <radialGradient id="sheen" cx="0.3" cy="0.06" r="0.85">
      <stop offset="0" stop-color="#fff" stop-opacity="0.09"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow" cx="0.5" cy="0.44" r="0.62">
      <stop offset="0" stop-color="#f4eee2" stop-opacity="${small ? 0.2 : 0.16}"/>
      <stop offset="1" stop-color="#f4eee2" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="ember" cx="0.5" cy="1.02" r="0.62">
      <stop offset="0" stop-color="${EMBER}" stop-opacity="0.2"/>
      <stop offset="1" stop-color="${EMBER}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="orb" cx="0.42" cy="0.34" r="0.7">
      <stop offset="0" stop-color="#58534b" stop-opacity="0.95"/>
      <stop offset="0.6" stop-color="#2c2926" stop-opacity="0.8"/>
      <stop offset="1" stop-color="#1a1816" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity="0.22"/>
      <stop offset="0.3" stop-color="#fff" stop-opacity="0.04"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.55"/>
    </linearGradient>
    ${shape}
    <clipPath id="clip"><use href="#sq"/></clipPath>
  </defs>
  <g clip-path="url(#clip)">
    <use href="#sq" fill="url(#bg)"/>${glow}${orb}
  </g>${rim}${mark}
</svg>
`;
}

// ---------------------------------------------------------------- Liber avatar: the whole circle is the orb
function avatar(size = "full") {
  const b = BRANDS.liber;
  const small = size === "small";
  const mark = bloom("liber", { r: small ? 316 : 292, stops: CHALK, shadow: !small, id: "m" });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" fill="none">
  <title>${b.name}</title>
  <defs>
    <radialGradient id="orb" cx="0.38" cy="0.28" r="0.92">
      <stop offset="0" stop-color="#58534b"/>
      <stop offset="0.5" stop-color="#2a2724"/>
      <stop offset="1" stop-color="#0f0e0d"/>
    </radialGradient>
    <radialGradient id="glow" cx="0.5" cy="0.46" r="0.56">
      <stop offset="0" stop-color="#f4eee2" stop-opacity="0.2"/>
      <stop offset="1" stop-color="#f4eee2" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="ember" cx="0.5" cy="1.04" r="0.6">
      <stop offset="0" stop-color="${EMBER}" stop-opacity="0.3"/>
      <stop offset="1" stop-color="${EMBER}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity="0.24"/>
      <stop offset="0.3" stop-color="#fff" stop-opacity="0.04"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.55"/>
    </linearGradient>
    <clipPath id="clip"><circle cx="512" cy="512" r="512"/></clipPath>
  </defs>
  <g clip-path="url(#clip)">
    <rect width="1024" height="1024" fill="url(#orb)"/>
    <rect width="1024" height="1024" fill="url(#glow)"/>
    <rect width="1024" height="1024" fill="url(#ember)"/>
  </g>${
    small
      ? ""
      : `
  <circle cx="512" cy="512" r="512" fill="none" stroke="url(#rim)" stroke-width="6" clip-path="url(#clip)"/>`
  }${mark}
</svg>
`;
}

// Self-contained ink bloom for <img> use on light surfaces (currentColor does not reach into an <img>).
function inkMark() {
  const b = BRANDS.liberty;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <title>Liberty</title>
  <defs>
    <linearGradient id="ink" gradientUnits="userSpaceOnUse" x1="32" y1="4" x2="32" y2="60">
      <stop offset="0" stop-color="#34312d"/>
      <stop offset="1" stop-color="#0b0a09"/>
    </linearGradient>
    <mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
      <g fill="#fff">
    ${petals(b)}
      </g>
    </mask>
  </defs>
  <rect width="64" height="64" fill="url(#ink)" mask="url(#m)"/>
</svg>
`;
}

// ---------------------------------------------------------------- ICO (PNG-compressed entries)
function ico(entries) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  let offset = 6 + 16 * entries.length;
  const dirs = [];
  for (const { size, png } of entries) {
    const d = Buffer.alloc(16);
    d.writeUInt8(size >= 256 ? 0 : size, 0);
    d.writeUInt8(size >= 256 ? 0 : size, 1);
    d.writeUInt16LE(1, 4);
    d.writeUInt16LE(32, 6);
    d.writeUInt32LE(png.length, 8);
    d.writeUInt32LE(offset, 12);
    offset += png.length;
    dirs.push(d);
  }
  return Buffer.concat([head, ...dirs, ...entries.map((e) => e.png)]);
}

// ---------------------------------------------------------------- write everything
const out = (p) => join(root, p);
const ds = "packages/ds/src/assets/brand";
const brand = "assets/brand";
const exp = `${brand}/exports`;
await mkdir(out(exp), { recursive: true });
await mkdir(out(ds), { recursive: true });

const write = (p, data) => writeFile(out(p), data);

const svgs = {
  "liberty-mark-mono.svg": monoMark("liberty"),
  "liber-mark-mono.svg": monoMark("liber"),
  "liberty-app-icon.svg": appIcon("liberty"),
  "liber-app-icon.svg": appIcon("liber"),
  "liber-avatar.svg": avatar(),
};
for (const [name, svg] of Object.entries(svgs)) await write(`${brand}/${name}`, svg);

// packages/ds: the two flat marks, plus the ink bloom its <Mark faceted /> loads as an <img>.
await write(`${ds}/liberty-mark-mono.svg`, svgs["liberty-mark-mono.svg"]);
await write(`${ds}/liber-mark-mono.svg`, svgs["liber-mark-mono.svg"]);
await write(`${ds}/liberty-mark-ink.svg`, inkMark());
await write(`${ds}/liberty-mark-faceted.svg`, inkMark()); // legacy name mark.tsx still imports

await write("apps/playground/public/favicon.svg", appIcon("liberty", "small"));

const browser = await chromium.launch({ channel: "chrome" });
async function png(svg, size) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(
    `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  const buf = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
  return buf;
}

const SIZES = [16, 32, 48, 64, 180, 256, 512, 1024];
const icoBuf = {};
for (const brandName of ["liberty", "liber"]) {
  icoBuf[brandName] = [];
  for (const size of SIZES) {
    const buf = await png(appIcon(brandName, size <= 48 ? "small" : "full"), size);
    await write(`${exp}/${brandName}-icon-${size}.png`, buf);
    if ([16, 32, 48, 256].includes(size)) icoBuf[brandName].push({ size, png: buf });
  }
  await write(`${exp}/${brandName}.ico`, ico(icoBuf[brandName]));
}
for (const size of [64, 128, 512]) {
  await write(`${exp}/liber-avatar-${size}.png`, await png(avatar(size <= 128 ? "small" : "full"), size));
}
// iOS rounds the corners itself, so the touch icon is an opaque full-bleed square.
await write("apps/playground/public/apple-touch-icon.png", await png(appIcon("liberty", "bleed"), 180));

await browser.close();
console.log("brand assets written");
