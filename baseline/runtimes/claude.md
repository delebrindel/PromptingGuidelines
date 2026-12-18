## Claude Code

- Skills: `~/.claude/skills/<name>/SKILL.md`. Read the file with the Read tool.
- Subagents in `~/.claude/agents/`: `scout` (read-only research), `reviewer` (read-only diff review), `security-reviewer` (read-only security review). Use `scout` for unfamiliar subsystems so the main context keeps the decision.
- Slash commands in `~/.claude/commands/`: `/review`, `/verify`, `/standup`, `/cleanup`.
- Use Edit for existing files. Use Write only for new files or full replacements.
- Plan mode is available for risky multi-file changes.
- Hook `guard-bash` blocks `git reset --hard`, forced push, `git clean -f`, `git checkout --`, `git restore`, `git stash`, `git add -A` / `git add .`, `git commit -a`, and `rm -rf`. It does not block plain `git add <path>` or `git commit`; the commit rules above govern those.
