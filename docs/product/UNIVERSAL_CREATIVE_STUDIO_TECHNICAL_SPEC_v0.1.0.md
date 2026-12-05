# Universal Creative Studio
## Product Requirements, Technical Specification & Implementation Blueprint

**Document ID:** UCS-TECH-SPEC  
**Version:** 0.1.0  
**Status:** Baseline specification — implementation must begin with validation gates  
**Date:** 2026-12-05  
**Target platforms:** macOS and Windows desktop  
**Product model:** Offline-first, extensible universal creative platform; open-source core with optional commercial services  
**Budget constraint:** USD 0 operating budget for development and initial validation  
**Audience:** Product engineers, AI coding agents, technical designers, QA engineers and future contributors

---

# 0. Instructions to the implementation agent

This document is the engineering source of truth for the initial project. Read it completely before changing code or creating a repository structure.

## 0.1 Mission

Build a professional desktop creative-production platform for writers, authors, magazine artists, researchers, editors, illustrators and contributors. Users must be able to create projects, import existing material, write and structure content, research, compose visual publications, invite contributors when cloud collaboration is enabled, produce validated publication files, and inspect a publication as an interactive 3D object.

The long-term product is universal and extensible. The first release is deliberately narrower: a reliable offline-first book-authoring and publishing workflow.

## 0.2 Non-negotiable constraints

1. Target macOS and Windows. Do not make Linux support a release requirement.
2. Offline project creation, editing, saving, reopening, search, backup and export must work without an account or network.
3. Cloud collaboration is optional and must not be required to launch or use the core application.
4. Core project data must be portable and documented. Do not make the user's only copy dependent on a hosted service.
5. No paid API, paid cloud service, paid build service or credit-card-required infrastructure may be required for local development or the first usable release.
6. Do not silently transmit manuscript, research, artwork, telemetry or AI context to external services.
7. No AI provider is mandatory. AI is an optional provider interface, disabled unless configured and authorized.
8. Do not add Rust, microservices, Kubernetes, a plugin marketplace or an elaborate cloud backend before a measured requirement justifies it.
9. Do not implement fake controls, placeholder interactions presented as complete features, decorative-only animations, or simulated save/collaboration states.
10. Do not claim a feature is complete without automated tests and evidence against its acceptance criteria.
11. Preserve a clean separation between application UI, document model, persistence, composition, pagination, publishing and 3D presentation.
12. Do not copy proprietary product assets, interface layouts, fonts or templates from competitors.
13. Do not choose a technology solely because it is fashionable or appears in this document. Run the specified proof of concepts and record evidence.
14. Never overwrite user source files during import or conversion. Preserve originals and report unsupported/lost constructs.
15. Every significant technical decision must have an ADR.

## 0.3 Agent execution protocol

Before implementation:
- Inspect the repository and report its actual state.
- Identify existing code, licenses, dependencies, build scripts and uncommitted changes.
- Do not delete or replace existing work without a documented migration plan.
- Create `docs/` and the ADR register if absent.
- Convert this specification into traceable issues/tasks.
- Run POC-01 through POC-07, or explicitly record why a POC is blocked.
- Update this document's decision statuses with evidence. Do not silently change requirements.

During implementation:
- Work in small, reviewable vertical slices.
- Complete one milestone and its exit criteria before starting the next.
- Keep the main branch buildable.
- Use typed contracts and schema validation at boundaries.
- Add tests with the feature, not later.
- Keep production logs structured; never log manuscript content, credentials, access tokens or private asset data.
- Avoid `any`, unsafe casts and broad exception swallowing. If unavoidable, document the reason.
- Do not add comments that merely repeat code. Comments should explain non-obvious constraints or decisions.
- Keep secrets out of source control. Provide `.env.example` with names and safe placeholders only.
- Report commands run, tests passed/failed, known gaps and changed files at each milestone.

Completion means the acceptance criteria pass on macOS and Windows, unless the criterion is explicitly platform-specific.

---

# 1. Product definition

## 1.1 Product vision

A unified creative studio where a person or team can take a work from idea and research through writing, visual composition, editorial review, publication validation and distribution.

The product is not merely a word processor, a page-layout tool, a note-taking application or a 3D book viewer. Its differentiator is a shared project model connecting structured content, research, assets, contributors, editions and publishing outputs.

## 1.2 Initial target users

- Independent authors and writers.
- Editors and proofreaders.
- Magazine and editorial artists.
- Academic and independent researchers.
- Illustrators and comic creators.
- Small publishers and creative teams.

## 1.3 Product principles

| Principle | Required product behavior |
|---|---|
| Offline ownership | Core creation works without network access |
| One source of truth | Project content and assets have stable identities |
| Non-destructive conversion | Imports preserve originals and report conversion limits |
| Professional output | Exports are validated, reproducible and standards-aware |
| Creator control | Users control layout changes, AI use and sharing |
| Extensibility | Modules and plugins use versioned public contracts |
| Progressive complexity | Powerful tools appear when relevant, not all at once |
| Portability | Projects can be backed up and moved between supported OSes |
| Accessibility | Keyboard, assistive technology and reduced-motion support are first-class |
| Honest UX | No fake progress, false sync status or unimplemented controls |

## 1.4 Product boundary

### In scope for the first usable release

- Desktop shell for macOS and Windows.
- Local workspaces and projects.
- Structured book/manuscript documents.
- Rich text editing and document outline.
- Local autosave, revisions and recovery.
- Asset import and management.
- DOCX and Markdown import, with conversion reports.
- PDF and EPUB export, with validation.
- Print/page preview.
- Project backup and restore.
- Basic themes and workspace customization.

### Designed for, but not required in the first usable release

- Research library and citation manager.
- Magazine and visual composition studio.
- Comic and illustration workflows.
- Multi-user cloud collaboration.
- 3D book presentation.
- Plugin SDK and marketplace.
- Hosted AI services.
- Publisher/enterprise administration.
- Billing and commercial entitlements.

---

# 2. Product modules and requirements catalogue

Priority definitions:
- **P0:** Required for first usable release.
- **P1:** Required for the first major expansion after the first release.
- **P2:** Important platform capability, later delivery.
- **P3:** Commercial/ecosystem capability.

Requirement status must be tracked as `proposed`, `approved`, `in_progress`, `verified`, `deferred` or `rejected`.

## 2.1 Application shell and workspace

| ID | Priority | Requirement | Acceptance evidence |
|---|---|---|---|
| UCS-SHELL-001 | P0 | Launch on supported macOS and Windows versions | CI/package smoke test on both OSes |
| UCS-SHELL-002 | P0 | Provide project dashboard and recent projects | E2E create/open/reopen test |
| UCS-SHELL-003 | P0 | Support multiple documents/tabs | E2E switch, close and restore tabs |
| UCS-SHELL-004 | P0 | Provide resizable navigator, editor and inspector regions | UI interaction test |
| UCS-SHELL-005 | P0 | Persist workspace layout locally | Restart restores layout |
| UCS-SHELL-006 | P0 | Provide command search and keyboard shortcuts | Keyboard-only workflow test |
| UCS-SHELL-007 | P1 | Support multiple named workspace layouts | Save, switch and restore layouts |
| UCS-SHELL-008 | P1 | Support multi-monitor window arrangements | Manual and automated window test |
| UCS-SHELL-009 | P1 | Support configurable light/dark/system themes | Visual regression and contrast checks |
| UCS-SHELL-010 | P1 | Respect OS reduced-motion preferences | Automated preference test |
| UCS-SHELL-011 | P2 | Allow user-defined toolbars and commands | Extension/command integration test |

## 2.2 Project management

| ID | Priority | Requirement | Acceptance evidence |
|---|---|---|---|
| UCS-PROJ-001 | P0 | Create, open, rename, duplicate and archive projects | Project lifecycle E2E |
| UCS-PROJ-002 | P0 | Store project metadata and schema version | Schema validation |
| UCS-PROJ-003 | P0 | Organize project documents and assets | CRUD integration test |
| UCS-PROJ-004 | P0 | Export a complete portable project archive | Archive round-trip test |
| UCS-PROJ-005 | P0 | Restore project from backup | Restore integrity test |
| UCS-PROJ-006 | P1 | Support project templates | Template instantiation test |
| UCS-PROJ-007 | P1 | Support tags, collections and filters | Search/filter tests |
| UCS-PROJ-008 | P1 | Support project-level publication profiles | Profile persistence test |
| UCS-PROJ-009 | P2 | Support branches/experimental project variants | Branch/merge integrity tests |
| UCS-PROJ-010 | P2 | Support organization-owned projects | Authorization tests |

## 2.3 Document and writing engine

| ID | Priority | Requirement | Acceptance evidence |
|---|---|---|---|
| UCS-DOC-001 | P0 | Model a project as structured documents, not one opaque HTML string | Schema/unit tests |
| UCS-DOC-002 | P0 | Support book, part, chapter, section and semantic blocks | Model tests |
| UCS-DOC-003 | P0 | Support headings, paragraphs, lists, links, quotes and inline marks | Editor integration tests |
| UCS-DOC-004 | P0 | Support undo/redo and stable selection behavior | Editor E2E tests |
| UCS-DOC-005 | P0 | Autosave local edits without blocking typing | Performance and recovery tests |
| UCS-DOC-006 | P0 | Provide outline, word count, search and navigation | Functional tests |
| UCS-DOC-007 | P0 | Support images and basic tables | Round-trip tests |
| UCS-DOC-008 | P0 | Preserve semantic structure during import/export where supported | Fixture comparison |
| UCS-DOC-009 | P1 | Support footnotes/endnotes and cross-references | Export validation |
| UCS-DOC-010 | P1 | Support equations and code blocks | Render fixtures |
| UCS-DOC-011 | P1 | Support comments and suggestions | Editorial workflow tests |
| UCS-DOC-012 | P1 | Support revision history and comparison | Restore/diff tests |
| UCS-DOC-013 | P2 | Support complex academic structures | Specialist fixtures |
| UCS-DOC-014 | P2 | Support author-defined macros and reusable blocks | Macro tests |

## 2.4 Assets and media

| ID | Priority | Requirement | Acceptance evidence |
|---|---|---|---|
| UCS-ASSET-001 | P0 | Import images and common project files | Import fixture tests |
| UCS-ASSET-002 | P0 | Store assets by stable IDs and content hashes | Integrity tests |
| UCS-ASSET-003 | P0 | Track original filename, MIME type, size and dimensions | Metadata tests |
| UCS-ASSET-004 | P0 | Avoid modifying original imported assets | Hash comparison |
| UCS-ASSET-005 | P0 | Detect missing asset references | Project validation |
| UCS-ASSET-006 | P1 | Support SVG and additional image formats safely | Parser/security tests |
| UCS-ASSET-007 | P1 | Support asset tags, collections and search | Search tests |
| UCS-ASSET-008 | P1 | Support crop/placement metadata independent of original | Non-destructive edit tests |
| UCS-ASSET-009 | P2 | Support audio/video media references | Playback/import tests |

## 2.5 Import and publishing

| ID | Priority | Requirement | Acceptance evidence |
|---|---|---|---|
| UCS-IO-001 | P0 | Import Markdown | Fixture round-trip |
| UCS-IO-002 | P0 | Import DOCX with a conversion report | DOCX fixture suite |
| UCS-IO-003 | P0 | Export PDF | PDF structural/visual validation |
| UCS-IO-004 | P0 | Export EPUB 3 | EPUBCheck passes |
| UCS-IO-005 | P0 | Generate a page preview from the publication model | Visual fixture suite |
| UCS-IO-006 | P0 | Preserve source file and report unsupported constructs | Non-destructive import test |
| UCS-IO-007 | P1 | Import EPUB | EPUB fixture suite |
| UCS-IO-008 | P1 | Import ODT/RTF | Fixture tests |
| UCS-IO-009 | P1 | Support print trim, bleed and safe-area profiles | Print geometry tests |
| UCS-IO-010 | P1 | Provide export profiles and reproducible builds | Determinism test |
| UCS-IO-011 | P2 | Support specialist LaTeX/Typst workflows | Specialist POC |
| UCS-IO-012 | P3 | Investigate commercial print-service integrations | Integration acceptance plan |

## 2.6 Research studio

| ID | Priority | Requirement | Acceptance evidence |
|---|---|---|---|
| UCS-RES-001 | P1 | Store research notes and source metadata | CRUD tests |
| UCS-RES-002 | P1 | Attach PDFs and annotate pages | Annotation persistence test |
| UCS-RES-003 | P1 | Link sources and notes to document nodes | Relationship integrity test |
| UCS-RES-004 | P1 | Generate bibliographies from structured references | Citation fixture suite |
| UCS-RES-005 | P1 | Detect duplicate references | Matching tests |
| UCS-RES-006 | P2 | Integrate with Zotero | Interoperability test |
| UCS-RES-007 | P2 | Support DOI/Crossref metadata lookup when online | Network-disabled behavior test |
| UCS-RES-008 | P2 | Visualize source-to-claim relationships | Graph relationship tests |

## 2.7 Composition studio

| ID | Priority | Requirement | Acceptance evidence |
|---|---|---|---|
| UCS-COMP-001 | P1 | Provide page-based composition canvas | Interaction tests |
| UCS-COMP-002 | P1 | Support text/image frames and layers | Composition model tests |
| UCS-COMP-003 | P1 | Support grids, rulers, guides and snapping | Geometry tests |
| UCS-COMP-004 | P1 | Support reusable page/master layouts | Template tests |
| UCS-COMP-005 | P1 | Support multi-column layouts and text flow | Pagination fixtures |
| UCS-COMP-006 | P1 | Keep source content distinct from edition layout overrides | Model integrity tests |
| UCS-COMP-007 | P1 | Detect overflow and collisions | Preflight tests |
| UCS-COMP-008 | P2 | Support vector drawing and advanced illustration | POC and performance tests |
| UCS-COMP-009 | P2 | Support magazine and comic modes | Specialist acceptance suites |

## 2.8 Collaboration and editorial workflows

| ID | Priority | Requirement | Acceptance evidence |
|---|---|---|---|
| UCS-COL-001 | P1 | Allow project owner to invite contributors when cloud is configured | Invitation E2E |
| UCS-COL-002 | P1 | Provide owner/editor/commenter/viewer roles | Authorization matrix |
| UCS-COL-003 | P1 | Support real-time shared document editing | Multi-client CRDT tests |
| UCS-COL-004 | P1 | Queue local edits while offline | Offline/reconnect tests |
| UCS-COL-005 | P1 | Provide comments and suggestions | Review workflow E2E |
| UCS-COL-006 | P1 | Revoke contributor access | Post-revocation authorization tests |
| UCS-COL-007 | P1 | Keep auditable revision history | Event/revision tests |
| UCS-COL-008 | P2 | Support assignment-based access to sections/assets | Scope authorization tests |
| UCS-COL-009 | P2 | Support editorial approval workflows | State-machine tests |
| UCS-COL-010 | P2 | Support self-hosted collaboration server | Deployment integration tests |

## 2.9 3D presentation

| ID | Priority | Requirement | Acceptance evidence |
|---|---|---|---|
| UCS-3D-001 | P1 | Build a 3D book from actual publication output | Visual correspondence tests |
| UCS-3D-002 | P1 | Support cover, spine, page block and page materials | Scene tests |
| UCS-3D-003 | P1 | Support camera controls and page navigation | Interaction tests |
| UCS-3D-004 | P1 | Support page-turn animation | Frame/performance tests |
| UCS-3D-005 | P1 | Stream textures and release unused GPU resources | Memory profiling |
| UCS-3D-006 | P2 | Support realistic lighting/material presets | Visual review |
| UCS-3D-007 | P2 | Support exportable promotional renders | Output tests |

## 2.10 Extension and commercial ecosystem

| ID | Priority | Requirement | Acceptance evidence |
|---|---|---|---|
| UCS-EXT-001 | P2 | Define versioned plugin manifest and SDK | Contract tests |
| UCS-EXT-002 | P2 | Require explicit plugin permissions | Permission tests |
| UCS-EXT-003 | P2 | Allow plugin enable/disable/removal | Lifecycle tests |
| UCS-EXT-004 | P2 | Prevent plugins from receiving unrestricted filesystem access | Security tests |
| UCS-EXT-005 | P3 | Support extension discovery and marketplace | Marketplace acceptance plan |
| UCS-BIZ-001 | P3 | Separate open-core capabilities from commercial entitlements | Entitlement tests |
| UCS-BIZ-002 | P3 | Support optional hosted collaboration and backup | Service isolation tests |
| UCS-BIZ-003 | P3 | Support organization administration | Admin authorization tests |

---

# 3. System architecture

## 3.1 Architecture overview

Use a modular desktop application first, not a distributed microservice architecture.

```mermaid
flowchart TB
  U[Creator / Contributor] --> UI[Desktop Renderer: React + TypeScript]
  UI --> IPC[Typed, Validated IPC Boundary]
  IPC --> MAIN[Electron Main Process]
  MAIN --> APP[Application Services]
  APP --> DB[(SQLite Project Database)]
  APP --> FS[Project Files and Asset Store]
  APP --> IDX[SQLite FTS5 Search]
  UI --> EDIT[Document Editor: ProseMirror]
  UI --> CANVAS[Composition UI: DOM / SVG / Konva]
  UI --> VIEW[3D Viewer: Three.js]
  APP --> PUB[Publishing Worker]
  PUB --> PAGED[Pagination / PDF / EPUB]
  APP --> PLUG[Plugin Host Boundary]
  APP -. optional network .-> CLOUD[Optional Collaboration API]
  CLOUD --> PG[(PostgreSQL)]
  CLOUD --> SYNC[Yjs/Hocuspocus Sync]
```

## 3.2 Process responsibilities

### Renderer process

Owns:
- React interface.
- Editor and composition interactions.
- 3D scene presentation.
- View state and non-sensitive UI state.
- Rendering of validated application data.

Must not:
- Access Node APIs directly.
- Read arbitrary filesystem paths.
- Hold database credentials.
- Execute untrusted plugin code with application privileges.
- Directly call cloud APIs with privileged secrets.

### Electron main process

Owns:
- Application lifecycle.
- Window creation.
- OS integration.
- Secure IPC registration.
- File dialogs and approved filesystem operations.
- Application-level service orchestration.
- Database connection lifecycle.
- Update and packaging integration.

### Application services

Own:
- Project lifecycle.
- Document persistence.
- Asset indexing.
- Import/export orchestration.
- Revision creation.
- Local backup and recovery.
- Search indexing.
- Optional collaboration adapters.

### Workers

Long-running or CPU-heavy tasks must run outside the renderer interaction path:
- DOCX parsing.
- Image metadata extraction.
- PDF/EPUB generation.
- Search indexing.
- Large asset hashing.
- 3D thumbnail generation where appropriate.

Workers must support cancellation, progress events, bounded concurrency and error reporting.

## 3.3 Module dependency rules

1. UI packages may depend on shared contracts and domain APIs, not database implementation details.
2. Document model must not import React, Electron or Three.js.
3. Publishing must consume a stable document/edition snapshot.
4. 3D must consume publication render data or generated assets, not mutate manuscript state.
5. Collaboration is an adapter around document operations and must not become a prerequisite for local persistence.
6. Plugin APIs must be explicit, versioned and capability-limited.
7. No circular dependencies between packages.
8. Cross-module communication uses typed commands/events or stable service interfaces.

## 3.4 Data flow: local edit

```mermaid
sequenceDiagram
  participant User
  participant Editor
  participant Main as Main Process
  participant Service as Document Service
  participant DB as SQLite
  User->>Editor: Edit paragraph
  Editor->>Editor: Update local editor state
  Editor->>Main: Save command with document ID and revision
  Main->>Service: Validate and persist command
  Service->>DB: Transaction: update node + revision metadata
  DB-->>Service: Commit result
  Service-->>Main: Durable save result
  Main-->>Editor: Saved revision and timestamp
  Editor-->>User: Show saved state
```

The editor may debounce persistence, but it must not claim a durable save before the transaction commits. A separate transient “unsaved changes” state is required.

## 3.5 Data flow: export

```mermaid
sequenceDiagram
  participant User
  participant UI
  participant App as Application Service
  participant Snapshot as Snapshot Builder
  participant Renderer as Publishing Worker
  participant Validator
  User->>UI: Export edition
  UI->>App: Export command
  App->>Snapshot: Create immutable content snapshot
  Snapshot-->>App: Snapshot ID and manifest
  App->>Renderer: Render snapshot + profile
  Renderer-->>Validator: PDF/EPUB artifact
  Validator->>Validator: Validate structure and assets
  Validator-->>App: Validation report
  App-->>UI: Artifact path + report
  UI-->>User: Preview, inspect and save output
```

## 3.6 Offline-first behavior

- Local project operations must not call a remote service.
- Network failures must not block editing or saving.
- Cloud status must be visually distinct from local save status.
- Pending synchronization must be durable and retryable.
- Conflicts must be surfaced; never silently discard one side.
- User must be able to export a project while offline.
- Optional remote metadata lookups must degrade gracefully.
- No network request is required to open a local project.

---

# 4. Technology evaluation and baseline decisions

All choices below are **preferred candidates**, not permission to skip POCs. Record final choices in ADRs after validation.

## 4.1 Proposed baseline

| Layer | Candidate | Reason | Validation |
|---|---|---|---|
| Desktop runtime | Electron | Mature cross-platform web runtime, ecosystem and tooling | POC-01 |
| Language | TypeScript | Shared contracts and broad ecosystem | Type safety/build checks |
| UI | React | Mature desktop-style component ecosystem | POC-01 |
| Build | Vite | Fast renderer development/build | Build benchmark |
| Monorepo | pnpm + Turborepo | Workspace and task orchestration | CI prototype |
| State | Zustand | Lightweight local UI state | Keep state boundaries clear |
| Server state | TanStack Query | Async remote data only | Cloud POC |
| Editor | ProseMirror | Structured document model and schema control | POC-02 |
| Collaboration | Yjs | CRDT-based offline-capable shared state | POC-05 |
| Editor binding | y-prosemirror | ProseMirror/Yjs integration candidate | POC-05 |
| Collaboration server | Hocuspocus | Yjs WebSocket backend candidate | POC-05 |
| 2D canvas | DOM/SVG + Konva | Hybrid semantic text and interactive visual objects | POC-04 |
| 3D | Three.js | WebGL ecosystem and broad integration | POC-06 |
| Pagination | Paged.js | CSS paged-media prototype | POC-03 |
| PDF viewer | PDF.js | Established PDF rendering/viewing candidate | Import/viewer tests |
| Technical typesetting | Typst | Specialist technical publication engine candidate | Specialist POC |
| Local DB | SQLite | Embedded, offline and portable | POC-07 |
| Search | SQLite FTS5 | Local full-text indexing | Search benchmark |
| Cloud DB | PostgreSQL | Optional hosted collaboration metadata | Cloud POC |
| API | Fastify | Optional TypeScript API | Cloud POC |
| Native code | Rust | Conditional optimization/integration only | Profile first |
| Plugin runtime | WebAssembly/WASI or isolated process | Future sandbox candidate | Security POC |
| Tests | Vitest, Playwright, Cargo test | Unit, E2E and native tests | CI |
| CI | GitHub Actions | Free-tier candidate; do not assume unlimited usage | Verify quotas |

## 4.2 Important alternatives

### Desktop
- Electron: stronger ecosystem and consistent Chromium runtime; potentially higher memory footprint.
- Tauri: Rust-backed shell and system webview; lower baseline resource use may be possible, but platform webview differences and plugin/runtime constraints must be tested.

### Editor
- ProseMirror: explicit schema and deep structured editing.
- Lexical: modern editor framework; test schema/serialization and publishing fit.
- Tiptap: ProseMirror-based developer experience; core is open source, while some extensions/services are commercial. Do not accidentally depend on paid features.

### Composition
- DOM/SVG: accessible, precise and good for text-oriented elements.
- Konva: interactive canvas primitives.
- Fabric.js: object-oriented canvas model.
- Use a hybrid if it materially improves accessibility and fidelity. Do not use a canvas for all text when semantic DOM is more suitable.

### Pagination
- Paged.js: CSS paged-media workflow.
- Vivliostyle: publication-focused paged media; verify license and current feature fit.
- Chromium print pipeline: useful baseline, but test pagination behavior and determinism.
- Typst: specialist typesetting, not automatically a replacement for a general visual composition engine.

### Native optimization
Do not introduce Rust for hypothetical speed. Profile first. Candidate use cases include large-file hashing, archive processing, image processing or computational geometry only if a measured bottleneck exists.

## 4.3 ADR register

Create one file per decision under `docs/adr/`.

| ADR | Decision | Initial status |
|---|---|---|
| ADR-001 | Desktop runtime: Electron vs Tauri | Proposed; POC required |
| ADR-002 | UI framework and renderer architecture | Proposed |
| ADR-003 | Document model and editor engine | Proposed; POC required |
| ADR-004 | Project package format and filesystem layout | Proposed |
| ADR-005 | SQLite schema and persistence model | Proposed |
| ADR-006 | Pagination and PDF pipeline | Proposed; POC required |
| ADR-007 | EPUB generation and validation | Proposed |
| ADR-008 | Composition scene model | Proposed; POC required |
| ADR-009 | 3D renderer | Proposed; POC required |
| ADR-010 | Collaboration and CRDT model | Proposed; POC required |
| ADR-011 | Plugin security boundary | Proposed |
| ADR-012 | Open-source license strategy | Proposed; legal review |
| ADR-013 | Telemetry and privacy defaults | Proposed |
| ADR-014 | Cloud hosting and self-hosting strategy | Deferred |
| ADR-015 | Native Rust modules | Deferred pending profiling |

### ADR template

```markdown
# ADR-NNN: Decision title
- Status: proposed | accepted | rejected | superseded
- Date:
- Owners:
- Requirements:
## Context
## Decision drivers
## Options considered
## Decision
## Evidence / POC results
## Consequences and trade-offs
## Security and licensing impact
## Revisit conditions
```

---

# 5. Project package and filesystem specification

## 5.1 User-facing project format

Use a documented project directory with a manifest and content-addressed asset storage. The project directory must remain inspectable and exportable without a proprietary server.

Example:

```text
ExampleProject/
├── project.json
├── database/
│   └── project.sqlite
├── assets/
│   ├── sha256/
│   │   └── ab/
│   │       └── abcdef...bin
├── originals/
│   └── imported-source-files/
├── exports/
├── previews/
├── backups/
└── logs/
```

Rules:
- `project.json` is the portable manifest and declares schema version.
- SQLite stores structured local records and indexes.
- Asset files are immutable by content hash.
- Original imports are preserved when user chooses “keep original”.
- Derived previews are disposable and rebuildable.
- Exports are not the source of truth.
- Logs must not contain manuscript content or secrets.
- Use atomic writes and SQLite transactions.
- Never assume project directory path is stable; projects can be moved.

## 5.2 Project manifest

Illustrative TypeScript contract:

```ts
export interface ProjectManifest {
  format: "universal-creative-project";
  formatVersion: "1.0.0";
  projectId: string;
  title: string;
  description?: string;
  projectType: "book" | "magazine" | "research" | "comic" | "screenplay" | "general";
  createdAt: string;
  updatedAt: string;
  application: {
    name: string;
    version: string;
  };
  database: {
    path: "database/project.sqlite";
    schemaVersion: number;
  };
  assetStore: {
    path: "assets/sha256";
    algorithm: "sha256";
  };
  features: string[];
}
```

Validation requirements:
- Reject unknown major format versions.
- Permit compatible minor additions.
- Validate all paths against traversal.
- Treat manifest content as untrusted input.
- Do not trust declared file paths until resolved inside project root.

---

# 6. Document schema

## 6.1 Design principles

- Content is a typed tree, not arbitrary HTML.
- Every node has a stable ID.
- Structure and presentation are distinct.
- Inline formatting uses marks.
- Block types are versioned.
- Unknown extension nodes must be preserved where possible, not silently deleted.
- Content snapshots are immutable for export.
- Schema migrations must be explicit and tested.
- Document model must be independent of the editor framework.

## 6.2 Core document types

```ts
export type NodeId = string;
export type MarkType =
  | "bold" | "italic" | "underline" | "strike"
  | "code" | "link" | "subscript" | "superscript";

export interface TextMark {
  type: MarkType;
  attrs?: Record<string, string | number | boolean | null>;
}

export interface TextRun {
  type: "text";
  id: NodeId;
  text: string;
  marks?: TextMark[];
}

export interface ParagraphNode {
  type: "paragraph";
  id: NodeId;
  styleId?: string;
  content: InlineNode[];
}

export interface HeadingNode {
  type: "heading";
  id: NodeId;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  styleId?: string;
  content: InlineNode[];
}

export interface ImageNode {
  type: "image";
  id: NodeId;
  assetId: string;
  alt: string;
  caption?: string;
  placement?: "inline" | "block";
}

export interface ListNode {
  type: "list";
  id: NodeId;
  ordered: boolean;
  items: ListItemNode[];
}

export interface ListItemNode {
  type: "listItem";
  id: NodeId;
  content: BlockNode[];
}

export interface TableNode {
  type: "table";
  id: NodeId;
  rows: TableRowNode[];
}

export interface TableRowNode {
  type: "tableRow";
  id: NodeId;
  cells: TableCellNode[];
}

export interface TableCellNode {
  type: "tableCell";
  id: NodeId;
  header?: boolean;
  content: BlockNode[];
}

export interface QuoteNode {
  type: "blockquote";
  id: NodeId;
  content: BlockNode[];
}

export interface CodeBlockNode {
  type: "codeBlock";
  id: NodeId;
  language?: string;
  text: string;
}

export interface FootnoteReferenceNode {
  type: "footnoteReference";
  id: NodeId;
  footnoteId: string;
}

export interface UnknownExtensionNode {
  type: "extension";
  id: NodeId;
  extensionType: string;
  schemaVersion: number;
  payload: unknown;
}

export type InlineNode = TextRun | FootnoteReferenceNode;
export type BlockNode =
  | ParagraphNode | HeadingNode | ImageNode | ListNode
  | TableNode | QuoteNode | CodeBlockNode | UnknownExtensionNode;

export interface SectionNode {
  id: NodeId;
  title: string;
  kind: "frontMatter" | "chapter" | "section" | "backMatter" | "appendix";
  children: Array<SectionNode | BlockNode>;
}

export interface ManuscriptDocument {
  documentSchemaVersion: 1;
  id: string;
  projectId: string;
  title: string;
  language: string;
  sections: SectionNode[];
  metadata: {
    authors: string[];
    createdAt: string;
    updatedAt: string;
  };
}
```

This is the initial core, not the complete future schema. Footnote definitions, citations, equations, cross-references and specialist blocks must be added through versioned extensions after POCs.

## 6.3 Document invariants

1. IDs are unique within a project.
2. Every asset reference resolves or is explicitly marked missing.
3. A node cannot be its own ancestor.
4. Section hierarchy cannot contain cycles.
5. Inline nodes cannot contain block nodes.
6. Block nodes cannot contain invalid inline structures.
7. Heading levels are valid integers 1–6.
8. Timestamps use ISO 8601 UTC.
9. Unknown extension payloads are preserved during load/save if safe.
10. Export snapshots record the schema version and renderer version.

## 6.4 Edition model

A document is not an edition. One source document may produce multiple editions.

```ts
export interface EditionProfile {
  id: string;
  projectId: string;
  name: string;
  target: "print" | "epub" | "pdf" | "web";
  page?: {
    width: number;
    height: number;
    unit: "mm" | "in";
    bleed: number;
    safeArea: number;
  };
  typography: {
    bodyStyleId: string;
    headingStyleIds: string[];
    fontPolicy: "embed-when-licensed" | "substitute" | "warn";
  };
  layout: {
    templateId: string;
    pageNumbering: boolean;
    runningHeaders: boolean;
  };
  export: {
    colorProfile?: string;
    imageResolutionDpi?: number;
    metadataProfileId?: string;
  };
}
```

The application must distinguish content-level styles from edition-specific overrides. Changing the paperback trim size must not rewrite the source manuscript.

---

# 7. Database schema

SQLite is the local source of truth for project metadata and structured content. Use migrations and foreign keys. Do not store every binary asset as a BLOB in the primary database.

## 7.1 Initial SQL schema

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL;

CREATE TABLE project_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  document_type TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  schema_version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE sections (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES sections(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  UNIQUE(document_id, parent_id, position)
);

CREATE TABLE content_nodes (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  section_id TEXT REFERENCES sections(id) ON DELETE CASCADE,
  parent_node_id TEXT REFERENCES content_nodes(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  node_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(document_id, parent_node_id, position)
);

CREATE INDEX idx_content_nodes_document ON content_nodes(document_id);
CREATE INDEX idx_content_nodes_parent ON content_nodes(parent_node_id);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  sha256 TEXT NOT NULL UNIQUE,
  relative_path TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK(byte_size >= 0),
  width INTEGER,
  height INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE asset_references (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  owner_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(asset_id, owner_type, owner_id, role)
);

CREATE TABLE revisions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  parent_revision_id TEXT REFERENCES revisions(id),
  revision_number INTEGER NOT NULL,
  snapshot_path TEXT NOT NULL,
  snapshot_sha256 TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(document_id, revision_number)
);

CREATE TABLE edition_profiles (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  target TEXT NOT NULL,
  profile_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE import_jobs (
  id TEXT PRIMARY KEY,
  source_name TEXT NOT NULL,
  source_sha256 TEXT,
  status TEXT NOT NULL,
  report_json TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE export_jobs (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id),
  edition_profile_id TEXT REFERENCES edition_profiles(id),
  snapshot_revision_id TEXT REFERENCES revisions(id),
  target_format TEXT NOT NULL,
  status TEXT NOT NULL,
  output_path TEXT,
  report_json TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE VIRTUAL TABLE document_search USING fts5(
  document_id UNINDEXED,
  node_id UNINDEXED,
  title,
  body,
  tokenize = 'unicode61'
);
```

## 7.2 Database rules

- Use prepared statements.
- Use transactions for multi-record document updates.
- Use migrations with monotonically increasing schema versions.
- Test migration from every supported previous version.
- Use WAL for normal operation, but define a safe backup procedure.
- Do not copy only the main SQLite file while WAL is active; use SQLite's backup API or a coordinated checkpoint/backup.
- Keep FTS indexes rebuildable.
- Keep content hashes for assets and snapshots.
- Define retention settings for revisions and backups.
- Avoid database writes on every keystroke; batch/debounce while maintaining crash-recovery guarantees.
- Validate JSON payloads at application boundaries.
- Never use SQL string concatenation for user data.

## 7.3 Future cloud schema

Cloud schema is not part of the first offline release. When collaboration is approved, PostgreSQL may contain:

- users
- organizations
- memberships
- projects
- project_members
- invitations
- role_bindings
- sync_documents
- sync_updates
- comments
- assignments
- audit_events
- cloud_assets
- entitlements

Cloud data is metadata and collaboration state. Local project content remains exportable and locally owned. A cloud design must define encryption, retention, deletion and backup before implementation.

---

# 8. Service contracts

## 8.1 Command/event naming

Use commands for requests and events for facts.

Examples:
- `project.create`
- `project.open`
- `project.exportArchive`
- `document.create`
- `document.applyTransaction`
- `document.getSnapshot`
- `document.restoreRevision`
- `asset.import`
- `asset.resolve`
- `search.query`
- `publishing.export`
- `publishing.cancel`
- `workspace.saveLayout`

Events:
- `project.created`
- `document.saved`
- `document.revisionCreated`
- `asset.imported`
- `publishing.progress`
- `publishing.completed`
- `publishing.failed`
- `recovery.available`

## 8.2 IPC envelope

```ts
export interface CommandRequest<T> {
  requestId: string;
  command: string;
  payload: T;
}

export interface CommandSuccess<T> {
  requestId: string;
  ok: true;
  data: T;
}

export interface CommandFailure {
  requestId: string;
  ok: false;
  error: {
    code: string;
    message: string;
    retryable: boolean;
    details?: Record<string, unknown>;
  };
}

export type CommandResponse<T> =
  | CommandSuccess<T>
  | CommandFailure;
```

All IPC payloads must be runtime-validated using a schema library such as Zod or JSON Schema/Ajv. The renderer must not invoke arbitrary channel names.

## 8.3 Core local service interfaces

```ts
export interface ProjectService {
  create(input: CreateProjectInput): Promise<ProjectSummary>;
  open(projectId: string): Promise<OpenedProject>;
  rename(projectId: string, title: string): Promise<void>;
  archive(projectId: string): Promise<void>;
  exportArchive(projectId: string, destination: string): Promise<ExportedArchive>;
  restoreArchive(source: string): Promise<ProjectSummary>;
}

export interface DocumentService {
  create(input: CreateDocumentInput): Promise<DocumentSummary>;
  get(documentId: string): Promise<ManuscriptDocument>;
  applyTransaction(input: ApplyDocumentTransaction): Promise<SaveResult>;
  getRevisionHistory(documentId: string): Promise<RevisionSummary[]>;
  restoreRevision(documentId: string, revisionId: string): Promise<SaveResult>;
}

export interface AssetService {
  importFile(input: ImportAssetInput): Promise<AssetRecord>;
  resolve(assetId: string): Promise<ResolvedAsset>;
  verifyProjectAssets(projectId: string): Promise<AssetIntegrityReport>;
}

export interface PublishingService {
  preview(input: PreviewInput): Promise<PreviewResult>;
  export(input: ExportInput): Promise<ExportJob>;
  cancel(jobId: string): Promise<void>;
  getJob(jobId: string): Promise<ExportJob>;
}

export interface SearchService {
  query(input: SearchQuery): Promise<SearchResult[]>;
  rebuildIndex(projectId: string): Promise<void>;
}
```

## 8.4 Error codes

Use stable machine-readable codes:

| Code | Meaning |
|---|---|
| `PROJECT_NOT_FOUND` | Project does not exist |
| `PROJECT_LOCKED` | Project is open elsewhere or locked |
| `SCHEMA_UNSUPPORTED` | Project schema cannot be safely opened |
| `DOCUMENT_NOT_FOUND` | Document does not exist |
| `REVISION_CONFLICT` | Revision precondition failed |
| `ASSET_MISSING` | Referenced asset is missing |
| `ASSET_HASH_MISMATCH` | Asset integrity validation failed |
| `IMPORT_UNSUPPORTED` | Input format unsupported |
| `IMPORT_PARTIAL` | Import succeeded with conversion warnings |
| `EXPORT_VALIDATION_FAILED` | Output did not pass validation |
| `STORAGE_FULL` | Disk space is insufficient |
| `PERMISSION_DENIED` | Requested operation is not authorized |
| `OPERATION_CANCELLED` | User cancelled operation |
| `INTERNAL_ERROR` | Unexpected failure; log correlation ID only |

Error messages must be actionable and must not expose secrets or private file contents.

## 8.5 Optional cloud API contracts

Do not implement until local core is stable.

Illustrative REST endpoints:

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/v1/auth/session` | Create session |
| DELETE | `/v1/auth/session` | Revoke session |
| POST | `/v1/projects` | Register cloud project |
| GET | `/v1/projects/:id` | Read project metadata |
| POST | `/v1/projects/:id/invitations` | Invite contributor |
| DELETE | `/v1/projects/:id/members/:userId` | Remove member |
| GET | `/v1/projects/:id/members` | List members |
| POST | `/v1/projects/:id/comments` | Add comment |
| GET | `/v1/projects/:id/audit-events` | Read audit history |
| GET | `/v1/projects/:id/sync` | Sync bootstrap metadata |

Requirements:
- OpenAPI document is mandatory.
- Authentication and authorization must be separate.
- Enforce project membership on every operation.
- Rate-limit invitation and authentication endpoints.
- Use idempotency keys for retried writes where appropriate.
- Do not expose direct database identifiers as authorization.
- Revoke access server-side, not merely in the UI.
- Define data deletion and retention behavior.

## 8.6 Collaboration protocol

Use Yjs updates as the synchronization primitive only after POC validation.

The protocol must define:
- Document identity and schema version.
- Project/section authorization.
- Client identity and session.
- Update persistence.
- Awareness/presence payloads.
- Offline update queue.
- Reconnect and replay.
- Snapshot compaction.
- Conflict and migration behavior.
- Access revocation.
- Malformed update handling.

Presence data is ephemeral. It must not be confused with durable document content.

---

# 9. Security and privacy specification

## 9.1 Electron hardening

Required:
- `contextIsolation: true`
- `nodeIntegration: false`
- renderer sandbox enabled
- restrictive Content Security Policy
- explicit IPC allowlist
- validate every IPC payload
- restrict navigation and new windows
- no remote code execution
- no arbitrary preload exposure
- secure external-link handling
- update signature/integrity verification
- dependency and release scanning

## 9.2 Imported file safety

- Treat all imported files as untrusted.
- Enforce maximum file sizes and decompression limits.
- Protect against ZIP bombs and path traversal.
- Validate MIME by content where possible, not extension alone.
- Run parsers in a worker or isolated process where feasible.
- Never execute macros, scripts or embedded active content.
- Do not automatically fetch external images or links during import.
- Show warnings for unsupported or suspicious content.
- Preserve the original input.

## 9.3 Plugin security

The first release must not support arbitrary third-party native code plugins.

Future plugins should:
- Declare permissions.
- Have explicit API scopes.
- Run in a sandboxed worker/process or WASM runtime.
- Receive capability handles rather than raw filesystem access.
- Be versioned and signed where distribution requires it.
- Be revocable and disableable.
- Be tested against malicious inputs.
- Never receive credentials by default.

## 9.4 Privacy defaults

- No content telemetry.
- No automatic manuscript upload.
- No hidden AI processing.
- No analytics containing text, titles, source names or asset names.
- Opt-in diagnostic reports must redact paths and personal data.
- Cloud synchronization is visibly enabled/disabled.
- Users can export and delete their data.
- AI requests show the provider and the data being sent.

---

# 10. Licensing and zero-budget operating model

This table is a preliminary engineering inventory, not legal advice. Verify the exact version and license of every dependency at the time it is added. Transitive dependencies, bundled binaries, fonts, icons and assets require separate review.

| Component | Expected license family | Preliminary assessment | Required action |
|---|---|---|---|
| Electron | MIT | Permissive | Include notices; review bundled Chromium notices |
| React | MIT | Permissive | Preserve license |
| TypeScript | Apache-2.0 | Permissive | Preserve notices |
| Vite | MIT | Permissive | Preserve license |
| pnpm | MIT | Permissive | Preserve license |
| Turborepo | MIT | Permissive | Verify selected version |
| Zustand | MIT | Permissive | Preserve license |
| TanStack Query | MIT | Permissive | Preserve license |
| ProseMirror packages | MIT | Permissive | Audit each package |
| Lexical (alternative) | MIT | Permissive | Audit package set |
| Yjs | MIT | Permissive | Preserve license |
| y-prosemirror | MIT | Permissive | Verify current repository license |
| Hocuspocus | MIT (verify package/version) | Candidate | Check all server packages |
| Three.js | MIT | Permissive | Preserve license |
| Konva | MIT | Permissive | Verify package and dependencies |
| Fabric.js (alternative) | MIT | Permissive | Verify package and dependencies |
| Paged.js | MIT | Permissive | Verify current distribution |
| PDF.js | Apache-2.0 | Permissive | Include notices |
| Typst | Apache-2.0 (verify release) | Permissive | Verify compiler and fonts |
| SQLite | Public domain | Very permissive | Record provenance |
| PostgreSQL | PostgreSQL License | Permissive | Preserve notices |
| Fastify | MIT | Permissive | Audit plugins |
| Rust toolchain | MIT OR Apache-2.0 | Permissive | Preserve notices |
| Playwright | Apache-2.0 | Permissive | Verify browser distribution terms |
| Vitest | MIT | Permissive | Preserve license |
| EPUBCheck | BSD-3-Clause (verify release) | Permissive | Verify current release |
| HarfBuzz | MIT OR Unicode-DFS-2016 | Permissive with notices | Verify build configuration |
| ICU | Unicode license | Permissive | Include Unicode notices |
| Font assets | Varies | Potentially restrictive | Verify redistribution and embedding rights |

## 10.1 Core license strategy

MPL-2.0 is a candidate for the open-source application core because it is file-level copyleft and can allow proprietary modules to coexist under defined conditions. It is not automatically the best choice.

Before committing:
- Compare MPL-2.0, Apache-2.0 and AGPL-3.0.
- Decide whether hosted modifications must be shared.
- Decide how commercial extensions interact with core interfaces.
- Define contributor licensing and copyright ownership.
- Review trademark policy separately from code license.
- Obtain qualified legal review before public commercial distribution.

Do not market the product as “open source” if essential core capabilities are unavailable under the published open-source license.

## 10.2 Required compliance automation

Create:
- `LICENSE`
- `NOTICE`
- `THIRD_PARTY_NOTICES.md`
- `docs/licensing/DEPENDENCY_INVENTORY.md`
- Software Bill of Materials (CycloneDX or SPDX)
- License allowlist/denylist
- CI dependency/license scan
- Font and creative asset provenance register

No dependency is approved solely because its npm package is free to install.

## 10.3 Zero-budget operating constraints

The following should be possible without paid infrastructure:
- Local development.
- Local database.
- Offline testing.
- Local builds.
- Unit and E2E tests.
- Local export and rendering.
- Self-hosted collaboration development.
- Open-source repository and issue tracking within free quotas.

Potential unavoidable costs:
- Apple Developer ID distribution/signing and notarization.
- Windows code-signing certificate for direct installer distribution.
- Hosted servers, domains, storage and email delivery.
- Commercial fonts, stock assets and proprietary SDKs.
- Paid AI inference.

Do not make any of these mandatory for core local use. Investigate Microsoft Store signing and unsigned/test builds as distribution alternatives, but verify current account and submission requirements.

---

# 11. Performance, reliability and quality targets

These are initial targets, not guarantees. Validate on representative machines and adjust only through documented ADRs.

| Metric | Initial target |
|---|---|
| Cold start | Under 4 seconds on agreed reference hardware |
| Workspace navigation | P95 under 150 ms |
| Common editor input | P95 under 50 ms |
| Save acknowledgment | P95 under 100 ms after durable commit; measure separately from UI debounce |
| Search | P95 under 300 ms on agreed indexed fixture |
| Common transitions | 60 FPS target |
| 3D preview | 30–60 FPS depending on device and scene |
| Offline open/edit/export | No network dependency |
| Recovery | No acknowledged durable local edit lost |
| Export | Progress, cancellation and validation report available |

## 11.1 Required benchmark fixtures

- 1,000-page structured manuscript.
- 100,000-word manuscript.
- 500-image magazine project.
- 5,000-reference research library.
- Unicode and RTL content.
- Long tables and footnotes.
- DOCX with complex styles.
- Large PDF import.
- High-resolution cover and interior images.
- Large page count 3D book.

## 11.2 Test strategy

- Unit: document model, schema, migrations, geometry, pagination inputs.
- Property-based: tree invariants, serialization and import normalization.
- Integration: SQLite transactions, asset store, import/export and event flows.
- E2E: critical user journeys using Playwright.
- Visual regression: representative pages and workspace states.
- Accessibility: keyboard, screen reader semantics and contrast.
- Security: malformed documents, archive traversal, IPC validation and plugin boundaries.
- Performance: startup, typing, save, search, pagination and 3D.
- Recovery: process termination and corrupted cache/index scenarios.

## 11.3 Definition of done

A feature is complete only when:
- Requirements IDs are linked.
- UX states are implemented (loading, empty, error, success, disabled).
- Input validation exists.
- Unit/integration/E2E tests are added at appropriate levels.
- Accessibility is checked.
- Error handling is actionable.
- Performance is measured if relevant.
- Documentation and API contracts are updated.
- No placeholder behavior remains.
- macOS and Windows behavior is verified.

---

# 12. Proof-of-concept plan

POCs are time-boxed experiments. Do not turn them into production modules before the decision is made.

## POC-01: Electron versus Tauri

Build the same minimal workspace in both:
- one window and multiple tabs
- local file open/save
- SQLite read/write
- ProseMirror editor
- WebGL 3D scene
- file drag/drop
- native dialogs
- keyboard shortcuts

Measure startup, idle memory, large document memory, typing latency, 3D FPS, packaging complexity and OS-specific defects.

**Pass gate:** no critical platform defect; measured performance fits target hardware; security model is acceptable. Record weighted scores and trade-offs.

## POC-02: Editor engine

Compare ProseMirror, Lexical and Tiptap's open-source capabilities using:
- 50,000 words
- 20 chapters
- nested headings
- lists, tables and images
- footnote prototype
- custom semantic blocks
- undo/redo
- import/export serialization
- schema migration
- Yjs binding

**Pass gate:** stable structured model, reliable serialization, extension path and collaboration feasibility.

## POC-03: Pagination and PDF

Compare Paged.js, Chromium print and Vivliostyle if appropriate. Test:
- chapter starts
- running headers
- page numbers
- widow/orphan behavior
- footnotes
- tables across pages
- image placement
- page sizes and bleed
- font fallback
- RTL and Unicode

**Pass gate:** reproducible page output, acceptable layout fidelity, testable overflow and licensing clearance.

## POC-04: Composition engine

Compare DOM/SVG, Konva and Fabric.js for:
- text frames
- image frames
- layers
- ruler/grid
- snapping
- multi-select
- resize/rotate
- undo/redo
- 100+ objects on a spread

**Pass gate:** precision, accessibility, responsive interactions and manageable model complexity.

## POC-05: Collaboration

Two or more clients edit one document. Test:
- simultaneous typing
- independent sections
- overlapping formatting
- offline edits
- reconnection
- duplicate/reordered updates
- server restart
- authorization and revocation
- schema migration
- large update batches

**Pass gate:** no silent loss of accepted edits; deterministic persistence/recovery; permission checks are server-side.

## POC-06: 3D book

Compare Three.js and Babylon.js using the same book geometry and publication textures. Measure:
- 100, 500 and 1,000 page representations
- page turn
- camera controls
- lighting/materials
- texture streaming
- GPU memory
- reduced-motion behavior
- low-end integrated graphics

**Pass gate:** visually credible output and bounded memory. Use texture atlases/representative page surfaces rather than one high-resolution texture per page if necessary.

## POC-07: Local-first reliability

Test:
- offline create/edit/save
- force quit during write
- reopen and recover
- restore revision
- missing asset
- corrupt search index
- interrupted import
- disk full
- backup while DB active
- project move to another OS
- schema migration

**Pass gate:** no corruption of the original project; recoverable state and clear user-facing errors.

## 12.1 Weighted scorecard

| Dimension | Weight |
|---|---:|
| Rendering and performance | 25% |
| Product capability fit | 20% |
| Cross-platform consistency | 15% |
| Maintainability | 15% |
| Licensing and cost | 10% |
| Extensibility | 10% |
| Ecosystem maturity | 5% |

Score each candidate from 1–5. Weighted score does not override a critical security, licensing, accessibility or reliability failure.

---

# 13. Repository structure

Use a monorepo, but do not create packages without a meaningful boundary.

```text
universal-creative-studio/
├── apps/
│   ├── desktop/
│   │   ├── main/
│   │   ├── preload/
│   │   ├── renderer/
│   │   └── resources/
│   ├── collaboration-server/       # later
│   └── api-server/                 # later
├── packages/
│   ├── contracts/
│   ├── domain-projects/
│   ├── domain-documents/
│   ├── document-editor/
│   ├── asset-manager/
│   ├── local-storage/
│   ├── search/
│   ├── importers/
│   ├── publishing/
│   ├── pagination/
│   ├── composition/
│   ├── viewer-3d/
│   ├── design-system/
│   ├── workspace-shell/
│   ├── plugin-sdk/                 # later
│   └── utilities/
├── services/
│   ├── project-service/
│   ├── document-service/
│   ├── asset-service/
│   └── publishing-service/
├── native/                         # only after profiling
│   └── rust/
├── schemas/
│   ├── project/
│   ├── document/
│   ├── plugin/
│   └── export-profile/
├── tests/
│   ├── fixtures/
│   ├── integration/
│   ├── e2e/
│   ├── visual/
│   ├── performance/
│   ├── security/
│   └── interoperability/
├── docs/
│   ├── product/
│   ├── requirements/
│   ├── architecture/
│   ├── adr/
│   ├── api/
│   ├── schemas/
│   ├── licensing/
│   ├── security/
│   ├── testing/
│   └── operations/
├── scripts/
├── .github/
│   └── workflows/
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── eslint.config.js
├── prettier.config.js
├── LICENSE
├── NOTICE
├── THIRD_PARTY_NOTICES.md
├── CONTRIBUTING.md
├── SECURITY.md
├── CODE_OF_CONDUCT.md
└── README.md
```

## 13.1 Repository rules

- Main branch must remain buildable.
- Protect main branch and require CI checks.
- Use conventional commits or an equally consistent commit policy.
- Use Changesets or another explicit package versioning mechanism.
- Keep `pnpm-lock.yaml` committed.
- Keep Rust lockfiles if native workspace is introduced.
- No generated build output in source control unless explicitly required.
- No secrets in repository.
- Every package declares public exports.
- No circular dependencies.
- Use structured logging with redaction.
- Avoid production `console.log`.
- Document local development setup from a clean machine.
- Provide reproducible build instructions.

---

# 14. UX and visual design requirements

## 14.1 Experience direction

The interface should feel like a professional creative studio: clear hierarchy, refined typography, purposeful depth, responsive panels and a spacious canvas. Avoid generic office-suite styling and avoid excessive decoration that reduces productive space.

Separate three design systems:
1. Application interface system.
2. Publication typography/layout system.
3. 3D scene/material system.

## 14.2 Workspace layout

Initial workspace regions:
- Global navigation / project switcher.
- Project navigator and outline.
- Main editor or canvas.
- Context-sensitive inspector.
- Bottom status/activity region.
- Command palette.

Users should be able to resize and hide panels. Persist layout locally.

## 14.3 Motion

Motion must:
- Communicate state or spatial continuity.
- Never delay typing, saving or navigation.
- Be interruptible.
- Respect reduced motion.
- Avoid gratuitous looping.
- Avoid layout shifts.
- Be measured on integrated GPUs.

## 14.4 Accessibility

- Full keyboard navigation.
- Visible focus.
- Semantic controls.
- Screen-reader labels.
- Accessible document structure.
- Reading order validation.
- Contrast checks.
- Reduced-motion support.
- Accessible PDF/EPUB where technically supported.
- Alt text and image descriptions.

## 14.5 Typography

Investigate HarfBuzz and ICU for shaping and internationalization. Define font fallback and substitution behavior. Font embedding must respect font license terms. Do not assume macOS fonts exist on Windows.

---

# 15. Module-by-module implementation plan and exit criteria

## Stage 0 — Product/architecture validation

Deliver:
- Repository audit.
- Requirement traceability matrix.
- POC results.
- ADR decisions.
- Licensing inventory.
- Architecture diagrams.
- Initial design system principles.

Exit:
- No unresolved critical desktop, document model, persistence, pagination or licensing blocker.
- Every chosen technology has recorded evidence.
- P0 requirements are mapped to implementation tasks.

## Stage 1 — Desktop foundation

Build:
- Electron shell.
- Secure preload and IPC.
- Window lifecycle.
- Workspace shell.
- Project dashboard.
- SQLite initialization and migrations.
- Project creation/open/close.
- Local project manifest.
- Logging and crash reporting (local only).

Exit:
- Create project, close application, reopen project on macOS and Windows.
- No network required.
- Security configuration tests pass.
- No unimplemented visible controls.

## Stage 2 — Writing Studio

Build:
- Document schema and migration.
- Editor integration.
- Chapter/section outline.
- Formatting and semantic styles.
- Undo/redo.
- Local save and revisions.
- Search and word count.
- Image insertion.

Exit:
- Create 100,000-word fixture, edit, save, restart and recover.
- Document tree invariants pass.
- Editing performance target measured.

## Stage 3 — Import/export

Build:
- Markdown importer/exporter.
- DOCX importer with warnings.
- PDF generation.
- EPUB generation.
- Page preview.
- Export profile.
- EPUBCheck and PDF validation.
- Import/export regression fixture library.

Exit:
- Supported fixtures pass round-trip checks.
- Unsupported content is reported.
- Source imports remain unchanged.
- PDF and EPUB outputs validate.

## Stage 4 — Research Studio

Build:
- Research sources.
- Notes and annotations.
- PDF attachment/viewer.
- Document-to-source relationships.
- Bibliography generation.
- Optional Zotero integration.

Exit:
- Source links remain stable through revision and export.
- Citation fixtures validate.
- Offline core research access works.

## Stage 5 — Composition Studio

Build:
- Page canvas.
- Frames and layers.
- Grid/rulers/snapping.
- Master pages.
- Text flow.
- Edition-specific layout.
- Overflow and preflight.

Exit:
- Magazine/book sample can be composed and exported without source manuscript corruption.
- Page geometry and output match test fixtures.

## Stage 6 — Collaboration Studio

Build:
- Identity and invitation.
- Roles/permissions.
- Yjs sync adapter.
- Offline update queue.
- Comments and suggestions.
- Revision/audit events.
- Self-hosted server deployment.

Exit:
- Multi-client tests pass, offline edits reconcile, revocation works and no accepted edits disappear silently.

## Stage 7 — 3D Studio

Build:
- Book geometry.
- Cover and page materials.
- Page navigation.
- Page-turn animation.
- Texture streaming.
- Adaptive quality.

Exit:
- Preview is derived from actual publication output.
- Memory and FPS are measured on representative hardware.
- Reduced motion and fallback rendering work.

## Stage 8 — Extensions

Build:
- Plugin manifest.
- SDK.
- Permissions.
- Sandboxed execution.
- Extension lifecycle.
- Compatibility rules.

Exit:
- A sample plugin can be installed, authorized, disabled, upgraded and removed without unrestricted host access.

## Stage 9 — Commercial ecosystem

Build:
- Optional hosted collaboration.
- Cloud backup.
- Organization administration.
- Commercial entitlement service.
- Managed publishing integrations.
- Billing only when business validation justifies it.

Exit:
- Open-source local core works independently of commercial services.
- Entitlement failures never lock users out of their local project data.

---

# 16. First release definition

The first usable release is an offline-first professional book creation and publishing studio.

Included:
- Dashboard and local projects.
- Structured manuscript editor.
- Chapter and section management.
- Typography and paragraph styles.
- Asset management.
- DOCX/Markdown import.
- PDF/EPUB export.
- Page preview.
- Local revision history.
- Backup and restore.
- Basic publication themes.

Excluded from first release:
- Full magazine editor.
- Full comic editor.
- Real-time collaboration.
- Marketplace.
- Enterprise administration.
- Hosted AI.
- Advanced 3D physics/page simulation.

These exclusions are sequencing decisions, not cancellation of the long-term product direction.

---

# 17. Acceptance test journeys

These end-to-end journeys are mandatory for the first usable release.

### Journey A: Offline project lifecycle
1. Launch application with network disabled.
2. Create a book project.
3. Create chapters and sections.
4. Write and format content.
5. Insert an image.
6. Save and close.
7. Reopen project.
8. Verify content and asset integrity.

Expected: all steps succeed without network.

### Journey B: Import an existing manuscript
1. Select a DOCX file.
2. Preserve original source.
3. Parse supported content.
4. Display conversion report.
5. Open converted manuscript.
6. Inspect headings, paragraphs, images and tables.
7. Save as project.

Expected: supported structure is preserved; unsupported constructs are explicitly reported.

### Journey C: Publish
1. Select an edition profile.
2. Generate page preview.
3. Resolve validation errors.
4. Export PDF.
5. Export EPUB.
6. Run validators.
7. Reopen output in independent viewers.

Expected: validated outputs and a reproducible export report.

### Journey D: Recovery
1. Edit document.
2. Wait for durable save.
3. Force-terminate application.
4. Relaunch.
5. Inspect recovery state.
6. Restore if necessary.

Expected: no acknowledged durable edit is lost.

### Journey E: Portability
1. Export project archive.
2. Verify archive hashes.
3. Copy archive to another supported OS.
4. Restore.
5. Open and edit.
6. Re-export.

Expected: no dependency on original absolute paths or cloud account.

---

# 18. Product analytics and business validation

Analytics must be privacy-preserving and opt-in. Do not collect manuscript text or private asset metadata.

Useful aggregate product metrics, only with consent:
- Project creation completion.
- Import success/failure rates.
- Export success/failure rates.
- Time to first successful publication.
- Recovery incidents.
- Feature adoption.
- User-reported task completion.
- Crash-free sessions.

Before expanding to every creator segment:
- Interview independent authors.
- Interview editors.
- Interview magazine artists.
- Interview researchers.
- Observe existing workflows.
- Identify which workflows users refuse to replace.
- Test clickable prototypes.
- Measure task completion and willingness to switch/pay.

Initial go-to-market focus: independent authors and small editorial teams. Universal architecture does not require universal initial marketing.

---

# 19. Open risks and questions requiring evidence

Do not silently invent answers to these questions. Resolve them through POCs or explicit product-owner approval.

1. Minimum supported macOS and Windows versions.
2. Minimum RAM and GPU baseline.
3. Whether project database is a single-user local database or supports safe multi-process access.
4. Exact project archive format and encryption policy.
5. Final document schema for footnotes, citations, equations and cross-references.
6. Final choice of Electron or Tauri.
7. Final editor choice.
8. Pagination engine and typography fidelity.
9. Whether composition uses a hybrid DOM/SVG/canvas model.
10. 3D representation strategy for large publications.
11. Cloud hosting and self-hosting support boundaries.
12. Open-source license and contributor agreement.
13. Commercial feature boundary.
14. Public macOS distribution strategy within zero-budget constraint.
15. Font licensing and redistribution policy.
16. Plugin isolation strategy and threat model.

---

# 20. Source documentation and research links

Use official documentation and verify current version-specific behavior during implementation.

## Desktop and build
- Electron security: https://www.electronjs.org/docs/latest/tutorial/security
- Electron process model: https://www.electronjs.org/docs/latest/tutorial/process-model
- Tauri: https://tauri.app/
- Vite: https://vite.dev/
- pnpm: https://pnpm.io/
- Turborepo: https://turbo.build/repo/docs

## Editor and collaboration
- ProseMirror: https://prosemirror.net/docs/
- Lexical: https://lexical.dev/
- Tiptap: https://tiptap.dev/
- Yjs: https://docs.yjs.dev/
- y-prosemirror: https://github.com/yjs/y-prosemirror
- Hocuspocus: https://tiptap.dev/docs/hocuspocus

## Rendering and 3D
- Three.js: https://threejs.org/docs/
- Babylon.js: https://doc.babylonjs.com/
- Konva: https://konvajs.org/docs/
- Fabric.js: https://fabricjs.com/
- Paged.js: https://pagedjs.org/
- Vivliostyle: https://vivliostyle.org/
- PDF.js: https://mozilla.github.io/pdf.js/
- Typst: https://typst.app/docs/

## Data and services
- SQLite: https://www.sqlite.org/docs.html
- SQLite FTS5: https://www.sqlite.org/fts5.html
- PostgreSQL: https://www.postgresql.org/docs/
- Fastify: https://fastify.dev/docs/latest/

## Publishing standards
- W3C EPUB: https://www.w3.org/publishing/epub/
- EPUBCheck: https://github.com/w3c/epubcheck
- PDF Association: https://pdfa.org/
- HarfBuzz: https://harfbuzz.github.io/
- ICU: https://icu.unicode.org/

## Security, testing and licensing
- OWASP: https://owasp.org/
- Playwright: https://playwright.dev/docs/intro
- Vitest: https://vitest.dev/
- Rust: https://www.rust-lang.org/
- SPDX: https://spdx.dev/
- CycloneDX: https://cyclonedx.org/
- MPL 2.0: https://www.mozilla.org/en-US/MPL/2.0/
- Apache 2.0: https://www.apache.org/licenses/LICENSE-2.0
- AGPL 3.0: https://www.gnu.org/licenses/agpl-3.0.html

---

# 21. Final instruction to the implementation agent

Do not start by generating a large amount of application code.

Execute in this order:

1. Audit the existing repository and report its actual state.
2. Confirm the product boundary and P0 requirements.
3. Create the requirement traceability matrix.
4. Run POC-01 through POC-07 in isolated branches or workspaces.
5. Produce ADRs with benchmark evidence and licensing findings.
6. Freeze the initial architecture and document format.
7. Implement Stage 1 only.
8. Demonstrate Stage 1 acceptance journeys on macOS and Windows.
9. Proceed to Stage 2 only after Stage 1 passes.
10. Continue one milestone at a time.

At every milestone, report:
- Requirements completed.
- Requirements not completed.
- ADRs added or changed.
- Files/modules changed.
- Tests and platforms tested.
- Performance measurements.
- Security/licensing findings.
- Known defects.
- Exit criteria evidence.
- Next milestone prerequisites.

**The objective is not to produce the largest codebase quickly. The objective is to establish a technically sound, secure, maintainable and genuinely usable creative platform whose core project data remains under the creator's control.**


---

# 22. Complete product operating model

This section turns the baseline into a product-wide operating model. It is normative unless a later ADR records an evidence-backed change.

## 22.1 Product definition in one sentence

Universal Creative Studio (UCS) is an offline-first, extensible desktop environment in which creators manage source material, write and edit structured documents, research, design publication layouts, review work with collaborators, and produce validated digital or print-ready editions from one portable project.

## 22.2 Product boundaries

UCS is a creative production environment, not an operating system, general-purpose cloud drive, social network, hosted publishing marketplace, or mandatory AI wrapper. It integrates with those systems through explicit adapters when useful.

The product has three architectural planes:

1. **Creation plane:** projects, documents, editor, research, assets, comments, composition and previews.
2. **Production plane:** import, conversion, pagination, rendering, preflight, export and release packaging.
3. **Extension plane:** plugins, themes, export profiles, integrations and optional commercial capabilities.

The local desktop application is the primary product. Cloud services are an optional capability layer, never a prerequisite for local project ownership.

## 22.3 Personas and jobs to be done

| Persona | Primary job | Required workflow | Success measure |
|---|---|---|---|
| Author | Turn an idea or manuscript into a finished book | Plan → draft → revise → compose → validate → export | Can finish and reproduce an edition without leaving the project |
| Editor | Improve structure, clarity and correctness | Review → comment → suggest → resolve → approve | Every change and unresolved issue is traceable |
| Researcher | Collect and connect source material | Capture → annotate → cite → synthesize → write | Every claim can be traced to a source record |
| Illustrator / comic creator | Combine text and visual assets into sequential pages | Asset preparation → page composition → preview → export | Page geometry and asset placement survive export |
| Publisher / production designer | Prepare reliable editions for different channels | Configure profile → preflight → proof → release | Repeatable output with documented warnings |
| Contributor | Work on a defined part of a project | Accept invitation → access scope → edit/review → submit | Clear permissions and no accidental access to unrelated projects |
| Plugin developer | Extend a defined capability | Read API → implement adapter → test → package → sign | Extension can be installed, updated and removed safely |

## 22.4 Product-level non-goals for the first release

- A full vector illustration application comparable to dedicated drawing software.
- A full raster image editor.
- A complete video or audio nonlinear editor.
- A full reference manager with every academic database integration.
- A general cloud file storage replacement.
- A public marketplace or social feed.
- A proprietary lock-in project format.
- Mandatory generative AI.
- Real-time multi-user editing before local document transactions and recovery are reliable.

The application may link to external specialist tools and preserve their source assets.

## 22.5 Product capability maturity

Use these maturity labels in all planning, UI and release notes:

- **M0 — Not designed:** no approved requirement or contract.
- **M1 — Designed:** UX and technical contract exist; no working implementation.
- **M2 — Prototype:** limited proof of concept; not safe for production work.
- **M3 — Functional:** works for documented cases; known limitations are visible.
- **M4 — Production-ready:** acceptance tests, recovery, accessibility, packaging and security requirements pass.
- **M5 — Maintained:** telemetry-free or consent-based diagnostics, support process, migration policy and compatibility commitments exist.

Never represent M1 or M2 functionality as shipped.

# 23. End-to-end product workflows

## 23.1 First launch and workspace setup

1. Launch without requiring account creation.
2. Show a concise welcome screen explaining local-first storage and optional online capabilities.
3. Ask the user to select or accept a default workspace location. Explain that projects are portable packages and that the workspace is an index, not the only copy.
4. Offer a short guided tour that can be skipped and replayed.
5. Show a start surface with **New Project**, **Open Project**, **Import**, **Recover Project** and **Learn**.
6. Run a local environment check: writable storage, available disk space, application version, supported rendering features and project compatibility.
7. Do not request cloud permissions, AI credentials, analytics consent or plugin access during first launch.
8. Persist setup completion locally. Provide a reset option in Preferences.

Acceptance:
- A first-time user can create and save a project in airplane mode.
- No network request is required to reach the workspace.
- The application explains where project data is stored before the first save.

## 23.2 New project workflow

1. User chooses New Project.
2. Select project intent: Book, Article/Essay, Research Work, Magazine/Issue, Comic/Sequential Art, or Blank Structured Project. These are templates over a shared project model, not separate databases.
3. Enter title, optional subtitle, author/owner, language, intended output and optional description.
4. Choose a starter structure or start blank.
5. Select a workspace location or use the default.
6. The project service creates a temporary package, writes the manifest and database, creates standard directories, validates the package, and atomically renames it to its final location.
7. The project opens in the appropriate workspace with an initial document and a visible save state.
8. The project appears in Recents only after creation succeeds.

Failure behavior:
- If creation fails, remove only the temporary package created by this operation.
- Never leave a half-created project in Recents.
- Explain the failed path and offer a safe alternative location.
- Do not silently fall back to a cloud location.

## 23.3 Write and revise workflow

1. Open a project and select a document from the Navigator.
2. Load the document snapshot and latest operation sequence.
3. Hydrate editor state from the canonical structured document model.
4. Apply user input as editor transactions.
5. Validate transactions against schema and document invariants.
6. Commit operations to the local persistence layer using a transaction.
7. Update the in-memory document revision and save indicator.
8. Update search indexes and derived counts asynchronously.
9. Create recovery checkpoints according to policy.
10. On close or project switch, flush pending transactions and confirm completion before releasing the project lock.

Autosave requirements:
- Autosave is transaction-based and should not block typing.
- Show states: **Saved**, **Saving**, **Offline changes pending** (only when sync is enabled), **Save failed**, and **Read-only**.
- Never display Saved until the durable local commit succeeds.
- A save failure must preserve the in-memory state and offer retry, export recovery copy, or reopen recovery.
- The application must not use a debounce timer as the only durability guarantee.

## 23.4 Import workflow

1. User selects Import and chooses source files.
2. Detect format by file signature and validated parser, not extension alone.
3. Inspect the source without modifying it.
4. Display an import report: detected format, estimated content, supported structures, unsupported constructs, external resources and security warnings.
5. Let the user select a destination project or create a new one.
6. Convert into a staging area while preserving the original source.
7. Map headings, paragraphs, lists, tables, notes, images, links, metadata and page breaks into the canonical document model where supported.
8. Preserve unconvertible source material as an attachment and record conversion warnings.
9. Validate converted documents and asset references.
10. Commit the import atomically. If validation fails, discard only the staging data.
11. Present a side-by-side or structured import report and allow undo of the import operation.

Never claim pixel-perfect conversion for formats with incompatible layout models. Import fidelity is reported by construct, not by a vague percentage.

## 23.5 Research and citation workflow

1. Create a source record manually or capture a URL/file.
2. Store source metadata separately from notes and quotations.
3. Preserve the original file or URL metadata where legally and technically possible.
4. Add annotations with page/section/locator information.
5. Link source records to claims, passages or footnotes.
6. Select a citation style profile for an edition.
7. Generate citations and bibliography as derived output.
8. Run a citation preflight to find missing metadata, uncited references and broken links.
9. Export source lists and annotations in an interoperable format where supported.

The research module must distinguish verbatim quotations from paraphrases and user-authored notes. It must not invent source metadata.

## 23.6 Composition workflow

1. Choose or create an Edition from the source manuscript.
2. Select trim size or digital target profile.
3. Select page geometry: margins, columns, bleed, gutter, header/footer regions and page numbering.
4. Choose typography roles and font assets with license status.
5. Map semantic styles (Title, Heading 1, Body, Quote, Caption, Footnote, etc.) to edition-specific visual styles.
6. Configure front matter, body matter, back matter and running matter.
7. Preview pagination and inspect overflow, widows/orphans, blank pages, missing fonts and image resolution.
8. Make layout changes in the edition layer, not by corrupting source manuscript semantics.
9. Lock approved layout regions only when needed; keep locked and flowing content visibly distinct.
10. Save the edition profile and render a reproducible proof.

## 23.7 Preflight and export workflow

1. User selects an edition and output target.
2. Export planner resolves target requirements and dependencies.
3. Validate document structure, assets, fonts, links, citations, metadata, page geometry and licensing notices.
4. Display errors, warnings and informational findings with navigation to the affected content.
5. User fixes errors or explicitly accepts permitted warnings.
6. Renderer creates output in a temporary export directory.
7. Run structural validation on the generated artifact.
8. Compute checksums and write an export manifest containing source revision, edition revision, renderer version, profile version and warnings.
9. Atomically move the validated output to the selected destination.
10. Keep the previous export intact unless the user explicitly replaces it.

Export targets should be implemented as adapters. Initial candidates: PDF, EPUB 3, HTML package, Markdown and DOCX. Print-ready PDF and accessible EPUB require separate preflight profiles.

## 23.8 Collaboration workflow

Collaboration is opt-in and enabled only after a user configures a self-hosted or approved service.

1. Owner creates a collaboration space or connects an existing endpoint.
2. Owner selects a project and explicitly chooses what to share.
3. Owner assigns a role and scope to each invitee.
4. Service creates an invitation with expiry and revocation capability.
5. Contributor accepts and authenticates.
6. Client downloads authorized project metadata and content.
7. Local edits are recorded as operations with stable actor and operation IDs.
8. Sync engine uploads operations and downloads remote operations.
9. Conflict detection runs at the document/semantic-block level.
10. Non-conflicting operations merge automatically; ambiguous edits create a conflict task for human resolution.
11. Permission changes and revocations propagate; revoked clients cannot fetch new content.
12. Owner can export an audit log and disable collaboration without deleting the local project.

Do not promise instantaneous revocation of data already downloaded to an authorized offline device.

## 23.9 3D presentation workflow

1. Select an edition with a validated page sequence.
2. Build a 3D preview scene from the edition's page dimensions, cover, spine and page assets.
3. Generate page textures or use a controlled texture cache.
4. Load a lightweight preview model and interaction controls.
5. Allow orbit, zoom, page navigation, open/close and lighting presets.
6. Keep a direct **Return to 2D proof** action.
7. Make 3D preview optional and non-blocking for export.
8. Use reduced-motion behavior and a static fallback.
9. Never imply that a 3D mockup is a print-production proof.

# 24. Information architecture and navigation

## 24.1 Global application map

```mermaid
flowchart TD
  A[Application Launch] --> B[Home / Recent]
  B --> C[Workspace]
  B --> D[Open Project]
  B --> E[Import]
  B --> F[Preferences]
  C --> G[Project Navigator]
  C --> H[Writing Studio]
  C --> I[Research Studio]
  C --> J[Assets]
  C --> K[Composition Studio]
  C --> L[Review]
  C --> M[3D Preview]
  C --> N[Export / Publish]
  C --> O[Project Settings]
  F --> P[Appearance and Accessibility]
  F --> Q[Storage and Backup]
  F --> R[AI Providers]
  F --> S[Extensions]
  F --> T[Privacy and Diagnostics]
```

## 24.2 Navigation rules

- Global navigation is stable across projects.
- Project navigation is scoped to the active project.
- The same document identity is retained when switching between Writing, Research, Review and Composition contexts.
- A context switch must not silently change the selected edition or overwrite document content.
- Provide breadcrumbs for nested objects.
- Preserve panel visibility, width and last active tool per workspace, with a reset-layout action.
- Search must distinguish project-local search from global workspace search.
- Every destructive action has a clear target, consequence and recovery path.

## 24.3 Required screens and states

| Screen | Required elements | Empty state | Failure state |
|---|---|---|---|
| Home | Recents, templates, New/Open/Import, recovery | Guided first action | Recent index unavailable; browse manually |
| Project setup | Type, title, language, location, template | Defaults explained | Location unavailable |
| Workspace | Navigator, editor/canvas, inspector, status | Create first item | Project locked/corrupt |
| Writing | Outline, editor, formatting, comments, word stats | Add first section | Document migration/read failure |
| Research | Sources, annotations, linked passages | Capture first source | Source unreachable/parser failure |
| Assets | Folders, metadata, preview, usage | Add first asset | Unsupported/corrupt asset |
| Composition | Page canvas, page list, inspector, styles | Choose edition/profile | Missing fonts or layout engine |
| Review | Comment threads, suggestions, status, filters | Invite reviewer/add comment | Permission denied |
| 3D Preview | Model viewport, navigation, lighting | Generate preview | GPU fallback/static proof |
| Export | Target, profile, preflight, destination | Choose target | Validation/render failure |
| Preferences | Appearance, keyboard, storage, privacy, providers | Defaults | Setting migration failure |
| Extension Manager | Installed, trusted, permissions, updates | Browse local packages | Invalid signature/compatibility |

## 24.4 Workspace layout specification

Desktop workspace uses four resizable zones:
- **Top application bar:** project identity, global actions, sync state if enabled, search and window controls.
- **Left navigation rail/panel:** project outline, collections and module navigation.
- **Central work surface:** writing editor, research view, composition canvas or 3D viewport.
- **Right inspector:** context-sensitive properties, metadata, typography, layout, comments or asset details.
- **Bottom status area:** save state, current selection context, word/page counts, zoom and diagnostics.

Do not force all panels open on small screens. Persist panel configuration per workspace. Support a distraction-free mode and a focus mode without hiding critical save/failure state.

# 25. Domain model and ownership boundaries

## 25.1 Aggregate roots

| Aggregate | Owns | Must not own |
|---|---|---|
| Workspace | Recent projects, local indexes, preferences | Canonical manuscript content |
| Project | Manifest, project identity, membership metadata, project database | Global user preferences |
| Document | Semantic blocks, metadata, revision history | Edition-specific page geometry |
| Edition | Target profile, style mapping, layout overrides, output metadata | Canonical source manuscript |
| Asset | Binary file, checksum, media metadata, references | Document semantics |
| Research source | Bibliographic metadata, capture metadata, annotations | Generated citation text |
| Review thread | Anchored comments, suggestions, resolution state | Canonical document content outside accepted suggestions |
| Plugin installation | Package identity, permissions, version and trust state | Arbitrary unrestricted application access |
| Export job | Input revisions, profile, logs, outputs | Mutable source content |

## 25.2 Identity strategy

- Use UUIDv7 where supported for sortable local identifiers; otherwise UUIDv4 with explicit timestamps.
- IDs are immutable and never reused.
- Each operation has a globally unique operation ID.
- Each actor/device has a stable local actor ID, with a user identity only when authenticated.
- External references are stored separately from internal IDs.
- File paths are relative to the project package wherever possible.
- Do not use display names as primary keys.

## 25.3 Revision model

Every durable mutation increments the affected aggregate revision. Documents additionally maintain an ordered operation log.

Required metadata:
- `revision_id`
- `parent_revision_id`
- `created_at`
- `actor_id`
- `operation_id`
- `schema_version`
- `content_hash`
- `change_origin` (user, import, migration, plugin, sync)
- optional human-readable summary

Revision history is not a substitute for backup. A project must support independent backup and restore.

## 25.4 Document semantic model

The canonical manuscript model stores semantic content rather than page coordinates. Required block categories:
- Document root and section hierarchy.
- Paragraph and heading.
- Ordered and unordered lists.
- Quote and callout.
- Table.
- Figure/image and caption.
- Footnote/endnote.
- Hyperlink.
- Code block.
- Page/section break intent.
- Embedded media reference.
- Custom extension block with declared schema and fallback rendering.

Each block has a stable ID, type, attributes, children or inline content, and optional provenance. Inline content includes text runs, marks, links, comments/anchors and references. Unsupported custom blocks must remain preserved as opaque payloads and must not be silently discarded.

## 25.5 Edition separation

An edition references one or more source documents and stores:
- Output profile and profile version.
- Trim/page dimensions and units.
- Margins, bleed, gutter, columns and page numbering.
- Style tokens and semantic-style mapping.
- Font references and embedding permissions.
- Running headers/footers.
- Front matter/body matter/back matter sequence.
- Page-specific overrides.
- Export metadata and validation findings.

Changes to an edition must not mutate the source manuscript unless the user explicitly edits source content.

# 26. Detailed application architecture

## 26.1 Logical architecture

```mermaid
flowchart TB
  UI[Desktop UI: React + TypeScript candidate]
  IPC[Typed IPC / Command Gateway]
  APP[Application Orchestrator]
  DOM[Domain Services]
  DOC[Document Engine]
  STORE[Project Storage Adapter]
  DB[(SQLite Project Database)]
  FS[(Project Package Files)]
  IDX[Search Index]
  JOB[Background Job Scheduler]
  IMP[Import Adapters]
  COMP[Composition / Pagination]
  REND[Render Adapters]
  EXP[Export Adapters]
  THREE[3D Preview Adapter]
  PLUG[Extension Host]
  CLOUD[Optional Sync Adapter]
  UI --> IPC --> APP
  APP --> DOM
  DOM --> DOC
  DOM --> STORE
  STORE --> DB
  STORE --> FS
  DOM --> IDX
  APP --> JOB
  JOB --> IMP
  JOB --> COMP
  JOB --> REND
  JOB --> EXP
  JOB --> THREE
  APP --> PLUG
  APP --> CLOUD
```

## 26.2 Recommended runtime topology

Initial desktop shell candidate: Electron with a hardened main process and isolated renderer. Tauri remains a POC alternative. Do not decide based on installer size alone; compare editor ecosystem, native access, security model, accessibility, packaging and contributor skill availability.

Processes:
- **Main process:** window lifecycle, OS integration, secure file dialogs, application updates, deep links and IPC registration.
- **Renderer:** UI only; no direct filesystem, shell, arbitrary network or Node access.
- **Local application service layer:** domain commands, validation, project lifecycle, permissions and orchestration.
- **Worker processes/threads:** imports, indexing, pagination, rendering, media thumbnails and export jobs. Use process isolation for untrusted or crash-prone parsers where feasible.
- **Optional sync service:** separate adapter and optional deployment; local-only mode must not load or require it.

## 26.3 Dependency direction

Allowed direction:

`UI → Application Commands → Domain → Ports/Interfaces ← Infrastructure Adapters`

Rules:
- Domain code must not import Electron, React, SQLite or network SDKs.
- UI must not query SQL directly.
- Import adapters must not write canonical project data without passing through validation and transaction services.
- Export adapters read a frozen revision snapshot.
- Plugins use declared extension points, never internal module imports.
- Cloud code cannot become a hidden dependency of local persistence.
- Shared packages may contain contracts and pure utilities only; avoid circular dependencies.

## 26.4 Command/query separation

Use explicit commands for state changes and queries for reads.

Command examples:
- `project.create`
- `project.open`
- `document.create`
- `document.applyTransaction`
- `document.restoreRevision`
- `asset.import`
- `research.source.capture`
- `edition.create`
- `edition.updateLayout`
- `review.comment.create`
- `export.preflight`
- `export.execute`
- `backup.create`
- `backup.restore`

Query examples:
- `workspace.getRecents`
- `project.getManifest`
- `document.getSnapshot`
- `document.search`
- `asset.getUsage`
- `edition.getPreview`
- `review.listThreads`
- `export.getJob`

Commands are validated, authorized, idempotent where possible and transactionally persisted. Queries are side-effect free.

## 26.5 Event model

Events describe facts that have already occurred. They are not commands.

Examples:
- `ProjectCreated`
- `ProjectOpened`
- `DocumentCreated`
- `DocumentTransactionCommitted`
- `AssetImported`
- `EditionUpdated`
- `PreflightCompleted`
- `ExportCompleted`
- `BackupCreated`
- `SyncConflictDetected`

Each event includes event ID, aggregate ID, aggregate revision, timestamp, schema version and correlation ID. Events may trigger indexing, notifications and derived views. Event handlers must be idempotent.

## 26.6 Background job lifecycle

States: `queued → running → succeeded | failed | cancelled`; `running → paused` only for jobs with resumable checkpoints.

Every job records:
- Job ID and type.
- Input aggregate IDs and frozen revisions.
- Progress units and current phase.
- Start/end timestamps.
- Cancellation support.
- Structured diagnostics.
- Output references and checksums.
- Retry classification.

Progress must be derived from real completed work. Never show fabricated percentages. A failed export must leave source content unchanged.

# 27. Data storage, portability and recovery

## 27.1 Storage layers

1. Workspace metadata database: recent projects, preferences, local project index.
2. Project database: canonical structured content, revisions, annotations, metadata and operation history.
3. Project filesystem: original imports, media assets, generated previews and exports.
4. Temporary job area: staging imports, render intermediates and temporary export files.
5. Backup area: user-controlled backup copies and recovery snapshots.

Do not put all large media blobs directly into SQLite. Store binaries in the package and keep metadata/checksums in the database.

## 27.2 Atomic write protocol

- Write new data to a temporary file or database transaction.
- Validate the written data.
- Flush according to platform guarantees where supported.
- Rename atomically within the same volume when replacing files.
- Update manifest/checksum references only after the new file is durable.
- Retain previous known-good copy until the operation succeeds.
- On startup, inspect incomplete operation markers and recover or quarantine safely.

## 27.3 Backup policy

Required user controls:
- Backup now.
- Scheduled local backup (optional).
- Select destination.
- Include/exclude cache and generated previews.
- Verify backup.
- Restore to a new location.
- Export portable archive.

Default behavior:
- Never overwrite the only known-good backup.
- Use timestamped snapshots and retention limits.
- Verify checksums after creation and before restore.
- Warn when backup destination is inside the project being backed up.
- Make clear that a backup on the same physical disk does not protect against disk failure.

## 27.4 Recovery scenarios

| Failure | Expected recovery |
|---|---|
| App crash during typing | Restore last durable transaction and recovery buffer where available |
| OS shutdown during export | Discard incomplete output; preserve previous export |
| Power loss during import | Remove or quarantine staging area; preserve original |
| Database integrity error | Open read-only recovery mode; create forensic copy; guide restore |
| Missing asset | Keep document; show missing reference and relink action |
| Plugin crash | Disable failing plugin for session; preserve project |
| Failed schema migration | Roll back migration or restore pre-migration copy |
| Full disk | Stop writes safely, retain in-memory buffer, offer alternate destination |

## 27.5 Portability contract

A project package must:
- Be self-contained except for explicitly linked external resources.
- Use relative paths for internal assets.
- Include a manifest with schema and application compatibility versions.
- Include checksums for managed assets.
- Open on macOS and Windows without path rewriting by the user.
- Be archivable with standard ZIP tooling or a documented archive mechanism.
- Avoid platform-specific absolute paths in canonical content.

# 28. Import, rendering and publishing subsystem

## 28.1 Import adapter contract

Every importer must implement:
- Format detection.
- Safe inspection.
- Capability declaration.
- Source preservation.
- Conversion to canonical schema.
- Warning/error reporting.
- Resource extraction with path traversal protection.
- Deterministic test fixtures.
- Version and license metadata.

Initial import priority:
1. Markdown and plain text.
2. DOCX.
3. EPUB 3.
4. HTML.
5. PDF as a reference/annotation source first; editable reconstruction is explicitly best-effort.
6. Existing UCS project packages.

PDF import must not promise recovery of semantic structure from arbitrary scanned or complex-layout PDFs.

## 28.2 Rendering pipeline

```mermaid
flowchart LR
  A[Freeze source + edition revisions] --> B[Resolve assets and fonts]
  B --> C[Normalize semantic styles]
  C --> D[Layout and pagination]
  D --> E[Render target]
  E --> F[Structural validation]
  F --> G[Preflight report]
  G --> H{Blocking errors?}
  H -- Yes --> I[Return findings]
  H -- No --> J[Package and checksum]
  J --> K[Atomic publish]
```

Rendering must be deterministic for a fixed input revision, profile version, font set and renderer version within documented tolerances. Record those inputs in the export manifest.

## 28.3 Layout engine responsibilities

- Measure text using the actual selected font files.
- Resolve style inheritance.
- Apply page geometry and section rules.
- Place images and captions.
- Resolve footnotes/endnotes.
- Handle page breaks, keep-with-next, widow/orphan controls and overflow.
- Produce page boxes and diagnostics.
- Expose a stable page model to PDF, preview and 3D adapters.

Do not duplicate pagination logic independently in PDF export and the 3D viewer.

## 28.4 Export profile contract

An export profile includes:
- ID, version, name and target.
- Supported semantic constructs.
- Page geometry constraints.
- Typography and embedding rules.
- Metadata requirements.
- Accessibility requirements.
- Asset resolution requirements.
- Validation rules and severity.
- Renderer adapter and version constraints.

Profiles must be versioned. A project opened with a newer profile must not silently change a previously approved edition.

## 28.5 Output-specific validation

PDF:
- Page count and dimensions.
- Embedded/subset fonts where permitted.
- Image resolution and color profile warnings.
- Metadata and links.
- Text extraction sanity check.
- Bleed/trim boxes when print profile requires them.
- PDF/A only when the chosen implementation can validate the requested conformance level.

EPUB:
- EPUBCheck validation.
- Valid package manifest and navigation.
- Required metadata.
- Valid XHTML/CSS and local resources.
- No broken internal links.
- Accessibility metadata and reading order checks.
- No remote resource leakage unless explicitly configured.

DOCX:
- Valid Open XML package.
- No lost linked assets.
- Styles and headings mapped consistently.
- Round-trip fixture testing with supported office suites.

HTML/Markdown:
- Valid local resource references.
- Sanitized content.
- Portable relative asset paths.
- Explicit handling of unsupported constructs.

# 29. Research, review and editorial workflows

## 29.1 Research source record

Required fields:
- Source ID, source type and title.
- Creator/author and contributors.
- Publisher/site and publication date when known.
- URL or local asset reference.
- Accessed/captured timestamp.
- ISBN/DOI/identifier where available.
- Language.
- License/copyright note.
- User annotations and locator references.
- Provenance and capture method.

Unknown metadata stays null. Do not fabricate it.

## 29.2 Comment anchoring

Comments anchor to stable block IDs and, where possible, text-range identifiers. If a block changes:
- Attempt anchor mapping through transaction history.
- If mapping is ambiguous, mark the comment anchor as stale.
- Never silently attach a comment to unrelated text.
- Preserve original quote/context in the thread for human recovery.

## 29.3 Suggestion workflow

States: `open → accepted | rejected | withdrawn`. A suggestion stores proposed content separately until accepted. Acceptance creates a normal document transaction and records the originating suggestion ID. Rejection does not delete the review discussion.

## 29.4 Editorial release gates

An edition can have configurable gates:
- Draft.
- Ready for copy edit.
- Copy edit complete.
- Ready for design.
- Design approved.
- Proof review.
- Approved for export.
- Published/released.

Gate transitions require permissions and a record of who approved them. Single-author users can disable workflow gates.

# 30. Collaboration and synchronization architecture

## 30.1 Local-first principle

Local editing always commits locally first. Network availability affects replication, not whether the user can work. The sync adapter is an implementation of replication ports and is not imported by core domain logic.

## 30.2 Sync data model

Each operation contains:
- Operation ID.
- Project and aggregate ID.
- Actor/device ID.
- Base revision.
- Operation type and validated payload.
- Logical timestamp/sequence.
- Schema version.
- Optional causal dependencies.
- Integrity hash.

Never use wall-clock time alone to resolve concurrent edits.

## 30.3 Conflict strategy

Use a hybrid policy:
- Independent metadata changes: field-level merge.
- Distinct blocks: merge when operations are independent.
- Concurrent text editing: use a proven CRDT or OT implementation only after a POC demonstrates editor compatibility, persistence, offline replay and migration behavior.
- Structural moves/deletes: detect and surface ambiguous conflicts.
- Edition layout changes: conflict by affected region/property; do not silently last-write-wins.
- Binary assets: versioned replacement with explicit conflict copies.

Conflict UI must show both versions, provenance and safe actions: keep local, use remote, compare, or manually merge. No destructive automatic resolution for ambiguous edits.

## 30.4 Self-hosting and zero-budget deployment

The first usable release must not depend on a hosted service. Cloud collaboration can be validated later using local containers and a self-hosted reference deployment. Production hosting, domain, email delivery and object storage are optional costs and must be disclosed as such.

# 31. Extension architecture and developer experience

## 31.1 Extension categories

- Import adapters.
- Export adapters.
- Citation styles.
- Themes and design tokens.
- Templates.
- Asset providers.
- Research connectors.
- AI providers.
- Workflow actions.
- Panels and inspector extensions.
- Validation rules.

## 31.2 Extension manifest

Every extension package declares:
- Unique reverse-domain ID.
- Display name and description.
- Version and supported UCS API range.
- Entry points and extension category.
- Required permissions.
- Network domains, if any.
- File access scopes.
- Dependencies.
- License and attribution.
- Integrity hash and publisher identity.
- Compatibility and migration notes.

## 31.3 Permission model

Default-deny permissions:
- Project read.
- Project write.
- Selected file read/write.
- Network access by domain.
- Clipboard access.
- External process launch (normally denied).
- AI provider invocation.
- User identity/collaboration access.

Show permissions before installation and again when an update requests broader access. Provide disable, uninstall and data cleanup controls.

## 31.4 Plugin execution

Do not execute third-party code inside the privileged main process. Prefer a sandboxed extension host with a narrow RPC contract. If full sandboxing is not achievable in the selected desktop runtime, restrict initial extensions to declarative assets and trusted in-process adapters, and state that limitation.

## 31.5 Public developer platform

Before publishing a stable plugin API:
- Publish API versioning policy.
- Provide a starter template and local test harness.
- Provide examples for each extension type.
- Publish permission and security guidance.
- Maintain compatibility tests.
- Define deprecation windows.
- Provide a sample plugin and conformance suite.

# 32. AI assistance architecture (optional capability)

## 32.1 AI is an adapter, not a dependency

AI features are disabled by default until a provider is configured and a user explicitly invokes a task. Core editing, search, composition and export must work without AI.

## 32.2 Provider interface

Provider contract should expose:
- Model/provider identity and capabilities.
- Authentication mechanism.
- Request/response schema.
- Streaming support.
- Context-window and file limits.
- Cost/usage metadata when available.
- Cancellation.
- Error classification.
- Data retention/privacy statement supplied by provider.

## 32.3 AI task types

Potential optional tasks:
- Outline suggestions.
- Copy editing suggestions.
- Summaries of selected content.
- Metadata extraction from user-selected sources.
- Translation drafts.
- Style consistency checks.
- Alt-text drafts.
- Research question brainstorming.

AI output is a suggestion, never an automatic overwrite. Show source context and let users accept, edit or reject. Do not send an entire project when selected passages suffice. Redact secrets and private notes from context unless user explicitly includes them.

## 32.4 Zero-cost policy

No model provider is guaranteed to remain free. The application must support:
- No AI configured.
- Local provider if user supplies one.
- User-configured external provider.
- Usage and privacy warnings.
- Per-task context selection.
- Provider disable and credential deletion.

Do not hardcode API keys, bundle paid credentials or imply that a third-party free tier is a permanent product guarantee.

# 33. Security, privacy and trust model expansion

## 33.1 Threat model

Protect against:
- Malicious imported files and archive traversal.
- Malicious or compromised extensions.
- Renderer compromise and IPC abuse.
- Accidental data loss and corrupt migrations.
- Unauthorized project sharing.
- Token and credential leakage.
- Unexpected outbound network requests.
- Path traversal and symlink attacks.
- Resource exhaustion from huge or malformed files.
- Supply-chain compromise.

## 33.2 Security controls

- Context isolation and sandboxing in the renderer.
- Strict Content Security Policy.
- Explicit IPC allowlist and runtime schema validation.
- No arbitrary shell execution from renderer.
- Validate paths after canonicalization; reject traversal and unexpected symlinks.
- Limit archive expansion size, file count and nesting.
- Use parser timeouts and resource limits.
- Store credentials using OS secure storage.
- Redact sensitive values from logs and crash reports.
- Pin and audit dependencies; generate an SBOM.
- Sign release artifacts when signing credentials are available; explain unsigned developer builds.
- Verify extension integrity and compatibility.
- Provide a local-only network mode and visible connection status.

## 33.3 Privacy requirements

- No content telemetry by default.
- No background upload of manuscripts, assets or research.
- Diagnostics are opt-in and content-redacted.
- AI requests show what content will be sent.
- Collaboration sharing is project- and scope-specific.
- User can revoke tokens and disconnect services.
- User can export and delete account-linked cloud data when a cloud service exists.
- Privacy policy must distinguish local storage, optional providers and self-hosted deployments.

# 34. Design system and interaction specification

## 34.1 Design principles

The visual system must feel like a premium professional creative studio, not a generic admin dashboard. It should be calm, tactile, precise and adaptable to long work sessions. Avoid excessive glass effects, ornamental gradients, decorative 3D objects, over-rounded cards and animation that competes with content.

The default theme is light. A dark theme may be offered later as an explicit preference, but it must not be assumed as the primary identity. The design must remain readable and functional in high contrast and reduced-motion settings.

## 34.2 Design tokens

Define tokens centrally:
- Color roles: canvas, surface, elevated surface, text primary/secondary, border, focus, selection, success, warning, danger, info.
- Typography roles: display, page title, section title, body, UI label, caption, code, book text.
- Spacing scale and layout density.
- Radius scale.
- Elevation/shadow levels.
- Motion duration/easing.
- Focus ring and hit target sizes.
- Z-index layers.
- Icon size/stroke rules.

Do not hardcode one-off colors or spacing in feature components. Token names describe semantic purpose, not literal color.

## 34.3 Motion rules

- Motion communicates state, hierarchy or spatial relationship.
- Every transition has a reduced-motion alternative.
- No looping animation in the writing surface.
- Page-turn animation is optional and never required to navigate.
- Do not use fake loading animations; show actual job state.
- Avoid animation that causes layout shift or interferes with keyboard focus.

## 34.4 3D quality bar

3D must serve an actual product task: physical publication preview, cover/spine inspection, page navigation or presentation. It requires:
- Correct dimensions from the edition model.
- Plausible material and lighting.
- Consistent page geometry and texture mapping.
- Stable camera controls.
- GPU fallback and static preview.
- Performance budget and memory cleanup.
- No placeholder geometry represented as final.
- A clear label that 3D is a visual mockup, not a print proof.

## 34.5 Accessibility baseline

- Full keyboard navigation.
- Visible focus indicators.
- Screen-reader labels and meaningful landmarks.
- Text scaling without clipping.
- Contrast checks for all semantic states.
- Reduced-motion preference.
- Non-color-only status indicators.
- Accessible names for icon-only controls.
- Logical focus restoration after dialogs and panel changes.
- Accessible export validation and document structure.

# 35. Complete repository architecture

The following is a proposed monorepo layout. It is intentionally modular without requiring microservices. Names may be adjusted only through an ADR.

```text
universal-creative-studio/
├── apps/
│   ├── desktop/
│   │   ├── src/main/                 # OS integration, window lifecycle, IPC
│   │   ├── src/preload/              # narrow typed bridge
│   │   ├── src/renderer/             # UI entry point
│   │   ├── resources/                # icons, installer resources
│   │   └── tests/
│   ├── docs-site/                    # user and developer documentation (later)
│   └── sync-server/                  # optional, self-hostable, later milestone
├── packages/
│   ├── contracts/                    # command, event, IPC and plugin schemas
│   ├── domain/                       # pure domain entities and invariants
│   ├── application/                  # use cases and orchestration
│   ├── project-format/               # manifest, package reader/writer, migrations
│   ├── document-model/               # canonical semantic schema
│   ├── document-engine/              # transactions, normalization, selection mapping
│   ├── editor-adapter/               # selected rich-text engine adapter
│   ├── persistence-sqlite/           # SQL schema, repositories, migrations
│   ├── asset-service/                # import, checksums, metadata, thumbnails
│   ├── search/                       # indexing and query adapters
│   ├── importers/                    # Markdown, DOCX, EPUB, HTML, PDF reference
│   ├── composition-model/            # edition and layout data
│   ├── layout-engine/                # pagination and page geometry
│   ├── render-core/                  # shared rendering primitives
│   ├── export-pdf/
│   ├── export-epub/
│   ├── export-docx/
│   ├── export-html/
│   ├── export-markdown/
│   ├── research/                     # sources, notes, citations
│   ├── review/                       # comments, suggestions, approvals
│   ├── collaboration-contracts/      # sync operation schemas only initially
│   ├── sync-client/                  # optional replication adapter
│   ├── three-preview/                # 3D book scene and interaction
│   ├── plugin-api/                   # stable extension contracts
│   ├── design-system/                # tokens, primitives, accessible components
│   ├── ui-workspace/                 # application shell and shared workspace
│   ├── telemetry/                    # opt-in, privacy-filtered diagnostics only
│   └── test-fixtures/                # canonical documents, files and projects
├── plugins/
│   └── examples/
├── templates/
│   ├── blank-book/
│   ├── research-paper/
│   ├── magazine-issue/
│   └── comic-sequence/
├── docs/
│   ├── product/
│   ├── architecture/
│   ├── adr/
│   ├── requirements/
│   ├── workflows/
│   ├── design/
│   ├── security/
│   ├── testing/
│   ├── release/
│   └── user-guides/
├── scripts/
│   ├── dev/
│   ├── build/
│   ├── package/
│   ├── validate/
│   └── license/
├── tests/
│   ├── e2e/
│   ├── cross-platform/
│   ├── performance/
│   ├── recovery/
│   └── security/
├── .github/
│   └── workflows/
├── .editorconfig
├── .gitignore
├── .npmrc
├── LICENSE
├── NOTICE
├── README.md
├── CONTRIBUTING.md
├── SECURITY.md
├── CODE_OF_CONDUCT.md
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
└── electron-builder.yml
```

## 35.1 Package ownership rules

- Every package has one owner team/module and a concise README.
- Public exports are defined in package entry points; no deep imports across package boundaries.
- Contracts are versioned and validated at runtime.
- UI packages may depend on contracts and application client interfaces, not persistence.
- Domain packages remain framework-independent.
- Infrastructure adapters implement interfaces defined inward.
- Avoid splitting packages before there is a real reuse or isolation need; the structure is a target map, not a requirement to create empty packages on day one.

## 35.2 Repository quality gates

Required scripts (exact names can be finalized in the repository):
- `lint`
- `typecheck`
- `test`
- `test:integration`
- `test:e2e`
- `test:cross-platform`
- `format:check`
- `license:check`
- `security:audit`
- `build`
- `package:mac`
- `package:windows`

CI must run deterministic checks on pull requests. Platform packaging must be validated on native macOS and Windows runners or documented local release machines. Do not claim cross-platform support based only on one OS.

# 36. API and contract catalogue

## 36.1 IPC envelope

Every IPC request includes:
- `requestId`
- `command`
- `schemaVersion`
- `payload`
- optional `projectId`
- optional `expectedRevision`

Every response includes:
- `requestId`
- `ok`
- `result` or structured `error`
- resulting aggregate revision when applicable
- correlation ID

Errors have stable machine-readable codes and safe user-facing messages. Stack traces remain in redacted local diagnostics.

## 36.2 Required service interfaces

| Service | Core methods | Transaction boundary |
|---|---|---|
| WorkspaceService | listRecents, addRecent, removeRecent, getPreferences | Workspace DB |
| ProjectService | create, open, close, inspect, validate, migrate | Project lifecycle |
| DocumentService | create, getSnapshot, applyTransaction, listRevisions, restore | Document DB transaction |
| AssetService | import, inspect, relink, getUsage, verifyChecksum | Filesystem + metadata transaction |
| ImportService | inspect, stage, convert, validate, commit, cancel | Staging + atomic commit |
| ResearchService | captureSource, updateMetadata, annotate, linkCitation | Project DB transaction |
| EditionService | create, updateProfile, updateLayout, preview | Edition transaction |
| LayoutService | paginate, measure, diagnostics | Frozen input snapshot |
| ReviewService | createThread, reply, suggest, resolve, approve | Review transaction |
| ExportService | preflight, execute, cancel, getJob, validateOutput | Export job |
| BackupService | create, verify, restoreToNewLocation | Snapshot operation |
| PluginService | inspect, install, enable, disable, uninstall | Plugin registry |
| SyncService | connect, disconnect, push, pull, resolveConflict | Optional replication batch |

## 36.3 Idempotency and retries

- Create commands accept an idempotency key where duplicate execution could create duplicate objects.
- Import and export jobs use job IDs and immutable input revisions.
- Retry only transient failures.
- Validation errors are not retried automatically.
- Cancellation is cooperative and must leave source data valid.
- A command response lost after commit must be safely queryable by request/idempotency ID.

# 37. Database and migration policy

## 37.1 Database policy

SQLite is the initial local database candidate. It must use a documented journal mode, foreign keys, explicit transactions and tested backup strategy. Database tuning must be evidence-based and tested on both supported operating systems.

## 37.2 Migration requirements

Every migration includes:
- Unique migration ID and sequence.
- Up and down behavior where safe.
- Precondition checks.
- Backup or snapshot before destructive transformations.
- Post-migration integrity checks.
- Fixture tests for supported historical project versions.
- Recovery behavior on interruption.

Never run an irreversible migration without a verified backup and explicit user communication.

## 37.3 Compatibility policy

Project manifest declares:
- `formatVersion`
- `minimumReaderVersion`
- `createdByVersion`
- `lastSavedByVersion`
- `schemaVersion`
- optional feature flags

Older application versions must refuse unsafe writes to newer project formats. Read-only inspection may be offered when safe.

# 38. Testing and validation matrix

## 38.1 Test pyramid

- Unit tests: domain invariants, document transactions, normalization, style resolution.
- Component tests: editor tools, inspector, dialogs, navigation, accessibility states.
- Integration tests: SQLite repositories, import/export adapters, project package, job scheduler.
- End-to-end tests: complete user journeys on desktop.
- Cross-platform tests: paths, fonts, dialogs, keyboard shortcuts, packaging and recovery.
- Performance tests: large manuscript, large asset collection, long sessions and repeated pagination.
- Security tests: malicious archives, malformed files, IPC misuse, plugin permissions and dependency audit.

## 38.2 Mandatory fixtures

Maintain legally redistributable fixtures:
- 1-page simple manuscript.
- 100-page book with headings, lists, footnotes and images.
- Long document with 100,000+ words.
- DOCX with tables, section breaks, footnotes and tracked changes.
- EPUB with navigation, images, metadata and CSS.
- Malformed and adversarial archives.
- Large image set with mixed formats.
- Multi-language manuscript with complex scripts.
- Document with custom blocks and unknown extension data.
- Concurrent edit operation sequences.

## 38.3 Cross-platform test matrix

| Area | macOS | Windows |
|---|---|---|
| Install/update/uninstall | Required | Required |
| Open/save project | Required | Required |
| File dialogs and paths | Required | Required |
| Keyboard shortcuts | Required | Required |
| Font discovery/embedding | Required | Required |
| Import/export | Required | Required |
| Backup/restore | Required | Required |
| Crash recovery | Required | Required |
| GPU fallback | Required | Required |
| Accessibility smoke tests | Required | Required |

## 38.4 Release gates

A release candidate is blocked by:
- Data-loss defect.
- Security boundary bypass.
- Project corruption or migration failure without recovery.
- Export output that silently drops supported content.
- Broken core workflow on either supported OS.
- Critical accessibility failure in a core workflow.
- Unlicensed dependency or asset without an approved exception.
- False save/sync/export success state.

# 39. Release engineering and maintenance

## 39.1 Build and release channels

- Development: local builds, fixtures and diagnostics.
- Preview: opt-in builds for early users; project backups required.
- Stable: signed/verified artifacts where possible, release notes and migration notice.

## 39.2 Versioning

Use semantic versioning for the application and independent versioning for:
- Project format.
- Document schema.
- Plugin API.
- Export profiles.
- Sync protocol.
- Templates.

A desktop application version bump must not imply a project-format version bump unless the format actually changes.

## 39.3 Update policy

- Updates are optional and user-visible.
- Do not update while a project write or export is active.
- Verify downloaded artifacts before installation.
- Provide release notes and migration warnings.
- Provide a documented rollback path where feasible.
- Never silently migrate all projects in the background.

## 39.4 Supportability

Every stable release includes:
- Known issues.
- Supported OS versions.
- Project format compatibility.
- Dependency/license notices.
- Backup recommendation.
- Security contact.
- Reproduction template for bug reports that excludes private manuscript content by default.

# 40. Delivery roadmap and dependency graph

## 40.1 Recommended build order

```mermaid
flowchart TD
  A[0. Discovery and repository audit] --> B[1. Desktop shell + project package]
  B --> C[2. Persistence + document model]
  C --> D[3. Writing workspace]
  D --> E[4. Recovery + search + backup]
  E --> F[5. Import pipeline]
  F --> G[6. Edition model + composition]
  G --> H[7. Pagination + PDF]
  H --> I[8. EPUB + accessibility validation]
  I --> J[9. Research and citations]
  J --> K[10. Review and editorial workflow]
  K --> L[11. 3D publication preview]
  L --> M[12. Plugin API + developer kit]
  M --> N[13. Optional cloud collaboration]
```

The graph is a dependency recommendation, not a promise of fixed calendar duration. A milestone is complete only when its acceptance evidence exists.

## 40.2 Milestone detail

**M0 — Discovery and audit**
- Inventory repository, user journeys, constraints, licenses and platform build environment.
- Create requirements traceability matrix.
- Run technology POCs.
- Record ADRs and risks.
- Exit: architecture reviewed; no unresolved blocker hidden as a decision.

**M1 — Desktop shell and package**
- Installable macOS/Windows shell.
- Welcome, home, workspace shell and preferences.
- Create/open/close portable project package.
- Exit: offline project lifecycle passes on both OSes.

**M2 — Document core**
- Canonical document schema, transactions, persistence, revisions and migrations.
- Exit: invariant tests, save/reopen and recovery tests pass.

**M3 — Writing Studio**
- Outline, editor, semantic styles, search, keyboard access and autosave.
- Exit: long-form manuscript fixture can be edited, closed and reopened without loss.

**M4 — Reliability foundation**
- Backups, integrity checks, crash recovery and diagnostics.
- Exit: destructive fault-injection tests pass.

**M5 — Import**
- Markdown, text and DOCX first; EPUB and HTML next; PDF reference mode.
- Exit: conversion report and preservation tests pass.

**M6 — Composition**
- Edition profiles, style mapping, page geometry, page canvas and preflight.
- Exit: same frozen edition produces reproducible preview and output.

**M7 — Publishing**
- PDF and EPUB first, followed by HTML, Markdown and DOCX adapters.
- Exit: target validators pass and output manifest is generated.

**M8 — Research and review**
- Source records, annotations, citations, comments and suggestions.
- Exit: source traceability and editorial resolution journeys pass.

**M9 — 3D preview**
- Edition-derived model, page textures, controls and GPU fallback.
- Exit: 3D geometry matches edition dimensions and remains optional.

**M10 — Extensibility**
- Stable extension contracts, permission UI, sandbox policy and sample extensions.
- Exit: conformance tests and malicious extension tests pass.

**M11 — Collaboration**
- Self-hostable sync service, authentication, permissions, operation replication and conflict resolution.
- Exit: offline edits converge or produce explicit conflict tasks; no silent data loss.

## 40.3 What must not be parallelized prematurely

Do not build advanced 3D, cloud collaboration, plugin marketplace, AI workflows or commercial billing while the project package, document model, transactions, recovery and publishing pipeline are unstable. These depend on reliable identities, revisions, permissions and contracts.

# 41. Requirements traceability and implementation governance

## 41.1 Requirement record format

Each requirement must have:
- Stable ID.
- User value and rationale.
- Priority (P0/P1/P2/P3).
- Scope and non-goals.
- Acceptance criteria.
- Owning module.
- Dependencies.
- Test IDs.
- Status and evidence link.
- ADR references if it affects architecture.

## 41.2 Priority definitions

- P0: release-blocking core ownership, editing, saving, recovery or export.
- P1: essential professional workflow for initial target users.
- P2: valuable capability after core reliability.
- P3: exploratory, commercial or ecosystem expansion.

## 41.3 Change control

Any proposed change to platform, storage format, editor engine, rendering engine, licensing, privacy defaults or project compatibility requires:
1. Written problem statement.
2. Impacted requirement IDs.
3. Alternatives considered.
4. POC evidence where technical risk exists.
5. License/security implications.
6. Migration and rollback plan.
7. ADR approval before implementation.

## 41.4 AI coding agent operating instructions

The coding agent must:
- Read this entire specification and the existing repository before acting.
- Build a traceability matrix from requirement IDs to code, tests and screens.
- Detect contradictions and report them rather than guessing.
- Avoid creating all proposed directories as empty scaffolding.
- Implement only the current milestone's vertical slice.
- Use actual functional UI, not decorative placeholders.
- Never fabricate test results, screenshots, performance metrics or research.
- Preserve user work and inspect git status before destructive operations.
- Run lint, typecheck, unit, integration and relevant E2E tests.
- Test on macOS and Windows or clearly mark the unverified platform.
- Update docs, ADRs, migrations and changelog with behavior changes.
- Report changed files, commands, evidence, known limitations and next milestone.
- Stop and ask only when a decision is genuinely blocking and cannot be resolved by the documented defaults or a reversible experiment.

## 41.5 Standard milestone report

```text
Milestone:
Requirement IDs:
Scope completed:
Files changed:
Architecture/ADR changes:
Commands executed:
Tests passed:
Tests failed:
macOS evidence:
Windows evidence:
Security/license checks:
Known limitations:
Data migration/recovery impact:
Acceptance criteria status:
Next milestone:
```

# 42. Initial release definition and product boundaries

The first public-quality release should prove one complete path exceptionally well:

**Create project → write structured manuscript → import existing content → manage assets → compose one edition → validate → export PDF and EPUB → back up and reopen on another supported machine.**

Research and review should be integrated to the degree required for this path, but advanced real-time collaboration, marketplace, advanced AI, professional illustration, audio/video editing and elaborate 3D animation are later capabilities.

The release must be honest about:
- Supported import constructs.
- Export conformance level.
- Font embedding limitations.
- Cross-platform verification status.
- Offline and online behavior.
- Plugin trust model.
- Any feature still in preview.

# 43. Final implementation directive

This specification is the complete product and engineering baseline, not permission to skip validation. The coding agent must first audit the target repository, map current code to this architecture, identify gaps, validate the highest-risk technology choices, and create a phased execution plan. It must not start by generating a large amount of UI or empty architecture folders.

Build a trustworthy creative tool before building a large platform. The product's defining quality is not the number of modules, animations or integrations. It is that a creator can trust the project with valuable work, understand every transformation, recover from failure, control their data, and produce professional outputs repeatedly.
