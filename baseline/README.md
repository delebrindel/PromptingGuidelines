# Baseline

One source for the development setup used by Claude Code and omp. Files here are written once; `scripts/baseline.mjs` renders them for each runtime.

## Layout

| Path | Purpose |
|---|---|
| `rules/core.md` | Shared rules, runtime-neutral |
| `runtimes/claude.md`, `runtimes/omp.md` | Tool names and runtime-specific rules, appended to `core.md` |
| `skills/<name>/SKILL.md` | Skills, read by both runtimes |
| `agents/*.md` | Claude subagents (omp uses its built-in `scout`, `reviewer`, `security-reviewer`) |
| `commands/*.md` | Slash commands (`$ARGUMENTS`) |
| `hooks/guard-bash.mjs` | Claude PreToolUse hook: blocks destructive git, `rm -rf`, and commands containing literal credentials |
| `project/AGENTS.md.template` | Template for `init` |

Runtime-specific text goes in blocks that the renderer keeps for one runtime and drops for the other:

```
<!-- only:omp -->
omp-only text
<!-- /only -->
```

## Commands

```
node scripts/baseline.mjs render
node scripts/baseline.mjs install [--dry-run]
node scripts/baseline.mjs init <project-dir> [--dry-run] [--force]
node scripts/baseline.mjs check
```

- `render` writes `dist/claude/` and `dist/omp/`. It is a preview; nothing global changes.
- `install` renders, then copies into `~/.claude` and `~/.omp/agent`. It only writes same-named files. A differing file is backed up as `<name>.bak-<timestamp>` first. Unknown files are never removed. In `~/.claude/settings.json` it adds one `PreToolUse` entry (matcher `Bash|PowerShell`) for `hooks/guard-bash.mjs`. Other hooks and `statusLine` are left unchanged. `--dry-run` prints the plan without writing.

- `check` verifies `baseline/` without writing anything. It fails when `core.md` names a skill that does not exist, when a skill or agent lacks matching `name` and `description` frontmatter, when a hook fails `node --check`, when a rendered file keeps an `only:` marker, or when one runtime's output names the other runtime's paths or tools.
- `init` writes `AGENTS.md` from the template and `CLAUDE.md` containing `@AGENTS.md`. It fills the check, test, and build commands from `package.json` scripts, and picks the package manager from the lockfile. Anything it cannot detect is marked `<not detected>` and listed. It refuses to overwrite existing files unless `--force` is given; `--force` backs them up first.

## Editing

- Change shared text in `rules/core.md` or a skill. Put tool-specific wording in `runtimes/*.md` or in an `only:` block.
- Run `node scripts/baseline.mjs render` and check `dist/` before `install`.
- Skills and rules stay project-agnostic. Project specifics belong in the project's `AGENTS.md`.
