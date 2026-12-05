import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';
import { afterEach, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const electronExecutablePath = require('electron') as string;

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

// Minimal valid 1x1 PNG binary
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('Full-Stack M2–M7 Studio E2E (Real Electron App)', () => {
  it('completes the full offline book workflow: ProseMirror writing, revisions, FTS5 search, SHA-256 assets, MD import, preflight, page preview, real Chromium PDF & EPUB 3 export, and portable archive restore', async () => {
    const userDataDir = makeTempDir('ucs-full-e2e-');
    const fixturesDir = makeTempDir('ucs-full-e2e-fixtures-');
    const mainEntry = path.join(desktopRoot, 'dist/main/index.cjs');
    expect(fs.existsSync(mainEntry)).toBe(true);

    const pngFixture = path.join(fixturesDir, 'cover-plate.png');
    fs.writeFileSync(pngFixture, TINY_PNG);

    const mdFixture = path.join(fixturesDir, 'field-expedition.md');
    fs.writeFileSync(
      mdFixture,
      [
        '# Expedition Chronicles',
        '',
        'The **glacier** survey recorded crystal-clear observations.',
        '',
        '| Camp | Altitude |',
        '| --- | --- |',
        '| Base | 3200m |',
      ].join('\n'),
      'utf8',
    );

    const launchEnv = { ...process.env, UCS_USER_DATA_DIR: userDataDir };
    delete launchEnv['ELECTRON_RUN_AS_NODE'];

    const app = await electron.launch({
      executablePath: electronExecutablePath,
      args: [mainEntry],
      env: launchEnv,
    });

    try {
      const page = await app.firstWindow();
      const pageErrors: string[] = [];
      const consoleErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });

      // 1. Welcome -> Home -> Create Project
      await page.waitForSelector('[data-testid="welcome-view"]', { timeout: 15000 });
      await page.getByTestId('welcome-continue-btn').click();
      await page.waitForSelector('[data-testid="home-view"]');

      await page.getByTestId('home-new-project-btn').click();
      await page.waitForSelector('[data-testid="new-project-dialog"]');
      await page.getByTestId('new-project-title').fill('Full Studio Book');
      await page.getByTestId('new-project-submit').click();
      await page.waitForSelector('[data-testid="workspace-view"]');

      // 2. ProseMirror Writing Studio: type content, verify Cmd/Ctrl+B doesn't hijack Navigator, insert table, save revision checkpoint
      const editor = page.getByTestId('manuscript-prosemirror-editor');
      await editor.waitFor({ state: 'visible' });
      await editor.click();
      const modKey = process.platform === 'darwin' ? 'Meta' : 'Control';
      await page.keyboard.press(`${modKey}+b`);
      expect(await page.getByTestId('left-navigator').isVisible()).toBe(true);
      await page.keyboard.type(' Opening manuscript paragraph with unique keyword ZephyrRidge.');
      await page.getByTestId('toolbar-insert-table-btn').click();
      await page.getByTestId('toolbar-save-revision-btn').click();

      // Verify revision appears in Inspector and word count updates
      await page.waitForSelector('[data-testid="inspector-revisions-list"]');
      expect(await page.getByTestId('inspector-revisions-list').textContent()).toContain('Rev #1');
      expect(await page.getByTestId('statusbar-word-count').textContent()).toMatch(/\d+ words/);

      // 2b. Create second document, then test fast tab switch (<600ms debounce) does NOT cross-overwrite documents
      await page.getByTestId('nav-new-doc-btn').click();
      await page.waitForSelector('[data-testid="new-document-dialog"]');
      await page.getByTestId('new-doc-title-input').fill('Second Chapter');
      await page.getByTestId('new-doc-submit-btn').click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="active-document-heading"]')?.textContent ?? ''
        ).includes('Second Chapter'),
      );
      await editor.waitFor({ state: 'visible' });
      await editor.click();
      await page.keyboard.type(' SecondDocUniqueMarker');
      // Immediately switch back to first document BEFORE 600ms autosave debounce fires
      const firstDocNav = page.locator('[data-testid^="nav-doc-"]').first();
      await firstDocNav.click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="active-document-heading"]')?.textContent ?? ''
        ).includes('Full Studio Book'),
      );
      await editor.waitFor({ state: 'visible' });
      // First doc MUST still have ZephyrRidge and MUST NOT be overwritten by SecondDocUniqueMarker
      const firstDocText = await editor.textContent();
      expect(firstDocText).toContain('ZephyrRidge');
      expect(firstDocText).not.toContain('SecondDocUniqueMarker');
      // Switch back to Second Chapter and confirm its pending edit was flushed to Second Chapter
      const secondDocNav = page.locator('[data-testid^="nav-doc-"]').nth(1);
      await secondDocNav.click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="active-document-heading"]')?.textContent ?? ''
        ).includes('Second Chapter'),
      );
      await editor.waitFor({ state: 'visible' });
      expect(await editor.textContent()).toContain('SecondDocUniqueMarker');

      // 3. Full-Text Search (FTS5)
      await page.getByTestId('nav-search-btn').click();
      await page.waitForSelector('[data-testid="search-studio-view"]');
      await page.getByTestId('fts-search-input').fill('ZephyrRidge');
      await page.getByTestId('fts-search-submit').click();
      await page.waitForSelector('[data-testid="fts-search-results"]');
      expect(await page.getByTestId('fts-search-results').textContent()).toContain('ZephyrRidge');

      // 4. Assets Manager: import PNG, verify dimensions & Audit Integrity
      await page.getByTestId('nav-assets-btn').click();
      await page.waitForSelector('[data-testid="assets-studio-view"]');
      await page.getByTestId('asset-import-path-input').fill(pngFixture);
      await page.getByTestId('asset-import-path-submit').click();
      await page.waitForSelector('[data-testid="assets-list"]');
      expect(await page.getByTestId('assets-list').textContent()).toContain('cover-plate.png');
      expect(await page.getByTestId('assets-list').textContent()).toContain('1×1');

      await page.getByTestId('asset-audit-btn').click();
      await page.waitForSelector('text=Audit passed');

      // 5. Non-Destructive Import Studio: import Markdown & verify conversion report
      await page.getByTestId('nav-import-btn').click();
      await page.waitForSelector('[data-testid="import-studio-view"]');
      await page.getByTestId('import-source-path-input').fill(mdFixture);
      await page.getByTestId('import-submit-btn').click();
      // Auto-opens imported document in editor
      await page.waitForSelector('[data-testid="active-document-heading"]');
      expect(await page.getByTestId('active-document-heading').textContent()).toContain(
        'Expedition Chronicles',
      );

      // 6. Publish & Edition Studio: Preflight, Live Page Preview, Real Chromium PDF & EPUB 3 Export
      await page.getByTestId('nav-publish-btn').click();
      await page.waitForSelector('[data-testid="publish-studio-view"]');

      await page.getByTestId('publish-preflight-btn').click();
      await page.waitForSelector('[data-testid="preflight-report"]');
      expect(await page.getByTestId('preflight-report').textContent()).toContain(
        'Ready to Publish',
      );

      await page.getByTestId('publish-preview-btn').click();
      await page.waitForSelector('[data-testid="page-preview-panel"]');

      await page.getByTestId('publish-export-pdf-btn').click();
      await page.waitForSelector('[data-testid="export-jobs-list"]');
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="export-jobs-list"]')?.textContent ?? '').includes(
          'PDF',
        ),
      );

      await page.getByTestId('publish-export-epub-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="export-jobs-list"]')?.textContent ?? '').includes(
          'EPUB',
        ),
      );

      // Verify real PDF and EPUB files exist on disk inside exports/
      const exportsDir = path.join(userDataDir, 'Projects', 'Full-Studio-Book', 'exports');
      const exportFiles = fs.readdirSync(exportsDir);
      const pdfFile = exportFiles.find((f) => f.endsWith('.pdf'));
      const epubFile = exportFiles.find((f) => f.endsWith('.epub'));
      expect(pdfFile).toBeTruthy();
      expect(epubFile).toBeTruthy();
      expect(
        fs.readFileSync(path.join(exportsDir, pdfFile!)).subarray(0, 5).toString('ascii'),
      ).toBe('%PDF-');

      // 7. Package & Backup: create SQLite backup + export Portable Archive (.ucs-archive.zip)
      await page.getByTestId('nav-package-settings-btn').click();
      await page.getByTestId('create-backup-btn').click();
      await page.waitForSelector('text=SQLite backup created');

      await page.getByTestId('export-archive-btn').click();
      await page.waitForSelector('text=Portable archive exported');

      const backupsDir = path.join(userDataDir, 'Projects', 'Full-Studio-Book', 'backups');
      const archiveFile = fs.readdirSync(backupsDir).find((f) => f.endsWith('.ucs-archive.zip'));
      expect(archiveFile).toBeTruthy();
      const archiveFullPath = path.join(backupsDir, archiveFile!);

      // Return to Home Dashboard and Restore the Portable Archive
      await page.getByTestId('topbar-home-btn').click();
      await page.waitForSelector('[data-testid="home-view"]');
      await page.getByTestId('home-restore-archive-btn').click();
      await page.waitForSelector('[data-testid="restore-archive-dialog"]');
      await page.getByTestId('restore-archive-path-input').fill(archiveFullPath);
      await page.getByTestId('restore-archive-submit').click();

      await page.waitForSelector('[data-testid="workspace-view"]');
      expect(await page.getByTestId('workspace-project-title').textContent()).toContain(
        'Full Studio Book (Restored)',
      );

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
