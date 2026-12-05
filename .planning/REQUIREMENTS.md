# Requirements: Universal Creative Studio (v0.1.0)

**Defined:** 2026-12-05
**Core Value:** Creators retain full local ownership and portable, non-destructive control over their structured manuscripts, assets, and validated publishing outputs without requiring any cloud account, network connection, or paid infrastructure.
**Full 98-Requirement Catalogue (P0–P3):** See [REQUIREMENTS_TRACEABILITY_MATRIX.md](../docs/requirements/REQUIREMENTS_TRACEABILITY_MATRIX.md).

## v0.1.0 Requirements (P0 — 30 Requirements)

### Application Shell & Workspace (`UCS-SHELL-*`)

- [ ] **UCS-SHELL-001**: Launch on supported macOS and Windows versions
- [ ] **UCS-SHELL-002**: Provide project dashboard and recent projects
- [ ] **UCS-SHELL-003**: Support multiple documents/tabs
- [ ] **UCS-SHELL-004**: Provide resizable navigator, editor and inspector regions
- [ ] **UCS-SHELL-005**: Persist workspace layout locally
- [ ] **UCS-SHELL-006**: Provide command search and keyboard shortcuts

### Project Management (`UCS-PROJ-*`)

- [ ] **UCS-PROJ-001**: Create, open, rename, duplicate and archive projects
- [ ] **UCS-PROJ-002**: Store project metadata and schema version
- [ ] **UCS-PROJ-003**: Organize project documents and assets
- [ ] **UCS-PROJ-004**: Export a complete portable project archive
- [ ] **UCS-PROJ-005**: Restore project from backup

### Document & Writing Engine (`UCS-DOC-*`)

- [ ] **UCS-DOC-001**: Model a project as structured documents, not one opaque HTML string
- [ ] **UCS-DOC-002**: Support book, part, chapter, section and semantic blocks
- [ ] **UCS-DOC-003**: Support headings, paragraphs, lists, links, quotes and inline marks
- [ ] **UCS-DOC-004**: Support undo/redo and stable selection behavior
- [ ] **UCS-DOC-005**: Autosave local edits without blocking typing
- [ ] **UCS-DOC-006**: Provide outline, word count, search and navigation
- [ ] **UCS-DOC-007**: Support images and basic tables
- [ ] **UCS-DOC-008**: Preserve semantic structure during import/export where supported

### Assets & Media (`UCS-ASSET-*`)

- [ ] **UCS-ASSET-001**: Import images and common project files
- [ ] **UCS-ASSET-002**: Store assets by stable IDs and content hashes
- [ ] **UCS-ASSET-003**: Track original filename, MIME type, size and dimensions
- [ ] **UCS-ASSET-004**: Avoid modifying original imported assets
- [ ] **UCS-ASSET-005**: Detect missing asset references

### Import & Publishing (`UCS-IO-*`)

- [ ] **UCS-IO-001**: Import Markdown
- [ ] **UCS-IO-002**: Import DOCX with a conversion report
- [ ] **UCS-IO-003**: Export PDF
- [ ] **UCS-IO-004**: Export EPUB 3
- [ ] **UCS-IO-005**: Generate a page preview from the publication model
- [ ] **UCS-IO-006**: Preserve source file and report unsupported constructs

## Future Requirements (v0.2+ / P1–P3 — 68 Requirements)

Tracked in [REQUIREMENTS_TRACEABILITY_MATRIX.md](../docs/requirements/REQUIREMENTS_TRACEABILITY_MATRIX.md):
- **Stage 4 (Research Studio):** `UCS-RES-001`..`008`
- **Stage 5 (Composition Studio):** `UCS-COMP-001`..`009`, `UCS-ASSET-008`
- **Stage 6 (Collaboration Studio):** `UCS-COL-001`..`010`, `UCS-DOC-011`
- **Stage 7 (3D Presentation):** `UCS-3D-001`..`007`
- **Stage 8 (Extensions):** `UCS-EXT-001`..`004`, `UCS-SHELL-011`, `UCS-DOC-014`
- **Stage 9 (Commercial Ecosystem):** `UCS-BIZ-001`..`003`, `UCS-EXT-005`, `UCS-IO-012`

## Out of Scope (v0.1.0)

| Feature | Reason |
|---|---|
| Full magazine & comic composition editor | Sequenced to Stage 5 after book core stabilizes (§16) |
| Multi-user real-time cloud collaboration | Sequenced to Stage 6; local-first core must work offline first |
| 3D book viewer | Sequenced to Stage 7 after publishing outputs exist |
| Third-party plugin SDK & marketplace | Sequenced to Stage 8; §9.3 prohibits native third-party plugins in v0.1 |
| Hosted AI & commercial entitlements | Sequenced to Stage 9; zero-budget constraint & §0.2.7 |

## Traceability (v0.1.0 P0)

| Requirement Group | Roadmap Phase | Status |
|---|---|---|
| Stage 0 Validation (POC-01..07, ADRs, Audit) | Phase 1: Stage 0 — Product & Architecture Validation | In Progress |
| `UCS-SHELL-001..006`, `UCS-PROJ-001..005` | Phase 2: Stage 1 — Desktop Foundation | Pending |
| `UCS-DOC-001..008`, `UCS-ASSET-001..005` | Phase 3: Stage 2 — Writing Studio | Pending |
| `UCS-IO-001..006` (plus Journeys A–E) | Phase 4: Stage 3 — Import & Publishing | Pending |

**Coverage:**
- v0.1.0 P0 requirements: 30 total
- Mapped to Phases 2–4: 30
- Unmapped: 0
