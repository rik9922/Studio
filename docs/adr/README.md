# Architecture Decision Records (ADR) Register

**Source:** `docs/product/UNIVERSAL_CREATIVE_STUDIO_TECHNICAL_SPEC_v0.1.0.md` (§4.3)
**Last Updated:** 2026-12-05 (Stage 0B POCs Complete)

## Index

| ADR | Decision | Status | Linked POC | File |
|---|---|---|---|---|
| ADR-001 | Desktop runtime: Electron vs Tauri | `accepted` *(macOS POC-01; Windows CI in Stage 1; Tauri deferred)* | [POC-01](../testing/pocs/POC-01-desktop-runtime.md) | [ADR-001-desktop-runtime.md](./ADR-001-desktop-runtime.md) |
| ADR-002 | UI framework and renderer architecture | `accepted` | [POC-01](../testing/pocs/POC-01-desktop-runtime.md) | [ADR-002-ui-framework-renderer.md](./ADR-002-ui-framework-renderer.md) |
| ADR-003 | Document model and editor engine | `accepted` *(ProseMirror)* | [POC-02](../testing/pocs/POC-02-editor-engine.md) | [ADR-003-document-model-editor.md](./ADR-003-document-model-editor.md) |
| ADR-004 | Project package format and filesystem layout | `accepted` | [POC-07](../testing/pocs/POC-07-local-first-reliability.md) | [ADR-004-project-package-format.md](./ADR-004-project-package-format.md) |
| ADR-005 | SQLite schema and persistence model | `accepted` *(built-in `node:sqlite` WAL + FTS5)* | [POC-07](../testing/pocs/POC-07-local-first-reliability.md) | [ADR-005-sqlite-persistence.md](./ADR-005-sqlite-persistence.md) |
| ADR-006 | Pagination and PDF pipeline | `accepted` *(Paged.js + Chromium; Vivliostyle rejected AGPL-3.0)* | [POC-03](../testing/pocs/POC-03-pagination-pdf-epub.md) | [ADR-006-pagination-pdf-pipeline.md](./ADR-006-pagination-pdf-pipeline.md) |
| ADR-007 | EPUB generation and validation | `proposed` *(prototype verified; EPUBCheck CLI pending JRE/CI)* | [POC-03](../testing/pocs/POC-03-pagination-pdf-epub.md) | [ADR-007-epub-generation-validation.md](./ADR-007-epub-generation-validation.md) |
| ADR-008 | Composition scene model | `accepted` *(Hybrid DOM/SVG + Konva for Stage 5)* | [POC-04](../testing/pocs/POC-04-composition-engine.md) | [ADR-008-composition-scene-model.md](./ADR-008-composition-scene-model.md) |
| ADR-009 | 3D renderer | `accepted` *(Three.js for Stage 7)* | [POC-06](../testing/pocs/POC-06-3d-book.md) | [ADR-009-3d-renderer.md](./ADR-009-3d-renderer.md) |
| ADR-010 | Collaboration and CRDT model | `accepted` *(Yjs + `y-prosemirror` + Hocuspocus for Stage 6)* | [POC-05](../testing/pocs/POC-05-collaboration.md) | [ADR-010-collaboration-crdt-model.md](./ADR-010-collaboration-crdt-model.md) |
| ADR-011 | Plugin security boundary | `accepted` *(no third-party native plugins in v0.1)* | Stage 8 Security POC | [ADR-011-plugin-security-boundary.md](./ADR-011-plugin-security-boundary.md) |
| ADR-012 | Open-source license strategy | `proposed` *(MPL-2.0 vs Apache-2.0 vs AGPL-3.0 open pending legal review)* | Legal / Owner review | [ADR-012-open-source-license-strategy.md](./ADR-012-open-source-license-strategy.md) |
| ADR-013 | Telemetry and privacy defaults | `accepted` *(zero content telemetry)* | Stage 0 review | [ADR-013-telemetry-privacy-defaults.md](./ADR-013-telemetry-privacy-defaults.md) |
| ADR-014 | Cloud hosting and self-hosting strategy | `deferred` | Stage 6/9 | [ADR-014-cloud-hosting-self-hosting.md](./ADR-014-cloud-hosting-self-hosting.md) |
| ADR-015 | Native Rust modules | `deferred` *(conditional on profiling)* | Pending profiling | [ADR-015-native-rust-modules.md](./ADR-015-native-rust-modules.md) |
| ADR-016 | Monorepo package layout & incremental scaffolding | `accepted` *(§35 canonical map; no empty placeholder folders)* | M1 prerequisite | [ADR-016-monorepo-package-layout.md](./ADR-016-monorepo-package-layout.md) |

---

## Standard ADR Template

```markdown
# ADR-NNN: Decision title
- Status: proposed | accepted | rejected | superseded
- Date: YYYY-MM-DD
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
