# ADR-001: Desktop runtime — Electron vs Tauri
- Status: accepted
- Date: 2026-12-05
- Owners: Product Owner, Desktop Architecture Lead
- Requirements: UCS-SHELL-001, UCS-SHELL-008

## Context
Universal Creative Studio targets macOS and Windows desktop with an offline-first architecture hosting a rich text editor, local SQLite storage, pagination/PDF preview, and future 2D composition and 3D book viewing.

## Decision drivers
- Consistent Chromium rendering across macOS and Windows (critical for Paged.js, ProseMirror, and WebGL 3D).
- Mature IPC security isolation (`contextIsolation`, sandbox, preload allowlist).
- Zero-budget local development and CI packaging on macOS and Windows.
- Startup time (< 4s target) and memory footprint within 16 GB reference machines.

## Options considered
1. **Electron** — Bundled Chromium + Node.js main process; uniform rendering across macOS and Windows.
2. **Tauri** — Rust shell + OS system webviews (WebKit on macOS, WebView2 on Windows); smaller installer/baseline memory, requires Rust toolchain and introduces cross-webview rendering differences.

## Decision
**Accepted:** **Electron** (`45.6.1`, MIT) as the v0.1.0 desktop runtime. Per product-owner decision (2026-12-05) and Spec §0.2.8, Tauri remains formally deferred/blocked (`rustc`/`cargo` absent). Windows packaging and startup smoke verification will execute via GitHub Actions `windows-latest` in Stage 1.

## Evidence / POC results
**POC-01 PASSED (2026-12-05)** (`docs/testing/pocs/POC-01-desktop-runtime.md`) across 3 launches on macOS 27.2.1 (Apple M5):
- Cold start to renderer ready: `434 ms`, `266 ms`, `267 ms` (target < `4,000 ms`).
- Total working set across 4 processes: `400.63–412.52 MB` (main RSS `~154.6 MB`).
- Electron's bundled Node (`24.23.0`) natively includes `node:sqlite` (`SQLite 3.54.1`) with FTS5 and `backup()`, eliminating native SQLite addon builds.
- Hardening verified: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, `window.require === undefined`, `window.process === undefined`.
- Live ProseMirror `EditorView` typing `P95 = 0.1 ms`; Three.js WebGL `60.6–61.4 FPS` on Metal ANGLE.

## Consequences and trade-offs
- Predictable Chromium layout, WebGL, and print behavior across macOS and Windows.
- Larger binary size and higher baseline RAM than a native webview shell, which must be measured in POC-01.

## Security and licensing impact
- Electron is MIT-licensed; bundled Chromium third-party notices must be included in `THIRD_PARTY_NOTICES.md`.
- Requires strict Electron hardening (`contextIsolation: true`, `nodeIntegration: false`, sandbox enabled, CSP, validated IPC).

## Revisit conditions
- Revisit if POC-01 Electron cold start exceeds 4s or idle/large-document RAM breaches target hardware limits, or if the team installs Rust and elects to run a head-to-head Tauri benchmark.
