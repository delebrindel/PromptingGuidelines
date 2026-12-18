## OMP

- Skills: `skill://<name>`. Read them with the read tool.
- Built-in subagents `scout`, `reviewer`, `security-reviewer`, `task`, and `sonic` are available. Use `scout` for unfamiliar subsystems. Read known files directly.
- Slash commands in `~/.omp/agent/commands/`: `/review`, `/verify`, `/standup`, `/cleanup`.
- Use `edit` for existing files. Use `write` only for new files or full replacements.
- Use `xd://lsp` for definitions, references, and hover. Do not use text search for code intelligence.
- When the user asks for a commit, commit only through the eval `commit` namespace. It stages only the changes you and your subagents made. Never use `git add` or `git commit` in a shared worktree. Push only with approval.
- Use the `browser` eval namespace to check web UI. Close tabs you opened unless the user wants them kept.
- Re-read a file before editing it again if it may have changed underneath you.
- No hooks are installed for OMP. The safety rules above are the only guard.
