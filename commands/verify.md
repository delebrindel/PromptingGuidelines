---
description: Run the cheapest checks that cover the last change and report the results
argument-hint: "[scope]"
---

Verify the most recent change. Scope: $ARGUMENTS (default: the files changed in this session).

1. Find the project's check, test, and build commands in its manifest (`package.json` scripts, `composer.json`, `Makefile`) and in the project's agent file.
2. Run the narrowest check that covers the change, once each. Run each edge case the task names as a test, script, or CLI call.
3. Report each command with its exit code and the relevant output. Mark anything you did not run as not run. Do not report a pass you did not see.
