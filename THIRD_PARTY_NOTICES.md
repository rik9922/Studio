# Third-Party Open-Source Notices (M1 Baseline)

This file tracks verified third-party dependencies included in Universal Creative Studio (`v0.1.0` M1 baseline). A full transitive SBOM (CycloneDX/SPDX) and bundled Chromium attribution notice must be generated prior to public installer distribution (Spec §10.2).

| Component | Version | License | Usage |
|---|---:|---|---|
| `electron` *(includes Chromium & Node.js)* | `45.6.1` | MIT *(Chromium: BSD-style & third-party notices)* | Desktop application runtime (`apps/desktop`) |
| `react` / `react-dom` | `19.3.1` | MIT | Desktop renderer UI (`apps/desktop`, `packages/design-system`) |
| `zustand` | `5.1.0` | MIT | Local UI state management (`apps/desktop`) |
| `zod` | `3.25.76` | MIT | Runtime IPC & manifest validation (`packages/contracts`, `packages/project-format`, `packages/application`) |
| SQLite *(via Node.js built-in `node:sqlite`)* | `3.54.1` | Public Domain | Local workspace & project persistence (`packages/persistence-sqlite`) |
| `typescript` | `5.9.3` | Apache-2.0 | Build-time typechecking & compilation |
| `vite` / `@vitejs/plugin-react` | `8.4.1` / `6.3.1` | MIT | Renderer bundling |
| `esbuild` | `0.28.2` | MIT | Main/preload bundling |
| `vitest` | `5.1.2` | MIT | Unit & integration test runner |
| `playwright-core` | `1.65.2` | Apache-2.0 | Electron desktop E2E testing |
