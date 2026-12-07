#!/usr/bin/env node
// Mechanical boundary enforcement for the workspace. Usage: node scripts/check-dag.mjs [--root <dir>]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootFlag = process.argv.indexOf('--root');
const ROOT = resolve(rootFlag > -1 ? process.argv[rootFlag + 1] : join(dirname(fileURLToPath(import.meta.url)), '..'));
const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const RUNTIME_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'];
const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
const BUILTINS = new Set(builtinModules);

const errors = [];
const fail = (where, message) => errors.push(`${where}: ${message}`);
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const rel = (path) => relative(ROOT, path).split(sep).join('/');

const dag = readJson(join(ROOT, 'dag.json'));
const nodes = dag.nodes;

for (const [name, node] of Object.entries(nodes)) {
  for (const dep of node.deps) if (!nodes[dep]) fail('dag.json', `${name} depends on unknown node ${dep}`);
}
const visiting = new Set();
const done = new Set();
const visit = (name, path) => {
  if (done.has(name)) return;
  if (visiting.has(name)) return fail('dag.json', `cycle ${[...path, name].join(' → ')}`);
  visiting.add(name);
  for (const dep of nodes[name]?.deps ?? []) visit(dep, [...path, name]);
  visiting.delete(name);
  done.add(name);
};
for (const name of Object.keys(nodes)) visit(name, []);

function workspaceGlobs() {
  const yaml = readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf8');
  return [...yaml.matchAll(/^\s*-\s*['"]?([^'"\n#]+?)['"]?\s*$/gm)].map((m) => m[1]);
}

function packageDirs(glob) {
  const recursive = glob.endsWith('/**');
  const base = join(ROOT, glob.replace(/\/\*\*?$/, ''));
  if (!existsSync(base)) return [];
  const out = [];
  const walk = (dir, depth) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const child = join(dir, entry.name);
      if (existsSync(join(child, 'package.json'))) out.push(child);
      else if (recursive && depth < 4) walk(child, depth + 1);
    }
  };
  walk(base, 0);
  return out;
}

const matchesPackage = (pattern, name) => (pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : pattern === name);
const nodeOfName = (name) => Object.entries(nodes).find(([, n]) => matchesPackage(n.package, name))?.[0];

const workspace = new Map();
for (const dir of workspaceGlobs().flatMap(packageDirs)) {
  const pkg = readJson(join(dir, 'package.json'));
  const where = rel(join(dir, 'package.json'));
  const node = nodeOfName(pkg.name);
  if (!node) {
    fail(where, `${pkg.name} is not a node in dag.json`);
    continue;
  }
  const expectedDir = nodes[node].dir;
  if (rel(dir) !== expectedDir && !rel(dir).startsWith(`${expectedDir}/`)) fail(where, `${pkg.name} must live under ${expectedDir}`);
  workspace.set(pkg.name, { dir, pkg, node, where });
}

const isWorkspaceSpec = (spec) => typeof spec === 'string' && spec.startsWith('workspace:');
const declared = (pkg, fields = DEP_FIELDS) => fields.flatMap((field) => Object.entries(pkg[field] ?? {}));
const exportKeys = (pkg) => (typeof pkg.exports === 'string' ? ['.'] : Object.keys(pkg.exports ?? {}));

for (const { pkg, node, where } of workspace.values()) {
  const spec = nodes[node];
  for (const [dep, version] of declared(pkg)) {
    const target = workspace.get(dep);
    const targetNode = target?.node ?? (isWorkspaceSpec(version) ? nodeOfName(dep) : undefined);
    if (isWorkspaceSpec(version) && !target) fail(where, `${dep} uses the workspace protocol but is not a workspace package`);
    if (targetNode && !spec.deps.includes(targetNode)) fail(where, `${node} may not depend on ${targetNode} (${dep}); dag.json allows [${spec.deps.join(', ')}]`);
    const onlyIn = dag.onlyIn[dep];
    if (onlyIn && !onlyIn.includes(node)) fail(where, `${dep} may only be a dependency of [${onlyIn.join(', ')}]`);
    if (spec.pure && dag.forbiddenInPure.packages.includes(dep)) fail(where, `pure package ${node} may not depend on ${dep}`);
  }
  if (spec.pure) {
    for (const [dep] of declared(pkg, RUNTIME_FIELDS)) {
      if (!workspace.has(dep) && !spec.externalDeps.includes(dep)) fail(where, `pure package ${node} may only take runtime deps [${spec.externalDeps.join(', ')}], not ${dep}`);
    }
  }
  if (spec.app) continue;
  if (pkg.exports === undefined) fail(where, 'package.json#exports is required so internals stay private');
  if (pkg.main !== undefined || pkg.module !== undefined) fail(where, 'use package.json#exports, not main/module');
  for (const key of exportKeys(pkg)) {
    if (key.includes('*')) fail(where, `exports key ${key} is a wildcard; list each public entrypoint`);
    else if (!spec.exports.includes(key)) fail(where, `exports key ${key} is not allowed; dag.json allows [${spec.exports.join(', ')}]`);
  }
}

function sourceFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
      const path = join(d, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (SOURCE.test(entry.name) && statSync(path).size < 2_000_000) out.push(path);
    }
  };
  walk(dir);
  return out;
}

const stripComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
const SPEC = String.raw`['"]([@\w.~/:][^'"\s,]*)['"]`;
const SPECIFIERS = [String.raw`\bfrom\s*${SPEC}`, String.raw`\bimport\s*\(\s*${SPEC}\s*\)`, String.raw`^\s*import\s*${SPEC}`, String.raw`\brequire\s*\(\s*${SPEC}\s*\)`].map(
  (r) => new RegExp(r, 'gm'),
);
const packageOf = (specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
const isTestFile = (path) => /[\\/]__tests__[\\/]|\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path);
const globalUse = (name) => new RegExp(`(?<![\\w$.])${name}\\s*[.(\\[]`);
const sealed = Object.entries(dag.sealed).map(([name, allowed]) => ({ name, allowed, re: new RegExp(`\\b${name}\\b`) }));

for (const { dir, pkg, node } of workspace.values()) {
  const spec = nodes[node];
  const own = new Set([pkg.name, ...declared(pkg).map(([dep]) => dep)]);
  for (const file of sourceFiles(dir)) {
    const where = rel(file);
    const code = stripComments(readFileSync(file, 'utf8'));
    for (const re of SPECIFIERS) {
      for (const [, withQuery] of code.matchAll(re)) {
        const specifier = withQuery.replace(/\?.*$/, '');
        if (specifier.startsWith('.')) {
          const target = resolve(dirname(file), specifier);
          if (target !== dir && !target.startsWith(dir + sep)) fail(where, `relative import ${specifier} reaches outside ${pkg.name}`);
          continue;
        }
        const name = packageOf(specifier);
        const builtin = specifier.startsWith('node:') || BUILTINS.has(name);
        if (builtin) {
          if (spec.pure) fail(where, `pure package ${node} may not import ${specifier}`);
          continue;
        }
        if (!own.has(name)) fail(where, `imports ${name} without declaring it in package.json`);
        const target = workspace.get(name);
        if (!target || name === pkg.name) continue;
        const subpath = specifier === name ? '.' : `.${specifier.slice(name.length)}`;
        if (!exportKeys(target.pkg).includes(subpath)) fail(where, `${specifier} is not in ${name}'s exports`);
        const only = spec.importOnly?.[target.node];
        if (only && !only.includes(subpath)) fail(where, `${node} may import only [${only.join(', ')}] from ${name}`);
      }
    }
    if (spec.pure && !isTestFile(file)) {
      for (const g of dag.forbiddenInPure.globals) if (globalUse(g).test(code)) fail(where, `pure package ${node} may not use ${g}`);
    }
    for (const s of sealed) {
      if (!s.allowed.includes(node) && s.re.test(code)) fail(where, `${s.name} is sealed to [${s.allowed.join(', ')}]`);
    }
  }
}

if (errors.length > 0) {
  console.error(`check-dag: ${errors.length} violation${errors.length === 1 ? '' : 's'}\n${errors.map((e) => `  ✗ ${e}`).join('\n')}`);
  process.exit(1);
}
const present = new Set([...workspace.values()].map((w) => w.node));
console.log(`check-dag: ok · ${workspace.size} packages on ${present.size}/${Object.keys(nodes).length} dag nodes [${[...present].join(', ')}]`);
