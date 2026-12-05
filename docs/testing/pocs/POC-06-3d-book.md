# POC-06: 3D Book Viewer Comparison (Three.js vs Babylon.js)

**Date:** 2026-12-05
**Host:** macOS 27.2.1 (`arm64`, Apple M5, 16 GB RAM), Playwright Chromium (`1255`, SwiftShader ANGLE WebGL) + Electron hardware Metal (`POC-01`)
**Linked ADR:** `ADR-009` (3D Renderer)
**Status:** **PASSED — Three.js selected for Stage 7**

---

## 1. Installed Packages, Licenses & Bundle Footprint

| Engine | Version | License | Minified Harness Bundle (`esbuild`) |
|---|---|---|---|
| `three` | `0.187.0` | **MIT** | **521.8 KB** |
| `@babylonjs/core` | `9.38.1` | **Apache-2.0** | `7,322.1 KB` (7.2 MB — ~14× larger) |

---

## 2. Measured Rendering & GPU Resource Metrics

Tested cover, spine, scaled page-block geometry across **100, 500, and 1,000 pages** with a sliding window of **6 active GPU page textures** (`256×384`), 60-frame page-turn + camera orbit loop, reduced-motion single-frame snap, and explicit disposal.

| Metric | Three.js (`SwiftShader` WebGL) | Babylon.js (`SwiftShader` WebGL) | Three.js (`POC-01` Hardware Metal ANGLE) |
|---|---:|---:|---:|
| 100 pages (60 frames, incl. shader init) | `1159.9 ms` (**51.7 FPS**) | `1108.7 ms` (**54.1 FPS**) | `977.8–990.3 ms` (**60.6–61.4 FPS**) |
| 500 pages (60 frames) | `997.3 ms` (**60.2 FPS**) | `998.3 ms` (**60.1 FPS**) | — |
| 1,000 pages (60 frames) | `999.4 ms` (**60.0 FPS**) | `999.0 ms` (**60.1 FPS**) | — |
| Active GPU textures at 1,000 pages | **6** (bounded sliding window) | **6** | — |
| Active GPU textures after `dispose()` | **0** | **0** | — |
| Reduced-motion instant page flip (1,000p) | **17 ms** | **15 ms** | — |

---

## 3. Weighted Evaluation Scorecard (§12.1)

| Dimension (Weight) | Three.js | Babylon.js | Notes |
|---|---:|---:|---|
| Rendering & performance (25%) | 5 | 5 | Both hit 60 FPS even under SwiftShader software WebGL with bounded 6-texture window |
| Product capability fit (20%) | 5 | 5 | Cover/spine/page-block materials, page turn, explicit disposal |
| Cross-platform consistency (15%) | 5 | 5 | Chromium WebGL across macOS & Windows |
| Maintainability (15%) | 5 | 4 | Three.js bundle is 521.8 KB vs 7.2 MB for Babylon.js |
| Licensing & cost (10%) | 5 | 5 | Three.js MIT; Babylon.js Apache-2.0 |
| Extensibility (10%) | 5 | 4 | Modular geometry/material presets |
| Ecosystem maturity (5%) | 5 | 4 | Dominant React/TypeScript WebGL ecosystem |
| **Weighted Total** | **5.00 / 5.00** | **4.75 / 5.00** | **Three.js wins** |
