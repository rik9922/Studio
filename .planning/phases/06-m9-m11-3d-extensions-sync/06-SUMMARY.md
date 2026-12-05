# Phase 6 (M9–M11): 3D Book Presentation, Extension Manager & Optional Local-First Sync

- M9: Hardware-accelerated 3D Book Presentation (`Preview3DView.tsx`) derived from edition trim & spread geometry with bounded 6-spread canvas texture window, lighting presets, reduced-motion fallback, and Return to 2D Proof.
- M10: Versioned Extension Manager (`ExtensionsView.tsx`) supporting manifest validation (`apiVersion: 1.0`), path safety checks, explicit permission approval, SHA-256 entry checksums, enable/disable, and uninstall (Workspace DB Schema `v2`).
- M11: Optional Local-First Sync & Collaboration (`SyncStudioView.tsx`) with offline-only default, local shared-folder peer snapshots, conflict detection, `keep-local` / `use-remote` / `manual-merge` resolution, and JSON audit log export.
- Verified via `packages/application/tests/preview-extensions-sync.test.ts` and `apps/desktop/tests/e2e/preview-extensions-sync.e2e.test.ts`.
