# System Architecture Baseline

**Source:** `docs/product/UNIVERSAL_CREATIVE_STUDIO_TECHNICAL_SPEC_v0.1.0.md` (§3, §5–§8, §22, §25–§27, §35–§36)
**Status:** Stage 0 architecture freeze complete (POC-01..POC-07 verified)

---

## 1. Architecture Overview & Three Planes (§22.2)

Universal Creative Studio uses a modular, offline-first desktop application architecture organized across three planes before any optional cloud backend is introduced:
1. **Creation plane:** projects, documents, editor, research, assets, comments, composition, and previews.
2. **Production plane:** import, conversion, pagination, rendering, preflight, export, and release packaging.
3. **Extension plane:** plugins, themes, export profiles, integrations, and optional commercial capabilities.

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

---

## 2. Process & Service Responsibilities

### Renderer Process
- **Owns:** React UI, editor & composition interactions, 3D scene presentation, non-sensitive UI view state, rendering validated application data.
- **Must not:** Access Node APIs directly, read arbitrary filesystem paths, hold DB credentials, run untrusted plugin code with host privileges, or call cloud APIs directly with privileged secrets.

### Electron Main Process
- **Owns:** App lifecycle, window creation, OS integration, explicit allowlisted IPC registration, native file dialogs & approved filesystem operations, service orchestration, DB connection lifecycle, update/packaging integration.

### Application Services
- **Own:** Project lifecycle (`ProjectService`), document persistence & revisions (`DocumentService`), asset indexing & integrity (`AssetService`), import/export orchestration (`PublishingService`), local backup/recovery, FTS5 search (`SearchService`), optional collaboration adapters.

### Background Workers
CPU-heavy and long-running work runs off the renderer interaction path with cancellation, progress reporting, bounded concurrency, and structured error reporting:
- DOCX/Markdown/EPUB parsing
- Image metadata extraction & large-asset SHA-256 hashing
- PDF/EPUB generation & validation
- Search index rebuilds
- 3D thumbnail generation (Stage 7)

---

## 3. Dependency Direction & Module Rules (§3.3, §26.3)

Allowed dependency direction:

`UI → Application Commands → Domain → Ports/Interfaces ← Infrastructure Adapters`

1. UI packages depend on shared contracts and application command/query interfaces — never SQLite/DB implementation details.
2. Domain code (`ManuscriptDocument`, aggregate entities) must not import React, Electron, SQLite, or network SDKs.
3. Import adapters must pass through validation and transaction services before touching canonical project data.
4. Publishing consumes an immutable frozen revision snapshot.
5. 3D presentation consumes publication render artifacts only and never mutates manuscript state.
6. Collaboration wraps document operations as an optional adapter and is never a prerequisite for local persistence.
7. Plugin APIs must be explicit, versioned, and capability-limited (excluded from v0.1).
8. Zero circular dependencies between workspace packages; public exports only (no deep imports).

## 3.1 Aggregate Roots, Identity & Revisions (§25.1–25.3)

- **Aggregate roots:** `Workspace`, `Project`, `Document`, `Edition`, `Asset`, `Research source`, `Review thread`, `Plugin installation`, `Export job`.
- **Identity strategy (§25.2):** Use **UUIDv7** where supported (or UUIDv4 + explicit timestamps); IDs are immutable and never reused. Every operation has a globally unique `operation_id`, and each device/actor has a stable local `actor_id`.
- **Revision metadata (§25.3):** Durable mutations record `revision_id`, `parent_revision_id`, `created_at`, `actor_id`, `operation_id`, `schema_version`, `content_hash`, `change_origin` (`user | import | migration | plugin | sync`), and optional summary.

## 3.2 Storage Layers Separation (§27.1)

1. **Workspace metadata DB:** recent projects, user preferences, local project index.
2. **Project SQLite DB:** canonical structured content, revisions, annotations, metadata, operation log.
3. **Project package filesystem:** `originals/`, content-addressed `assets/sha256/`, `previews/`, `exports/`.
4. **Temporary job area & backup area:** staged imports/exports and checksum-verified timestamped backups.

---

## 4. Core Data Flows

### Local Edit & Durable Save (§3.4)
```mermaid
sequenceDiagram
  participant User
  participant Editor
  participant Main as Main Process
  participant Service as Document Service
  participant DB as SQLite
  User->>Editor: Edit paragraph
  Editor->>Editor: Update local editor state (unsaved)
  Editor->>Main: Save command (documentId, revision)
  Main->>Service: Validate and persist command
  Service->>DB: Transaction (content_nodes + revision metadata)
  DB-->>Service: Commit result
  Service-->>Main: Durable save result
  Main-->>Editor: Saved revision + UTC timestamp
  Editor-->>User: Show durable saved state
```
The editor may debounce saves, but must **never** display a durable saved state before the SQLite transaction commits.

### Export Pipeline (§3.5)
```mermaid
sequenceDiagram
  participant User
  participant UI
  participant App as Application Service
  participant Snapshot as Snapshot Builder
  participant Renderer as Publishing Worker
  participant Validator
  User->>UI: Export edition
  UI->>App: publishing.export
  App->>Snapshot: Create immutable snapshot
  Snapshot-->>App: Snapshot ID + manifest
  App->>Renderer: Render snapshot + EditionProfile
  Renderer-->>Validator: PDF / EPUB 3 artifact
  Validator->>Validator: Structural + asset validation
  Validator-->>App: Validation report
  App-->>UI: Artifact path + report
  UI-->>User: Preview, inspect, save
```

---

## 5. Offline-First Invariants (§3.6)

- No network call is required to launch, create, open, edit, search, back up, or export a local project.
- Network errors never block local editing or saving.
- Cloud sync state is visually distinct from local save status.
- Conflicts must be surfaced explicitly; never silently discard edits.

---

## 6. Typed IPC Envelope, CQRS, Events & Jobs (§8, §26.4–26.6, §36.1)

- **Command/Query Separation (§26.4):** Commands mutate state transactionally (`project.create`, `project.open`, `document.create`, `document.applyTransaction`, `document.restoreRevision`, `asset.import`, `edition.create`, `edition.updateLayout`, `export.preflight`, `export.execute`, `backup.create`, `backup.restore`); queries are side-effect free (`workspace.getRecents`, `project.getManifest`, `document.getSnapshot`, `document.search`, `asset.getUsage`, `edition.getPreview`, `export.getJob`).
- **IPC Envelope (§36.1):**
  - Request: `{ requestId, command, schemaVersion, payload, projectId?, expectedRevision? }`
  - Response: `{ requestId, ok, result | error, revision?, correlationId }`
  - All payloads are runtime-validated (Zod or Ajv) against an explicit allowlist.
- **Domain Events (§26.5):** Idempotent fact records (`ProjectCreated`, `ProjectOpened`, `DocumentTransactionCommitted`, `AssetImported`, `EditionUpdated`, `PreflightCompleted`, `ExportCompleted`, `BackupCreated`, `SyncConflictDetected`) carrying `eventId`, `aggregateId`, `aggregateRevision`, `timestamp`, `schemaVersion`, and `correlationId`.
- **Background Jobs (§26.6):** Lifecycle `queued → running → succeeded | failed | cancelled` (`paused` only when resumable), reporting real progress units, frozen input revisions, cancellation, and checksums.
- **Machine-readable error codes:** `PROJECT_NOT_FOUND`, `PROJECT_LOCKED`, `SCHEMA_UNSUPPORTED`, `DOCUMENT_NOT_FOUND`, `REVISION_CONFLICT`, `ASSET_MISSING`, `ASSET_HASH_MISMATCH`, `IMPORT_UNSUPPORTED`, `IMPORT_PARTIAL`, `EXPORT_VALIDATION_FAILED`, `STORAGE_FULL`, `PERMISSION_DENIED`, `OPERATION_CANCELLED`, `INTERNAL_ERROR`.
- Error payloads must be actionable and must never leak secrets, tokens, or manuscript contents; stack traces stay in redacted local diagnostics.
