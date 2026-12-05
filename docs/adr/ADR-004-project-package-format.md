# ADR-004: Project package format and filesystem layout
- Status: accepted
- Date: 2026-12-05
- Owners: Storage & Persistence Lead
- Requirements: UCS-PROJ-001, UCS-PROJ-002, UCS-PROJ-003, UCS-PROJ-004, UCS-PROJ-005, UCS-PROJ-006, UCS-ASSET-001, UCS-ASSET-002, UCS-ASSET-004, UCS-ASSET-005, UCS-ASSET-006, UCS-ASSET-008, UCS-ASSET-009, UCS-IO-006, UCS-RES-002

## Context
Creator projects must remain locally owned, portable across macOS and Windows, inspectable without proprietary tools, and safe against partial writes or asset corruption.

## Decision drivers
- Portability across OSes without hardcoded absolute paths.
- Immutability of imported original files and content-addressed binary assets (`sha256`).
- Clear separation of durable source data (`project.json`, `database/project.sqlite`, `assets/`, `originals/`) from disposable derived caches (`previews/`) and outputs (`exports/`).

## Options considered
1. **Documented directory bundle (`project.json` + SQLite + `assets/sha256/` + `originals/`)** with portable ZIP/archive export for backup/transfer.
2. **Single monolithic binary/SQLite file** storing all binary assets as BLOBs (hurts inspectability, diffs, and large asset performance).

## Decision
**Accepted:** Documented portable project directory following Spec §5, §23.2, §27, and §37.3:
- **Package layout:** `project.json` manifest, `database/project.sqlite`, `assets/sha256/<prefix>/<hash>.bin`, `originals/`, `exports/`, `previews/`, `backups/`, `logs/`.
- **Manifest compatibility (§37.3):** `project.json` must declare `formatVersion`, `minimumReaderVersion`, `createdByVersion`, `lastSavedByVersion`, `schemaVersion`, and optional `features`. Older application versions must refuse unsafe writes to newer formats.
- **Atomic creation & writes (§23.2 / §27.2):** New projects build inside a temporary package, validate manifest + database, and atomically rename to the target location; failed creations clean up only the temporary package and never populate Recents.
- **Storage separation (§27.1):** Global **Workspace metadata DB** (recent projects, user preferences, local index) is kept separate from per-project `database/project.sqlite` so projects remain self-contained and portable.

## Evidence / POC results
**POC-07 PASSED (2026-12-05)** (`docs/testing/pocs/POC-07-local-first-reliability.md`):
- Portable directory relocation succeeded (`1011` nodes and hashed assets intact with zero absolute paths).
- Content-addressed asset store preserved `originals/` SHA-256 identically and detected both `ASSET_HASH_MISMATCH` and `ASSET_MISSING`.
- Revision snapshot SHA-256 verification/restore and `../../etc/passwd` path-traversal rejection (`PERMISSION_DENIED`) verified.

## Consequences and trade-offs
- Easy inspection, incremental backups, and deduplicated asset storage.
- Requires atomic write routines, cross-OS path normalization, and manifest path-traversal validation.

## Security and licensing impact
- Manifest and archive entries must be treated as untrusted input; resolve and verify every path stays inside the project root (`PROJECT_ROOT` containment check) and guard archive extraction against ZIP bombs.

## Revisit conditions
- Revisit if cross-OS archive packaging or single-file `.ucproj` container ergonomics require a bundled archive mode in addition to directory projects.
