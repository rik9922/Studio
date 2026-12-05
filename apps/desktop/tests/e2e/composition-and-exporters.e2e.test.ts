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

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('Wave B E2E: Composition Studio & HTML/Markdown/DOCX Exporters (Real Electron App)', () => {
  it('composes spatial page frames, validates preflight, creates/deletes edition profile, and exports HTML/Markdown/DOCX', async () => {
    const userDataDir = makeTempDir('ucs-waveb-e2e-');
    const mainEntry = path.join(desktopRoot, 'dist/main/index.cjs');
    expect(fs.existsSync(mainEntry)).toBe(true);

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
      page.on('pageerror', (err) => pageErrors.push(err.message));

      // 1. Setup -> Home -> Create Project
      await page.waitForSelector('[data-testid="welcome-view"]', { timeout: 15000 });
      await page.getByTestId('welcome-continue-btn').click();
      await page.waitForSelector('[data-testid="home-view"]');

      await page.getByTestId('home-new-project-btn').click();
      await page.waitForSelector('[data-testid="new-project-dialog"]');
      await page.getByTestId('new-project-title').fill('Composed Edition Volume');
      await page.getByTestId('new-project-submit').click();
      await page.waitForSelector('[data-testid="workspace-view"]');

      // 2. Write a line in manuscript so export preflight passes
      const editor = page.getByTestId('manuscript-prosemirror-editor');
      await editor.waitFor({ state: 'visible' });
      await editor.click();
      await page.keyboard.type('Opening text for HTML, Markdown, and DOCX publishing.');
      await page.getByTestId('toolbar-save-revision-btn').click();
      await page.waitForSelector('[data-testid="inspector-revisions-list"]');

      // 3. Open Composition Studio -> create page -> add text frame -> save layout -> preflight
      await page.getByTestId('nav-composition-btn').click();
      await page.waitForSelector('[data-testid="composition-studio-view"]');
      await page.getByTestId('comp-create-page-btn').click();
      await page.waitForSelector('[data-testid="comp-canvas-sheet"]');

      await page.getByTestId('comp-add-text-btn').click();
      await page.waitForSelector('[data-testid="comp-frame-0"]');

      // Verify Undo/Redo on Composition Canvas
      await page.getByTestId('comp-undo-btn').click();
      expect(await page.locator('[data-testid="comp-frame-0"]').count()).toBe(0);
      await page.getByTestId('comp-redo-btn').click();
      await page.waitForSelector('[data-testid="comp-frame-0"]');

      await page.getByTestId('comp-save-frames-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="comp-status-banner"]')?.textContent ?? '').includes(
          'Saved 1 layout frame',
        ),
      );

      await page.getByTestId('comp-preflight-btn').click();
      await page.waitForSelector('[data-testid="composition-preflight-panel"]');
      expect(await page.getByTestId('composition-preflight-panel').textContent()).toContain(
        'Geometry Valid',
      );

      await page.getByTestId('comp-export-pdf-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="comp-status-banner"]')?.textContent ?? '').includes(
          'Exported Composed PDF',
        ),
      );

      // 4. Open Publish & Preview -> create & delete edition profile -> export HTML, Markdown, DOCX
      await page.getByTestId('nav-publish-btn').click();
      await page.waitForSelector('[data-testid="publish-studio-view"]');

      await page.getByTestId('publish-create-profile-btn').click();
      await page.waitForFunction(() => {
        const select = document.getElementById(
          'publish-profile-select',
        ) as HTMLSelectElement | null;
        return (select?.options.length ?? 0) === 2;
      });
      await page.getByTestId('publish-delete-profile-btn').click();
      await page.waitForFunction(() => {
        const select = document.getElementById(
          'publish-profile-select',
        ) as HTMLSelectElement | null;
        return (select?.options.length ?? 0) === 1;
      });

      await page.getByTestId('publish-preview-btn').click();
      await page.waitForSelector('[data-testid="publish-device-switcher"]');
      await page.getByTestId('device-kindle-btn').click();
      expect(await page.getByTestId('publish-device-frame').getAttribute('class')).toContain(
        'ucs-device-frame--kindle',
      );
      await page.getByTestId('publish-style-select').selectOption('editorial');
      expect(await page.getByTestId('publish-device-frame').getAttribute('class')).toContain(
        'ucs-book-style--editorial',
      );

      await page.getByTestId('publish-export-html-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="export-jobs-list"]')?.textContent ?? '').includes(
          'HTML',
        ),
      );

      await page.getByTestId('publish-export-markdown-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="export-jobs-list"]')?.textContent ?? '').includes(
          'MARKDOWN',
        ),
      );

      await page.getByTestId('publish-export-docx-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="export-jobs-list"]')?.textContent ?? '').includes(
          'DOCX',
        ),
      );

      expect(pageErrors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
