# ADR-013: Telemetry and privacy defaults
- Status: accepted
- Date: 2026-12-05
- Owners: Product Owner, Security Lead
- Requirements: UCS-RES-007, §0.2 (Constraints 2, 6, 7), §9.4, §18

## Context
Creators work on unpublished manuscripts, private research, and proprietary assets. The product must guarantee offline ownership and strict privacy by default.

## Decision drivers
- Zero silent network transmission of manuscripts, research, artwork, telemetry, or AI prompts.
- AI providers must be strictly opt-in, configured, and authorized per request with full visibility into transmitted data.
- Any future product analytics (`§18`) must be opt-in and aggregate-only.

## Options considered
1. **Strict privacy-by-default (zero telemetry, offline-only by default, explicit opt-in for diagnostics/AI/cloud/lookups)**.
2. **Opt-out telemetry** (rejected — violates §0.2.6 and §9.4).

## Decision
**Accepted:** **Strict zero-telemetry default**. No analytics, no crash uploads, no hidden AI calls, and no automatic remote image/link fetching during import or preview. Optional diagnostic reports and product analytics (if added later) must be explicitly opt-in and redact file paths, document titles, text, and asset names.

## Evidence / POC results
Enforced via offline-mode E2E checks (Journey A) and network-disabled tests in Stage 1+.

## Consequences and trade-offs
- Product validation relies on direct user interviews and opt-in feedback rather than passive telemetry.

## Security and licensing impact
- Eliminates accidental PII/manuscript leakage through logs or analytics endpoints; structured local logs must redact manuscript content and credentials.

## Revisit conditions
- Revisit only to specify exact redaction schemas when opt-in diagnostics or optional cloud services are designed in later stages.
