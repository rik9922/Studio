# Universal Creative Studio

## What This Is

Universal Creative Studio is an offline-first desktop creative-production platform for writers, authors, editors, researchers, magazine artists, illustrators, and small publishing teams targeting macOS and Windows. The first usable release (v0.1.0) delivers a reliable offline book-authoring and publishing workflow: local project management, a structured manuscript editor, non-destructive DOCX/Markdown import, content-addressed asset management, and validated PDF/EPUB 3 export.

## Core Value

Creators retain full local ownership and portable, non-destructive control over their structured manuscripts, assets, and validated publishing outputs without requiring any cloud account, network connection, or paid infrastructure.

## Requirements

### Validated

(None yet — Stage 0 validation in progress)

### Active

- **UCS-SHELL-001..006**: Cross-platform desktop shell (macOS & Windows), project dashboard, multi-tab workspace, resizable regions, persisted layout, and command search/shortcuts.
- **UCS-PROJ-001..005**: Project lifecycle, metadata & schema versioning, document/asset organization, portable archive export, and backup restore.
- **UCS-DOC-001..008**: Structured typed `ManuscriptDocument` model, chapters/sections/semantic blocks, rich editing, undo/redo, non-blocking durable autosave, outline/word-count/search, images/tables, and round-trip semantics.
- **UCS-ASSET-001..005**: Content-addressed (`sha256`) immutable asset storage, metadata tracking, original preservation, and missing-reference detection.
- **UCS-IO-001..006**: Non-destructive Markdown & DOCX import with conversion reports, page preview, validated PDF export, and EPUBCheck-validated EPUB 3 export.

### Out of Scope

- **Research Studio (`UCS-RES-*`, Stage 4)** — Deferred to v0.2+ expansion after book-publishing core is stable.
- **Composition Studio (`UCS-COMP-*`, Stage 5)** — Full magazine/comic layout canvas deferred to v0.2+.
- **Cloud Collaboration (`UCS-COL-*`, Stage 6)** — Multi-user Yjs/Hocuspocus sync and hosted APIs excluded from offline-first v0.1.0.
- **3D Book Presentation (`UCS-3D-*`, Stage 7)** — Interactive 3D book preview deferred to v0.2+ (architecture validated via POC-06).
- **Plugin SDK, Marketplace & Commercial Entitlements (`UCS-EXT-*`, `UCS-BIZ-*`, Stages 8–9)** — Explicitly excluded from v0.1.0.

## Context

- **Source Spec:** `docs/product/UNIVERSAL_CREATIVE_STUDIO_TECHNICAL_SPEC_v0.1.0.md`
- **Host Audit:** macOS `27.2.1` (`arm64`, Apple M5, 16 GB RAM) with `node v26.7.0`, `pnpm 11.22.0`, `python3 3.9.6`, `docker 29.6.2`, `typst`, `gh`.
- **Known Environment Gaps:** No local Windows host (requires GitHub Actions `windows-latest` or external Windows machine), no `rustc`/`cargo` (Tauri blocked in POC-01), no Java Runtime (EPUBCheck CLI requires JRE or CI).

## Constraints

- **Zero operating budget:** USD 0 infrastructure/API cost for development and initial release.
- **Offline-first & privacy:** Zero silent network calls, zero content telemetry, optional AI disabled by default.
- **No premature complexity:** No Rust, microservices, Kubernetes, or marketplace before measured need.
- **Evidence-driven decisions:** Run POC-01..POC-07 and record ADRs before Stage 1 scaffolding.
- **Strict layer separation:** UI, document model, persistence, composition, pagination, publishing, and 3D remain decoupled.

## Key Decisions

| Decision | Rationale | Outcome |
|---|---|---|
| Confirm Spec §1.4 / §16 P0 boundary for v0.1.0 | Deliver reliable offline book authoring/publishing before P1–P3 expansion | — Confirmed (2026-12-05) |
| POC-01 benchmarks Electron only; record Tauri blocked/deferred | `rustc`/`cargo` not installed locally; §0.2.8 defers Rust until justified | — Confirmed (2026-12-05) |
| Keep ADR-012 (`MPL-2.0` vs `Apache-2.0` vs `AGPL-3.0`) open | Requires formal legal/product-owner review before public release | — Open (2026-12-05) |

*Last updated: 2026-12-05 after Stage 0A documentation bootstrap*
