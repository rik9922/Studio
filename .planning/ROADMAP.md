# Roadmap: Universal Creative Studio

## Overview

Milestone **v0.1.0–v0.4.0** implements the full Universal Creative Studio desktop application across **M0–M11**: offline-first local storage, canonical `ManuscriptDocument` ProseMirror writing studio, FTS5 full-text search, SHA-256 asset vault, non-destructive Markdown & DOCX importers, Composition Studio page canvas, Research Studio & citation manager, Editorial Review threads/suggestions/gates, multi-format validated publishing (PDF, EPUB 3, HTML, Markdown, DOCX), 3D book presentation, versioned local Extension Manager, and opt-in local-first Sync & conflict resolution.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3, 4, 5, 6): Sequential platform milestones (`M0`–`M11`)

- [x] **Phase 1: M0 / Stage 0 — Discovery, Audit & Architecture Validation** — Repository audit, 98-row traceability matrix, 16 ADRs, POC-01..POC-07 benchmarks, and architecture freeze
- [x] **Phase 2: M1 / Stage 1 — Desktop Shell & Portable Project Package** — Hardened Electron shell, Daylight Studio Light/Dark/System/High-Contrast design system, welcome/home/4-zone workspace, Workspace DB, and atomic portable project lifecycle *(macOS verified; `windows-latest` CI workflow configured)*
- [x] **Phase 3: M2–M4 / Stage 2 — Document Core, Writing Studio & Reliability Foundation** — Canonical `ManuscriptDocument` ProseMirror editor, FTS5 search, transaction autosave & revisions, SHA-256 asset vault, and atomic archive backup/restore
- [x] **Phase 4: M5–M7 / Stage 3 — Import, Edition Composition & Validated Publishing** — Non-destructive Markdown/DOCX importers, edition profiles (create/update/delete), Paged.js PDF, EPUB 3, HTML, Markdown & OpenXML DOCX exporters, and Composition Studio canvas (`M6`)
- [x] **Phase 5: M8 / Stage 4–5 — Research Studio & Editorial Review** — Research source records, duplicate detection, APA/Chicago/MLA/BibTeX bibliographies, citation preflight, anchored comment threads with stale-anchor detection, non-destructive suggestions, and editorial workflow gates (SQLite Schema v2)
- [x] **Phase 6: M9–M11 / Stage 6–8 — 3D Presentation, Extensions & Opt-In Sync** — 3D Book Preview with bounded sliding-window textures & reduced-motion fallback (`M9`), versioned Extension Manager v1.0 with explicit permission approval & SHA-256 verification (`M10`), and optional local-folder sync with conflict resolution & audit log (`M11`)
