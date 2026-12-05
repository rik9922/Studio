# POC-04: Composition Engine Comparison (DOM/SVG vs Konva vs Fabric.js vs Hybrid)

**Date:** 2026-12-05
**Host:** macOS 27.2.1 (`arm64`, Apple M5, 16 GB RAM), Playwright Chromium (`1255`)
**Fixture:** 120-object spread (60 frames + 60 text boxes), 60 multi-select drag/resize/rotate frames with 8px grid snapping, undo state restore, and semantic text accessibility check
**Linked ADR:** `ADR-008` (Composition Scene Model)
**Status:** **PASSED — Hybrid DOM/SVG + Konva selected for Stage 5**

---

## 1. Installed Packages & Licenses

| Package | Version | License | Notes |
|---|---|---|---|
| `konva` | `10.12.0` | **MIT** | Pure JS/Canvas; zero native build dependencies |
| `fabric` | `7.4.0` | **MIT** | Pulls native `canvas@3.2.3` C++ dependency on install |

---

## 2. Measured Benchmark Results (120 Objects on Spread)

| Engine | Init Time (`ms`) | Transform Frame `P50` (`ms`) | Transform Frame `P95` (`ms`, < 16.67 ms 60 FPS) | Undo Restore | Accessible Text DOM Nodes (`role="textbox"`) |
|---|---:|---:|---:|---|---|
| **DOM/SVG** | **0.8** | 0.0 | **0.1** | `true` | **60 / 60** |
| **Konva** | 10.2 | 0.0 | **0.1** | `true` | 0 / 60 *(canvas-drawn)* |
| **Fabric.js** | 16.8 | 0.2 | **0.4** | `true` | 0 / 60 *(canvas-drawn)* |
| **Hybrid DOM/SVG + Konva** | 4.6 | 0.0 | **0.1** | `true` | **60 / 60** |

---

## 3. Weighted Evaluation Scorecard (§12.1)

| Dimension (Weight) | Hybrid DOM/SVG + Konva | Pure DOM/SVG | Konva | Fabric.js | Notes |
|---|---:|---:|---:|---:|---|
| Rendering & performance (25%) | 5 | 5 | 5 | 4 | All well below 16.67 ms 60 FPS budget |
| Product capability fit (20%) | 5 | 4 | 4 | 4 | Hybrid keeps text semantic/selectable while providing interactive canvas frames/layers |
| Cross-platform consistency (15%) | 5 | 5 | 5 | 5 | Uniform Chromium rendering |
| Maintainability (15%) | 4 | 5 | 4 | 3 | Fabric pulls native `canvas` C++ addon; Hybrid stays pure TypeScript |
| Licensing & cost (10%) | 5 | 5 | 5 | 5 | MIT |
| Extensibility (10%) | 5 | 4 | 4 | 4 | Clean split between semantic text frames and vector/image layers |
| Ecosystem maturity (5%) | 5 | 5 | 5 | 4 | Mature DOM/SVG + Konva tooling |
| **Weighted Total** | **4.85 / 5.00** | **4.70 / 5.00** | **4.55 / 5.00** | **4.15 / 5.00** | **Hybrid DOM/SVG + Konva wins** |
