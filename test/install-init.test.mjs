import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_DIRS = ['agents', 'commands', 'hooks', 'project', 'rules', 'runtimes', 'skills'];

// install writes dist/ inside its root, and init writes into the target project. Each test gets a copy of the
// sources, a fake home, and an empty project, so nothing outside the temp directories changes.
let root;
let home;
let project;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'baseline-root-'));
  cpSync(path.join(repo, 'scripts'), path.join(root, 'scripts'), { recursive: true });
  for (const dir of CONTENT_DIRS) cpSync(path.join(repo, dir), path.join(root, dir), { recursive: true });
  home = mkdtempSync(path.join(tmpdir(), 'baseline-home-'));
  project = mkdtempSync(path.join(tmpdir(), 'baseline-project-'));
});

afterEach(() => {
  for (const dir of [root, home, project]) rmSync(dir, { recursive: true, force: true });
});

// os.homedir() reads HOME on POSIX and USERPROFILE on Windows, so both point at the fake home.
function baseline(args) {
  return spawnSync(process.execPath, [path.join(root, 'scripts', 'baseline.mjs'), ...args], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home },
  });
}

function writeIn(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
}

function backupsOf(dir, name) {
  return readdirSync(dir).filter((f) => f.startsWith(`${name}.bak-`));
}

describe('install', () => {
  it('--dry-run writes nothing to the home directory or dist/', () => {
    const result = baseline(['install', '--dry-run']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readdirSync(home), []);
    assert.equal(existsSync(path.join(root, 'dist')), false);
  });

  it('installs both runtimes, adds one guard hook entry, and reports same on rerun', () => {
    const first = baseline(['install']);
    assert.equal(first.status, 0, first.stderr);
    assert.ok(existsSync(path.join(home, '.claude', 'CLAUDE.md')));
    assert.ok(existsSync(path.join(home, '.claude', 'hooks', 'guard-bash.mjs')));
    assert.ok(existsSync(path.join(home, '.omp', 'agent', 'AGENTS.md')));

    const settings = JSON.parse(readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8'));
    const guards = settings.hooks.PreToolUse.filter((g) => g.hooks.some((h) => h.command.includes('guard-bash.mjs')));
    assert.equal(guards.length, 1);
    assert.equal(guards[0].matcher, 'Bash|PowerShell');

    const second = baseline(['install']);
    assert.equal(second.status, 0, second.stderr);
    assert.doesNotMatch(second.stdout, /^(create|replace|merge)/m);
    assert.doesNotMatch(second.stdout, /backup:/);
  });

  it('keeps unrelated hooks and settings, and replaces a stale guard entry', () => {
    const original = {
      statusLine: { type: 'command', command: 'echo status' },
      hooks: {
        PreToolUse: [
          { matcher: 'Edit', hooks: [{ type: 'command', command: 'echo edit-check' }] },
          { matcher: 'Bash', hooks: [{ type: 'command', command: 'node "C:/old/guard-bash.mjs"' }] },
        ],
      },
    };
    writeIn(path.join(home, '.claude'), { 'settings.json': JSON.stringify(original, null, 2) });

    const result = baseline(['install']);
    assert.equal(result.status, 0, result.stderr);

    const settings = JSON.parse(readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8'));
    assert.deepEqual(settings.statusLine, original.statusLine);
    const commands = settings.hooks.PreToolUse.flatMap((g) => g.hooks.map((h) => h.command));
    assert.ok(commands.includes('echo edit-check'));
    assert.equal(commands.filter((c) => c.includes('guard-bash.mjs')).length, 1);
    assert.ok(!commands.some((c) => c.includes('C:/old')));
    assert.equal(backupsOf(path.join(home, '.claude'), 'settings.json').length, 1);
  });

  it('backs up a differing file before replacing it', () => {
    const claudeDir = path.join(home, '.claude');
    writeIn(claudeDir, { 'CLAUDE.md': 'my own rules\n' });

    const result = baseline(['install']);
    assert.equal(result.status, 0, result.stderr);

    const backups = backupsOf(claudeDir, 'CLAUDE.md');
    assert.equal(backups.length, 1);
    assert.equal(readFileSync(path.join(claudeDir, backups[0]), 'utf8'), 'my own rules\n');
    assert.notEqual(readFileSync(path.join(claudeDir, 'CLAUDE.md'), 'utf8'), 'my own rules\n');
  });

  it('never removes files it does not manage', () => {
    writeIn(path.join(home, '.claude', 'commands'), { 'mine.md': 'keep me\n' });

    const result = baseline(['install']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(path.join(home, '.claude', 'commands', 'mine.md'), 'utf8'), 'keep me\n');
  });
});

describe('init', () => {
  it('fills commands from package.json scripts and the package manager from the lockfile', () => {
    writeIn(project, {
      'package.json': JSON.stringify({ name: 'widget', scripts: { check: 'tsc --noEmit', test: 'vitest', build: 'vite build' } }),
      'pnpm-lock.yaml': '',
    });

    const result = baseline(['init', project]);
    assert.equal(result.status, 0, result.stderr);

    const agents = readFileSync(path.join(project, 'AGENTS.md'), 'utf8');
    assert.match(agents, /^# widget$/m);
    assert.match(agents, /^- Check: `pnpm run check`$/m);
    assert.match(agents, /^- Test: `pnpm run test`$/m);
    assert.match(agents, /^- Build: `pnpm run build`$/m);
    assert.doesNotMatch(agents, /\{\{|<not detected>/);
    assert.equal(readFileSync(path.join(project, 'CLAUDE.md'), 'utf8'), '@AGENTS.md\n');
  });

  it('treats npm placeholder test scripts as undetected and lists them', () => {
    writeIn(project, {
      'package.json': JSON.stringify({ name: 'bare', scripts: { test: 'echo "Error: no test specified" && exit 1' } }),
    });

    const result = baseline(['init', project]);
    assert.equal(result.status, 0, result.stderr);

    const agents = readFileSync(path.join(project, 'AGENTS.md'), 'utf8');
    assert.match(agents, /^- Test: `<not detected>`$/m);
    assert.match(result.stdout, /fill in AGENTS\.md: CHECK_COMMAND, TEST_COMMAND, BUILD_COMMAND/);
  });

  it('refuses to overwrite existing files without --force', () => {
    writeIn(project, { 'AGENTS.md': 'mine\n' });

    const result = baseline(['init', project]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--force/);
    assert.equal(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), 'mine\n');
    assert.ok(!existsSync(path.join(project, 'CLAUDE.md')));
  });

  it('--force backs up existing files before replacing them', () => {
    writeIn(project, { 'AGENTS.md': 'mine\n' });

    const result = baseline(['init', project, '--force']);
    assert.equal(result.status, 0, result.stderr);

    const backups = backupsOf(project, 'AGENTS.md');
    assert.equal(backups.length, 1);
    assert.equal(readFileSync(path.join(project, backups[0]), 'utf8'), 'mine\n');
    assert.match(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), /^# /);
  });

  it('--dry-run writes nothing to the project', () => {
    const result = baseline(['init', project, '--dry-run']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readdirSync(project), []);
  });
});
