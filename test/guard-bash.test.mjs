import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const hook = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'guard-bash.mjs');

function run(command) {
  return spawnSync(process.execPath, [hook], { input: JSON.stringify({ tool_input: { command } }), encoding: 'utf8' });
}

function runRaw(input) {
  return spawnSync(process.execPath, [hook], { input, encoding: 'utf8' });
}

// Secret-shaped values are assembled at runtime so this file holds no key-shaped literal.
const API_KEY = 'sk-' + 'ant-' + 'a'.repeat(30);
const GITHUB_TOKEN = 'gh' + 'p_' + 'A'.repeat(36);
const AWS_KEY = 'AK' + 'IA' + 'B'.repeat(16);
const PASSWORD = 'hunter2' + 'hunter2';
const BEARER = 'abcdefghijklmnopqrstuvwx';

describe('guard-bash allows', () => {
  for (const command of [
    'git status',
    'git commit -m "docs: update"',
    'git push origin main',
    'rm notes.txt',
    'curl -H "Authorization: Bearer $GITHUB_TOKEN" https://api.example.com',
    'node tool.mjs --token "$API_TOKEN"',
    'echo password=$DB_PASSWORD',
    'git -C repo status',
    'git checkout -b feature',
    'git checkout main',
    'git branch -d feature',
    'git push origin HEAD:main',
    'rm -f notes.txt',
    'find . -name "*.tmp" -print',
  ]) {
    it(command, () => assert.equal(run(command).status, 0));
  }
});

describe('guard-bash blocks destructive commands', () => {
  for (const command of [
    'git reset --hard HEAD~1',
    'git push --force origin main',
    'git add -A',
    'git commit -a -m "x"',
    'rm -rf build',
    'Remove-Item -Recurse -Force .\\dist',
    'rd /s /q build',
    'git -C repo reset --hard',
    'git checkout .',
    'git checkout -- .',
    'git checkout HEAD -- src/a.js',
    'git checkout -f main',
    'git branch -D feature',
    'git branch -f main HEAD~1',
    'git push origin +main',
    'git push origin :feature',
    'git push --delete origin feature',
    'find . -name "*.tmp" -delete',
    'rm -r build',
    'rm *.log',
    'del build\\*.log',
    'Remove-Item .\\dist -Recurse',
    'DROP DATABASE prod;',
    'TRUNCATE TABLE users;',
  ]) {
    it(command, () => assert.equal(run(command).status, 2));
  }
});

describe('guard-bash blocks literal credentials without echoing them', () => {
  const cases = [
    ['an API key', `echo ${API_KEY}`, API_KEY],
    ['a GitHub token', `echo ${GITHUB_TOKEN}`, GITHUB_TOKEN],
    ['an AWS access key ID', `echo ${AWS_KEY}`, AWS_KEY],
    ['a bearer token', `curl -H "Authorization: Bearer ${BEARER}" https://api.example.com`, BEARER],
    ['a value assigned to a credential-like name', `DB_PASSWORD=${PASSWORD} ./deploy.sh`, PASSWORD],
    ['a credential passed as a flag value', `node tool.mjs --password ${PASSWORD}`, PASSWORD],
  ];
  for (const [label, command, secret] of cases) {
    it(label, () => {
      const result = run(command);
      assert.equal(result.status, 2);
      assert.ok(!result.stderr.includes(secret), 'stderr must not echo the secret');
      assert.ok(!result.stderr.includes(command), 'stderr must not echo the command');
    });
  }
});

describe('guard-bash hook failures', () => {
  it('exits 1 when stdin is not JSON', () => {
    assert.equal(runRaw('not json').status, 1);
  });

  it('exits 1 when tool_input.command is missing', () => {
    assert.equal(runRaw(JSON.stringify({ tool_input: {} })).status, 1);
  });
});
