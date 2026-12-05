// Inlines sources, fonts and icons into one self-contained file: `node build.mjs`.
// `node build.mjs --embed <file>` also writes a fixed-size version for embedding in a frame.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const text = (path) => readFileSync(join(root, path), 'utf8');

const css = ['src/styles.css', 'src/variants.css'].map(text).join('\n')
  .replace(/url\(__([a-z-]+)__\)/g, (_, name) => `url(data:font/woff2;base64,${readFileSync(join(root, `assets/${name}.woff2`)).toString('base64')})`);

const js = ['core', 'scene', 'data', 'parts', 'rooms', 'v-horizon', 'v-companion', 'v-world', 'overlays', 'app']
  .map((name) => text(`src/${name}.js`)).join('\n')
  .replace('__ICONS__', () => text('assets/icons.json'));

const backgrounds = (dir) => Object.fromEntries(readdirSync(join(root, dir)).filter((f) => f.endsWith('.webp')).map((f) => {
  const id = f.slice(0, -5);
  const uri = (file, type) => `data:image/${type};base64,${readFileSync(join(root, dir, file)).toString('base64')}`;
  return [id, { src: uri(f, 'webp'), blur: uri(`${id}.blur.jpg`, 'jpeg') }];
}));

function build({ embed }) {
  const page = embed ? '' : 'html,body{margin:0}body{background:#ebebea;overflow:hidden}';
  const pictures = `const BACKGROUNDS = ${JSON.stringify(backgrounds(embed ? 'assets/bg-embed' : 'assets/bg'))};`;
  const script = `(() => {\n'use strict';\n${embed ? 'window.__EMBED = true;\n' : ''}${pictures}\n${js}\n})();`;
  return text('src/template.html')
    .replace('/*__PAGE__*/', () => page)
    .replace('/*__CSS__*/', () => css)
    .replace('/*__PICKER__*/', () => text('src/picker.css'))
    .replace('/*__JS__*/', () => script);
}

const out = join(root, 'index.html');
writeFileSync(out, build({ embed: false }));
console.log('wrote', out, Buffer.byteLength(readFileSync(out)), 'bytes');

const flag = process.argv.indexOf('--embed');
if (flag > -1) {
  const target = resolve(process.argv[flag + 1]);
  writeFileSync(target, build({ embed: true }));
  console.log('wrote', target, Buffer.byteLength(readFileSync(target)), 'bytes');
}
