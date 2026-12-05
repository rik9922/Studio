---
name: ralph-loop
description: Start an iterative, self-referential autonomous development loop (Ralph Wiggum pattern) backed by Antigravity's Stop hook until a completion promise or iteration cap is reached.
---

# Ralph Loop

Use this skill when a task benefits from persistent, iterative execution with automated verification (tests, linters, builds) across multiple turns until completion.

## Starting a Loop

Run the setup script from the repository root (pass `--conversation-id` when known so the loop stays scoped to the active conversation):

```bash
.agents/plugins/ralph-loop/scripts/setup-ralph-loop.sh \
  "<clear task prompt with verification criteria>" \
  --max-iterations 15 \
  --completion-promise "DONE" \
  --conversation-id "<conversation-id>"
```

### Options
- `--max-iterations <n>`: Maximum number of iterations before auto-stopping (default: `15`; `0` for unlimited).
- `--completion-promise "<text>"`: Exact phrase wrapped in `<promise>...</promise>` that signals genuine completion.
- `--conversation-id "<id>"`: Isolates the loop to a specific Antigravity conversation.
- `--cwd "<dir>"`: Target workspace root (defaults to current working directory).

## How Each Iteration Works

1. Work on the task described in `.ralph/loop-state.local.md`, inspecting existing files and `git status` / `git diff` to see prior progress.
2. Run deterministic verification (tests, typechecks, linters) before considering the task done.
3. If the task is **not** yet complete or verification fails, explain what remains and end the turn without emitting the `<promise>...</promise>` tag — the `Stop` hook in `hooks/stop-hook.sh` will automatically continue the loop.
4. **Only** emit `<promise>YOUR_PHRASE</promise>` once all requirements and verification checks genuinely pass.

## Pairing with GSD Core & CodeRabbit

- **With GSD Core**: Plan phases with GSD (`/gsd-plan-phase`), then use `ralph-loop` to iterate through implementation and verification against `.planning/` specs.
- **With CodeRabbit**: Before outputting the final completion promise on a feature branch, run a local review (e.g., `coderabbit review --plain` if CodeRabbit CLI is installed) and fix any critical issues.
- **Stopping early**: Use the `cancel-ralph` skill or run `.agents/plugins/ralph-loop/scripts/cancel-ralph-loop.sh`.
