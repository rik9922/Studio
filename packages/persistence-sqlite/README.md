# `@ucs/persistence-sqlite`

SQLite WAL + FTS5 persistence layer built on Node's native `node:sqlite` (`ADR-005`).
Provides cleanly separated storage adapters (§27.1):

- **Workspace DB** (`workspace.sqlite`): recent projects, user preferences, workspace layout, idempotency records.
- **Project DB** (`database/project.sqlite`): Spec §7.1 relational schema, versioned migrations (§37.2), FTS5 index, and online WAL `backup()`.
- **Redacted local logger**: structured JSONL local diagnostics with zero manuscript/secret leakage (§9.4).

**Owner:** Storage & Persistence Module
