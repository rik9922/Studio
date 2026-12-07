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

describe('Research Studio & Editorial Review E2E (Real Electron App)', () => {
  it('completes research citation capture, preflight, comment threads, suggestion acceptance, and editorial gate persistence in the UI', async () => {
    const userDataDir = makeTempDir('ucs-m8-e2e-');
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
      await page.getByTestId('new-project-title').fill('Research Review Volume');
      await page.getByTestId('new-project-submit').click();
      await page.waitForSelector('[data-testid="workspace-view"]');

      // 2. Write a line in the active manuscript editor and save revision
      const editor = page.getByTestId('manuscript-prosemirror-editor');
      await editor.waitFor({ state: 'visible' });
      await editor.click();
      await page.keyboard.type(' The ancient compass pointed due north across silent pines.');
      await page.getByTestId('toolbar-overflow-btn').click();
      await page.getByTestId('overflow-save-revision-btn').click();
      await page.waitForSelector('[data-testid="inspector-revisions-list"]');

      // 3. Research Studio: add source -> annotate -> check bibliography & citation preflight
      await page.getByTestId('nav-research-btn').click();
      await page.waitForSelector('[data-testid="research-studio-view"]');

      await page.getByTestId('research-source-title-input').fill('Cartographic Field Notes');
      await page.getByTestId('research-source-authors-input').fill('Ada Lovelace');
      await page.getByTestId('research-save-source-btn').click();

      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="research-source-list"]')?.textContent ?? ''
        ).includes('Cartographic Field Notes'),
      );
      expect(await page.getByTestId('research-bibliography-output').textContent()).toContain(
        'Lovelace',
      );

      await page
        .getByTestId('research-annotation-note-input')
        .fill('Key reference for chapter one.');
      await page.getByTestId('research-save-annotation-btn').click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="research-source-list"]')?.textContent ?? ''
        ).includes('Key reference for chapter one.'),
      );

      await page.getByTestId('research-preflight-btn').click();
      await page.waitForSelector('[data-testid="research-preflight-panel"]');
      expect(await page.getByTestId('research-preflight-panel').textContent()).toContain(
        'Uncited sources: 1',
      );

      // P2: Offline BibTeX import in 3-pane Research Studio
      await page.waitForSelector('[data-testid="research-3pane-layout"]');
      await page
        .getByTestId('research-import-raw-input')
        .fill(
          '@book{tufte1990, title={Envisioning Information}, author={Edward Tufte}, year={1990}}',
        );
      await page.getByTestId('research-import-submit-btn').click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="research-source-list"]')?.textContent ?? ''
        ).includes('Envisioning Information'),
      );

      // 4. Review & Gates: editorial gate, comment thread, accept suggestion
      await page.getByTestId('nav-review-btn').click();
      await page.waitForSelector('[data-testid="review-studio-view"]');

      await page.getByTestId('review-gate-stage-select').selectOption('proof');
      await page.getByTestId('review-gate-approver-input').fill('Senior Editor');
      await page.getByTestId('review-save-gate-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="review-gates-card"]')?.textContent ?? '').includes(
          'Final Proof',
        ),
      );

      await page.getByTestId('review-thread-anchor-input').fill('ancient compass');
      await page.getByTestId('review-thread-body-input').fill('Check compass terminology.');
      await page.getByTestId('review-create-thread-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="review-threads-list"]')?.textContent ?? '').includes(
          'Check compass terminology.',
        ),
      );

      await page.getByTestId('review-suggestion-original-input').fill('ancient compass');
      await page.getByTestId('review-suggestion-proposed-input').fill('brass astrolabe');
      await page.getByTestId('review-create-suggestion-btn').click();

      const acceptBtn = page.locator('[data-testid^="accept-suggestion-"]').first();
      await acceptBtn.waitFor({ state: 'visible' });
      await acceptBtn.click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="review-suggestions-list"]')?.textContent ?? ''
        ).includes('accepted'),
      );

      // Return to Chapter 1 document and verify manuscript updated with accepted suggestion
      await page.locator('[data-testid^="nav-doc-"]').first().click();
      await editor.waitFor({ state: 'visible' });
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="manuscript-prosemirror-editor"]')?.textContent ?? ''
        ).includes('brass astrolabe'),
      );
      expect(await editor.textContent()).toContain('brass astrolabe');

      // P2: @citation lookup, Suggesting Mode, Offline Prose Diagnostics, and Project Codex
      await editor.click();
      await page.keyboard.type(' @tufte');
      await page.waitForSelector('[data-testid="editor-citation-menu"]');
      await page.getByTestId('citation-item-0').click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="manuscript-prosemirror-editor"]')?.textContent ?? ''
        ).includes('Tufte'),
      );

      // Suggesting mode tracked edit + grouped consecutive deletions
      await page.getByTestId('toolbar-suggesting-btn').click();
      await page.keyboard.type('DraftNote');
      await page.waitForSelector('ins.ucs-pm-sug-insert');

      // Prose Diagnostics tab
      await page.getByTestId('inspector-tab-prose').click();
      await page.waitForSelector('[data-testid="inspector-prose-panel"]');
      expect(await page.getByTestId('inspector-prose-panel').textContent()).toContain(
        'Sentence Length Pacing',
      );

      // Project Codex tab + mention detection
      await page.getByTestId('inspector-tab-codex').click();
      await page.waitForSelector('[data-testid="inspector-codex-panel"]');
      await page.getByTestId('codex-name-input').fill('brass astrolabe');
      await page.getByTestId('codex-save-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="codex-entries-list"]')?.textContent ?? '').includes(
          '1 in doc',
        ),
      );

      // Verify unaccepted Suggesting Mode insertion (DraftNote) NEVER leaks into Publish Live Previewer
      await page.getByTestId('nav-publish-btn').click();
      await page.waitForSelector('[data-testid="page-preview-panel"]');
      await page.waitForSelector('.ucs-preview-body');
      expect(await page.getByTestId('page-preview-panel').textContent()).not.toContain('DraftNote');

      expect(pageErrors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
