# ADR-016: Monorepo package layout and incremental scaffolding
- Status: accepted
- Date: 2026-12-05
- Owners: Desktop Architecture Lead
- Requirements: §0.2, §13, §35, §35.1, §41.4

## Context
Two candidate repository layouts appear in `UNIVERSAL_CREATIVE_STUDIO_TECHNICAL_SPEC_v0.1.0.md`:
- **Part 1 (§13)** proposed `apps/desktop/{main,preload,renderer}`, domain-prefixed packages (`domain-projects`, `domain-documents`, `local-storage`), and a top-level `services/` directory (`project-service`, `document-service`, etc.).
- **Part 2 (§35)** defined an expanded canonical monorepo map: `apps/desktop/src/{main,preload,renderer}` with cleanly layered `packages/{contracts,domain,application,project-format,persistence-sqlite,document-model,...}` and no separate top-level `services/` tree.

Additionally, **§35.1**, **§41.4**, and **§43** prohibit creating all target directories as empty placeholder scaffolding on day one.

## Decision drivers
- Clean inward dependency direction (`UI → Application Commands → Domain → Ports/Interfaces ← Infrastructure Adapters`, §26.3).
- Eliminate redundant top-level `services/` vs `packages/` duplication.
- Keep package entry points explicit (no deep cross-package imports) and avoid circular dependencies.
- Create packages strictly when a milestone needs them (incremental vertical slices).

## Options considered
1. **§13 layout** (top-level `services/` + `apps/desktop/{main,preload,renderer}`).
2. **§35 canonical layout with incremental creation** (`apps/desktop/src/{main,preload,renderer}` + layered `packages/` created per milestone).

## Decision
**Accepted:** Adopt **§35** as the canonical monorepo target map, built incrementally by milestone (never creating empty placeholder packages ahead of need):
- **M1 (Desktop Shell & Project Package) minimal package set:**
  - `apps/desktop` (`src/main/`, `src/preload/`, `src/renderer/`, `resources/`, `tests/`)
  - `packages/contracts` (IPC envelopes, command/query/event schemas, error codes)
  - `packages/domain` (pure domain entities, aggregate roots, invariants — zero Electron/React/SQLite imports)
  - `packages/project-format` (manifest v1.0.0 + §37.3 compatibility fields, atomic temp-package create/validate/rename, path containment)
  - `packages/persistence-sqlite` (workspace DB + project SQLite WAL/FTS5/migrations/`backup()`)
  - `packages/application` (command/query handlers, orchestration, workspace/project services)
  - `packages/design-system` (light-default semantic tokens, primitives, accessible controls)
- **Later milestones (M2–M11):** Add `document-model`, `document-engine`, `editor-adapter`, `asset-service`, `search`, `importers`, `composition-model`, `layout-engine`, `export-pdf`, `export-epub`, `research`, `review`, `three-preview`, `plugin-api`, `sync-client` only as each milestone begins.

## Evidence / POC results
- `POC-01` & `POC-07` verified that `apps/desktop` main process can consume `node:sqlite` (`3.54.1`) directly via `packages/persistence-sqlite` without native C++ addon builds.
- `POC-02` verified `ProseMirror` (`prosemirror-model` / `prosemirror-state`) runs headlessly without DOM/React dependencies, supporting clean separation between `document-model` and `editor-adapter`.

## Consequences and trade-offs
- Eliminates ambiguity between `services/` and `packages/`.
- Keeps the repository lean in M1 while preserving a clear migration path to all §35 packages.

## Security and licensing impact
- Enforces `UI` isolation (`apps/desktop/src/renderer` imports only `contracts`, `design-system`, and typed `preload` bridges — never `persistence-sqlite` or Node filesystem APIs).

## Revisit conditions
- Revisit if a specific module (e.g., an out-of-process worker or optional `sync-server` in M11) requires a separate `apps/` entry point.
