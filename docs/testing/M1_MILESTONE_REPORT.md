# M1 Milestone Report — Desktop Shell & Portable Project Package

**Standard Report Format:** Spec §41.5
**Date:** 2026-12-05

```text
Milestone: M1 / Stage 1 — Desktop Shell & Portable Project Package (Phase 2)
Requirement IDs: UCS-SHELL-001, UCS-SHELL-002, UCS-SHELL-003, UCS-SHELL-004, UCS-SHELL-005, UCS-SHELL-006, UCS-PROJ-001, UCS-PROJ-002, UCS-PROJ-003
Scope completed:
  - Minimal §35 monorepo scaffold per ADR-016 (apps/desktop + 6 core packages: contracts, domain, project-format, persistence-sqlite, application, design-system; zero empty placeholder directories)
  - Hardened Electron 45.6.1 shell (contextIsolation: true, nodeIntegration: false, sandbox: true, restrictive CSP with connect-src 'none', will-navigate & window.open guards, single Zod-validated IPC channel)
  - Narrow typed contextBridge preload (window.studioApi) with zero raw ipcRenderer exposure
  - Light-default semantic design system (@ucs/design-system) with high-contrast & reduced-motion support and exact §23.3 save-state vocabulary
  - First-launch Welcome & Workspace setup (§23.1) with live local environment check & skippable/replayable guided tour
  - Home / Recent Projects dashboard with search, archived toggle, Open/Rename/Duplicate/Archive/Remove actions
  - Atomic portable project package creation (§23.2, §27.2), §37.3 manifest compatibility enforcement, path-traversal/symlink containment (§5.2, §9.2), lockfile management & stale-lock recovery
  - Separated Workspace SQLite DB & Project SQLite DB (§27.1, §7.1 schema, WAL + FTS5 + migrations + online backup()) using native node:sqlite
  - 4-zone resizable workspace + bottom status bar, multi-document tabs, persisted panel widths & Focus Mode, Command Palette (Cmd/Ctrl+K) & keyboard shortcuts, Preferences & redacted local diagnostics
  - Cross-platform GitHub Actions CI workflow (.github/workflows/ci.yml) for macos-latest & windows-latest, license check script, NOTICE & THIRD_PARTY_NOTICES.md baseline
Files changed:
  - Root: package.json, pnpm-workspace.yaml, tsconfig.base.json, eslint.config.mjs, .prettierrc.json, .editorconfig, .npmrc, .gitignore, vitest.config.ts, electron-builder.yml, NOTICE, THIRD_PARTY_NOTICES.md, scripts/license/check-licenses.mjs, .github/workflows/ci.yml
  - Packages: packages/contracts/**, packages/domain/**, packages/project-format/**, packages/persistence-sqlite/**, packages/application/**, packages/design-system/**
  - Desktop app: apps/desktop/**
  - Planning & docs: .planning/STATE.md, .planning/ROADMAP.md, .planning/REQUIREMENTS.md, .planning/phases/02-m1-desktop-shell/02-VERIFICATION.md, docs/requirements/REQUIREMENTS_TRACEABILITY_MATRIX.md, docs/testing/M1_MILESTONE_REPORT.md
Architecture/ADR changes: None — strictly adheres to accepted ADR-001, ADR-002, ADR-004, ADR-005, ADR-011, ADR-013, ADR-016. ADR-012 (core license) remains open pending owner/legal review.
Commands executed:
  - pnpm install
  - pnpm build
  - pnpm typecheck
  - pnpm lint
  - pnpm format:check
  - pnpm license:check
  - pnpm test
  - pnpm test:e2e
  - pnpm package:mac (+ live smoke boot of packaged Universal Creative Studio.app)
  - node .agents/gsd-core/bin/gsd-tools.cjs validate health && validate consistency
Tests passed:
  - Unit & integration (Vitest): 6 test files, 39/39 tests passed
    * packages/design-system/tests/theme.test.ts (5 tests)
    * packages/domain/tests/domain.test.ts (10 tests)
    * packages/project-format/tests/project-format.test.ts (10 tests)
    * packages/persistence-sqlite/tests/persistence.test.ts (5 tests)
    * packages/application/tests/application.test.ts (6 tests)
    * apps/desktop/tests/unit/security.test.ts (3 tests)
  - Desktop Electron E2E (Playwright): 1 test file, 1/1 comprehensive 2-launch cold-restart suite passed (covers hardening, welcome, atomic create, multi-tab docs, delete-doc confirmation, keyboard + pointer-drag resizing, Command Palette Focus Mode, Home Rename/Duplicate/Archive, corrupted manifest & corrupted SQLite DB fault injection, active-project preservation on failed create, lockfile cleanup, and persistence across restart)
Tests failed: 0
macOS evidence: Verified on macOS 27.2.1 (arm64, Apple M5), Node v26.7.0, Electron 45.6.1 — build, typecheck, lint, format, transitive license check, 39 unit/integration tests, 2-launch Electron E2E suite, and electron-builder macOS .app packaging + packaged binary launch all passed with zero console/page errors.
Windows evidence: NOT YET VERIFIED locally (no local Windows host). Windows-safe filename sanitization (including dotted reserved device names and 80-char boundary stripping), path-traversal checks (Windows drive/drive-relative/UNC paths), platform-aware shortcut hints (Ctrl+ on Windows), and GitHub Actions windows-latest workflow (.github/workflows/ci.yml including package:windows) are implemented and ready to run on push/PR.
Security/license checks:
  - Electron hardening unit + live Chromium E2E checks passed (window.require/process undefined, disallowed IPC rejected with PERMISSION_DENIED, IPC sender-frame origin guard, CSP connect-src 'none', popup/navigation & origin-prefix spoof guards tested).
  - ESLint architectural rules enforce zero framework/IO imports in packages/domain and zero Node/DB imports in apps/desktop/src/renderer.
  - pnpm license:check passed (5 direct & transitive runtime deps verified MIT; fails on unresolved or unknown licenses; zero AGPL/GPL violations).
  - Redacted local diagnostics verified against content, title, author, path, source/asset name, nested array, and home-directory leakage.
Known limitations:
  - Windows native execution, NTFS WAL locking, and Windows installer packaging (package:windows via electron-builder) have not yet been executed on a real Windows runner.
  - ADR-012 core LICENSE file remains pending legal/product-owner decision.
  - Full CycloneDX/SPDX SBOM artifact export is not yet wired into CI (required before public distribution).
  - Document body rich-text editing (ProseMirror), FTS5 body search UI, asset import UI, and backup/export pipelines are intentionally scoped to M2–M7.
Data migration/recovery impact:
  - Initial SQLite schema v1 (workspace.sqlite & database/project.sqlite) created with schema_migrations tracking and post-migration PRAGMA integrity_check.
  - Incomplete .ucs-tmp-* staging directories are cleaned on startup and on failed creation.
Acceptance criteria status:
  - macOS M1 criteria: PASSED (offline lifecycle, atomic creation, 4-zone persisted layout, command search, security hardening, zero unimplemented visible controls).
  - Cross-platform Windows M1 exit gate: PENDING GitHub Actions windows-latest CI run.
Next milestone: Push branch to verify windows-latest CI gate for M1, then begin Phase 3 (M2–M4 / Stage 2 — Document Core, ProseMirror Writing Studio & Reliability Foundation).
```
