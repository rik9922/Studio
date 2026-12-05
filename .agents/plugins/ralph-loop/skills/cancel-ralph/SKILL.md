---
name: cancel-ralph
description: Cancel an active Ralph Loop in the current workspace by removing .ralph/loop-state.local.md.
---

# Cancel Ralph Loop

Run the cancel script from the repository root to stop an active Ralph Loop cleanly:

```bash
.agents/plugins/ralph-loop/scripts/cancel-ralph-loop.sh
```

Optionally pass `--cwd "<dir>"` if running from outside the workspace root. Report the iteration it stopped at (or confirm no loop was active).
