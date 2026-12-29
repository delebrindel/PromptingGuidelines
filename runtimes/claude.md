## Claude Code

- Skills: `~/.claude/skills/<name>/SKILL.md`. Read the file with the Read tool.
- Subagents in `~/.claude/agents/`: `scout` (read-only research), `reviewer` (read-only diff review), `security-reviewer` (read-only security review), `a11y-reviewer` (read-only accessibility review; run after changing interactive UI), `migration-reviewer` (read-only SQL migration review; run before a migration is applied or committed), `arch-reviewer` (read-only review of layer boundaries and dependency direction; run after a change that adds imports or moves code between layers), `test-reviewer` (read-only test quality review; run after a change that adds or edits tests). Use `scout` for unfamiliar subsystems so the main context keeps the decision.
- Slash commands in `~/.claude/commands/`: `/review`, `/verify`, `/standup`, `/cleanup`.
- Use Edit for existing files. Use Write only for new files or full replacements.
- Plan mode is available for risky multi-file changes.
- Commits: follow the `git-workflow` skill. Stage specific paths, never `git add -A` or `git add .`, and commit only when the user asks in the current request.
- Hook `guard-bash` blocks `git reset --hard`, forced push, `git clean -f`, `git checkout --`/`checkout .`/`checkout -f`, `git branch -D`/`-f`, `git push +ref`/`--delete`, `git restore`, `git stash`, `git add -A` / `git add .`, `git commit -a`, recursive deletes (`rm -r`, `Remove-Item -Recurse`, `rd /s`), wildcard deletes, `find -delete`, `DROP DATABASE`/`SCHEMA`, and `TRUNCATE TABLE`. It does not block plain `git add <path>` or `git commit`; the commit rules above govern those. It also blocks a command that contains a literal credential (common key formats, or a `password=`/`token=`-style value) and does not echo that command back.
