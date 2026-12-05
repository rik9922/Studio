# Stage 0 Proof-of-Concept (POC) Plan & Results

**Source:** `docs/product/UNIVERSAL_CREATIVE_STUDIO_TECHNICAL_SPEC_v0.1.0.md` (§12)
**Status:** **COMPLETE (POC-01 through POC-07 executed 2026-12-05)**
**Execution Rule:** All POCs ran in isolated scratch workspaces outside the repository tree; zero POC dependencies were introduced into `/Users/ritik/Documents/Studio`.

---

## Weighted Evaluation Scorecard (§12.1)

Score each candidate `1–5` across:
- Rendering and performance: **25%**
- Product capability fit: **20%**
- Cross-platform consistency: **15%**
- Maintainability: **15%**
- Licensing and cost: **10%**
- Extensibility: **10%**
- Ecosystem maturity: **5%**

*(Weighted score never overrides a critical security, licensing, accessibility, or reliability failure.)*

---

## POC Matrix & Measured Results (POC-01 through POC-07)

| ID | Focus | Outcome & Key Evidence | Linked ADR | Report |
|---|---|---|---|---|
| **POC-01** | Desktop Runtime (Electron vs Tauri) | **PASSED (Electron 45.6.1):** `266–434 ms` cold start, `node:sqlite 3.54.1` built-in, `0.1 ms` ProseMirror P95, `60.6–61.4 FPS` Metal WebGL, all hardening checks passed. **Tauri formally blocked/deferred** (`rustc`/`cargo` absent). Windows CI smoke test required in Stage 1. | `ADR-001`, `ADR-002` (`accepted`) | [POC-01-desktop-runtime.md](./pocs/POC-01-desktop-runtime.md) |
| **POC-02** | Editor Engine | **PASSED (ProseMirror `4.85/5`):** Beat Lexical (`4.45/5`) and Tiptap OSS (`4.30/5`) on 50k-word/20-chapter fixture (`2.02 ms` build, `0.031 ms` edit P95, `0.042 ms` undo/redo P95, `7.51 ms` pure headless `y-prosemirror` sync). | `ADR-003` (`accepted`) | [POC-02-editor-engine.md](./pocs/POC-02-editor-engine.md) |
| **POC-03** | Pagination, PDF & EPUB 3 | **PASSED PDF (`Paged.js 4.45/5`):** `12` pages in `238.77 ms` (`0` overflow, `12/12` headers, `121,067 B` PDF). Vivliostyle (`AGPL-3.0`) rejected. EPUB 3 ZIP/XML prototype valid; **EPUBCheck CLI blocked locally (no JRE)**. | `ADR-006` (`accepted`), `ADR-007` (`proposed`) | [POC-03-pagination-pdf-epub.md](./pocs/POC-03-pagination-pdf-epub.md) |
| **POC-04** | Composition Engine | **PASSED (Hybrid DOM/SVG + Konva `4.85/5`):** `4.6 ms` init, `0.1 ms` transform P95 on 120-object spread, `60/60` accessible DOM text nodes. Fabric.js (`4.15/5`) pulls native `canvas@3.2.3`. | `ADR-008` (`accepted`) | [POC-04-composition-engine.md](./pocs/POC-04-composition-engine.md) |
| **POC-05** | Collaboration | **PASSED (10/10 scenarios):** Yjs + `y-prosemirror` + SQLite authority relay passed simultaneous/offline/out-of-order/restart/revocation (`PERMISSION_DENIED`)/schema guard tests; `500` concurrent updates merged in `117.23 ms`. | `ADR-010` (`accepted`) | [POC-05-collaboration.md](./pocs/POC-05-collaboration.md) |
| **POC-06** | 3D Book Viewer | **PASSED (Three.js `5.00/5`):** Beat Babylon.js (`4.75/5`): `60.0–60.2 FPS` at 500–1,000 pages under SwiftShader (`521.8 KB` minified vs `7,322.1 KB` Babylon.js), bounded `6` GPU textures, `0` leaked textures after `dispose()`. | `ADR-009` (`accepted`) | [POC-06-3d-book.md](./pocs/POC-06-3d-book.md) |
| **POC-07** | Local-First Reliability | **PASSED (12/12 scenarios):** `node:sqlite 3.54.1` 100k-word ingest `9.94 ms`, FTS5 `P95 = 0.488 ms`, durable save `P95 = 0.278 ms`, `SIGKILL` recovery `ok`, online WAL `backup()` `ok`, asset hash/missing & path traversal guards verified. | `ADR-004`, `ADR-005` (`accepted`) | [POC-07-local-first-reliability.md](./pocs/POC-07-local-first-reliability.md) |
