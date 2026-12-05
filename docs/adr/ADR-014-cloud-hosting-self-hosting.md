# ADR-014: Cloud hosting and self-hosting strategy
- Status: deferred
- Date: 2026-12-05
- Owners: Platform & Cloud Lead
- Requirements: UCS-PROJ-010, UCS-IO-012, UCS-COL-001, UCS-COL-002, UCS-COL-006, UCS-COL-008, UCS-COL-010, UCS-EXT-005, UCS-BIZ-001, UCS-BIZ-002, UCS-BIZ-003

## Context
Stages 6 and 9 introduce optional hosted collaboration (Fastify + PostgreSQL + Hocuspocus), self-hosted collaboration server deployment, commercial entitlements, and organization administration. Section 0.2.5, Section 0.2.8, and Section 8.5 forbid implementing cloud infrastructure before the local offline-first core is stable.

## Decision drivers
- USD 0 operating budget for initial development and v0.1 release.
- Local project ownership must never depend on hosted services.
- Clear OpenAPI contract, encryption, retention, deletion, and backup design required prior to implementation.

## Options considered
1. **Defer cloud/self-hosting design and implementation until Stages 6 & 9** (after v0.1 offline core ships).
2. **Build cloud API early alongside Stage 1** (rejected — violates §0.2.5, §0.2.8, §8.5).

## Decision
**Deferred** until Stages 6 & 9. Candidate stack recorded in §4.1 (Fastify, PostgreSQL, Hocuspocus) remains unimplemented until local core stability and business validation justify it.

## Evidence / POC results
None yet; deferred until after Stage 3 and POC-05.

## Consequences and trade-offs
- Keeps v0.1 architecture simple, zero-cost, and focused on book authoring and publishing.

## Security and licensing impact
- Future cloud API must enforce server-side authorization, separate authentication/authorization, rate limits, idempotency keys, and explicit data deletion/retention policies.

## Revisit conditions
- Revisit when Stage 3 (v0.1.0 offline release) passes all exit criteria and Stage 6 planning begins.
