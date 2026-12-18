#!/usr/bin/env node
// Claude Code PreToolUse hook for the Bash tool.
// Reads the tool call as JSON on stdin. Exit 2 blocks the call and sends stderr to the model.
// Exit 1 reports a hook failure to the user without blocking.
import fs from 'node:fs';

const RULES = [
  { test: /\bgit\s+reset\s+--hard\b/, why: 'git reset --hard discards uncommitted work.' },
  { test: /\bgit\s+clean\b[^;&|\n]*\s-[a-zA-Z]*f/, why: 'git clean -f deletes untracked files.' },
  { test: /\bgit\s+push\b[^;&|\n]*\s(--force(-with-lease)?|-f)(\s|$)/, why: 'A force push rewrites shared history.' },
  { test: /\bgit\s+(checkout\s+--\s|restore\b|stash\b)/, why: 'This can discard or hide uncommitted work, including other agents\u2019.' },
  { test: /\bgit\s+add\s+(-A\b|--all\b|\.(\s|$))/, why: 'Staging everything stages other changes in a shared worktree. Stage explicit paths.' },
  { test: /\bgit\s+commit\b[^;&|\n]*\s(--all\b|-[a-zA-Z]*a)/, why: 'git commit -a stages every tracked change. Stage explicit paths.' },
];

// Remove-Item and its aliases with -Recurse and -Force. PowerShell accepts abbreviated parameters (-r, -fo).
const PS_DELETE = /\b(Remove-Item|ri|rm|del|erase|rd|rmdir)\b/i;
const PS_RECURSE = /\s-r[a-z]*(?=\s|$)/i;
const PS_FORCE = /\s-fo[a-z]*(?=\s|$)/i;
// cmd forms: rd /s, rmdir /s, del /s.
const CMD_RECURSIVE = /\b(rd|rmdir|del|erase)\s+[^;&|\n]*\/s\b/i;

function isRecursiveForce(command) {
  for (const m of command.matchAll(/\brm\s+([^;&|\n]*)/g)) {
    const args = m[1].split(/\s+/);
    const short = args.filter((a) => /^-[^-]/.test(a)).join('');
    const long = args.filter((a) => a.startsWith('--'));
    const recursive = /[rR]/.test(short) || long.includes('--recursive');
    const force = /f/.test(short) || long.includes('--force');
    if (recursive && force) return true;
  }
  return false;
}

function main() {
  let call;
  try {
    call = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch (err) {
    process.stderr.write(`guard-bash: stdin is not JSON: ${err.message}\n`);
    process.exit(1);
  }
  const command = call?.tool_input?.command;
  if (typeof command !== 'string') {
    process.stderr.write('guard-bash: tool_input.command is missing or not a string\n');
    process.exit(1);
  }

  const hit = RULES.find((r) => r.test.test(command));
  const psDelete = PS_DELETE.test(command) && PS_RECURSE.test(command) && PS_FORCE.test(command);
  const reason = hit?.why
    ?? (isRecursiveForce(command) ? 'rm -rf deletes without a trash step. Confirm the exact paths with the user first.' : null)
    ?? (psDelete || CMD_RECURSIVE.test(command) ? 'Recursive delete without a trash step. Confirm the exact paths with the user first.' : null);
  if (reason) {
    process.stderr.write(`Blocked by guard-bash: ${reason}\nCommand: ${command}\n`);
    process.exit(2);
  }
}

main();
