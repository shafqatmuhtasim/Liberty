import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BWRAP_CANDIDATES, PRLIMIT_CANDIDATES } from '../workspace/host';
import { loadWorkspaceConfig } from '../workspace';

const read = (name: string) => readFileSync(resolve(__dirname, '../../../../deploy/workspace', name), 'utf8');
const provision = read('provision.sh');
const verify = read('verify.sh');

describe('deploy/workspace', () => {
  it('uses the tool locations, versions and setting names the server checks', () => {
    for (const path of [...BWRAP_CANDIDATES.slice(0, 1), ...PRLIMIT_CANDIDATES]) expect(provision).toContain(path);
    expect(provision).toContain('MIN_BWRAP="0.8.0"');
    expect(provision).toMatch(/-ge 24/);
    for (const name of ['LIBERTY_WORKSPACE_ROOT', 'LIBERTY_WORKSPACE_NODE', 'LIBERTY_WORKSPACE_BROWSER']) {
      expect(provision).toContain(name);
      expect(loadWorkspaceConfig({ LIBERTY_WORKSPACE: '1', LIBERTY_WORKSPACE_ROOT: '/r', [name]: 'relative' }).problems.join()).toMatch(name === 'LIBERTY_WORKSPACE_ROOT' ? /must be an absolute path/ : new RegExp(name));
    }
  });

  it('keeps the staging area out of the app, data and backup directories', () => {
    const root = /^ROOT_DIR=(.+)$/m.exec(provision)?.[1] ?? '';
    expect(root).toBe('/home/liberty/workspace');
    for (const other of ['/home/liberty/app', '/home/liberty/data', '/home/liberty/backups']) expect(root.startsWith(other)).toBe(false);
  });

  it('never switches the feature on by itself', () => {
    expect(provision).not.toMatch(/LIBERTY_WORKSPACE[ =]+1/);
    expect(provision).not.toMatch(/add_setting LIBERTY_WORKSPACE /);
    expect(provision).toContain('the feature is still off');
  });

  it('only enables after a passing self-test on a host confirmed disposable', () => {
    const enable = /enable\)([\s\S]*?);;/.exec(verify)?.[1] ?? '';
    expect(enable.indexOf('need_disposable')).toBeGreaterThanOrEqual(0);
    expect(enable.indexOf('selftest')).toBeLessThan(enable.indexOf('set_flag 1'));
    expect(enable).toMatch(/run_cli selftest \|\| die/);
    expect(/selftest\) need_disposable/.test(verify)).toBe(true);
    expect(verify).toMatch(/disable\) set_flag 0/);
  });

  it('checks a browser archive before unpacking it and refuses unsafe paths', () => {
    expect(provision.indexOf('sha256sum --check')).toBeLessThan(provision.indexOf('tar -xf'));
    expect(provision).toContain('archive has unsafe paths');
    expect(provision).not.toMatch(/\b(curl|wget)\b/);
  });

  it('runs the service user, not root, and the sandbox as the only namespace exception', () => {
    expect(verify).toContain('runuser -u liberty');
    expect(read('bwrap-liberty.apparmor')).toContain('profile bwrap-liberty /usr/bin/bwrap');
    expect(read('liberty-workspace.conf')).not.toMatch(/^\s*(User|Group)=/m);
    expect(read('liberty-workspace.conf')).toContain('TasksMax=');
  });
});
