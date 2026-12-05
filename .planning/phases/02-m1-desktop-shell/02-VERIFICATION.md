---
phase: 02-m1-desktop-shell
verified: 2026-12-05T00:00:00Z
status: human_needed
score: 9/9 macOS verified; windows-latest CI pending
---

# Phase 2 (M1 / Stage 1) Verification Report

**Date:** 2026-12-05
**Status:** **IN PROGRESS (macOS verified; `windows-latest` CI pending for cross-platform exit gate)**
**Milestone Report:** [`docs/testing/M1_MILESTONE_REPORT.md`](../../../docs/testing/M1_MILESTONE_REPORT.md)

## Scope & Requirement Coverage

- **Requirements (`in_progress` pending `windows-latest` CI):** `UCS-SHELL-001`, `UCS-SHELL-002`, `UCS-SHELL-003`, `UCS-SHELL-004`, `UCS-SHELL-005`, `UCS-SHELL-006`, `UCS-PROJ-001`, `UCS-PROJ-002`, `UCS-PROJ-003` (tracked in [`docs/requirements/REQUIREMENTS_TRACEABILITY_MATRIX.md`](../../../docs/requirements/REQUIREMENTS_TRACEABILITY_MATRIX.md)).

## Verified Artifacts (macOS)

- **Monorepo packages (per `ADR-016` / Spec §35):** `apps/desktop` plus 6 core packages (`@ucs/contracts`, `@ucs/domain`, `@ucs/project-format`, `@ucs/persistence-sqlite`, `@ucs/application`, `@ucs/design-system`) with zero empty placeholder directories.
- **Desktop shell & security hardening:** Electron `45.6.1` with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, restrictive CSP (`connect-src 'none'`), navigation/window-open guards, narrow typed `window.studioApi` preload, and Zod-validated IPC envelope (§36.1).
- **Portable project package & persistence:** Atomic staging/commit creation (§23.2), §37.3 manifest compatibility validation, symlink/path-traversal containment, lockfile & stale-lock recovery, and separated Workspace DB & Project DB via native `node:sqlite` (WAL + FTS5 + migrations + `backup()`).
- **UI & Workspace:** Light-default semantic design system, first-launch Welcome & Workspace setup (§23.1), Home / Recent Projects lifecycle (Open/Rename/Duplicate/Archive/Remove), 4-zone resizable persisted layout, multi-document tabs, Command Palette (`Cmd/Ctrl+K`), keyboard shortcuts, Preferences, and redacted local diagnostics.
- **Compliance & CI:** `.github/workflows/ci.yml` (`macos-latest` & `windows-latest`), `scripts/license/check-licenses.mjs`, `NOTICE`, and `THIRD_PARTY_NOTICES.md`.

## Verification Summary (from `docs/testing/M1_MILESTONE_REPORT.md`)

- **macOS (`arm64`, Node `v26.7.0`, Electron `45.6.1`):**
  - `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm license:check` — PASSED (0 errors, 0 warnings).
  - `pnpm test` (Vitest) — 6 files, 39/39 unit & integration tests PASSED.
  - `pnpm test:e2e` (Playwright Electron) — 1/1 2-launch cold-restart suite PASSED (security hardening, welcome, atomic create, multi-tab docs, resizing, Focus Mode, Home CRUD, fault injection, lockfile cleanup, restart persistence).
  - `pnpm package:mac` + live smoke launch of packaged `Universal Creative Studio.app` — PASSED.
- **Windows (`windows-latest`):**
  - **Pending:** No local Windows host; cross-platform `windows-latest` CI workflow (including `pnpm package:windows`) is implemented in `.github/workflows/ci.yml` and awaits push/PR runner execution to mark M1 requirements `verified`.
