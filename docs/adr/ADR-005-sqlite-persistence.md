# ADR-005: SQLite schema and persistence model
- Status: accepted
- Date: 2026-12-05
- Owners: Storage & Persistence Lead
- Requirements: UCS-PROJ-002, UCS-PROJ-003, UCS-PROJ-005, UCS-PROJ-007, UCS-PROJ-009, UCS-DOC-005, UCS-DOC-006, UCS-DOC-012, UCS-ASSET-002, UCS-ASSET-003, UCS-ASSET-005, UCS-ASSET-007, UCS-RES-001, UCS-RES-002, UCS-RES-003, UCS-RES-005, UCS-COL-007

## Context
The local database serves as the offline source of truth for project metadata, documents, sections, content nodes, asset metadata, revisions, edition profiles, import/export jobs, and FTS5 full-text search.

## Decision drivers
- Zero-config embedded persistence with ACID transactions.
- Full-text search latency P95 < 300ms (`UCS-DOC-006`, Section 11).
- Non-blocking autosave (< 100ms P95 commit ack) with zero acknowledged data loss on force quit.
- Safe online backup while WAL mode is active.

## Options considered
1. **SQLite with WAL mode (`PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;`) + FTS5 (`unicode61`) + SQLite Backup API**.
2. **Flat JSON files per document** (weak relational integrity, slower search, higher corruption risk on concurrent updates).

## Decision
**Accepted:** **SQLite + WAL (`synchronous = FULL`) + FTS5 (`unicode61`)** using the Spec §7.1 schema, parameterized prepared statements, transactional FTS5 sync, versioned migrations, and SQLite's online `backup()` API.

## Evidence / POC results
**POC-07 PASSED (2026-12-05)** (`docs/testing/pocs/POC-07-local-first-reliability.md`) using Node `v26.7.0` built-in `node:sqlite` (SQLite `3.54.1`):
- 100,000-word ingest + FTS5 index: `9.94 ms`.
- FTS5 search (50 queries): `P50 = 0.400 ms`, `P95 = 0.488 ms` (target < 300 ms).
- 100 sequential durable single-paragraph commits: `P50 = 0.173 ms`, `P95 = 0.278 ms` (target < 100 ms).
- `SIGKILL` mid-transaction recovery: `PRAGMA integrity_check = ok`, 10/10 acknowledged commits recovered, 50 uncommitted writes rolled back.
- FTS5 drop/rebuild (`18 -> 0 -> 18`), online WAL `backup()`, read-only storage failure handling, and v1→v2 migration all passed.
*(Note: Electron main-process `node:sqlite` parity is verified in POC-01.)*

## Consequences and trade-offs
- Copying only `project.sqlite` while WAL is active risks incomplete state; backups must use SQLite's backup API or a coordinated checkpoint.
- Native SQLite binding choice for Electron (e.g., `better-sqlite3` vs Node built-in `node:sqlite`) must be verified across macOS arm64 and Windows x64 builds.

## Security and licensing impact
- SQLite is Public Domain; binding package licenses (e.g., MIT) must be inventoried.
- Strict prohibition on SQL string concatenation for user inputs.

## Revisit conditions
- Revisit if multi-process write contention or native binding ABI issues in Electron require a dedicated database worker process or alternative binding.
