# Preliminary Dependency & Licensing Inventory

**Source:** `docs/product/UNIVERSAL_CREATIVE_STUDIO_TECHNICAL_SPEC_v0.1.0.md` (§10)
**Status:** Updated with Stage 0B POC package verifications (`node_modules/*/package.json` and `npm view`, 2026-12-05). Transitive dependency SBOM & legal review remain required before public distribution.
**Core License Decision:** Open pending legal/product-owner review (`ADR-012`: `MPL-2.0` vs `Apache-2.0` vs `AGPL-3.0`)

---

## 1. Candidate Component Inventory

| # | Component | Verified Version | Verified / Expected License | Stage 0 Verdict / Notes | Adoption Stage |
|---|---|---|---|---|---|
| 1 | Electron (`electron`) | `45.6.1` | **MIT** *(bundled Chromium notices required)* | **Accepted** (`POC-01`); bundles Chromium 156 & Node 24.23.0 | Stage 1 |
| 2 | React | — *(not yet installed)* | MIT (expected) | Pending Stage 1 scaffold; include notices | Stage 1 |
| 3 | TypeScript | — | Apache-2.0 (expected) | Pending Stage 1 scaffold | Stage 1 |
| 4 | Vite | — | MIT (expected) | Pending Stage 1 scaffold; `esbuild@0.28.2` (MIT) verified in POCs | Stage 1 |
| 5 | pnpm | `11.22.0` (global) | MIT | Workspace manager verified | Stage 1 |
| 6 | Turborepo | — | MIT (expected) | Verify selected version in Stage 1 | Stage 1 |
| 7 | Zustand | — | MIT (expected) | Pending Stage 1 scaffold | Stage 1 |
| 8 | TanStack Query | — | MIT (expected) | Optional remote state only | Stage 6+ |
| 9 | ProseMirror (`prosemirror-model/state/view/schema-basic/schema-list/history/tables`) | `1.25.13` / `1.4.4` / `1.44.1` / `1.2.5` / `1.6.1` / `1.5.3` / `1.8.5` | **MIT** | **Accepted** (`POC-02`); audit transitive deps on install | Stage 2 |
| 10 | Lexical (`lexical`, `@lexical/*`) | `0.54.0` | **MIT** | Evaluated in `POC-02`; not selected | Not adopted |
| 11 | Tiptap OSS (`@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-*`) | `3.35.1` | **MIT** | Evaluated in `POC-02`; not selected | Not adopted |
| 12 | Yjs (`yjs`) | `13.6.33` | **MIT** | **Accepted for Stage 6** (`POC-05`) | Stage 6 |
| 13 | `y-prosemirror` | `1.3.7` | **MIT** | **Accepted for Stage 6** (`POC-02`, `POC-05`) | Stage 6 |
| 14 | Hocuspocus (`@hocuspocus/server`) | `4.9.0` *(npm view)* | **MIT** | **Accepted candidate for Stage 6** (`ADR-010`) | Stage 6 |
| 15 | Three.js (`three`) | `0.187.0` | **MIT** | **Accepted for Stage 7** (`POC-01`, `POC-06`); `521.8 KB` minified | Stage 7 |
| 16 | Babylon.js (`@babylonjs/core`) | `9.38.1` | **Apache-2.0** | Evaluated in `POC-06`; not selected (`7,322.1 KB` minified) | Not adopted |
| 17 | Konva (`konva`) | `10.12.0` | **MIT** | **Accepted for Stage 5** (`POC-04`, Hybrid DOM/SVG + Konva) | Stage 5 |
| 18 | Fabric.js (`fabric`) | `7.4.0` | **MIT** | Evaluated in `POC-04`; not selected (pulls native `canvas@3.2.3`) | Not adopted |
| 19 | Paged.js (`pagedjs`) | `0.4.3` | **MIT** | **Accepted for Stage 3** (`POC-03`) | Stage 3 |
| 20 | Vivliostyle (`@vivliostyle/cli` / `@vivliostyle/core`) | `11.6.0` / `2.47.1` *(npm view)* | **AGPL-3.0** | **REJECTED for core bundling** (incompatible with permissive/MPL core) | Rejected |
| 21 | JSZip (`jszip`) | `3.10.2` | `(MIT OR GPL-3.0-or-later)` | Verified in `POC-03` EPUB prototype (permissive under MIT choice) | Stage 3 |
| 22 | PDF.js | — | Apache-2.0 (expected) | Include notices | Stage 3 / Stage 4 |
| 23 | Typst | Installed locally | Apache-2.0 (verify release) | Specialist workflows only | Stage 4+ |
| 24 | SQLite (Node built-in `node:sqlite`) | `3.54.1` (Node `24.23.0` / `26.7.0`) | **Public domain** | **Accepted** (`POC-01`, `POC-07`); zero native C++ addon build needed | Stage 1 |
| 25 | PostgreSQL | — | PostgreSQL License | Deferred to optional cloud backend | Stage 6 / Stage 9 |
| 26 | Fastify | — | MIT (expected) | Deferred to optional cloud backend | Stage 6 / Stage 9 |
| 27 | Rust toolchain | Not installed | MIT OR Apache-2.0 | Deferred (`ADR-015`) | Deferred |
| 28 | Playwright (`playwright-core`) | `1.65.2` | **Apache-2.0** | Verified in `POC-03`, `POC-04`, `POC-06` | Stage 1+ (dev/CI) |
| 29 | Vitest | — | MIT (expected) | Stage 1 test runner | Stage 1 |
| 30 | EPUBCheck | — | BSD-3-Clause (verify release) | Requires JRE (blocked locally; run in CI) | Stage 3 |
| 31 | HarfBuzz / ICU | — | MIT OR Unicode-DFS-2016 / Unicode | Bundled via Chromium / verify shaping needs | Stage 3+ |
| 32 | Font assets | — | Varies | Verify redistribution and embedding rights | Stage 3+ |
| 33 | `lucide-react` | `1.87.0` | **ISC** | **Accepted & Installed** in `@ucs/desktop` (verified via `license:check`) | Upgrade 1 |

---

## 2. Required Compliance Artifacts (§10.2)

Before public distribution or Stage 1 release packaging, establish:
- [ ] `LICENSE` (after `ADR-012` finalization)
- [ ] `NOTICE`
- [ ] `THIRD_PARTY_NOTICES.md`
- [ ] SBOM generation (CycloneDX or SPDX)
- [ ] License allowlist/denylist policy (explicitly blocking `AGPL-3.0` in core)
- [ ] CI dependency & license scan workflow
- [ ] Font and creative asset provenance register

No dependency is approved solely because its npm package is free to install.

---

## 3. Zero-Budget Operating Constraints (§10.3)

- Local development, local SQLite storage, offline testing, local builds, unit/E2E tests, local PDF/EPUB export, and open-source CI within free quotas must require **USD 0** paid infrastructure.
- Paid Apple Developer ID notarization, Windows code-signing certificates, hosted servers, commercial fonts, and paid AI inference must **never** become prerequisites for core local usage.
