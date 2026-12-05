# Roadmap: Universal Creative Studio

## Overview

Milestone **v0.1.0** proves the complete end-to-end offline book path defined in Spec §42 (`Create project → write structured manuscript → import existing content → manage assets → compose one edition → validate → export PDF and EPUB → back up and reopen on another supported machine`) across four sequential phases cross-referenced to Spec §15 Stages and §40.2 Milestones (`M0`–`M7`):

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3, 4): Planned v0.1.0 milestone phases
- Decimal phases (e.g., 2.1): Urgent insertions if needed

- [x] **Phase 1: M0 / Stage 0 — Discovery, Audit & Architecture Validation** - Complete repository audit, 98-row traceability matrix, 16 ADRs, POC-01..POC-07 benchmarks, and architecture freeze
- [ ] **Phase 2: M1 / Stage 1 — Desktop Shell & Portable Project Package** - Hardened Electron shell, light-default design system, welcome/home/4-zone workspace, Workspace DB, and atomic portable project creation *(in progress: macOS verified; `windows-latest` CI pending)*
- [ ] **Phase 3: M2–M4 / Stage 2 — Document Core, Writing Studio & Reliability Foundation** - Canonical `ManuscriptDocument` engine (ProseMirror), FTS5 search, transaction autosave & revisions, SHA-256 asset store, and backup/recovery
- [ ] **Phase 4: M5–M7 / Stage 3 — Import, Edition Composition & Validated Publishing** - Non-destructive Markdown/DOCX importers, edition profiles, Paged.js PDF & EPUB 3 export + validation, and Journeys A–E across macOS & Windows

## Phase Details

### Phase 1: M0 / Stage 0 — Discovery, Audit & Architecture Validation
**Goal**: Validate all technical candidates with isolated POCs, record evidence in ADRs, reconcile §0–§43 operating model, and freeze v0.1.0 architecture before writing application code.
**Depends on**: Nothing (first phase)
**Requirements**: `docs/requirements/REQUIREMENTS_TRACEABILITY_MATRIX.md` (P0 scope freeze + POC-01..POC-07 gates)
**Success Criteria** (what must be TRUE):
  1. Repository audit, 98-row traceability matrix, licensing inventory, threat model, and 16 ADR files exist and reflect accurate environment state.
  2. POC-01 through POC-07 execute in isolated workspaces with recorded measurements and weighted scorecards.
  3. Core v0.1.0 ADRs (`ADR-001`..`ADR-006`, `ADR-011`, `ADR-013`, `ADR-016`) are accepted and initial architecture & §35 incremental monorepo layout are frozen.
**Plans**: 2 plans

Plans:
- [x] 01-01: Stage 0A documentation, 98-requirement traceability matrix, 15 ADRs, and GSD `.planning/` bootstrap
- [x] 01-02: Stage 0B isolated POC-01..POC-07 execution, §22–§43 integration (`ADR-016`), and Stage 0 architecture freeze

### Phase 2: M1 / Stage 1 — Desktop Shell & Portable Project Package
**Goal**: Deliver the minimal §35 monorepo packages (`apps/desktop`, `contracts`, `domain`, `project-format`, `persistence-sqlite`, `application`, `design-system`) with hardened Electron, light-default semantic tokens, first-launch welcome/home (§23.1), 4-zone workspace, Workspace DB, and atomic project package creation/open/rename/archive (§23.2, §37.3) on macOS and Windows.
**Depends on**: Phase 1
**Requirements**: UCS-SHELL-001, UCS-SHELL-002, UCS-SHELL-003, UCS-SHELL-004, UCS-SHELL-005, UCS-SHELL-006, UCS-PROJ-001, UCS-PROJ-002, UCS-PROJ-003
**Success Criteria** (what must be TRUE):
  1. First-time user can launch offline, accept/choose workspace folder, and atomically create, open, rename, duplicate, and archive a project on macOS and Windows (`windows-latest` CI).
  2. 4-zone workspace layout + bottom status bar persists locally across restarts with keyboard shortcuts & command search.
  3. Electron hardening tests (`contextIsolation`, `sandbox`, CSP, validated §36.1 IPC envelope) pass with zero unimplemented visible controls.
**Plans**: TBD

### Phase 3: M2–M4 / Stage 2 — Document Core, Writing Studio & Reliability Foundation
**Goal**: Deliver canonical `ManuscriptDocument` schema + transactions (M2), ProseMirror writing studio + outline/FTS5/autosave states (M3), SHA-256 asset store, and backup/restore + crash recovery (M4).
**Depends on**: Phase 2
**Requirements**: UCS-DOC-001, UCS-DOC-002, UCS-DOC-003, UCS-DOC-004, UCS-DOC-005, UCS-DOC-006, UCS-DOC-007, UCS-DOC-008, UCS-ASSET-001, UCS-ASSET-002, UCS-ASSET-003, UCS-ASSET-004, UCS-ASSET-005, UCS-PROJ-004, UCS-PROJ-005
**Success Criteria** (what must be TRUE):
  1. A 100,000-word structured manuscript fixture can be edited, searched via FTS5, durably committed (honoring §23.3 save-state vocabulary), force-restarted, and recovered with zero acknowledged edit loss.
  2. Imported assets are stored immutably by SHA-256 hash (`originals/` preserved) and missing/corrupted references are detected.
  3. Portable project archive export and verified backup/restore round-trip cleanly across project relocations.
**Plans**: TBD

### Phase 4: M5–M7 / Stage 3 — Import, Edition Composition & Validated Publishing
**Goal**: Deliver non-destructive Markdown/DOCX importers with conversion reports (M5), edition profiles & Paged.js pagination preview (M6), validated PDF and EPUBCheck-verified EPUB 3 export (M7), and Journeys A–E across macOS and Windows.
**Depends on**: Phase 3
**Requirements**: UCS-IO-001, UCS-IO-002, UCS-IO-003, UCS-IO-004, UCS-IO-005, UCS-IO-006
**Success Criteria** (what must be TRUE):
  1. Markdown and DOCX fixtures import non-destructively (originals preserved) with construct-level conversion reports.
  2. Edition preview, PDF export (Paged.js + Chromium), and EPUB 3 export run offline from frozen snapshots and pass structural/EPUBCheck validation.
  3. Acceptance Journeys A–E pass on macOS and Windows CI, and §41.5 milestone report & compliance artifacts (`LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, SBOM) are complete.
**Plans**: TBD

## Future Milestones (v0.2+ — Post-First Release, §40.2 M8–M11)
- **v0.2.0 (M8 / Stage 4 & Stage 5):** Research Studio & Citation Manager (`UCS-RES-*`), Review/Comments, and Composition Studio (`UCS-COMP-*`, Hybrid DOM/SVG + Konva)
- **v0.3.0 (M9 & M11 / Stage 7 & Stage 6):** 3D Book Preview (`UCS-3D-*`, Three.js) and Opt-in Collaboration (`UCS-COL-*`, Yjs + Hocuspocus)
- **v0.4.0+ (M10 / Stage 8 & Stage 9):** Sandboxed Plugin SDK (`UCS-EXT-*`) & Optional Commercial Ecosystem (`UCS-BIZ-*`)
