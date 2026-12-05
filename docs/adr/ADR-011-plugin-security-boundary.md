# ADR-011: Plugin security boundary
- Status: accepted
- Date: 2026-12-05
- Owners: Security & Platform Lead
- Requirements: UCS-SHELL-011, UCS-DOC-014, UCS-RES-006, UCS-EXT-001, UCS-EXT-002, UCS-EXT-003, UCS-EXT-004, UCS-EXT-005

## Context
The long-term platform supports third-party extensions (Stage 8, P2/P3), while Section 0.2.8 and Section 9.3 prohibit building a plugin marketplace or supporting arbitrary third-party native code plugins in the first release.

## Decision drivers
- Prevent untrusted plugins from gaining unrestricted filesystem, network, Node.js, or credential access.
- Versioned, explicit, revocable permission model.
- Keep first release lean and secure.

## Options considered
1. **Isolated worker/process or WebAssembly/WASI sandbox** with capability handles (Stage 8).
2. **Unrestricted in-process JS/native plugins** (rejected — violates §9.3 security requirements).

## Decision
**Accepted:** First release (Stages 1–3) **excludes third-party plugin execution**. Stage 8 will use **WebAssembly/WASI or an isolated worker/process sandbox** exposing versioned capability handles and explicit user-approved permissions.

## Evidence / POC results
Baseline policy confirmed for Stage 0 architecture freeze; Electron renderer isolation verified in **POC-01** (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`). Stage 8 Security POC will validate third-party plugin sandboxing.

## Consequences and trade-offs
- Internal extension points (e.g., unknown `UnknownExtensionNode` preservation in `ManuscriptDocument`) are designed into v0.1 schemas without exposing an unsafe runtime plugin loader prematurely.

## Security and licensing impact
- No `nodeIntegration` or `require` exposure to untrusted code; plugins never receive credentials or arbitrary filesystem paths by default.

## Revisit conditions
- Revisit during Stage 8 specification and Security POC.
