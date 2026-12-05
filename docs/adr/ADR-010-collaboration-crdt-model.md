# ADR-010: Collaboration and CRDT model
- Status: accepted
- Date: 2026-12-05
- Owners: Collaboration & Backend Lead
- Requirements: UCS-PROJ-009, UCS-DOC-011, UCS-COL-001, UCS-COL-002, UCS-COL-003, UCS-COL-004, UCS-COL-005, UCS-COL-006, UCS-COL-007, UCS-COL-008, UCS-COL-009

## Context
Stage 6 (P1/P2) adds optional multi-user collaboration (invitations, owner/editor/commenter/viewer roles, real-time editing, comments/suggestions, offline edit queueing, and revocation) while keeping the offline local-first SQLite core completely independent of any server.

## Decision drivers
- Zero-loss reconciliation of offline edits when reconnecting.
- Server-side authorization and immediate revocation enforcement (not UI-only).
- Clean decoupling from local persistence so offline single-user projects pay zero collaboration complexity in v0.1.

## Options considered
1. **Yjs + `y-prosemirror` + Hocuspocus** (MIT-licensed CRDT ecosystem).
2. **Custom OT / server-authoritative locking** (higher conflict complexity offline).

## Decision
**Accepted (for Stage 6):** **Yjs (`13.6.33`, MIT) + `y-prosemirror` (`1.3.7`, MIT) + Hocuspocus (`4.9.0`, MIT)** as an optional synchronization adapter layered over the local-first SQLite core.

## Evidence / POC results
**POC-05 PASSED (2026-12-05)** (`docs/testing/pocs/POC-05-collaboration.md`) across all 10 Spec §12 collaboration scenarios against an SQLite-backed authority relay:
- Simultaneous typing, independent sections, overlapping `y-prosemirror` formatting, offline queue & replay, reversed/duplicate update delivery, server restart recovery from SQLite update log, server-side role enforcement & immediate revocation (`PERMISSION_DENIED`), and schema guard (`SCHEMA_UNSUPPORTED`) all passed.
- 500 concurrent updates merged across clients in `117.23 ms` (`7,126 B` encoded state).

## Consequences and trade-offs
- Presence/awareness stays ephemeral; durable content still snapshots to local SQLite and portable project files.
- Requires careful handling of malformed CRDT updates, snapshot compaction, schema migrations, and access revocation.

## Security and licensing impact
- Verify Hocuspocus server/client package licenses (`MIT` expected per §10) before adoption.
- Authorization must be enforced server-side on every sync message and REST request; revoked tokens/sessions must stop receiving or applying updates.

## Revisit conditions
- Revisit if POC-02 selects Lexical over ProseMirror (requiring a Lexical Yjs binding instead of `y-prosemirror`) or POC-05 uncovers unacceptable compaction/revocation complexity.
