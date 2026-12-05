# ADR-003: Document model and editor engine
- Status: accepted
- Date: 2026-12-05
- Owners: Document Engine Lead
- Requirements: UCS-DOC-001, UCS-DOC-002, UCS-DOC-003, UCS-DOC-004, UCS-DOC-006, UCS-DOC-007, UCS-DOC-008, UCS-DOC-009, UCS-DOC-010, UCS-DOC-011, UCS-DOC-013, UCS-DOC-014, UCS-IO-001, UCS-IO-002, UCS-IO-008, UCS-RES-003, UCS-RES-004, UCS-COMP-006, UCS-COL-005

## Context
Manuscripts must be stored as a structured, typed tree (`ManuscriptDocument` with `SectionNode` and typed `BlockNode`/`InlineNode` elements) independent of the UI editor framework, supporting large books (50k–100k words), undo/redo, lossless unknown-extension preservation, and future Yjs collaboration.

## Decision drivers
- Explicit schema control matching Section 6 (`ManuscriptDocument` + node IDs).
- Reliable serialization/deserialization without losing semantic structure or turning content into opaque HTML.
- Performance on 50,000+ word, 20-chapter manuscripts (< 50ms P95 input latency).
- Open-source licensing without accidental commercial extension dependencies.
- Proven Yjs collaboration binding path.

## Options considered
1. **ProseMirror** — direct schema control, mature `y-prosemirror` binding, MIT-licensed core.
2. **Lexical** — modern Meta editor framework (MIT); requires validating schema serialization and Yjs/publishing fit.
3. **Tiptap** — ProseMirror wrapper with ergonomic APIs; core is MIT, some extensions/collaboration services are commercial.

## Decision
**Accepted:** **ProseMirror** (`prosemirror-model`, `prosemirror-state`, `prosemirror-view`, `prosemirror-schema-list`, `prosemirror-history`, `prosemirror-tables`) behind a domain-independent `ManuscriptDocument` schema adapter.

## Evidence / POC results
**POC-02 PASSED (2026-12-05)** (`docs/testing/pocs/POC-02-editor-engine.md`) on a 50,000-word, 20-chapter fixture comparing ProseMirror (`4.85/5`), Lexical (`4.45/5`), and Tiptap OSS (`4.30/5`):
- ProseMirror built the 50k-word tree in `2.02 ms`, achieved `0.006 ms` P50 / `0.031 ms` P95 edit latency and `0.042 ms` P95 undo/redo latency (well under the `50 ms` target), serialized/parsed identically in `0.86 ms`, and completed headless `y-prosemirror` CRDT round-trip in `7.51 ms`.
- All evaluated ProseMirror packages (`1.x`) are MIT-licensed and operate headlessly without DOM/React dependencies (§3.3.2).

## Consequences and trade-offs
- Direct ProseMirror requires writing custom React/node views and schema mappings, trading initial boilerplate for full control over node IDs, footnotes, and migrations.

## Security and licensing impact
- ProseMirror packages are MIT (each package to be audited individually in `DEPENDENCY_INVENTORY.md`).
- Must sanitize/validate all imported HTML/DOCX/Markdown constructs before mapping into typed nodes.

## Revisit conditions
- Revisit if POC-02 demonstrates Lexical or Tiptap OSS achieves significantly better maintainability and serialization fidelity on 50k-word fixtures without licensing risk.
