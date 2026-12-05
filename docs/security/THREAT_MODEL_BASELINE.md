# Threat Model & Security Baseline

**Source:** `docs/product/UNIVERSAL_CREATIVE_STUDIO_TECHNICAL_SPEC_v0.1.0.md` (§5.2, §9, §11.2)
**Status:** Baseline security controls (Stages 0–3)

---

## 1. Electron & Desktop Hardening (§9.1)

Every Electron BrowserWindow and preload boundary must enforce:
- `contextIsolation: true`
- `nodeIntegration: false`
- Renderer `sandbox: true`
- Restrictive Content Security Policy (no `unsafe-eval`, no remote script execution)
- Explicit IPC command allowlist via `contextBridge` — never expose raw `ipcRenderer` or arbitrary channel names
- Runtime schema validation (Zod or Ajv) on every IPC request and response
- Block arbitrary navigation and `window.open` popups; handle external links safely via explicit OS allowlist
- Update signature / integrity verification when auto-update is introduced
- Dependency vulnerability and release scanning in CI

---

## 2. Untrusted File, Manifest & Import Safety (§5.2, §9.2)

All imported files (`DOCX`, `Markdown`, `EPUB`, images, `project.json`, backup archives) are **untrusted input**:
- Enforce maximum file sizes and archive decompression limits (ZIP-bomb protection).
- Validate path resolution strictly inside `PROJECT_ROOT` (reject `..`, symlinks escaping root, absolute paths).
- Validate MIME types by file signature/content inspection where possible, not filename extension alone.
- Run heavy/untrusted parsers in isolated worker threads or subprocesses where feasible.
- Never execute macros, embedded scripts, or active content.
- Never automatically fetch remote URLs/images referenced inside imported documents.
- Preserve original source files untouched (`originals/`) and surface warnings for stripped or unsupported constructs.

---

## 3. Plugin Security Boundary (§9.3, ADR-011)

- **v0.1.0 (Stages 1–3):** Third-party native/code plugins are explicitly **disabled / out of scope**.
- **Stage 8+:** Plugins must declare explicit permissions, run inside a sandboxed worker/process or WebAssembly/WASI boundary, receive scoped capability handles instead of raw filesystem/credential access, and be revocable.

---

## 4. Privacy & Logging Defaults (§0.3, §9.4, ADR-013)

- Zero content telemetry; no silent transmission of manuscripts, titles, asset names, or AI context.
- Structured local logs (`logs/`) must **never** record manuscript body text, credentials, access tokens, or private paths.
- AI integration (when added) is strictly opt-in, disabled by default, and discloses provider + exact payload before sending.
- Users can export and delete all local (and any future optional cloud) project data.
