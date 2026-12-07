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

describe('M1 Desktop Shell & Portable Project Package E2E (Electron)', () => {
  it('verifies hardening, zero page/CSP errors, welcome setup, project lifecycle, multi-tab workspace, command palette, lock cleanup, and persistence across restart', async () => {
    const userDataDir = makeTempDir('ucs-e2e-userdata-');
    const mainEntry = path.join(desktopRoot, 'dist/main/index.cjs');
    expect(fs.existsSync(mainEntry)).toBe(true);

    const launchEnv = { ...process.env, UCS_USER_DATA_DIR: userDataDir };
    delete launchEnv['ELECTRON_RUN_AS_NODE'];

    const launchApp = () =>
      electron.launch({
        executablePath: electronExecutablePath,
        args: [mainEntry],
        env: launchEnv,
      });

    const createdPackagePath = path.join(userDataDir, 'Projects', 'E2E-Offline-Manuscript');

    // =========================================================================
    // Launch 1: Hardening, Welcome, Project Creation, Tabs, Layout & Shortcuts
    // =========================================================================
    const app1 = await launchApp();
    try {
      const page = await app1.firstWindow();
      const pageErrors: string[] = [];
      const consoleErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });

      await page.waitForSelector('[data-testid="welcome-view"]', { timeout: 15000 });

      // Verify WelcomeView has a 46px draggable titlebar at y=0
      const welcomeBarBox = await page.locator('.studio-topbar').boundingBox();
      expect(welcomeBarBox).not.toBeNull();
      expect(welcomeBarBox!.y).toBe(0);
      expect(welcomeBarBox!.height).toBe(46);

      // Verify Electron hardening inside live renderer (§9.1)
      const hardening = await page.evaluate(async () => {
        const w = window as unknown as Record<string, unknown>;
        const disallowedResp = await window.studioApi.invoke({
          requestId: 'e2e-disallowed',
          command: 'os.shellExec' as never,
          schemaVersion: 1,
          payload: {} as never,
        });
        return {
          hasRequire: typeof w['require'] !== 'undefined',
          hasProcess: typeof w['process'] !== 'undefined',
          hasStudioApi: typeof window.studioApi?.invoke === 'function',
          disallowedOk: disallowedResp.ok,
          disallowedCode: !disallowedResp.ok ? disallowedResp.error.code : null,
        };
      });

      expect(hardening).toEqual({
        hasRequire: false,
        hasProcess: false,
        hasStudioApi: true,
        disallowedOk: false,
        disallowedCode: 'PERMISSION_DENIED',
      });

      // Verify Showcase Violet Dark theme is the default on first launch (UCS-SHELL-009)
      const initialThemeState = await page.evaluate(() => ({
        theme: document.documentElement.dataset['theme'],
        bg: getComputedStyle(document.body).backgroundColor,
      }));
      expect(initialThemeState).toEqual({
        theme: 'dark',
        bg: 'rgb(8, 6, 21)',
      });
      const initialWindowBg = await app1.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.getBackgroundColor(),
      );
      expect(initialWindowBg?.toLowerCase()).toBe('#080615');

      // Exercise WelcomeView top-right ThemeToggle (Dark -> Light -> Dark)
      await page.getByTestId('welcome-theme-toggle-btn').click();
      await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'light');
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
        'rgb(247, 244, 238)',
      );
      await page.getByTestId('welcome-theme-toggle-btn').click();
      await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'dark');

      // Accept first-launch setup (§23.1)
      await page.getByTestId('welcome-continue-btn').click();
      await page.waitForSelector('[data-testid="home-view"]');

      // Verify HomeView has a 46px draggable titlebar at y=0
      const homeBarBox = await page.locator('.studio-topbar').boundingBox();
      expect(homeBarBox).not.toBeNull();
      expect(homeBarBox!.y).toBe(0);
      expect(homeBarBox!.height).toBe(46);

      // Exercise HomeView top-right ThemeToggle (Dark -> Light -> Dark)
      await page.getByTestId('home-theme-toggle-btn').click();
      await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'light');
      await page.getByTestId('home-theme-toggle-btn').click();
      await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'dark');

      // Create a new portable project (§23.2)
      await page.getByTestId('home-new-project-btn').click();
      await page.waitForSelector('[data-testid="new-project-dialog"]');
      await page.getByTestId('new-project-title').fill('E2E Offline Manuscript');
      await page.getByTestId('new-project-submit').click();

      // Verify 4-zone workspace opens with exact §23.3 Saved badge
      await page.waitForSelector('[data-testid="workspace-view"]');
      expect(await page.getByTestId('workspace-project-title').textContent()).toContain(
        'E2E Offline Manuscript',
      );
      expect(await page.getByTestId('save-state-badge').textContent()).toContain('Saved');
      expect(await page.getByTestId('left-navigator').isVisible()).toBe(true);
      expect(await page.getByTestId('right-inspector').isVisible()).toBe(true);

      // Confirm package and active lockfile exist on disk while open
      expect(fs.existsSync(path.join(createdPackagePath, 'project.json'))).toBe(true);
      expect(fs.existsSync(path.join(createdPackagePath, '.project.lock'))).toBe(true);

      // Add a section inside starter document
      await page.getByTestId('new-section-title').fill('Chapter 2 — Field Notes');
      await page.getByTestId('add-section-btn').click();
      await page.waitForSelector('text=Chapter 2 — Field Notes');

      // Create a second document (multi-tab UCS-SHELL-003)
      await page.getByTestId('nav-new-doc-btn').click();
      await page.waitForSelector('[data-testid="new-document-dialog"]');
      await page.getByTestId('new-doc-title-input').fill('Backmatter Appendix');
      await page.getByTestId('new-doc-submit-btn').click();
      await page.waitForSelector('[data-testid="active-document-heading"]');
      expect(await page.getByTestId('active-document-heading').textContent()).toContain(
        'Backmatter Appendix',
      );

      // Verify Package & Settings live integrity verification
      await page.getByTestId('nav-package-settings-btn').click();
      await page.getByTestId('verify-package-btn').click();
      await page.waitForSelector('text=manifest valid, SQLite integrity OK');

      // Verify keyboard resizing on left navigator separator persists width
      const leftResizer = page.getByRole('separator', { name: 'Resize left navigator' });
      await leftResizer.focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');

      // Verify Command Palette (UCS-SHELL-006) toggles Hide Panels while preserving SaveStateBadge
      await page.getByTestId('topbar-command-palette-btn').click();
      await page.waitForSelector('[data-testid="command-palette"]');
      await page.getByTestId('command-palette-input').fill('Hide Panels');
      await page.keyboard.press('Enter');

      // Side panels hidden in Hide Panels mode, but SaveStateBadge stays visible (§24.4)
      await page.waitForFunction(() => !document.querySelector('[data-testid="left-navigator"]'));
      expect(await page.getByTestId('save-state-badge').isVisible()).toBe(true);

      // Show Panels again and collapse only the right inspector to verify persisted layout
      await page.getByTestId('toggle-focus-mode-btn').click();
      await page.waitForSelector('[data-testid="left-navigator"]');
      await page.getByTestId('toggle-right-panel-btn').click();
      await page.waitForFunction(() => !document.querySelector('[data-testid="right-inspector"]'));

      // Quick-toggle Light mode from workspace top-right bar and verify live token switch (UCS-SHELL-009)
      await page.getByTestId('topbar-theme-toggle-btn').click();
      await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'light');
      const lightCanvasBg = await page.evaluate(
        () => getComputedStyle(document.body).backgroundColor,
      );
      expect(lightCanvasBg).toBe('rgb(247, 244, 238)');
      expect(await page.getByTestId('topbar-theme-toggle-btn').getAttribute('aria-pressed')).toBe(
        'false',
      );

      // Exercise Command Palette theme command (Light -> Dark -> Light)
      await page.getByTestId('topbar-command-palette-btn').click();
      await page.waitForSelector('[data-testid="command-palette"]');
      await page.getByTestId('command-palette-input').fill('Theme: Dark');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'dark');
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
        'rgb(8, 6, 21)',
      );

      await page.getByTestId('topbar-command-palette-btn').click();
      await page.waitForSelector('[data-testid="command-palette"]');
      await page.getByTestId('command-palette-input').fill('Theme: Light');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'light');

      // Open Preferences: exercise ThemeSelector keyboard navigation (ArrowRight/End/Home)
      // and live prefers-color-scheme tracking while theme === 'system'
      await page.getByRole('button', { name: 'Preferences', exact: true }).click();
      await page.waitForSelector('[data-testid="preferences-view"]');

      // P3: Verify Optional BYOK AI Connectors section defaults to Disabled (Offline)
      await page.waitForSelector('[data-testid="pref-ai-connectors"]');
      expect(await page.getByTestId('pref-ai-connectors').textContent()).toContain(
        'Disabled (Offline)',
      );
      await page.getByTestId('pref-ai-enabled-toggle').check();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="pref-ai-connectors"]')?.textContent ?? '').includes(
          'Enabled (Explicit Only)',
        ),
      );
      await page.getByTestId('pref-ai-enabled-toggle').uncheck();

      const prefBarBox = await page.locator('.studio-topbar').boundingBox();
      expect(prefBarBox).not.toBeNull();
      expect(prefBarBox!.y).toBe(0);
      expect(prefBarBox!.height).toBe(46);

      const lightOption = page.getByTestId('pref-theme-option-light');
      await lightOption.focus();
      await page.keyboard.press('ArrowRight'); // Light -> Dark
      await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'dark');
      await page.keyboard.press('ArrowRight'); // Dark -> System
      await page.waitForFunction(
        () =>
          document.documentElement.dataset['theme'] === undefined &&
          document.documentElement.dataset['themePreference'] === 'system',
      );

      // Verify live OS appearance changes update CSS tokens + Following OS badge without restart
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForFunction(
        () => getComputedStyle(document.body).backgroundColor === 'rgb(8, 6, 21)',
      );
      await page.waitForSelector('text=Following OS (Dark)');

      // System + High Contrast dynamically tracks Dark HC (#000000) vs Light HC (#ffffff)
      await page.getByTestId('pref-high-contrast-toggle').check();
      await page.waitForFunction(() => document.documentElement.dataset['contrast'] === 'high');
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
        'rgb(0, 0, 0)',
      );

      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForFunction(
        () => getComputedStyle(document.body).backgroundColor === 'rgb(255, 255, 255)',
      );
      await page.waitForSelector('text=Following OS (Light)');

      // Reset emulated media and select explicit Dark + High Contrast for cold-restart check
      await page.emulateMedia({ colorScheme: null });
      await page.getByTestId('pref-theme-option-system').focus();
      await page.keyboard.press('ArrowLeft'); // System -> Dark
      await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'dark');
      const darkHighContrastBg = await page.evaluate(
        () => getComputedStyle(document.body).backgroundColor,
      );
      expect(darkHighContrastBg).toBe('rgb(0, 0, 0)');

      const darkHcWindowState = await app1.evaluate(({ BrowserWindow, nativeTheme }) => ({
        themeSource: nativeTheme.themeSource,
        bg: BrowserWindow.getAllWindows()[0]?.getBackgroundColor()?.toLowerCase(),
      }));
      expect(darkHcWindowState).toEqual({
        themeSource: 'dark',
        bg: '#000000',
      });

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await app1.close();
    }

    // Verify clean shutdown released the project lockfile on disk
    expect(fs.existsSync(path.join(createdPackagePath, '.project.lock'))).toBe(false);

    // =========================================================================
    // Launch 2: Cold Restart — Persisted Setup, Recents, Layout, A11y & Reopen
    // =========================================================================
    const app2 = await launchApp();
    try {
      const page = await app2.firstWindow();
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      // Setup persisted -> lands directly on Home Dashboard, not Welcome
      await page.waitForSelector('[data-testid="home-view"]', { timeout: 15000 });
      expect(await page.getByTestId('recent-projects-list').textContent()).toContain(
        'E2E Offline Manuscript',
      );

      // Dark theme & High-contrast accessibility preferences survived cold restart (zero flash)
      const persistedThemeAndContrast = await page.evaluate(() => ({
        theme: document.documentElement.dataset['theme'],
        contrast: document.documentElement.dataset['contrast'],
        bg: getComputedStyle(document.body).backgroundColor,
      }));
      expect(persistedThemeAndContrast).toEqual({
        theme: 'dark',
        contrast: 'high',
        bg: 'rgb(0, 0, 0)',
      });
      const restartWindowBg = await app2.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.getBackgroundColor()?.toLowerCase(),
      );
      expect(restartWindowBg).toBe('#000000');

      // Reopen project from Recents
      await page.getByRole('button', { name: 'Open', exact: true }).first().click();
      await page.waitForSelector('[data-testid="workspace-view"]');

      // Verify persisted layout (left navigator open at resized 300px, right inspector collapsed!)
      const leftNav = page.getByTestId('left-navigator');
      expect(await leftNav.isVisible()).toBe(true);
      const persistedLeftWidth = await leftNav.evaluate((el) => (el as HTMLElement).style.width);
      expect(persistedLeftWidth).toBe('300px');
      expect(await page.locator('[data-testid="right-inspector"]').count()).toBe(0);

      // Verify both documents survived cold restart cleanly
      const navText = await leftNav.textContent();
      expect(navText).toContain('E2E Offline Manuscript');
      expect(navText).toContain('Backmatter Appendix');

      // Exercise Delete Document confirmation dialog (§24.2): Cancel preserves, Confirm deletes
      await leftNav.getByRole('button', { name: /Backmatter Appendix/ }).click();
      await page.waitForSelector('[data-testid="doc-delete-btn"]');
      await page.getByTestId('doc-delete-btn').click();
      await page.waitForSelector('[data-testid="confirm-delete-doc-dialog"]');
      await page.getByRole('button', { name: 'Cancel' }).click();
      expect(await leftNav.textContent()).toContain('Backmatter Appendix');

      await page.getByTestId('doc-delete-btn').click();
      await page.waitForSelector('[data-testid="confirm-delete-doc-btn"]');
      await page.getByTestId('confirm-delete-doc-btn').click();
      await page.waitForFunction(
        () =>
          !document
            .querySelector('[data-testid="left-navigator"]')
            ?.textContent?.includes('Backmatter Appendix'),
      );

      // Exercise real pointer-drag resizing on BOTH left & right handles
      await page.getByTestId('toggle-right-panel-btn').click();
      await page.waitForSelector('[data-testid="right-inspector"]');

      const leftHandleBox = await page.getByTestId('left-resizer').boundingBox();
      expect(leftHandleBox).not.toBeNull();
      await page.mouse.move(
        leftHandleBox!.x + leftHandleBox!.width / 2,
        leftHandleBox!.y + leftHandleBox!.height / 2,
      );
      await page.mouse.down();
      await page.mouse.move(
        leftHandleBox!.x + leftHandleBox!.width / 2 + 40,
        leftHandleBox!.y + leftHandleBox!.height / 2,
        { steps: 4 },
      );
      await page.mouse.up();
      await page.waitForFunction(
        () =>
          (document.querySelector('[data-testid="left-navigator"]') as HTMLElement | null)?.style
            .width === '340px',
      );

      const rightHandleBox = await page.getByTestId('right-resizer').boundingBox();
      expect(rightHandleBox).not.toBeNull();
      await page.mouse.move(
        rightHandleBox!.x + rightHandleBox!.width / 2,
        rightHandleBox!.y + rightHandleBox!.height / 2,
      );
      await page.mouse.down();
      await page.mouse.move(
        rightHandleBox!.x + rightHandleBox!.width / 2 - 30,
        rightHandleBox!.y + rightHandleBox!.height / 2,
        { steps: 4 },
      );
      await page.mouse.up();
      await page.waitForFunction(
        () =>
          (document.querySelector('[data-testid="right-inspector"]') as HTMLElement | null)?.style
            .width === '320px',
      );

      // Return to Home dashboard and exercise Rename, Duplicate, Archive, Open-by-Path (corrupt), Remove
      await page.getByTestId('topbar-home-btn').click();
      await page.waitForSelector('[data-testid="home-view"]');

      // Rename from Home with a long title to verify topbar truncation & banner placement below titlebar
      await page.getByRole('button', { name: 'Rename', exact: true }).first().click();
      await page.waitForSelector('[data-testid="rename-project-dialog"]');
      await page
        .getByTestId('rename-project-input')
        .fill('E2E Renamed Manuscript With A Very Long Title For Topbar Ellipsis Verification');
      await page.getByTestId('rename-project-submit').click();
      await page.waitForSelector('text=E2E Renamed Manuscript');

      // Global banner must render BELOW the 46px titlebar (never overlapping macOS traffic lights)
      const homeBannerBox = await page.locator('.studio-banner-wrap').boundingBox();
      expect(homeBannerBox).not.toBeNull();
      expect(homeBannerBox!.y).toBeGreaterThanOrEqual(46);

      // Duplicate from Home
      await page.getByRole('button', { name: 'Duplicate', exact: true }).first().click();
      await page.waitForSelector('text=(Copy)');

      // Archive and toggle "Show archived"
      await page.getByRole('button', { name: 'Archive', exact: true }).first().click();
      await page.getByLabel('Show archived').check();
      await page.waitForSelector('text=Archived');
      await page.getByRole('button', { name: 'Unarchive', exact: true }).first().click();
      await page.getByLabel('Show archived').uncheck();

      // Fault injection through UI: open corrupted manifest & corrupted SQLite DB without crashing
      const corruptManifestPkg = path.join(userDataDir, 'Projects', 'Corrupt-Manifest-Pkg');
      fs.mkdirSync(corruptManifestPkg, { recursive: true });
      fs.writeFileSync(path.join(corruptManifestPkg, 'project.json'), '{ truncated json');

      await page.getByTestId('home-open-path-btn').click();
      await page.waitForSelector('[data-testid="open-by-path-dialog"]');
      await page.getByTestId('open-by-path-input').fill(corruptManifestPkg);
      await page.getByTestId('open-by-path-submit').click();
      await page.waitForSelector('role=alert');
      expect(await page.getByRole('alert').textContent()).toMatch(/not valid JSON/i);

      // Fault injection: valid project.json with corrupted database/project.sqlite
      const corruptDbPkg = path.join(userDataDir, 'Projects', 'Corrupt-SQLite-Pkg');
      fs.mkdirSync(path.join(corruptDbPkg, 'database'), { recursive: true });
      const validManifestRaw = fs.readFileSync(
        path.join(createdPackagePath, 'project.json'),
        'utf8',
      );
      const clonedManifest = JSON.parse(validManifestRaw);
      clonedManifest.projectId = '01950000-0000-7000-8000-00000000c001';
      clonedManifest.title = 'Corrupt DB Package';
      fs.writeFileSync(path.join(corruptDbPkg, 'project.json'), JSON.stringify(clonedManifest));
      fs.writeFileSync(path.join(corruptDbPkg, 'database', 'project.sqlite'), 'CORRUPT_DB_BYTES');

      await page.getByTestId('home-open-path-btn').click();
      await page.waitForSelector('[data-testid="open-by-path-dialog"]');
      await page.getByTestId('open-by-path-input').fill(corruptDbPkg);
      await page.getByTestId('open-by-path-submit').click();
      await page.waitForFunction(() =>
        (document.querySelector('[role="alert"]')?.textContent ?? '').includes(
          'missing or corrupted',
        ),
      );
      expect(fs.readFileSync(path.join(corruptDbPkg, 'database', 'project.sqlite'), 'utf8')).toBe(
        'CORRUPT_DB_BYTES',
      );

      // Healthy project still opens cleanly after corrupted project errors
      await page.getByRole('button', { name: 'Open', exact: true }).first().click();
      await page.waitForSelector('[data-testid="workspace-view"]');
      const topbarLayout = await page.evaluate(() => {
        const bar = document.querySelector('.studio-topbar') as HTMLElement | null;
        const brand = document.querySelector(
          '[data-testid="workspace-project-title"]',
        ) as HTMLElement | null;
        const crumb = document.querySelector('.studio-topbar__crumb') as HTMLElement | null;
        return {
          scrollWidth: bar?.scrollWidth ?? 0,
          clientWidth: bar?.clientWidth ?? 0,
          brandHeight: brand?.getBoundingClientRect().height ?? 0,
          crumbWidth: crumb?.getBoundingClientRect().width ?? 0,
          barY: bar?.getBoundingClientRect().y ?? -1,
        };
      });
      expect(topbarLayout.barY).toBe(0);
      expect(topbarLayout.scrollWidth).toBeLessThanOrEqual(topbarLayout.clientWidth);
      expect(topbarLayout.brandHeight).toBeLessThanOrEqual(24);
      expect(topbarLayout.crumbWidth).toBeGreaterThanOrEqual(40);

      // Verify minimum supported window width (920x620) also has zero topbar horizontal overflow
      await app2.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.setSize(920, 620);
      });
      await page.waitForFunction(() => window.innerWidth <= 940);
      const narrowTopbar = await page.evaluate(() => {
        const bar = document.querySelector('.studio-topbar') as HTMLElement | null;
        return {
          scrollWidth: bar?.scrollWidth ?? 0,
          clientWidth: bar?.clientWidth ?? 0,
        };
      });
      expect(narrowTopbar.scrollWidth).toBeLessThanOrEqual(narrowTopbar.clientWidth);
      await app2.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.setSize(1360, 860);
      });
      await page.waitForFunction(() => window.innerWidth >= 1340);
      expect(
        await page.getByTestId('left-navigator').evaluate((el) => (el as HTMLElement).style.width),
      ).toBe('340px');
      expect(
        await page.getByTestId('right-inspector').evaluate((el) => (el as HTMLElement).style.width),
      ).toBe('320px');

      // Active-project preservation: failing project creation while open must NOT close active project
      if (process.platform !== 'win32') {
        const readOnlyDir = path.join(userDataDir, 'ReadOnlyParent');
        fs.mkdirSync(readOnlyDir, { recursive: true });
        fs.chmodSync(readOnlyDir, 0o500);
        try {
          await page.getByTestId('topbar-command-palette-btn').click();
          await page.waitForSelector('[data-testid="command-palette"]');
          await page.getByTestId('command-palette-input').fill('New Portable Project');
          await page.keyboard.press('Enter');
          await page.waitForSelector('[data-testid="new-project-dialog"]');
          await page.getByTestId('new-project-title').fill('Unwritable Book');
          await page.getByTestId('new-project-location').fill(readOnlyDir);
          await page.getByTestId('new-project-submit').click();
          await page.waitForSelector('[data-testid="new-project-dialog"] [role="alert"]');
          await page.getByRole('button', { name: 'Cancel' }).click();

          // Active project must still be open and writable (adding a document succeeds!)
          await page.getByTestId('nav-new-doc-btn').click();
          await page.waitForSelector('[data-testid="new-document-dialog"]');
          await page.getByTestId('new-doc-title-input').fill('Still Writable After Failed Create');
          await page.getByTestId('new-doc-submit-btn').click();
          await page.waitForSelector('text=Still Writable After Failed Create');
        } finally {
          fs.chmodSync(readOnlyDir, 0o700);
        }
      }

      expect(pageErrors).toEqual([]);
    } finally {
      await app2.close();
    }
  });
});
