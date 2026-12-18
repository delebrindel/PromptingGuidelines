# PromptingGuidelines

One baseline of rules, skills, subagents, slash commands, and a Bash guard hook for Claude Code and omp. Files are written once in `baseline/`. `scripts/baseline.mjs` renders them into each runtime's format, and can install them globally or scaffold a project.

## Quick start

Requires Node.js. Commands run from the repo root.

```
node scripts/baseline.mjs check                  # validate baseline/, writes nothing
node scripts/baseline.mjs render                 # preview into dist/claude and dist/omp
node scripts/baseline.mjs install --dry-run      # show what install would change
node scripts/baseline.mjs install                # copy into ~/.claude and ~/.omp/agent
node scripts/baseline.mjs init <project-dir>     # write AGENTS.md and CLAUDE.md for a project
```

`install` backs up any differing file as `<name>.bak-<timestamp>` before replacing it. It never removes unknown files. Run `--dry-run` first.

## Layout

```
baseline/
  rules/core.md            shared rules, runtime-neutral
  runtimes/claude.md       Claude-only rules and tool names
  runtimes/omp.md          omp-only rules and tool names
  skills/<name>/SKILL.md   skills read by both runtimes
  agents/*.md              Claude subagents
  commands/*.md            slash commands
  hooks/guard-bash.mjs     Claude PreToolUse hook
  project/                 AGENTS.md template for init
scripts/baseline.mjs       render, install, init, check
dist/                      generated preview (gitignored)
```

## Notes

- The Bash guard hook is Claude-only. omp has no hooks, so its rules are honor-only.
- The hook blocks destructive git commands, `rm -rf`, and commands that contain a literal credential.
- Skills and rules are project-agnostic. Project-specific rules go in the project's own `AGENTS.md`.

Full details, including the `only:` block syntax and each command's behavior: [baseline/README.md](baseline/README.md).
