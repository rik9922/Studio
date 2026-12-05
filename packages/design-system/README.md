# `@ucs/design-system`

Application Interface Design System for Universal Creative Studio (Spec §14, §34, `UCS-SHELL-009`, `UCS-SHELL-010`).

- **Daylight Studio Light default + Dark + System** (§34.1, `UCS-SHELL-009`): warm parchment light canvas (`#F7F4EE`) with burnt-amber primary (`#96540B`) and teal secondary (`#0B6E6D`), paired with charcoal dark surfaces (`#111318`) with warm amber (`#E8A33D`) and teal (`#4FD1C5`). Uses the 3-layer CSS cascade (`:root`, `[data-theme='dark']`, `@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) }`).
- **Centralized semantic tokens** (§34.2): `--color-*` semantic palette tokens + `--ucs-color-*` aliases, typography roles, spacing, radius, elevation, motion, focus ring, z-index, and 3D preview backdrop/grid tokens.
- **Accessibility baseline** (§34.5): WCAG 2.1 AA (>= 4.5:1) verified across all standard semantic pairs, WCAG AAA (>= 7.0:1) verified for both Light and Dark High-Contrast modes, accessible `ThemeToggle` (`aria-pressed`) and 3-state `ThemeSelector` (`role="radiogroup"`), reduced-motion mode, and non-color-only save-state indicators (§23.3).

**Owner:** Frontend Design System Module
