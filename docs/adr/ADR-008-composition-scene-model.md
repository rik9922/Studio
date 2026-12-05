# ADR-008: Composition scene model
- Status: accepted
- Date: 2026-12-05
- Owners: Composition Studio Lead
- Requirements: UCS-ASSET-008, UCS-COMP-001, UCS-COMP-002, UCS-COMP-003, UCS-COMP-004, UCS-COMP-005, UCS-COMP-006, UCS-COMP-007, UCS-COMP-008, UCS-COMP-009

## Context
Post-v0.1 releases (Stage 5, P1/P2) introduce a page-based composition canvas for magazines and visual layouts with text/image frames, layers, rulers, guides, snapping, master pages, and multi-column flow while keeping source manuscript content distinct from edition layout overrides.

## Decision drivers
- Accessibility and crisp text fidelity for text frames.
- Smooth 60 FPS interactive manipulation with 100+ objects per spread.
- Clean separation between layout scene graph and underlying `ManuscriptDocument`.

## Options considered
1. **Hybrid DOM/SVG + Konva** — semantic DOM/SVG for accessible text & guides, Konva for interactive visual frames/manipulation.
2. **Pure DOM/SVG** — strong accessibility, potential hit-testing/drag overhead at high object counts.
3. **Pure Konva or Fabric.js** — fast canvas primitives, weaker native text accessibility and selection semantics.

## Decision
**Accepted:** **Hybrid DOM/SVG + Konva (`10.12.0`, MIT)** for Stage 5 composition spreads (semantic DOM/SVG for accessible text & guides, Konva for interactive frame/layer manipulation).

## Evidence / POC results
**POC-04 PASSED (2026-12-05)** (`docs/testing/pocs/POC-04-composition-engine.md`) on a 120-object spread in Chromium (`1255`):
- Hybrid DOM/SVG + Konva (`4.85/5`) initialized in `4.6 ms`, achieved `0.1 ms` P95 transform frame latency (60-frame multi-select drag/resize/rotate + grid snap), passed undo restore, and preserved `60/60` accessible DOM text nodes.
- Fabric.js (`7.4.0`, `4.15/5`) was slower (`16.8 ms` init, `0.4 ms` frame P95), lacked DOM text accessibility, and introduced a native `canvas@3.2.3` build dependency.

## Consequences and trade-offs
- Hybrid models avoid rendering all manuscript prose onto a bitmap `<canvas>` while preserving responsive object manipulation.
- Coordinate synchronization between DOM overlays and canvas layers adds implementation complexity that POC-04 must measure.

## Security and licensing impact
- Konva and Fabric.js are MIT; verify exact package versions and transitive dependencies prior to Stage 5.

## Revisit conditions
- Revisit if POC-04 shows pure DOM/SVG meets 60 FPS targets on 100+ objects per spread with simpler architecture.
