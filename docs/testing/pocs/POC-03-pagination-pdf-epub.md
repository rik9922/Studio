# POC-03: Pagination, PDF & EPUB 3 Validation

**Date:** 2026-12-05
**Host:** macOS 27.2.1 (`arm64`, Apple M5, 16 GB RAM), Node.js `v26.7.0`
**Browser Engine:** Playwright cached Chromium headless shell (`1255`, `chrome-headless-shell-mac-arm64`)
**Linked ADRs:** `ADR-006` (Pagination & PDF Pipeline), `ADR-007` (EPUB Generation & Validation)
**Status:** **PASSED for PDF/Pagination (Paged.js + Chromium); EPUB 3 container prototype valid (`EPUBCheck` CLI blocked locally — no JRE)**

---

## 1. Installed Packages & License Findings

| Candidate | Verified Version (`package.json` / npm) | License | Compatibility |
|---|---|---|---|
| `pagedjs` | `0.4.3` | **MIT** | Compatible with all core license options |
| `playwright-core` (test runner / Chromium harness) | `1.65.2` | **Apache-2.0** | Compatible |
| `jszip` | `3.10.2` | `(MIT OR GPL-3.0-or-later)` | Permissive under MIT choice |
| `@vivliostyle/cli` / `@vivliostyle/core` *(checked via npm)* | `11.6.0` / `2.47.1` | **AGPL-3.0** | **Incompatible** with permissive `MIT`/`Apache-2.0`/`MPL-2.0` core bundling without AGPL obligations |

---

## 2. Pagination & PDF Benchmark Results

Fixture: 5 chapters (`break-before: page`), `string-set` chapter running headers, `counter(page) / counter(pages)`, `widows: 2; orphans: 2`, footnote blocks (`float: footnote`), 60-row multi-page table with repeating `<thead>`, inline SVG figure, `6in 9in` trim + `0.125in` bleed + crop/cross marks, RTL Arabic & Hebrew, and Unicode accents.

| Metric | Paged.js + Chromium (Run 1 / Run 2) | Raw Chromium `page.pdf()` |
|---|---|---|
| Layout polyfill time | `238.77 ms` / `246.33 ms` | N/A |
| PDF generation time | `78.01 ms` / `30.45 ms` | `42.66 ms` *(total render + PDF)* |
| Rendered PDF page count | **12** / **12** | 12 |
| DOM page count | **12** / **12** | N/A |
| Page content overflow count (`scrollHeight > clientHeight`) | **0** / **0** | Not measurable in raw print |
| Running chapter headers (`string-set`) | **12/12** rendered | Unsupported (`displayHeaderFooter` is static template only) |
| Crop/bleed marks & CSS footnotes | Supported via Paged.js rules | Not supported natively |
| PDF output byte size | **121,067 B** / **121,067 B** | 119,787 B |

**Determinism observation:** Both Paged.js runs produced identical page count (`12`), identical DOM page count (`12`), `0` overflow pages, and identical PDF byte length (`121,067 B`). Raw compressed PDF stream bytes still differ due to Chromium PDF `/CreationDate` / `/ModDate` / `/ID` metadata inside compressed streams; deterministic post-processing (`CreationDate` normalization) is required in Stage 3 if byte-for-byte PDF hashes are asserted (`UCS-IO-010`).

---

## 3. EPUB 3 Prototype Results

Generated a 5-chapter EPUB 3.0 archive (`3,639 bytes`, `11` entries) including `mimetype`, `META-INF/container.xml`, `OEBPS/content.opf`, `OEBPS/nav.xhtml` (`epub:type="toc"`), and RTL Arabic XHTML5 content.
- **ZIP Container Check:** `mimetype` is entry #0 and stored uncompressed (`ZIP_STORED`: `true`).
- **XML Well-Formedness Check:** All `.xml`, `.opf`, and `.xhtml` files parsed cleanly via Python `xml.etree.ElementTree` (`true`).
- **EPUBCheck CLI Status:** **Blocked locally** — no Java Runtime (`JRE`) installed on host (`docs/product/REPOSITORY_AUDIT.md`). Must be executed in GitHub Actions CI (or after installing a JRE) before Stage 3 exit.

---

## 4. Weighted Evaluation Scorecard (§12.1 — Pagination & PDF)

| Dimension (Weight) | Paged.js + Chromium | Raw Chromium | Vivliostyle | Notes |
|---|---:|---:|---:|---|
| Rendering & performance (25%) | 4 | 5 | 4 | Paged.js ~240 ms layout on 12 pages; raw Chromium lacks book features |
| Product capability fit (20%) | 5 | 2 | 5 | Running chapter headers, bleed/crop marks, overflow preflight |
| Cross-platform consistency (15%) | 5 | 5 | 4 | Uses Chromium already bundled in Electron |
| Maintainability (15%) | 4 | 4 | 3 | Single HTML/CSS pipeline for preview + PDF |
| Licensing & cost (10%) | 5 | 5 | 1 | Paged.js is MIT; Vivliostyle `2.47.1` / `11.6.0` is `AGPL-3.0` (critical blocker) |
| Extensibility (10%) | 4 | 2 | 4 | Custom Paged.js handlers & CSS profiles |
| Ecosystem maturity (5%) | 4 | 5 | 4 | Established CSS Paged Media polyfill |
| **Weighted Total** | **4.45 / 5.00** | **3.95 / 5.00** | **3.70 / 5.00** | **Paged.js + Chromium wins** (Vivliostyle rejected on AGPL-3.0) |
