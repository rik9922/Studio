# Phase 4 (M5–M7): Import, Composition & Multi-Format Validated Publishing

- Non-destructive Markdown & DOCX importers (`ImportStudioView.tsx`), Composition Studio canvas (`CompositionStudioView.tsx`, SQLite Schema `v3`), edition profile management (`create`/`update`/`delete`), live page preview, preflight checks, and validated Chromium PDF, EPUB 3, HTML, Markdown, and OpenXML DOCX exporters (`PublishStudioView.tsx`).
- Verified via `packages/application/tests/full-stack-m2-m7.test.ts`, `packages/application/tests/composition-and-exporters.test.ts`, and `apps/desktop/tests/e2e/composition-and-exporters.e2e.test.ts`.
