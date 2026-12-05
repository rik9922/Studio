# POC-01: Desktop Runtime Benchmark (Electron; Tauri Blocked/Deferred)

**Date:** 2026-12-05
**Host:** macOS 27.2.1 (`arm64`, Apple M5, 16 GB RAM)
**Runtime Tested:** `electron@45.6.1` (MIT) — bundled Chromium `156.0.8078.129`, Node `24.23.0`, V8 `15.6.75.95-electron`
**Tauri Status:** **Blocked / Deferred** — `rustc` and `cargo` are not installed on this host (`docs/product/REPOSITORY_AUDIT.md`); per product-owner decision (2026-12-05) and Spec §0.2.8, POC-01 benchmarks Electron only.
**Linked ADRs:** `ADR-001` (Desktop Runtime), `ADR-002` (UI Framework & Renderer Architecture)
**Status:** **PASSED on macOS (Windows CI smoke test required in Stage 1)**

---

## 1. Installed Packages & Licenses

| Package | Version | License |
|---|---|---|
| `electron` | `45.6.1` | **MIT** |
| `prosemirror-model` / `state` / `view` / `schema-basic` | `1.25.13` / `1.4.4` / `1.44.1` / `1.2.5` | **MIT** |
| `three` | `0.187.0` | **MIT** |
| `esbuild` *(POC bundler)* | `0.28.2` | **MIT** |

---

## 2. Measured Metrics (3 Consecutive Launches)

| Metric | Run 1 | Run 2 | Run 3 | Target / Gate |
|---|---:|---:|---:|---|
| Cold start to renderer ready (`ms`) | **434** | **266** | **267** | < 4,000 ms |
| Window `did-finish-load` (`ms`) | 435 | 266 | 268 | < 4,000 ms |
| Main process RSS (`MB`) | 154.56 | 154.69 | 154.73 | — |
| Total working set across 4 Electron processes (`MB`) | 412.52 | 400.63 | 400.95 | Acceptable on 16 GB host *(note: macOS `app.getAppMetrics()` reports `privateBytes: 0`)* |
| Live ProseMirror `EditorView` typing `P50` / `P95` (`ms`, 100 tx) | `0.0` / `0.1` | `0.0` / `0.1` | `0.0` / `0.1` | < 50 ms |
| Three.js WebGL 60-frame render (`FPS`) | **60.6** | **61.1** | **61.4** | 30–60 FPS |
| WebGL GPU Renderer | `ANGLE (Apple, ANGLE Metal Renderer: Apple M5)` | same | same | Hardware Metal active |

---

## 3. Security Hardening & Capability Verification

| Check | Observed Result |
|---|---|
| `contextIsolation` / `nodeIntegration` / `sandbox` | `true` / `false` / `true` |
| Renderer `typeof window.require === 'undefined'` | `true` |
| Renderer `typeof window.process === 'undefined'` | `true` |
| Explicit `contextBridge` API (`window.studioApi`) | `true` |
| CSP (`default-src 'self'; script-src 'self'; object-src 'none'`) | Enforced via response headers + meta tag (`esbuild` IIFE bundle) |
| Navigation & `window.open` restrictions | `will-navigate` blocked; `setWindowOpenHandler` denies popups |
| Electron main `node:sqlite` + FTS5 + `backup()` | **Supported natively** (`SQLite 3.54.1`, `hasBackupApi: true`, `fts5Hits: 1`) |
| IPC local file write/read, multi-tab switch, drag/drop listeners, menu accelerator, dialog API | All **PASS** |

---

## 4. Weighted Evaluation Scorecard (§12.1)

| Dimension (Weight) | Electron | Tauri (Deferred/Unbenchmarked) | Notes |
|---|---:|---:|---|
| Rendering & performance (25%) | 5 | N/A | `266–434 ms` cold start, `61 FPS` Metal WebGL, `0.1 ms` editor P95 |
| Product capability fit (20%) | 5 | N/A | Built-in `node:sqlite` + Chromium print/Paged.js + WebGL |
| Cross-platform consistency (15%) | 5 | N/A | Identical Chromium 156 runtime across macOS & Windows |
| Maintainability (15%) | 5 | N/A | Pure TypeScript/Node stack; zero Rust ABI/addon overhead |
| Licensing & cost (10%) | 5 | N/A | MIT core |
| Extensibility (10%) | 4 | N/A | Worker threads & future isolated plugin host |
| Ecosystem maturity (5%) | 5 | N/A | Mature packaging & Playwright E2E tooling |
| **Weighted Total** | **4.90 / 5.00** | **Blocked (No Rust)** | **Electron accepted for Stage 1** (Windows CI verification required) |
