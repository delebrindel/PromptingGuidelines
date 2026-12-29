# PromptingGuidelines

One baseline of rules, skills, subagents, slash commands, and a Bash guard hook for Claude Code and omp. Files are written once at the repo root. `scripts/baseline.mjs` renders them into each runtime's format, and can install them globally or scaffold a project.

## Quick start

Requires Node.js. Commands run from the repo root.

```
node scripts/baseline.mjs check                  # validate the source files, writes nothing
node scripts/baseline.mjs render                 # preview into dist/claude and dist/omp
node scripts/baseline.mjs install --dry-run      # show what install would change
node scripts/baseline.mjs install                # copy into ~/.claude and ~/.omp/agent
node scripts/baseline.mjs init <project-dir>     # write AGENTS.md and CLAUDE.md for a project
node --test test/*.test.mjs                      # tests for the hook and check
```

## Layout

```
rules/core.md            shared rules, runtime-neutral
runtimes/claude.md       Claude-only rules and tool names
runtimes/omp.md          omp-only rules and tool names
skills/<name>/SKILL.md   skills read by both runtimes
agents/*.md              Claude subagents (omp uses its built-in scout, reviewer, security-reviewer)
commands/*.md            slash commands ($ARGUMENTS)
hooks/guard-bash.mjs     Claude PreToolUse hook
project/                 AGENTS.md template for init
scripts/baseline.mjs     render, install, init, check
dist/                    generated preview (gitignored)
```

Runtime-specific text goes in blocks that the renderer keeps for one runtime and drops for the other:

```
<!-- only:omp -->
omp-only text
<!-- /only -->
```

## Commands

- `render` writes `dist/claude/` and `dist/omp/`. It is a preview; nothing global changes.
- `install` renders, then copies into `~/.claude` and `~/.omp/agent`. It only writes same-named files. A differing file is backed up as `<name>.bak-<timestamp>` first. Unknown files are never removed. In `~/.claude/settings.json` it adds one `PreToolUse` entry (matcher `Bash|PowerShell`) for `hooks/guard-bash.mjs`. Other hooks and `statusLine` are left unchanged. `--dry-run` prints the plan without writing.
- `check` verifies the source files without writing anything. It fails when `rules/core.md` names a skill that does not exist, when a skill or agent lacks matching `name` and `description` frontmatter, when a hook fails `node --check`, when a rendered file keeps an `only:` marker, or when one runtime's output names the other runtime's paths or tools.
- `init` writes `AGENTS.md` from the template and `CLAUDE.md` containing `@AGENTS.md`. It fills the check, test, and build commands from `package.json` scripts, and picks the package manager from the lockfile. Anything it cannot detect is marked `<not detected>` and listed. It refuses to overwrite existing files unless `--force` is given; `--force` backs them up first.

## Editing

- Change shared text in `rules/core.md` or a skill. Put tool-specific wording in `runtimes/*.md` or in an `only:` block.
- Run `node scripts/baseline.mjs render` and check `dist/` before `install`.
- Skills and rules stay project-agnostic. Project specifics belong in the project's own `AGENTS.md`.

## Notes

- The Bash guard hook is Claude-only. omp has no hooks, so its rules are honor-only.
- The hook blocks destructive git commands (`reset --hard`, `clean -f`, force pushes, `checkout --`/`checkout .`/`checkout -f`, `branch -D`/`-f`, `push +ref`, `push --delete`, `restore`, `stash`, `add -A`, `commit -a`), recursive and wildcard deletes, `find -delete`, `DROP DATABASE`/`SCHEMA`, `TRUNCATE TABLE`, and commands that contain a literal credential. It matches the command text with regexes, so it misses other spellings (for example a quoted `git -C "my repo"`) and can block benign text.
- The credential check reads only the command string. A secret written to a file first and then read by the command is not caught. Its patterns can also block benign text such as `token_count=12345678`.
- `install` backs up any differing file before replacing it and never removes unknown files. Run `--dry-run` first.
