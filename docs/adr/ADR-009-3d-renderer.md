# ADR-009: 3D renderer
- Status: accepted
- Date: 2026-12-05
- Owners: 3D Presentation Lead
- Requirements: UCS-3D-001, UCS-3D-002, UCS-3D-003, UCS-3D-004, UCS-3D-005, UCS-3D-006, UCS-3D-007

## Context
Stage 7 (P1/P2) provides an interactive 3D book preview built strictly from actual publication outputs (cover, spine, page block, and page textures) with camera controls, page-turn animation, reduced-motion fallbacks, and bounded GPU memory on integrated graphics.

## Decision drivers
- 30–60 FPS target on 100–1,000 page books without exhausting GPU memory.
- Clean texture streaming and explicit resource disposal.
- Reduced-motion fallback (`UCS-SHELL-010`, §14.3).
- Permissive licensing and TypeScript ergonomics.

## Options considered
1. **Three.js** — lightweight modular WebGL/WebGPU ecosystem (MIT), mature React/TS tooling.
2. **Babylon.js** — batteries-included 3D engine (Apache-2.0), larger bundle footprint.

## Decision
**Accepted:** **Three.js (`0.187.0`, MIT)** for Stage 7 interactive 3D book presentation, using bounded texture atlases / sliding-window page textures and explicit GPU resource disposal.

## Evidence / POC results
**POC-06 PASSED (2026-12-05)** (`docs/testing/pocs/POC-06-3d-book.md`) comparing Three.js (`5.00/5`) vs Babylon.js (`9.38.1`, `Apache-2.0`, `4.75/5`):
- Three.js delivered `60.0–60.2 FPS` at 500 and 1,000 pages under SwiftShader software WebGL (`60.6–61.4 FPS` on Apple M5 Metal in POC-01) while capping active GPU textures at `6` and dropping to `0` after `dispose()`.
- Reduced-motion instant page flip completed in `17 ms`.
- Three.js minified bundle size was `521.8 KB` vs `7,322.1 KB` for `@babylonjs/core`.

## Consequences and trade-offs
- 3D viewer consumes immutable publication render artifacts only and never mutates manuscript state.
- Page-count scaling (up to 1,000 pages) requires texture atlases/streaming rather than allocating 1,000 full-resolution textures simultaneously.

## Security and licensing impact
- Three.js is MIT; Babylon.js is Apache-2.0. Ensure WebGL fallback handling when GPU context is lost or restricted.

## Revisit conditions
- Revisit if POC-06 shows Babylon.js provides materially lower defect rate or better GPU memory management on integrated GPUs.
