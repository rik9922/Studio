# Repository Workflow Rules

1. **Shared Operating Manual**: Always read `AGENTS.md` at the repository root for how GSD Core, Ralph Loop, Roo Code, and CodeRabbit work together.
2. **Spec-Driven Planning (GSD Core)**:
   - Store milestone, roadmap, and phase artifacts under `.planning/` (created via `/gsd-new-project` or `/gsd-onboard`).
   - Do not fabricate `.planning/` state manually when GSD workflows manage it.
3. **Iterative Execution (Ralph Loop)**:
   - When running autonomous loops, ensure every task has deterministic verification (tests, lint, typecheck, build).
   - Loop state lives in `.ralph/loop-state.local.md` (gitignored, machine-local).
4. **Code Review (CodeRabbit)**:
   - Automated PR reviews follow `.coderabbit.yaml` (`assertive` profile).
   - Before finalizing changes, verify local diffs against CodeRabbit path instructions and run `coderabbit review --plain` if CodeRabbit CLI is installed.
