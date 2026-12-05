# ADR-007: EPUB generation and validation
- Status: proposed
- Date: 2026-12-05
- Owners: Publishing Pipeline Lead
- Requirements: UCS-IO-004, UCS-IO-007, UCS-IO-010

## Context
The first usable release must export valid **EPUB 3** publications (`UCS-IO-004`) from immutable `ManuscriptDocument` snapshots and validate output against official standards (**EPUBCheck**).

## Decision drivers
- Strict EPUB 3 specification compliance (`EPUBCheck` pass gate).
- Reproducible packaging (deterministic manifest, spine, NCX/nav XHTML, sanitized content, embedded licensed fonts/images).
- Zero-budget offline execution.

## Options considered
1. **Custom deterministic TypeScript EPUB 3 packager** (generating clean semantic XHTML5 + OPF + nav + ZIP container from `ManuscriptDocument`) validated by **EPUBCheck**.
2. **Third-party Node EPUB generator libraries** (often emit opinionated HTML or fail strict EPUB 3 checks without heavy patching).

## Decision
Proposed approach: **Deterministic TS EPUB 3 generator** consuming the validated document snapshot, paired with **EPUBCheck** validation in CI/local verification. Note: Local audit recorded no Java Runtime installed on this macOS host (`docs/product/REPOSITORY_AUDIT.md`), so automated EPUBCheck CLI execution requires installing a JRE or running in GitHub Actions.

## Evidence / POC results
**Prototype verified; EPUBCheck CLI pending JRE/CI (2026-12-05)** (`docs/testing/pocs/POC-03-pagination-pdf-epub.md`):
- Generated a 5-chapter EPUB 3.0 archive (`3,639 B`, `11` entries) using `jszip@3.10.2` (`MIT OR GPL-3.0-or-later`).
- Verified `mimetype` is entry #0 stored uncompressed (`ZIP_STORED`) and all `.xml`/`.opf`/`.xhtml` entries are well-formed XML.
- Official `EPUBCheck` CLI execution remains **blocked locally** due to missing JRE (`docs/product/REPOSITORY_AUDIT.md`); ADR remains `proposed` until `EPUBCheck` passes in CI or with a local JRE.

## Consequences and trade-offs
- Full control over semantic XHTML, accessibility attributes, and reproducibility.
- Must track and respect font embedding restrictions and validate every asset reference prior to packaging.

## Security and licensing impact
- EPUBCheck is BSD-3-Clause; ZIP packager dependencies must be permissive and guarded against path traversal on import (`UCS-IO-007`).

## Revisit conditions
- Revisit if a maintained, permissive EPUB 3 library satisfies strict EPUBCheck 5.x validation cleanly.
