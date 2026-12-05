# Design System & Interaction Principles

**Source:** `UNIVERSAL_CREATIVE_STUDIO_TECHNICAL_SPEC_v0.1.0.md` (§14, §22.5, §23.3, §24, §34)
**Status:** Stage 0 Baseline Frozen (2026-12-05)

---

## 1. Experience Direction & Theme Policy (§14.1, §34.1)

The desktop interface must feel like a calm, tactile, precise professional creative studio — not a generic admin dashboard or office suite. Avoid excessive glass effects, ornamental gradients, decorative 3D objects, over-rounded cards, and animations that compete with content.

- **Default Theme (§34.1, `UCS-SHELL-009`):** **Light theme (Daylight Studio) is the primary default.** Warm parchment canvas (`#F7F4EE`), surface (`#EDE8DF`), and elevated paper (`#FBF8F2`) with rich burnt-amber primary (`#96540B`), archival teal secondary (`#0B6E6D`), and violet accent (`#6D4AC8`). Users may explicitly switch between **Light**, **Dark** (`#111318` / `#1A1D24` / `#252A33` with `#E8A33D` amber and `#4FD1C5` teal), and **System** (`prefers-color-scheme`) via the top-right quick toggle, Preferences segmented selector, or Command Palette. Both light and dark themes provide WCAG AAA high-contrast overrides (`[data-contrast='high']`) and respect reduced-motion preferences (`UCS-SHELL-010`).
- **Centralized Semantic Design Tokens (§34.2):** Define tokens centrally (`--color-*` semantic roles + `--ucs-color-*` aliases: canvas, surface, elevated surface, text primary/secondary/muted/disabled, border, focus, selection, overlay/scrim, success, warning, danger, info, 3D preview backdrop/grid/highlight; typography roles; spacing; radius; elevation; motion; focus ring/hit target; z-index). Never hardcode one-off literal colors or spacing in feature components. All semantic foreground/background pairs are enforced at >= 4.5:1 WCAG 2.1 AA (>= 7.0:1 AAA in high-contrast) by automated tests.
- **CSP-Safe Zero-Flash Startup (§9.1):** Never add inline `<script>` tags to `index.html` (`script-src 'self'`). Instead, prevent startup flash by combining Electron main-process `BrowserWindow.backgroundColor` + `nativeTheme.themeSource` (sourced from SQLite `workspace_preferences`) with synchronous pre-mount `applyInitialCachedTheme()` in the bundled renderer entrypoint.

Maintain **three strictly separated design systems**:
1. **Application Interface System** — desktop shell, navigation, inspectors, command palette, status regions, and themes.
2. **Publication Typography & Layout System** — manuscript and edition styles, page geometry, running headers/footers, margins, and print/EPUB rendering rules.
3. **3D Scene & Material System** — camera, lighting, book geometry, cover/spine/page-block materials, and texture streaming (M9 / Stage 7).

---

## 2. Workspace Layout & Save-State Vocabulary (§14.2, §23.3, §24.4)

Desktop workspace layout uses **four resizable zones** plus a **bottom status area** (`UCS-SHELL-003`..`006`):
- **Top application bar:** project identity, global actions, sync state (only if enabled), search, and window controls.
- **Left navigation rail/panel:** project outline, collections, and module navigation (Writing, Research, Assets, Composition, Review, 3D Preview, Export, Settings).
- **Central work surface:** multi-tab writing editor, research view, composition canvas, or 3D viewport.
- **Right inspector:** context-sensitive properties, metadata, typography, layout, comments, or asset details.
- **Bottom status area:** durable save state, selection context, word/page counts, zoom, and diagnostics.

Rules:
- Persist panel visibility, widths, and active tool per workspace, with a reset-layout action; do not force all panels open on small screens.
- Support distraction-free and focus modes without hiding critical save or failure indicators.
- **Exact Save-State Vocabulary (§23.3):** **Saved** | **Saving** | **Offline changes pending** *(shown only when sync is enabled)* | **Save failed** | **Read-only**. Never display **Saved** before a durable SQLite commit succeeds.

---

## 3. Motion Requirements (§14.3, §34.3)

All motion in the UI and previews must:
- Communicate state changes, hierarchy, or spatial continuity cleanly.
- Never block or delay typing, saving, or navigation; no looping animation in the writing surface.
- Be interruptible and cause zero layout shift or focus disruption.
- Respect OS reduced-motion preferences (`UCS-SHELL-010`, `prefers-reduced-motion`) with a static/instant alternative for every transition (including 3D page turns).
- Never use fake loading animations; reflect real job progress (`§26.6`).

---

## 4. Accessibility Requirements (§14.4, §34.5)

- Full keyboard navigation, visible focus indicators, and logical focus restoration after dialogs/panel changes.
- Semantic controls, landmarks, and accessible names for icon-only controls.
- Text scaling without clipping; contrast checks across all semantic states; non-color-only status indicators.
- Alt text / image descriptions on inserted media; accessible PDF/EPUB document structure and reading-order validation.

---

## 5. Cross-Platform Typography (§14.5)

- Investigate **HarfBuzz** and **ICU** for shaping, Unicode, and RTL/internationalization support.
- Define explicit font fallback and substitution behavior; never assume macOS system fonts exist on Windows (or vice versa).
- Respect font embedding and redistribution license terms in exported PDFs and EPUBs (`EditionProfile.typography.fontPolicy`).

---

## 6. Capability Maturity Labels (§22.5)

All planning, UI indicators, and release notes must use:
- **M0 — Not designed** | **M1 — Designed** | **M2 — Prototype** | **M3 — Functional** | **M4 — Production-ready** | **M5 — Maintained**
- Never represent M1 or M2 functionality as shipped.
