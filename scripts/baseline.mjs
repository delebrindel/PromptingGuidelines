#!/usr/bin/env node
// Baseline CLI. One entry point for rendering, installing, and initializing projects.
//   node scripts/baseline.mjs render
//   node scripts/baseline.mjs install [--dry-run]
//   node scripts/baseline.mjs init <project-dir> [--dry-run] [--force]
//   node scripts/baseline.mjs check
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = repo;
const dist = path.join(repo, 'dist');
const HOOK_FILE = 'guard-bash.mjs';
const HOOK_MATCHER = 'Bash|PowerShell';
const NOT_DETECTED = '<not detected>';
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

const RUNTIMES = {
  claude: {
    home: path.join(os.homedir(), '.claude'),
    rulesFile: 'CLAUDE.md',
    agents: true,
    hooks: true,
  },
  omp: {
    home: path.join(os.homedir(), '.omp', 'agent'),
    rulesFile: 'AGENTS.md',
    agents: false,
    hooks: false,
  },
};

const USAGE = `usage:
  node scripts/baseline.mjs render
  node scripts/baseline.mjs install [--dry-run]
  node scripts/baseline.mjs init <project-dir> [--dry-run] [--force]
  node scripts/baseline.mjs check`;

const FLAGS = { render: [], install: ['--dry-run'], init: ['--dry-run', '--force'], check: [] };

function fail(message) {
  console.error(`baseline: ${message}`);
  process.exit(1);
}

const [command, ...args] = process.argv.slice(2);
if (!Object.hasOwn(FLAGS, command)) fail(`unknown command\n${USAGE}`);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const positional = args.filter((a) => !a.startsWith('--'));
const badFlags = [...flags].filter((f) => !FLAGS[command].includes(f));
if (badFlags.length > 0) fail(`unknown flag for ${command}: ${badFlags.join(' ')}`);
if (command !== 'init' && positional.length > 0) fail(`${command} takes no arguments\n${USAGE}`);

function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    fail(`${file} is not valid JSON: ${err.message}`);
  }
}

// Keeps blocks marked for `runtime` and drops blocks marked for other runtimes.
function renderFor(text, runtime) {
  return text.replace(/^<!-- only:(\w+) -->\n([\s\S]*?)^<!-- \/only -->\n/gm, (_, name, body) => {
    if (!Object.hasOwn(RUNTIMES, name)) fail(`unknown runtime marker "${name}"`);
    return name === runtime ? body : '';
  });
}

function markdownOrRaw(file, runtime) {
  return file.endsWith('.md') ? renderFor(read(file), runtime) : fs.readFileSync(file);
}

function collect(runtime) {
  const cfg = RUNTIMES[runtime];
  const files = new Map();
  const rules = `${read(path.join(base, 'rules', 'core.md'))}\n${read(path.join(base, 'runtimes', `${runtime}.md`))}`;
  files.set(cfg.rulesFile, renderFor(rules, runtime));

  const skillsDir = path.join(base, 'skills');
  for (const name of fs.readdirSync(skillsDir)) {
    const dir = path.join(skillsDir, name);
    for (const file of fs.readdirSync(dir)) {
      const src = path.join(dir, file);
      if (fs.statSync(src).isFile()) files.set(`skills/${name}/${file}`, markdownOrRaw(src, runtime));
    }
  }

  const sections = [['commands', true], ['agents', cfg.agents], ['hooks', cfg.hooks]];
  for (const [dirName, enabled] of sections) {
    if (!enabled) continue;
    for (const file of fs.readdirSync(path.join(base, dirName))) {
      files.set(`${dirName}/${file}`, markdownOrRaw(path.join(base, dirName, file), runtime));
    }
  }
  return files;
}

function writeFiles(root, files) {
  for (const [rel, content] of files) {
    const target = path.join(root, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
}

// Builds every runtime's files. With writeDist, also writes dist/<runtime>/ as a preview of exactly what install would copy.
function renderAll({ writeDist }) {
  const built = new Map();
  for (const runtime of Object.keys(RUNTIMES)) {
    const files = collect(runtime);
    if (writeDist) {
      const outDir = path.join(dist, runtime);
      fs.rmSync(outDir, { recursive: true, force: true });
      writeFiles(outDir, files);
      console.log(`rendered ${files.size} files -> ${path.relative(repo, outDir)}`);
    }
    built.set(runtime, files);
  }
  return built;
}

function decide(dest, content) {
  if (!fs.existsSync(dest)) return { kind: 'create', dest, content };
  if (Buffer.compare(fs.readFileSync(dest), Buffer.from(content)) === 0) return { kind: 'same', dest };
  return { kind: 'replace', dest, content, backup: `${dest}.bak-${stamp}` };
}

// Removes only hook entries that point at this hook; adds one entry under the Bash matcher.
function mergeSettings(settings, hookCommand) {
  const next = structuredClone(settings);
  const pre = ((next.hooks ??= {}).PreToolUse ??= []);
  const kept = [];
  for (const group of pre) {
    const hooks = group.hooks ?? [];
    const others = hooks.filter((h) => !String(h.command ?? '').includes(HOOK_FILE));
    if (others.length === hooks.length) kept.push(group);
    else if (others.length > 0) kept.push({ ...group, hooks: others });
  }
  const entry = { type: 'command', command: hookCommand };
  kept.push({ matcher: HOOK_MATCHER, hooks: [entry] });
  next.hooks.PreToolUse = kept;
  return next;
}

function planSettings(file, hookPath) {
  const exists = fs.existsSync(file);
  const before = exists ? readJson(file) : {};
  const hookCommand = `node "${hookPath.replace(/\\/g, '/')}"`;
  const after = mergeSettings(before, hookCommand);
  return {
    file,
    exists,
    changed: JSON.stringify(before) !== JSON.stringify(after),
    text: `${JSON.stringify(after, null, 2)}\n`,
    backup: exists ? `${file}.bak-${stamp}` : null,
  };
}

function installRuntime(runtime, files, dryRun) {
  const cfg = RUNTIMES[runtime];
  const actions = [...files].map(([rel, content]) => ({ ...decide(path.join(cfg.home, rel), content), rel }));
  const settings = cfg.hooks ? planSettings(path.join(cfg.home, 'settings.json'), path.join(cfg.home, 'hooks', HOOK_FILE)) : null;

  for (const a of actions) {
    const suffix = a.kind === 'replace' ? `  (backup: ${a.backup})` : '';
    console.log(`${a.kind.padEnd(7)} ${a.dest}${suffix}`);
  }
  if (settings) {
    const suffix = settings.changed && settings.exists ? `  (backup: ${settings.backup})` : '';
    console.log(`${settings.changed ? 'merge  ' : 'same   '} ${settings.file}${suffix}`);
  }
  if (dryRun) return;

  for (const a of actions) {
    if (a.kind === 'same') continue;
    fs.mkdirSync(path.dirname(a.dest), { recursive: true });
    if (a.kind === 'replace') fs.copyFileSync(a.dest, a.backup);
    fs.writeFileSync(a.dest, a.content);
  }
  if (settings?.changed) {
    fs.mkdirSync(path.dirname(settings.file), { recursive: true });
    if (settings.exists) fs.copyFileSync(settings.file, settings.backup);
    fs.writeFileSync(settings.file, settings.text);
  }
}

function install(dryRun) {
  const built = renderAll({ writeDist: !dryRun });
  for (const [runtime, files] of built) installRuntime(runtime, files, dryRun);
}

function detectPackageManager(dir) {
  if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
  if (fs.existsSync(path.join(dir, 'bun.lock')) || fs.existsSync(path.join(dir, 'bun.lockb'))) return 'bun';
  return 'npm';
}

// Creates AGENTS.md from the project template and CLAUDE.md as an import of it.
function init(dirArg, dryRun, force) {
  const dir = path.resolve(dirArg);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) fail(`not a directory: ${dir}`);

  const pkgFile = path.join(dir, 'package.json');
  const pkg = fs.existsSync(pkgFile) ? readJson(pkgFile) : null;
  const pm = detectPackageManager(dir);
  const scripts = pkg?.scripts ?? {};
  // npm's placeholder test script is not a real test command.
  const scriptFor = (names) => names.find((n) => scripts[n] && !/no test specified/.test(scripts[n]));
  const commandFor = (names) => {
    const script = scriptFor(names);
    return script ? `${pm} run ${script}` : NOT_DETECTED;
  };

  const values = {
    PROJECT_NAME: pkg?.name ?? path.basename(dir),
    CHECK_COMMAND: commandFor(['check', 'typecheck', 'lint']),
    TEST_COMMAND: commandFor(['test']),
    BUILD_COMMAND: commandFor(['build']),
    LAYOUT_NOTES: '<!-- Describe the directory layout and entry points. -->',
    OUTPUT_EXPECTATIONS: '<!-- Required output format, length, and what to report at the end. Delete this line if the shared rules are enough. -->',
    PROJECT_RULES: '<!-- Project-specific rules. Delete this line if there are none. -->',
  };

  const template = read(path.join(base, 'project', 'AGENTS.md.template'));
  const agents = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!Object.hasOwn(values, key)) fail(`template placeholder has no value: ${key}`);
    return values[key];
  });
  const files = new Map([['AGENTS.md', agents], ['CLAUDE.md', '@AGENTS.md\n']]);

  const existing = [...files.keys()].filter((f) => fs.existsSync(path.join(dir, f)));
  if (existing.length > 0 && !force) fail(`${existing.join(', ')} already exist in ${dir}; pass --force to back them up and replace`);

  for (const [rel, content] of files) {
    const dest = path.join(dir, rel);
    const exists = fs.existsSync(dest);
    const backup = exists ? `${dest}.bak-${stamp}` : null;
    console.log(`${exists ? 'replace' : 'create '} ${dest}${backup ? `  (backup: ${backup})` : ''}`);
    if (dryRun) continue;
    if (exists) fs.copyFileSync(dest, backup);
    fs.writeFileSync(dest, content);
  }

  const unresolved = Object.entries(values).filter(([, v]) => v === NOT_DETECTED).map(([k]) => k);
  if (unresolved.length > 0) console.log(`fill in AGENTS.md: ${unresolved.join(', ')}`);
}

function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) return null;
  return Object.fromEntries(
    match[1].split('\n').filter((line) => line.includes(':')).map((line) => {
      const idx = line.indexOf(':');
      return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
    }),
  );
}

// Static checks on the source files. Renders in memory and writes nothing.
function checkBaseline() {
  const problems = [];
  const skillNames = fs.readdirSync(path.join(base, 'skills'));

  const core = read(path.join(base, 'rules', 'core.md'));
  const skillsStart = core.indexOf('## Skills');
  if (skillsStart < 0) {
    problems.push('rules/core.md has no "## Skills" section');
  } else {
    const listed = new Set();
    for (const [, name] of core.slice(skillsStart).matchAll(/^- `([a-z0-9-]+)`:/gm)) {
      listed.add(name);
      if (!skillNames.includes(name)) problems.push(`rules/core.md names skill "${name}" but skills/${name}/ does not exist`);
    }
    for (const name of skillNames) {
      if (!listed.has(name)) problems.push(`skills/${name}/ is not listed under "## Skills" in rules/core.md`);
    }
  }

  for (const name of skillNames) {
    const file = path.join(base, 'skills', name, 'SKILL.md');
    const meta = fs.existsSync(file) ? frontmatter(read(file)) : null;
    if (meta?.name !== name || !meta.description) problems.push(`skills/${name}/SKILL.md needs frontmatter with name "${name}" and a description`);
  }

  for (const file of fs.readdirSync(path.join(base, 'agents'))) {
    const name = file.replace(/\.md$/, '');
    const meta = frontmatter(read(path.join(base, 'agents', file)));
    if (meta?.name !== name || !meta.description) problems.push(`agents/${file} needs frontmatter with name "${name}" and a description`);
  }

  for (const file of fs.readdirSync(path.join(base, 'hooks'))) {
    const result = spawnSync(process.execPath, ['--check', path.join(base, 'hooks', file)], { encoding: 'utf8' });
    if (result.status !== 0) problems.push(`hooks/${file} fails node --check: ${result.stderr.trim()}`);
  }

  // Each runtime's output must not name the other runtime's paths or tools. Such text belongs in runtimes/*.md or an only: block.
  const identifiers = {
    claude: ['.claude', 'CLAUDE.md', 'Claude Code', 'PreToolUse', 'guard-bash', 'a11y-reviewer', 'migration-reviewer'],
    omp: ['.omp', 'AGENTS.md', 'skill://', 'xd://'],
  };
  for (const runtime of Object.keys(RUNTIMES)) {
    const foreign = Object.entries(identifiers).filter(([owner]) => owner !== runtime).flatMap(([, ids]) => ids);
    for (const [rel, content] of collect(runtime)) {
      if (/<!-- \/?only/.test(content)) problems.push(`${runtime}: ${rel} contains an unrendered only: marker`);
      for (const id of foreign) {
        if (content.includes(id)) problems.push(`${runtime}: ${rel} contains "${id}", which belongs to the other runtime`);
      }
    }
  }
  return problems;
}

function check() {
  const problems = checkBaseline();
  if (problems.length > 0) {
    for (const p of problems) console.error(`check: ${p}`);
    process.exit(1);
  }
  console.log('check ok');
}

switch (command) {
  case 'render':
    renderAll({ writeDist: true });
    break;
  case 'check':
    check();
    break;
  case 'install':
    install(flags.has('--dry-run'));
    break;
  case 'init':
    if (positional.length !== 1) fail(`init takes one project directory\n${USAGE}`);
    init(positional[0], flags.has('--dry-run'), flags.has('--force'));
    break;
}
