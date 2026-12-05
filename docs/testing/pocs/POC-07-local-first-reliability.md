# POC-07: Local-First Reliability (SQLite WAL, FTS5, Backup, Asset Store & Recovery)

**Date:** 2026-12-05
**Host:** macOS 27.2.1 (`arm64`, Apple M5, 16 GB RAM)
**Runtime:** Node.js `v26.7.0` built-in `node:sqlite` (SQLite `3.54.1`, Public Domain — zero native C++ addon compilation required)
**Linked ADRs:** `ADR-004` (Project Package Format), `ADR-005` (SQLite Persistence)
**Status:** **PASSED (12/12 scenarios)**

---

## 1. Benchmark Measurements (100,000-Word Manuscript Fixture)

| Metric | Measured Result | Spec §11 Target | Pass |
|---|---|---|---|
| 100,000-word manuscript + FTS5 ingest (20 chapters, 1,000 paragraphs) | **9.94 ms** | — | Yes |
| FTS5 `unicode61` search latency (`P50`, 50 queries) | **0.400 ms** | — | Yes |
| FTS5 `unicode61` search latency (`P95`, 50 queries) | **0.488 ms** | < 300 ms | Yes |
| Durable single-paragraph save (`P50`, 100 commits, WAL + `synchronous = FULL` + FTS5 sync) | **0.173 ms** | — | Yes |
| Durable single-paragraph save (`P95`, 100 commits) | **0.278 ms** | < 100 ms | Yes |

---

## 2. Reliability & Failure-Mode Matrix

| # | Scenario (Spec §12) | Observed Outcome | Result |
|---|---|---|---|
| 1 | Portable project directory & §7.1 SQL schema (`project.json` v1.0.0, WAL, FK, FTS5) | Created and initialized cleanly (`PRAGMA foreign_keys = ON`) | **PASS** |
| 2 | 100,000-word ingest & FTS5 search (`quasarbeacon`) | 100,000 words ingested in 9.94 ms; 20/20 targeted chapter hits | **PASS** |
| 3 | 100 sequential single-paragraph durable saves | `P95 = 0.278 ms` with transactional FTS5 update | **PASS** |
| 4 | Force-quit (`SIGKILL`) during active uncommitted transaction | `PRAGMA integrity_check = ok`; 10/10 acknowledged commits recovered; 50 uncommitted writes rolled back | **PASS** |
| 5 | Revision snapshot & restore | SHA-256 verified (`hashMatches: true`); mutated paragraph restored identically | **PASS** |
| 6 | Content-addressed asset import (`assets/sha256/`), original preservation, missing & corruption detection | Original file SHA-256 preserved; detected `ASSET_HASH_MISMATCH` and `ASSET_MISSING` | **PASS** |
| 7 | Corrupt/dropped FTS5 index rebuild | Deleted all FTS5 rows (`18 -> 0`), rebuilt deterministically from `content_nodes` (`18` hits restored) | **PASS** |
| 8 | Interrupted import rollback | Simulated mid-transaction crash rolled back cleanly (`failedJobCount = 0`); original source hash unchanged | **PASS** |
| 9 | Storage write failure (read-only `0500` target) | Caught cleanly (`STORAGE_WRITE_FAILED (ERR_SQLITE_ERROR)`); primary DB integrity `ok` | **PASS** |
| 10 | Online WAL backup (`node:sqlite` `backup()`) with uncheckpointed WAL writes | Backup DB `PRAGMA integrity_check = ok`; live WAL row present (`backupLiveNode = 1`) | **PASS** |
| 11 | Project folder relocation & path-traversal guard | Relocated project opened with `1011` nodes & intact assets; `../../etc/passwd` rejected (`PERMISSION_DENIED`) | **PASS** |
| 12 | Schema migration v1 → v2 | `schema_migrations` created, `documents.word_count` added, `schemaVersion` bumped to `2` without data loss | **PASS** |

---

## 3. Key Architectural Findings

1. **Built-in `node:sqlite` (`SQLite 3.54.1`)** in Node 26 supports `DatabaseSync`, `FTS5`, and async online `backup()` natively with **zero third-party native C++ addon compilation** (`better-sqlite3` rebuild risk eliminated — check Electron bundled Node parity in POC-01).
2. **FTS5 must update inside the same SQLite transaction** as `content_nodes` writes (observed during Scenario 3/7 when node updates occurred); full FTS5 rebuild from `content_nodes` remains fast and deterministic as a recovery path.
3. **Pass Gate Verdict:** **PASS** — zero corruption of original project files or acknowledged data; all recovery, backup, and security-containment checks verified.
