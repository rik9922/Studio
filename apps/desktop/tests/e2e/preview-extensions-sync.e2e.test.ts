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

describe('Waves C-E E2E: 3D Preview, Extension Manager & Optional Sync (Real Electron App)', () => {
  it('verifies 3D Book Preview, Extension inspection/install/uninstall, and Local Shared Folder Sync in the UI', async () => {
    const userDataDir = makeTempDir('ucs-waves-cde-e2e-');
    const fixturesDir = makeTempDir('ucs-waves-cde-fixtures-');
    const syncDir = path.join(fixturesDir, 'SyncMirror');
    fs.mkdirSync(syncDir, { recursive: true });

    const pluginDir = path.join(fixturesDir, 'sample-exporter-plugin');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(
      path.join(pluginDir, 'plugin.js'),
      [
        'export function activate(studio) {',
        '  const summary = studio.getManuscriptSummary();',
        '  return "Isolated OK: " + summary.documentCount + " docs (" + summary.projectTitle + ")";',
        '}',
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(pluginDir, 'manifest.json'),
      JSON.stringify({
        id: 'ucs.sample-theme-helper',
        name: 'Sample Export Helper',
        version: '1.0.0',
        apiVersion: '1.0',
        description: 'Fixture plugin for E2E verification.',
        author: 'Studio E2E',
        entryPoint: 'plugin.js',
        permissions: ['read-manuscript'],
        capabilities: ['helper'],
      }),
    );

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
      await page.getByTestId('new-project-title').fill('Full Platform Volume');
      await page.getByTestId('new-project-submit').click();
      await page.waitForSelector('[data-testid="workspace-view"]');

      // 2. Write content + Find & Replace + Visual Revision Diff + Split Reference + Corkboard
      const editor = page.getByTestId('manuscript-prosemirror-editor');
      await editor.waitFor({ state: 'visible' });
      await editor.click();
      await page.keyboard.type('Sample chapter prose for 3D spread preview and sync verification.');
      await page.getByTestId('toolbar-overflow-btn').click();
      await page.getByTestId('overflow-save-revision-btn').click();
      await page.waitForSelector('[data-testid="inspector-revisions-list"]');

      // Find & Replace inside ProseMirror editor
      await page.getByTestId('toolbar-find-btn').click();
      await page.waitForSelector('[data-testid="editor-find-bar"]');
      await page.getByTestId('editor-find-input').fill('Sample');
      await page.getByTestId('editor-replace-input').fill('Featured');
      await page.getByTestId('editor-replace-all-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="editor-find-bar"]')?.textContent ?? '').includes(
          'Replaced 1 match',
        ),
      );

      // Compare Revision Visual Diff
      await page.getByTestId('compare-rev-1').click();
      await page.waitForSelector('[data-testid="revision-diff-dialog"]');
      expect(await page.getByTestId('revision-diff-dialog').textContent()).toContain('Featured');
      await page.getByRole('button', { name: 'Close dialog' }).click();

      // Split Reference Pane & Corkboard Outliner
      await page.getByTestId('doc-split-btn').click();
      await page.waitForSelector('[data-testid="doc-split-pane"]');
      await page.getByTestId('doc-corkboard-btn').click();
      await page.waitForSelector('[data-testid="doc-corkboard-view"]');
      await page.getByTestId('doc-corkboard-btn').click();

      // 3. 3D Book Preview -> lighting + closed/open presentation mode + return to 2D proof
      await page.getByTestId('nav-preview3d-btn').click();
      await page.waitForSelector('[data-testid="preview3d-studio-view"]');
      await page.getByTestId('preview3d-lighting-select').selectOption('warm-editorial');
      expect(await page.getByTestId('preview3d-spread-indicator').textContent()).toContain(
        'Spread 1',
      );
      await page.getByTestId('preview3d-mode-closed').click();
      expect(await page.getByTestId('preview3d-spread-indicator').textContent()).toContain(
        'front cover, spine',
      );
      await page.getByTestId('preview3d-mode-open').click();
      expect(await page.getByTestId('preview3d-spread-indicator').textContent()).toContain(
        'Spread 1',
      );
      await page.getByTestId('preview3d-export-png-btn').click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="preview3d-status-banner"]')?.textContent ?? ''
        ).includes('Exported 3D promotional PNG'),
      );

      // P2: Hardcover/Paperback toggle, Material Finishes, Hero Camera Preset, & Transparent PNG
      await page.getByTestId('preview3d-binding-select').selectOption('paperback');
      await page.getByTestId('preview3d-finish-select').selectOption('linen');
      await page.getByTestId('preview3d-camera-hero').click();
      await page.getByTestId('preview3d-export-transparent-btn').click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="preview3d-status-banner"]')?.textContent ?? ''
        ).includes('transparent 3D promotional PNG'),
      );

      await page.getByTestId('preview3d-return-2d-btn').click();
      await page.waitForSelector('[data-testid="publish-studio-view"]');

      // 4. Extensions Manager -> inspect -> approve permission -> install -> disable -> uninstall
      await page.getByTestId('nav-extensions-btn').click();
      await page.waitForSelector('[data-testid="extensions-studio-view"]');
      await page.getByTestId('extensions-path-input').fill(pluginDir);
      await page.getByTestId('extensions-inspect-btn').click();
      await page.waitForSelector('[data-testid="extensions-inspection-panel"]');

      await page.getByTestId('perm-check-read-manuscript').check();
      await page.getByTestId('extensions-install-btn').click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="extensions-installed-list"]')?.textContent ?? ''
        ).includes('Sample Export Helper'),
      );

      await page.getByTestId('run-ext-ucs.sample-theme-helper').click();
      await page.waitForSelector('[data-testid="extensions-sandbox-output"]');
      expect(await page.getByTestId('extensions-sandbox-output').textContent()).toContain(
        'Isolated OK: 1 docs (Full Platform Volume)',
      );

      await page.getByTestId('toggle-ext-ucs.sample-theme-helper').click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="extensions-installed-list"]')?.textContent ?? ''
        ).includes('Disabled'),
      );

      await page.getByTestId('uninstall-ext-ucs.sample-theme-helper').click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="extensions-installed-list"]')?.textContent ?? ''
        ).includes('No extensions installed'),
      );

      // 5. Optional Sync & Conflicts -> configure local-folder-sync -> Sync Now -> Export Audit Log
      await page.getByTestId('nav-sync-btn').click();
      await page.waitForSelector('[data-testid="sync-studio-view"]');
      await page.getByTestId('sync-mode-select').selectOption('local-folder-sync');
      await page.getByTestId('sync-target-input').fill(syncDir);
      await page.getByTestId('sync-save-config-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="sync-status-banner"]')?.textContent ?? '').includes(
          'Sync configuration saved',
        ),
      );

      await page.getByTestId('sync-run-now-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="sync-status-banner"]')?.textContent ?? '').includes(
          '1 pushed',
        ),
      );

      await page.getByTestId('sync-export-audit-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="sync-status-banner"]')?.textContent ?? '').includes(
          'Exported sync audit log',
        ),
      );

      // 6. Return to Home Dashboard -> Open Built-in Sample Book (P5) -> verify cover art, compiled TOC in Publish, 3D Preview & Home card
      await page.getByTestId('topbar-home-btn').click();
      await page.waitForSelector('[data-testid="home-view"]');
      await page.getByTestId('home-open-sample-btn').click();
      await page.waitForSelector('[data-testid="workspace-view"]');
      expect(await page.getByTestId('workspace-project-title').textContent()).toContain(
        'Cartographer',
      );
      await page.getByTestId('nav-publish-btn').click();
      await page.waitForSelector('[data-testid="publish-cover-thumb"]');
      await page.getByTestId('publish-preview-btn').click();
      await page.waitForSelector('[data-testid="page-preview-panel"]');
      const previewText = await page.getByTestId('page-preview-panel').textContent();
      expect(previewText).toContain('Chapter I — The Brass Compass');
      expect(previewText).toContain('Chapter II — Lead, Rag & Presswork');

      await page.getByTestId('nav-preview3d-btn').click();
      await page.waitForSelector('[data-testid="preview3d-studio-view"]');
      expect(await page.getByTestId('preview3d-studio-view').textContent()).toContain(
        'Cover Art Attached',
      );

      await page.getByTestId('topbar-home-btn').click();
      await page.waitForSelector('[data-testid="home-view"]');
      expect(await page.locator('.project-card__cover-img').count()).toBeGreaterThanOrEqual(1);

      expect(pageErrors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
