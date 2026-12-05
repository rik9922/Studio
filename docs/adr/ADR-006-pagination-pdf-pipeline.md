# ADR-006: Pagination and PDF pipeline
- Status: accepted
- Date: 2026-12-05
- Owners: Publishing Pipeline Lead
- Requirements: UCS-PROJ-008, UCS-IO-003, UCS-IO-005, UCS-IO-009, UCS-IO-010, UCS-IO-011, UCS-COMP-005, UCS-COMP-007

## Context
First-release publishing requires generating an accurate page preview and exporting validated, reproducible PDFs from immutable document snapshots and `EditionProfile` settings (trim sizes, running headers, page numbers, footnotes, tables, images).

## Decision drivers
- Determinism and visual fidelity across macOS and Windows.
- Support for CSS Paged Media features (running headers, page numbers, widow/orphan control, footnotes, trim/bleed).
- Permissive licensing compatible with zero-budget open-source core.
- Acceptable rendering performance on 100k-word / 1,000-page fixtures.

## Options considered
1. **Paged.js + Chromium print pipeline** (MIT; leverages Chromium bundled in Electron).
2. **Vivliostyle** (verify license and current CSS paged-media feature set).
3. **Raw Chromium print-to-PDF** (fast baseline, limited running-header/footnote/paged-media control without polyfill).
4. **Typst** (Apache-2.0, installed locally; excellent technical typesetting, separate layout paradigm from HTML/CSS general composition).

## Decision
**Accepted:** **Paged.js (`0.4.3`, MIT) + Electron/Chromium PDF pipeline** for v0.1.0 book preview and PDF export (with Typst deferred to Stage 4+ specialist workflows `UCS-IO-011`). **Vivliostyle** is rejected for core bundling due to its `AGPL-3.0` license.

## Evidence / POC results
**POC-03 PASSED (2026-12-05)** (`docs/testing/pocs/POC-03-pagination-pdf-epub.md`):
- Paged.js (`4.45/5`) beat Raw Chromium (`3.95/5`) and Vivliostyle (`3.70/5`, blocked by `AGPL-3.0` on `@vivliostyle/core@2.47.1` and `@vivliostyle/cli@11.6.0`).
- On the 5-chapter, 60-row table, RTL Arabic/Hebrew, 6×9 trim+bleed fixture, Paged.js laid out `12` pages in `238.77 ms` (`0` overflow pages, `12/12` running headers), generating a `121,067 B` PDF in `78.01 ms` (`30.45 ms` warm). Page count and byte length matched identically across consecutive runs; Stage 3 must normalize PDF timestamp metadata if byte-identical hashing is required (`UCS-IO-010`).

## Consequences and trade-offs
- Sharing Chromium between preview and PDF export improves WYSIWYG parity, but page-break determinism and large-document pagination speed in Paged.js must be proven in POC-03.

## Security and licensing impact
- Export rendering consumes immutable sanitized snapshots without executing untrusted scripts or fetching remote network assets automatically.
- Verify Paged.js and font licenses prior to freezing Stage 3.

## Revisit conditions
- Revisit if POC-03 reveals unacceptable Paged.js latency on large manuscripts or unresolvable footnote/table pagination defects.
