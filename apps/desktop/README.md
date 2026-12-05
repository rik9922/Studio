# `@ucs/desktop`

Hardened Electron desktop shell (`ADR-001`) hosting the React + TypeScript + Vite + Zustand renderer (`ADR-002`).

- `src/main/`: OS integration, hardened `BrowserWindow`, CSP, allowlisted IPC channel, window lifecycle.
- `src/preload/`: Narrow typed `contextBridge` (`window.studioApi`) — zero raw `ipcRenderer`.
- `src/renderer/`: First-launch welcome, project dashboard, 4-zone resizable workspace, command palette, preferences.
- `tests/`: Unit security tests and Playwright Electron E2E tests.

**Owner:** Desktop Shell Module
