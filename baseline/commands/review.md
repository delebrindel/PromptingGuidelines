---
description: Review the uncommitted change against the task and the project rules
argument-hint: "[path or focus]"
---

Review the working-tree change. Scope: $ARGUMENTS (default: all uncommitted changes).

1. Run `git status` and `git diff` for the scope. Read each changed file in full where the diff is not enough.
2. Check correctness, error paths, and the edge cases the task names. Check the architecture and safety rules in the project's agent file.
3. Report findings as blocking, non-blocking, and questions. Each with `path:line`, the evidence, and the fix. If nothing is blocking, say so and name what you checked.

Do not edit files.
