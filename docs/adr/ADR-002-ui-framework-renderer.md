# ADR-002: UI framework and renderer architecture
- Status: accepted
- Date: 2026-12-05
- Owners: Frontend Architecture Lead
- Requirements: UCS-SHELL-002, UCS-SHELL-003, UCS-SHELL-004, UCS-SHELL-005, UCS-SHELL-006, UCS-SHELL-009, UCS-SHELL-010, UCS-RES-008

## Context
The desktop renderer must host multi-document tabs, resizable navigator/editor/inspector regions, a command palette, and future 2D composition and 3D viewer surfaces while remaining isolated from Node/DB internals.

## Decision drivers
- Strong TypeScript typing across renderer, preload, and shared contracts.
- Fast HMR and deterministic renderer bundling.
- Clear boundary between local UI state, async commands, and document editor state.
- Accessibility (keyboard navigation, ARIA, reduced motion).

## Options considered
1. **React + TypeScript + Vite + Zustand** (with TanStack Query reserved for optional cloud data).
2. **Svelte / Solid** — smaller bundle, smaller ecosystem for complex desktop/editor integrations.

## Decision
**Accepted:** **React + TypeScript + Vite + Zustand**, with TanStack Query reserved exclusively for optional remote API state (Stage 6+).

## Evidence / POC results
**POC-01 PASSED (2026-12-05)** (`docs/testing/pocs/POC-01-desktop-runtime.md`): verified strict renderer isolation (`sandbox: true`, `contextIsolation: true`, CSP `script-src 'self'`), bundled ESBuild/Vite-compatible renderer execution, multi-tab switching, and typed `contextBridge` IPC round-trips.

## Consequences and trade-offs
- Broad ecosystem compatibility with ProseMirror, Three.js, Konva, and Playwright.
- Requires discipline to keep Zustand strictly for local UI/shell state and avoid duplicating document/database state.

## Security and licensing impact
- React, Vite, Zustand, and TanStack Query are MIT; TypeScript is Apache-2.0.
- No Node.js or privileged APIs exposed to renderer components.

## Revisit conditions
- Revisit if POC-01 reveals renderer performance or bundle bottlenecks attributable to React state overhead.
