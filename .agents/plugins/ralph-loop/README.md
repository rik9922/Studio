# Ralph Loop Plugin (Antigravity Workspace)

Implements the iterative **Ralph Wiggum** autonomous loop pattern natively for Antigravity using a `Stop` lifecycle hook.

## Files
- `plugin.json`: Antigravity plugin manifest.
- `hooks.json`: Registers `./hooks/stop-hook.sh` on `Stop`.
- `hooks/stop-hook.sh`: Evaluates `.ralph/loop-state.local.md`, checks max iterations and `<promise>...</promise>` in `PLANNER_RESPONSE` transcript entries, increments `iteration`, and emits `{"decision":"continue","reason":...}` when work should continue.
- `scripts/setup-ralph-loop.sh`: Initializes `.ralph/loop-state.local.md`.
- `scripts/cancel-ralph-loop.sh`: Cancels an active loop.
- `skills/ralph-loop/SKILL.md` & `skills/cancel-ralph/SKILL.md`: Agent skills.

## Quick Usage

```bash
# Start a loop (safe default: max 15 iterations)
.agents/plugins/ralph-loop/scripts/setup-ralph-loop.sh \
  "Implement feature X and verify all tests pass" \
  --max-iterations 15 \
  --completion-promise "DONE"

# Cancel an active loop
.agents/plugins/ralph-loop/scripts/cancel-ralph-loop.sh
```
