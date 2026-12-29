import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_DIRS = ['agents', 'commands', 'hooks', 'project', 'rules', 'runtimes', 'skills'];

function runCheck(root) {
  return spawnSync(process.execPath, [path.join(root, 'scripts', 'baseline.mjs'), 'check'], { encoding: 'utf8' });
}

// Copies the sources into a temp root, applies one fault, and runs check there.
function checkWithFault(mutate) {
  const root = mkdtempSync(path.join(tmpdir(), 'baseline-check-'));
  try {
    cpSync(path.join(repo, 'scripts'), path.join(root, 'scripts'), { recursive: true });
    for (const dir of CONTENT_DIRS) cpSync(path.join(repo, dir), path.join(root, dir), { recursive: true });
    mutate(root);
    return runCheck(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('check on the repo', () => {
  it('passes on the committed sources', () => {
    const result = runCheck(repo);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'check ok');
  });
});

describe('check reports planted faults', () => {
  it('names a skill that core.md lists but does not exist', () => {
    const result = checkWithFault((root) => {
      appendFileSync(path.join(root, 'rules', 'core.md'), '\n- `no-such-skill`: planted\n');
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /names skill "no-such-skill" but skills\/no-such-skill\/ does not exist/);
  });

  it('flags a skill whose SKILL.md has no frontmatter', () => {
    const result = checkWithFault((root) => {
      writeFileSync(path.join(root, 'skills', 'scratch-cleanup', 'SKILL.md'), '# no frontmatter\n');
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /skills\/scratch-cleanup\/SKILL\.md needs frontmatter/);
  });

  it('flags a skill folder that rules/core.md does not list', () => {
    const result = checkWithFault((root) => {
      mkdirSync(path.join(root, 'skills', 'orphan-skill'));
      writeFileSync(path.join(root, 'skills', 'orphan-skill', 'SKILL.md'), '---\nname: orphan-skill\ndescription: planted\n---\n');
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /skills\/orphan-skill\/ is not listed under "## Skills" in rules\/core\.md/);
  });

  it('flags an agent whose name does not match its filename', () => {
    const result = checkWithFault((root) => {
      writeFileSync(path.join(root, 'agents', 'bogus.md'), '---\nname: other\ndescription: planted\n---\n');
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /agents\/bogus\.md needs frontmatter/);
  });

  it('flags a hook that fails node --check', () => {
    const result = checkWithFault((root) => {
      writeFileSync(path.join(root, 'hooks', 'broken.mjs'), 'const = ;\n');
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /hooks\/broken\.mjs fails node --check/);
  });

  it('flags a Claude-only identifier leaking into omp output', () => {
    const result = checkWithFault((root) => {
      appendFileSync(path.join(root, 'runtimes', 'omp.md'), '\nSee .claude/settings.json\n');
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /omp: .* contains "\.claude"/);
  });
});
