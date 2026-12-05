# ADR-012: Open-source license strategy
- Status: proposed
- Date: 2026-12-05
- Owners: Product Owner (legal review required)
- Requirements: UCS-BIZ-001, §0.2, §10.1, §10.2

## Context
Universal Creative Studio has an open-source core with optional commercial services/entitlements (Stage 9) and a USD 0 initial development budget. Section 10.1 requires evaluating `MPL-2.0`, `Apache-2.0`, and `AGPL-3.0` before committing to a core license.

## Decision drivers
- Ensure core local creation features remain genuinely open source (`§10.1`).
- Clarify how optional commercial modules and hosted services interact with core interfaces.
- Avoid incompatible transitive dependency or font redistribution licenses.
- Maintain contributor clarity (DCO/CLA and copyright policy) and separate trademark rules.

## Options considered
1. **MPL-2.0** — file-level weak copyleft; modifications to core files must stay open, while separate proprietary modules can coexist.
2. **Apache-2.0** — permissive with explicit patent grant; lowest friction for contributors and commercial extensions, does not require sharing modifications.
3. **AGPL-3.0** — strong network copyleft; closes hosted-SaaS loophole, increases enterprise/contributor friction and dual-licensing overhead.

## Decision
**Open pending legal/product-owner review** (confirmed 2026-12-05). `MPL-2.0` remains the spec's initial candidate alongside `Apache-2.0` and `AGPL-3.0`. Before publishing code publicly or distributing releases, finalize the choice and create `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, SBOM generation, and CI license checks.

## Evidence / POC results
Preliminary 29-component dependency inventory recorded in `docs/licensing/DEPENDENCY_INVENTORY.md`.

## Consequences and trade-offs
- Early internal prototypes can proceed under Stage 0/1 while keeping all adopted dependencies strictly permissive (`MIT`, `Apache-2.0`, `BSD-3-Clause`, Public Domain) so any of the three candidate licenses remains viable.

## Security and licensing impact
- Mandatory SBOM (CycloneDX or SPDX), license allowlist/denylist, and font provenance tracking before any public distribution.

## Revisit conditions
- Must be resolved to `accepted` before public repository promotion or first public binary release.
