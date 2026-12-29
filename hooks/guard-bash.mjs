#!/usr/bin/env node
// Claude Code PreToolUse hook for the Bash tool.
// Reads the tool call as JSON on stdin. Exit 2 blocks the call and sends stderr to the model.
// Exit 1 reports a hook failure to the user without blocking.
import fs from 'node:fs';

// Literal credentials in a command line end up in the transcript and shell history. This blocks them without echoing the command.
// A value that starts with $, %, <, or ` is treated as a variable or placeholder, not a literal.
const SECRETS = [
  { test: /\bsk-(ant-)?[A-Za-z0-9_-]{20,}/, kind: 'an API key (sk- prefix)' },
  { test: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/, kind: 'a GitHub token' },
  { test: /\bgithub_pat_[A-Za-z0-9_]{60,}/, kind: 'a GitHub token' },
  { test: /\bAKIA[0-9A-Z]{16}\b/, kind: 'an AWS access key ID' },
  { test: /\bAIza[0-9A-Za-z_-]{35}\b/, kind: 'a Google API key' },
  { test: /\bxox[abprs]-[A-Za-z0-9-]{10,}/, kind: 'a Slack token' },
  { test: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, kind: 'a private key' },
  { test: /\bBearer\s+(?!["']?[$%<`{])[A-Za-z0-9._~+/=-]{20,}/i, kind: 'a bearer token' },
  { test: /\b[A-Za-z_]*(password|passwd|secret|token|api[_-]?key|access[_-]?key)[A-Za-z_]*\s*[=:]\s*(?!["']?[$%<`{])[^\s"';&|]{8,}/i, kind: 'a value assigned to a credential-like name' },
  { test: /--(password|passwd|token|secret|api-key|apikey|access-key)[= ]+(?!["']?[$%<`{])[^\s"';&|]{8,}/i, kind: 'a credential passed as a flag value' },
];

// Git global options (-C <path>, -c key=value, --no-pager) can sit between `git` and the subcommand.
const GIT = String.raw`\bgit(?:\s+(?:-C|-c)\s+\S+|\s+--[\w-]+(?:=\S+)?)*\s+`;
const RULES = [
  { test: new RegExp(GIT + String.raw`reset\s+--hard\b`), why: 'git reset --hard discards uncommitted work.' },
  { test: new RegExp(GIT + String.raw`clean\b[^;&|\n]*\s-[a-zA-Z]*f`), why: 'git clean -f deletes untracked files.' },
  { test: new RegExp(GIT + String.raw`push\b[^;&|\n]*\s(--force(-with-lease)?|-f)(\s|$)`), why: 'A force push rewrites shared history.' },
  { test: new RegExp(GIT + String.raw`push\b[^;&|\n]*(\s\+\S|\s--delete\b|\s-d\b|\s:\S)`), why: 'A +ref refspec forces the push. --delete and :ref remove a remote branch. Both need approval.' },
  { test: new RegExp(GIT + String.raw`checkout\b[^;&|\n]*(\s--(\s|$)|\s\.(\s|$)|\s-f\b|\s--force\b)`), why: 'checkout --, checkout ., and checkout -f overwrite uncommitted changes.' },
  { test: new RegExp(GIT + String.raw`branch\b[^;&|\n]*(\s-[a-zA-Z]*D\b|\s-f\b|\s--force\b)`), why: 'branch -D or -f can delete or move a branch and orphan its commits. Use -d, which refuses unmerged branches.' },
  { test: new RegExp(GIT + String.raw`(restore|stash)\b`), why: 'This can discard or hide uncommitted work, including other agents\u2019.' },
  { test: new RegExp(GIT + String.raw`add\s+(-A\b|--all\b|\.(\s|$))`), why: 'Staging everything stages other changes in a shared worktree. Stage explicit paths.' },
  { test: new RegExp(GIT + String.raw`commit\b[^;&|\n]*\s(--all\b|-[a-zA-Z]*a)`), why: 'git commit -a stages every tracked change. Stage explicit paths.' },
  { test: /\bfind\b[^;&|\n]*\s-delete\b/, why: 'find -delete removes every match with no trash step.' },
  { test: /(^|[\s;&|])(rm|del|erase|Remove-Item|ri)\s+[^;&|\n]*\*/i, why: 'A wildcard delete removes every match with no trash step. List the matches and confirm them first.' },
  { test: /\bDROP\s+(DATABASE|SCHEMA)\b|\bTRUNCATE\s+TABLE\b/i, why: 'Dropping a database or schema, or truncating a table, deletes data with no undo.' },
];

// Remove-Item and its aliases with -Recurse. PowerShell accepts abbreviated parameters (-r).
const PS_DELETE = /\b(Remove-Item|ri|rm|del|erase|rd|rmdir)\b/i;
const PS_RECURSE = /\s-r[a-z]*(?=\s|$)/i;
// cmd forms: rd /s, rmdir /s, del /s.
const CMD_RECURSIVE = /\b(rd|rmdir|del|erase)\s+[^;&|\n]*\/s\b/i;

// Recursive delete is blocked with or without -f: either form removes whole trees.
function isRecursiveRm(command) {
  for (const m of command.matchAll(/\brm\s+([^;&|\n]*)/g)) {
    const args = m[1].split(/\s+/);
    const short = args.filter((a) => /^-[^-]/.test(a)).join('');
    const long = args.filter((a) => a.startsWith('--'));
    if (/[rR]/.test(short) || long.includes('--recursive')) return true;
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

  const secret = SECRETS.find((s) => s.test.test(command));
  if (secret) {
    process.stderr.write(`Blocked by guard-bash: the command contains ${secret.kind}. Pass the value through an environment variable set outside the command, and do not repeat it. Treat any value already exposed as leaked and recommend rotation.\n`);
    process.exit(2);
  }

  const hit = RULES.find((r) => r.test.test(command));
  const recursive = isRecursiveRm(command) || (PS_DELETE.test(command) && PS_RECURSE.test(command)) || CMD_RECURSIVE.test(command);
  const reason = hit?.why ?? (recursive ? 'Recursive delete without a trash step. Confirm the exact paths with the user first.' : null);
  if (reason) {
    process.stderr.write(`Blocked by guard-bash: ${reason}\nCommand: ${command}\n`);
    process.exit(2);
  }
}

main();
