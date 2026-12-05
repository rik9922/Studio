# Requirements Traceability Matrix

**Source:** `docs/product/UNIVERSAL_CREATIVE_STUDIO_TECHNICAL_SPEC_v0.1.0.md` (§2.1–§2.10)
**Date:** 2026-12-05

## Summary Counts

| Priority | Count | Scope | Initial Status |
|---|---|---|---|
| **P0** | 30 | First usable release (Stages 0–3: offline book authoring & publishing) | `approved` |
| **P1** | 42 | First major expansion (Research, Composition, Collaboration, 3D, shell/doc/IO extensions) | `proposed` |
| **P2** | 21 | Later platform capabilities (specialist workflows, extensions SDK, self-hosted colab) | `proposed` |
| **P3** | 5 | Commercial & ecosystem capabilities | `proposed` |
| **Total** | **98** | All requirements (`UCS-SHELL-001`..`UCS-BIZ-003`) | — |

**Status legend (§2):** `proposed` | `approved` | `in_progress` | `verified` | `deferred` | `rejected`

---

## 2.1 Application Shell and Workspace (`UCS-SHELL-*`, 11 requirements)

| ID | Priority | Status | Stage | ADR / POC | Requirement | Acceptance Evidence |
|---|---|---|---|---|---|---|
| UCS-SHELL-001 | P0 | in_progress | Stage 1 | ADR-001 / POC-01 | Launch on supported macOS and Windows versions | CI/package smoke test on both OSes (macOS verified in `docs/testing/M1_MILESTONE_REPORT.md`; awaiting `windows-latest` CI for `verified`) |
| UCS-SHELL-002 | P0 | in_progress | Stage 1 | ADR-002 / POC-01 | Provide project dashboard and recent projects | E2E create/open/reopen test (macOS verified in `docs/testing/M1_MILESTONE_REPORT.md`; awaiting `windows-latest` CI for `verified`) |
| UCS-SHELL-003 | P0 | in_progress | Stage 1 | ADR-002 / POC-01 | Support multiple documents/tabs | E2E switch, close and restore tabs (macOS verified in `docs/testing/M1_MILESTONE_REPORT.md`; awaiting `windows-latest` CI for `verified`) |
| UCS-SHELL-004 | P0 | in_progress | Stage 1 | ADR-002 / POC-01 | Provide resizable navigator, editor and inspector regions | UI interaction test (macOS verified in `docs/testing/M1_MILESTONE_REPORT.md`; awaiting `windows-latest` CI for `verified`) |
| UCS-SHELL-005 | P0 | in_progress | Stage 1 | ADR-002 / POC-01 | Persist workspace layout locally | Restart restores layout (macOS verified in `docs/testing/M1_MILESTONE_REPORT.md`; awaiting `windows-latest` CI for `verified`) |
| UCS-SHELL-006 | P0 | in_progress | Stage 1 | ADR-002 / POC-01 | Provide command search and keyboard shortcuts | Keyboard-only workflow test (macOS verified in `docs/testing/M1_MILESTONE_REPORT.md`; awaiting `windows-latest` CI for `verified`) |
| UCS-SHELL-007 | P1 | proposed | Stage 2+ | ADR-002 | Support multiple named workspace layouts | Save, switch and restore layouts |
| UCS-SHELL-008 | P1 | proposed | Stage 2+ | ADR-001 | Support multi-monitor window arrangements | Manual and automated window test |
| UCS-SHELL-009 | P1 | in_progress | Stage 1+ | ADR-002 | Support configurable light/dark/system themes | Automated WCAG contrast & CSS cascade tests (`packages/design-system/tests/theme.test.ts`), SQLite/IPC persistence tests, and Electron E2E persistence check (awaiting `windows-latest` CI for `verified`) |
| UCS-SHELL-010 | P1 | proposed | Stage 1+ | ADR-002 | Respect OS reduced-motion preferences | Automated preference test |
| UCS-SHELL-011 | P2 | proposed | Stage 8 | ADR-011 | Allow user-defined toolbars and commands | Extension/command integration test |

---

## 2.2 Project Management (`UCS-PROJ-*`, 10 requirements)

| ID | Priority | Status | Stage | ADR / POC | Requirement | Acceptance Evidence |
|---|---|---|---|---|---|---|
| UCS-PROJ-001 | P0 | in_progress | Stage 1 | ADR-004 / POC-07 | Create, open, rename, duplicate and archive projects | Project lifecycle E2E (macOS verified in `docs/testing/M1_MILESTONE_REPORT.md`; awaiting `windows-latest` CI for `verified`) |
| UCS-PROJ-002 | P0 | in_progress | Stage 1 | ADR-004, ADR-005 / POC-07 | Store project metadata and schema version | Schema validation (macOS verified in `docs/testing/M1_MILESTONE_REPORT.md`; awaiting `windows-latest` CI for `verified`) |
| UCS-PROJ-003 | P0 | in_progress | Stage 1 | ADR-004, ADR-005 / POC-07 | Organize project documents and assets | CRUD integration test (macOS verified in `docs/testing/M1_MILESTONE_REPORT.md`; awaiting `windows-latest` CI for `verified`) |
| UCS-PROJ-004 | P0 | approved | Stage 1 / Stage 3 | ADR-004 / POC-07 | Export a complete portable project archive | Archive round-trip test |
| UCS-PROJ-005 | P0 | approved | Stage 1 / Stage 3 | ADR-004, ADR-005 / POC-07 | Restore project from backup | Restore integrity test |
| UCS-PROJ-006 | P1 | proposed | Stage 2+ | ADR-004 | Support project templates | Template instantiation test |
| UCS-PROJ-007 | P1 | proposed | Stage 2+ | ADR-005 | Support tags, collections and filters | Search/filter tests |
| UCS-PROJ-008 | P1 | proposed | Stage 3+ | ADR-006 | Support project-level publication profiles | Profile persistence test |
| UCS-PROJ-009 | P2 | proposed | Stage 6+ | ADR-005, ADR-010 | Support branches/experimental project variants | Branch/merge integrity tests |
| UCS-PROJ-010 | P2 | proposed | Stage 9 | ADR-014 | Support organization-owned projects | Authorization tests |

---

## 2.3 Document and Writing Engine (`UCS-DOC-*`, 14 requirements)

| ID | Priority | Status | Stage | ADR / POC | Requirement | Acceptance Evidence |
|---|---|---|---|---|---|---|
| UCS-DOC-001 | P0 | approved | Stage 2 | ADR-003 / POC-02 | Model a project as structured documents, not one opaque HTML string | Schema/unit tests |
| UCS-DOC-002 | P0 | approved | Stage 2 | ADR-003 / POC-02 | Support book, part, chapter, section and semantic blocks | Model tests |
| UCS-DOC-003 | P0 | approved | Stage 2 | ADR-003 / POC-02 | Support headings, paragraphs, lists, links, quotes and inline marks | Editor integration tests |
| UCS-DOC-004 | P0 | approved | Stage 2 | ADR-003 / POC-02 | Support undo/redo and stable selection behavior | Editor E2E tests |
| UCS-DOC-005 | P0 | approved | Stage 2 | ADR-005 / POC-07 | Autosave local edits without blocking typing | Performance and recovery tests |
| UCS-DOC-006 | P0 | approved | Stage 2 | ADR-003, ADR-005 / POC-02 | Provide outline, word count, search and navigation | Functional tests |
| UCS-DOC-007 | P0 | approved | Stage 2 | ADR-003 / POC-02 | Support images and basic tables | Round-trip tests |
| UCS-DOC-008 | P0 | approved | Stage 2 / Stage 3 | ADR-003 / POC-02 | Preserve semantic structure during import/export where supported | Fixture comparison |
| UCS-DOC-009 | P1 | proposed | Stage 2+ | ADR-003 / POC-02 | Support footnotes/endnotes and cross-references | Export validation |
| UCS-DOC-010 | P1 | proposed | Stage 2+ | ADR-003 | Support equations and code blocks | Render fixtures |
| UCS-DOC-011 | P1 | proposed | Stage 6 | ADR-003, ADR-010 / POC-05 | Support comments and suggestions | Editorial workflow tests |
| UCS-DOC-012 | P1 | proposed | Stage 2+ | ADR-005 / POC-07 | Support revision history and comparison | Restore/diff tests |
| UCS-DOC-013 | P2 | proposed | Stage 4+ | ADR-003 | Support complex academic structures | Specialist fixtures |
| UCS-DOC-014 | P2 | proposed | Stage 8 | ADR-003, ADR-011 | Support author-defined macros and reusable blocks | Macro tests |

---

## 2.4 Assets and Media (`UCS-ASSET-*`, 9 requirements)

| ID | Priority | Status | Stage | ADR / POC | Requirement | Acceptance Evidence |
|---|---|---|---|---|---|---|
| UCS-ASSET-001 | P0 | approved | Stage 2 | ADR-004 / POC-07 | Import images and common project files | Import fixture tests |
| UCS-ASSET-002 | P0 | approved | Stage 2 | ADR-004, ADR-005 / POC-07 | Store assets by stable IDs and content hashes | Integrity tests |
| UCS-ASSET-003 | P0 | approved | Stage 2 | ADR-005 | Track original filename, MIME type, size and dimensions | Metadata tests |
| UCS-ASSET-004 | P0 | approved | Stage 2 | ADR-004 / POC-07 | Avoid modifying original imported assets | Hash comparison |
| UCS-ASSET-005 | P0 | approved | Stage 2 | ADR-004, ADR-005 / POC-07 | Detect missing asset references | Project validation |
| UCS-ASSET-006 | P1 | proposed | Stage 3+ | ADR-004 | Support SVG and additional image formats safely | Parser/security tests |
| UCS-ASSET-007 | P1 | proposed | Stage 4+ | ADR-005 | Support asset tags, collections and search | Search tests |
| UCS-ASSET-008 | P1 | proposed | Stage 5 | ADR-004, ADR-008 | Support crop/placement metadata independent of original | Non-destructive edit tests |
| UCS-ASSET-009 | P2 | proposed | Stage 5+ | ADR-004 | Support audio/video media references | Playback/import tests |

---

## 2.5 Import and Publishing (`UCS-IO-*`, 12 requirements)

| ID | Priority | Status | Stage | ADR / POC | Requirement | Acceptance Evidence |
|---|---|---|---|---|---|---|
| UCS-IO-001 | P0 | approved | Stage 3 | ADR-003 | Import Markdown | Fixture round-trip |
| UCS-IO-002 | P0 | approved | Stage 3 | ADR-003 | Import DOCX with a conversion report | DOCX fixture suite |
| UCS-IO-003 | P0 | approved | Stage 3 | ADR-006 / POC-03 | Export PDF | PDF structural/visual validation |
| UCS-IO-004 | P0 | approved | Stage 3 | ADR-007 | Export EPUB 3 | EPUBCheck passes |
| UCS-IO-005 | P0 | approved | Stage 3 | ADR-006 / POC-03 | Generate a page preview from the publication model | Visual fixture suite |
| UCS-IO-006 | P0 | approved | Stage 3 | ADR-004 | Preserve source file and report unsupported constructs | Non-destructive import test |
| UCS-IO-007 | P1 | proposed | Stage 3+ | ADR-007 | Import EPUB | EPUB fixture suite |
| UCS-IO-008 | P1 | proposed | Stage 3+ | ADR-003 | Import ODT/RTF | Fixture tests |
| UCS-IO-009 | P1 | proposed | Stage 5 | ADR-006 / POC-03 | Support print trim, bleed and safe-area profiles | Print geometry tests |
| UCS-IO-010 | P1 | proposed | Stage 3+ | ADR-006, ADR-007 | Provide export profiles and reproducible builds | Determinism test |
| UCS-IO-011 | P2 | proposed | Stage 4+ | ADR-006 | Support specialist LaTeX/Typst workflows | Specialist POC |
| UCS-IO-012 | P3 | proposed | Stage 9 | ADR-014 | Investigate commercial print-service integrations | Integration acceptance plan |

---

## 2.6 Research Studio (`UCS-RES-*`, 8 requirements)

| ID | Priority | Status | Stage | ADR / POC | Requirement | Acceptance Evidence |
|---|---|---|---|---|---|---|
| UCS-RES-001 | P1 | proposed | Stage 4 | ADR-005 | Store research notes and source metadata | CRUD tests |
| UCS-RES-002 | P1 | proposed | Stage 4 | ADR-004, ADR-005 | Attach PDFs and annotate pages | Annotation persistence test |
| UCS-RES-003 | P1 | proposed | Stage 4 | ADR-003, ADR-005 | Link sources and notes to document nodes | Relationship integrity test |
| UCS-RES-004 | P1 | proposed | Stage 4 | ADR-003 | Generate bibliographies from structured references | Citation fixture suite |
| UCS-RES-005 | P1 | proposed | Stage 4 | ADR-005 | Detect duplicate references | Matching tests |
| UCS-RES-006 | P2 | proposed | Stage 4+ | ADR-011 | Integrate with Zotero | Interoperability test |
| UCS-RES-007 | P2 | proposed | Stage 4+ | ADR-013 | Support DOI/Crossref metadata lookup when online | Network-disabled behavior test |
| UCS-RES-008 | P2 | proposed | Stage 4+ | ADR-002 | Visualize source-to-claim relationships | Graph relationship tests |

---

## 2.7 Composition Studio (`UCS-COMP-*`, 9 requirements)

| ID | Priority | Status | Stage | ADR / POC | Requirement | Acceptance Evidence |
|---|---|---|---|---|---|---|
| UCS-COMP-001 | P1 | proposed | Stage 5 | ADR-008 / POC-04 | Provide page-based composition canvas | Interaction tests |
| UCS-COMP-002 | P1 | proposed | Stage 5 | ADR-008 / POC-04 | Support text/image frames and layers | Composition model tests |
| UCS-COMP-003 | P1 | proposed | Stage 5 | ADR-008 / POC-04 | Support grids, rulers, guides and snapping | Geometry tests |
| UCS-COMP-004 | P1 | proposed | Stage 5 | ADR-008 / POC-04 | Support reusable page/master layouts | Template tests |
| UCS-COMP-005 | P1 | proposed | Stage 5 | ADR-006, ADR-008 / POC-03, POC-04 | Support multi-column layouts and text flow | Pagination fixtures |
| UCS-COMP-006 | P1 | proposed | Stage 5 | ADR-003, ADR-008 | Keep source content distinct from edition layout overrides | Model integrity tests |
| UCS-COMP-007 | P1 | proposed | Stage 5 | ADR-006, ADR-008 / POC-03 | Detect overflow and collisions | Preflight tests |
| UCS-COMP-008 | P2 | proposed | Stage 5+ | ADR-008 / POC-04 | Support vector drawing and advanced illustration | POC and performance tests |
| UCS-COMP-009 | P2 | proposed | Stage 5+ | ADR-008 | Support magazine and comic modes | Specialist acceptance suites |

---

## 2.8 Collaboration and Editorial Workflows (`UCS-COL-*`, 10 requirements)

| ID | Priority | Status | Stage | ADR / POC | Requirement | Acceptance Evidence |
|---|---|---|---|---|---|---|
| UCS-COL-001 | P1 | proposed | Stage 6 | ADR-010, ADR-014 / POC-05 | Allow project owner to invite contributors when cloud is configured | Invitation E2E |
| UCS-COL-002 | P1 | proposed | Stage 6 | ADR-010, ADR-014 | Provide owner/editor/commenter/viewer roles | Authorization matrix |
| UCS-COL-003 | P1 | proposed | Stage 6 | ADR-010 / POC-05 | Support real-time shared document editing | Multi-client CRDT tests |
| UCS-COL-004 | P1 | proposed | Stage 6 | ADR-010 / POC-05 | Queue local edits while offline | Offline/reconnect tests |
| UCS-COL-005 | P1 | proposed | Stage 6 | ADR-003, ADR-010 / POC-05 | Provide comments and suggestions | Review workflow E2E |
| UCS-COL-006 | P1 | proposed | Stage 6 | ADR-010, ADR-014 | Revoke contributor access | Post-revocation authorization tests |
| UCS-COL-007 | P1 | proposed | Stage 6 | ADR-005, ADR-010 | Keep auditable revision history | Event/revision tests |
| UCS-COL-008 | P2 | proposed | Stage 6+ | ADR-010, ADR-014 | Support assignment-based access to sections/assets | Scope authorization tests |
| UCS-COL-009 | P2 | proposed | Stage 6+ | ADR-010 | Support editorial approval workflows | State-machine tests |
| UCS-COL-010 | P2 | proposed | Stage 6+ | ADR-014 | Support self-hosted collaboration server | Deployment integration tests |

---

## 2.9 3D Presentation (`UCS-3D-*`, 7 requirements)

| ID | Priority | Status | Stage | ADR / POC | Requirement | Acceptance Evidence |
|---|---|---|---|---|---|---|
| UCS-3D-001 | P1 | proposed | Stage 7 | ADR-009 / POC-06 | Build a 3D book from actual publication output | Visual correspondence tests |
| UCS-3D-002 | P1 | proposed | Stage 7 | ADR-009 / POC-06 | Support cover, spine, page block and page materials | Scene tests |
| UCS-3D-003 | P1 | proposed | Stage 7 | ADR-009 / POC-06 | Support camera controls and page navigation | Interaction tests |
| UCS-3D-004 | P1 | proposed | Stage 7 | ADR-009 / POC-06 | Support page-turn animation | Frame/performance tests |
| UCS-3D-005 | P1 | proposed | Stage 7 | ADR-009 / POC-06 | Stream textures and release unused GPU resources | Memory profiling |
| UCS-3D-006 | P2 | proposed | Stage 7+ | ADR-009 | Support realistic lighting/material presets | Visual review |
| UCS-3D-007 | P2 | proposed | Stage 7+ | ADR-009 | Support exportable promotional renders | Output tests |

---

## 2.10 Extension and Commercial Ecosystem (`UCS-EXT-*` & `UCS-BIZ-*`, 8 requirements)

| ID | Priority | Status | Stage | ADR / POC | Requirement | Acceptance Evidence |
|---|---|---|---|---|---|---|
| UCS-EXT-001 | P2 | proposed | Stage 8 | ADR-011 | Define versioned plugin manifest and SDK | Contract tests |
| UCS-EXT-002 | P2 | proposed | Stage 8 | ADR-011 | Require explicit plugin permissions | Permission tests |
| UCS-EXT-003 | P2 | proposed | Stage 8 | ADR-011 | Allow plugin enable/disable/removal | Lifecycle tests |
| UCS-EXT-004 | P2 | proposed | Stage 8 | ADR-011 | Prevent plugins from receiving unrestricted filesystem access | Security tests |
| UCS-EXT-005 | P3 | proposed | Stage 9 | ADR-011, ADR-014 | Support extension discovery and marketplace | Marketplace acceptance plan |
| UCS-BIZ-001 | P3 | proposed | Stage 9 | ADR-012, ADR-014 | Separate open-core capabilities from commercial entitlements | Entitlement tests |
| UCS-BIZ-002 | P3 | proposed | Stage 9 | ADR-014 | Support optional hosted collaboration and backup | Service isolation tests |
| UCS-BIZ-003 | P3 | proposed | Stage 9 | ADR-014 | Support organization administration | Admin authorization tests |
