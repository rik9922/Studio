# Studio Agent & Tooling Setup

This repository coordinates four development workflows across Antigravity and VS Code:

## 1. GSD Core (`get-shit-done`)
- **Location**: `.agents/` (installed locally via `@opengsd/gsd-core --antigravity --local`).
- **Role**: Spec-driven planning, phase decomposition, and verification workflows.
- **Usage**: Start a new project with `/gsd-new-project` or onboard existing code with `/gsd-onboard`. GSD manages its state under `.planning/`.

## 2. Ralph Loop (`ralph-loop`)
- **Location**: `.agents/plugins/ralph-loop/` (native Antigravity workspace plugin with `Stop` hook).
- **Role**: Iterative self-referential execution loop for tasks that require repeated edit → test → fix cycles.
- **Usage**:
  - Start: `.agents/plugins/ralph-loop/scripts/setup-ralph-loop.sh "<prompt>" --max-iterations 15 --completion-promise "DONE"`
  - Cancel: `.agents/plugins/ralph-loop/scripts/cancel-ralph-loop.sh`
  - Ephemeral state lives in `.ralph/loop-state.local.md` (gitignored).
  - Never emit `<promise>...</promise>` until all tests and checks genuinely pass.

## 3. Roo Code (`roo-code`)
- **Location**: `.roomodes`, `.roo/rules/`, `.rooignore`, `.vscode/extensions.json`.
- **Role**: Specialized VS Code agent personas (`architect`, `code`, `debug`, `reviewer`, `orchestrator`) and repository rules.

## 4. CodeRabbit (`coderabbit`)
- **Location**: `.coderabbit.yaml`.
- **Role**: Automated PR governance (`assertive` review profile) and local pre-PR reviews.
- **Local CLI**: When CodeRabbit CLI is installed and authenticated, run `coderabbit review --plain` before opening a PR.

## Workflow Loop
1. **Plan** milestones and phases with **GSD Core** (`/gsd-new-project`, `/gsd-plan-phase`) or Roo `architect`.
2. **Execute & Verify** iteratively using **Ralph Loop** (`ralph-loop`) or Roo `code` / `debug` until checks pass.
3. **Review** locally with Roo `reviewer` / **CodeRabbit** (`coderabbit review --plain`) and via **CodeRabbit** on GitHub PRs.
