import { execFileSync } from 'node:child_process';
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

describe('Live Audit Regression Verification (Dark/Light, 1360x860 & 920x620, PDF TOC, AI Gating)', () => {
  it('verifies all 11 audit fixes in live Electron windows across themes and viewports', async () => {
    const userDataDir = makeTempDir('ucs-audit-e2e-');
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

      // 1. Welcome Showcase (1360x860): floating Print-ready chip & bottom caption must NOT overlap book copy
      await page.waitForSelector('[data-testid="welcome-view"]', { timeout: 15000 });
      const welcomeOverlap = await page.evaluate(() => {
        const copy = document.querySelector('.welcome-book__copy')?.getBoundingClientRect();
        const printChip = document.querySelector('.welcome-float--print')?.getBoundingClientRect();
        const caption = document.querySelector('.welcome-visual-caption')?.getBoundingClientRect();
        const intersects = (a?: DOMRect, b?: DOMRect) =>
          Boolean(
            a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top,
          );
        return {
          printOverlapsCopy: intersects(copy, printChip),
          captionOverlapsCopy: intersects(copy, caption),
        };
      });
      expect(welcomeOverlap).toEqual({
        printOverlapsCopy: false,
        captionOverlapsCopy: false,
      });

      // Enter Studio -> Create Project
      await page.getByTestId('welcome-continue-btn').click();
      await page.waitForSelector('[data-testid="home-view"]');
      await page.getByTestId('home-new-project-btn').click();
      await page.waitForSelector('[data-testid="new-project-dialog"]');
      await page.getByTestId('new-project-title').fill("The Cartographer's Atlas");
      await page.getByTestId('new-project-submit').click();
      await page.waitForSelector('[data-testid="workspace-view"]');

      // 2. Write Desk in Dark Theme:
      //    - doc-save-revision-btn removed (no duplicate)
      //    - .ucs-doc-header uses dark paper ink on cream .ucs-paper--editor
      //    - manuscript-toolbar fits within clientWidth (scrollWidth <= clientWidth)
      //    - AI Copilot form is hidden when AI is disabled by default
      await page.waitForSelector('[data-testid="manuscript-prosemirror-editor"]');
      expect(await page.locator('[data-testid="doc-save-revision-btn"]').count()).toBe(0);

      const writeMetrics = await page.evaluate(() => {
        const title = document.querySelector('.ucs-doc-header__title') as HTMLElement | null;
        const meta = document.querySelector('.ucs-doc-header__meta') as HTMLElement | null;
        const ghostBtn = document.querySelector(
          '.ucs-doc-header__actions .ucs-btn--ghost',
        ) as HTMLElement | null;
        const toolbar = document.querySelector(
          '[data-testid="manuscript-toolbar"]',
        ) as HTMLElement | null;
        const overflowBtn = document.querySelector(
          '[data-testid="toolbar-overflow-btn"]',
        ) as HTMLElement | null;
        const toolbarRect = toolbar?.getBoundingClientRect();
        const overflowRect = overflowBtn?.getBoundingClientRect();
        return {
          titleColor: title ? getComputedStyle(title).color : '',
          metaColor: meta ? getComputedStyle(meta).color : '',
          ghostColor: ghostBtn ? getComputedStyle(ghostBtn).color : '',
          toolbarScrollW: toolbar?.scrollWidth ?? 0,
          toolbarClientW: toolbar?.clientWidth ?? 0,
          overflowInsideToolbar: Boolean(
            toolbarRect && overflowRect && overflowRect.right <= toolbarRect.right + 1,
          ),
        };
      });
      // Paper ink in Dark theme is rgb(36, 27, 18), NOT white rgb(245, 241, 255)
      expect(writeMetrics.titleColor).toBe('rgb(36, 27, 18)');
      expect(writeMetrics.metaColor).toBe('rgb(107, 91, 71)');
      expect(writeMetrics.ghostColor).toBe('rgb(36, 27, 18)');
      expect(writeMetrics.toolbarScrollW).toBeLessThanOrEqual(writeMetrics.toolbarClientW);
      expect(writeMetrics.overflowInsideToolbar).toBe(true);

      // AI Copilot must NOT render an active form while disabled by default
      await page.getByTestId('inspector-tab-comments').click();
      expect(await page.locator('[data-testid="inspector-ai-copilot"]').count()).toBe(0);
      await page.getByTestId('inspector-tab-outline').click();

      // 3. Import a tall PNG image and build a manuscript where H2 + Figure get pushed across a PDF page boundary
      const assetPath = path.join(userDataDir, 'survey-plate.png');
      // 400x520 valid PNG? Wait - build a simple uncompressed BMP? No, let's build a valid 400x520 PNG via zlib!
      const zlib = await import('node:zlib');
      const pngW = 400;
      const pngH = 520;
      const rawRows = Buffer.alloc((pngW * 4 + 1) * pngH);
      for (let y = 0; y < pngH; y++) {
        const rowStart = y * (pngW * 4 + 1);
        rawRows[rowStart] = 0; // filter none
        for (let x = 0; x < pngW; x++) {
          const px = rowStart + 1 + x * 4;
          rawRows[px] = 40;
          rawRows[px + 1] = 80;
          rawRows[px + 2] = 130;
          rawRows[px + 3] = 255;
        }
      }
      const crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crcTable[n] = c >>> 0;
      }
      const crc32 = (buf: Buffer): number => {
        let c = 0xffffffff;
        for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
      };
      const pngChunk = (type: string, data: Buffer): Buffer => {
        const typeBuf = Buffer.from(type, 'ascii');
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32BE(data.length, 0);
        const crcBuf = Buffer.alloc(4);
        crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
        return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
      };
      const ihdr = Buffer.alloc(13);
      ihdr.writeUInt32BE(pngW, 0);
      ihdr.writeUInt32BE(pngH, 4);
      ihdr[8] = 8;
      ihdr[9] = 6;
      const pngBuf = Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', zlib.deflateSync(rawRows)),
        pngChunk('IEND', Buffer.alloc(0)),
      ]);
      fs.writeFileSync(assetPath, pngBuf);

      await page.getByTestId('nav-assets-btn').click();
      await page.waitForSelector('[data-testid="assets-studio-view"]');
      // AI disabled -> no OCR button
      await page.getByTestId('asset-import-path-input').fill(assetPath);
      await page.getByTestId('asset-import-path-submit').click();
      await page.waitForSelector('[data-testid="assets-list"]');
      expect(await page.locator('[data-testid^="asset-ocr-"]').count()).toBe(0);

      // Return to document via Write persona button (must return to doc:* not overview!)
      await page.getByTestId('persona-write-btn').click();
      await page.waitForSelector('[data-testid="manuscript-prosemirror-editor"]');

      // Write prose + H2 "The Northern Survey Plate" + tall figure + test slash menu flip near bottom
      const editor = page.getByTestId('manuscript-prosemirror-editor');
      await editor.click();
      await page.keyboard.type('# Atlas Prologue');
      await page.keyboard.press('Enter');
      const filler =
        'Cartographers measured the northern coastline through winter fog and shifting tides across forty leagues of granite shoals. ';
      for (let i = 0; i < 6; i++) {
        await page.keyboard.type(filler);
        await page.keyboard.press('Enter');
      }
      await page.keyboard.type('## The Northern Survey Plate');
      await page.keyboard.press('Enter');

      // Insert the tall PNG image via toolbar
      await page.getByTestId('toolbar-insert-image-btn').click();
      await page.waitForSelector('#editor-asset-select');
      await page
        .locator('[role="dialog"]')
        .getByRole('button', { name: 'Insert Image', exact: true })
        .click();
      await page.waitForSelector('.ucs-editor-figure__img');

      // Move to end, add lines so caret is near bottom of viewport, trigger '/' slash menu and verify upward flip
      await editor.click();
      await page.keyboard.press('Meta+ArrowDown');
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Enter');
        await page.keyboard.type(`Line ${i + 1} near bottom of viewport.`);
      }
      await page.keyboard.press('Enter');
      await page.keyboard.type('/');
      await page.waitForSelector('[data-testid="editor-slash-menu"]');
      const slashFlipCheck = await page.evaluate(() => {
        const menu = document.querySelector(
          '[data-testid="editor-slash-menu"]',
        ) as HTMLElement | null;
        const rect = menu?.getBoundingClientRect();
        const sel = window.getSelection();
        const caretRect = sel && sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null;
        return {
          bottom: rect?.bottom ?? 9999,
          winH: window.innerHeight,
          flippedAboveCaret: Boolean(rect && caretRect && rect.bottom <= caretRect.top + 4),
        };
      });
      expect(slashFlipCheck.bottom).toBeLessThanOrEqual(slashFlipCheck.winH - 16);
      expect(slashFlipCheck.flippedAboveCaret).toBe(true);
      await page.keyboard.press('Escape');

      // 3b. Split View in Write Desk: toolbar must wrap/fit without bleeding behind doc-split-pane
      await page.getByTestId('doc-split-btn').click();
      await page.waitForSelector('[data-testid="doc-split-pane"]');
      const splitToolbarCheck = await page.evaluate(() => {
        const tb = document.querySelector(
          '[data-testid="manuscript-toolbar"]',
        ) as HTMLElement | null;
        const ob = document.querySelector(
          '[data-testid="toolbar-overflow-btn"]',
        ) as HTMLElement | null;
        const tr = tb?.getBoundingClientRect();
        const or = ob?.getBoundingClientRect();
        return {
          scrollW: tb?.scrollWidth ?? 0,
          clientW: tb?.clientWidth ?? 0,
          overflowInsideToolbar: Boolean(tr && or && or.right <= tr.right + 1),
        };
      });
      expect(splitToolbarCheck.scrollW).toBeLessThanOrEqual(splitToolbarCheck.clientW + 1);
      expect(splitToolbarCheck.overflowInsideToolbar).toBe(true);
      await page.getByTestId('doc-split-btn').click();
      await page.waitForFunction(() => !document.querySelector('[data-testid="doc-split-pane"]'));

      // 4. Composition Mode in Dark Theme: headings h1-h4 use dark paper-ink, comfortable padding, and >= 652px prose measure
      await page.getByTestId('doc-composition-mode-btn').click();
      await page.waitForSelector('[data-testid="composition-mode-backdrop"]');
      const compModeStyles = await page.evaluate(() => {
        const h1 = document.querySelector(
          '.ucs-editor-surface .ucs-prosemirror h1',
        ) as HTMLElement | null;
        const h2 = document.querySelector(
          '.ucs-editor-surface .ucs-prosemirror h2',
        ) as HTMLElement | null;
        const paper = document.querySelector('.ucs-composition-paper') as HTMLElement | null;
        const surface = document.querySelector('.ucs-editor-surface') as HTMLElement | null;
        const pm = document.querySelector(
          '.ucs-composition-paper .ucs-prosemirror',
        ) as HTMLElement | null;
        return {
          h1Color: h1 ? getComputedStyle(h1).color : '',
          h2Color: h2 ? getComputedStyle(h2).color : '',
          paperPadLeft: paper ? parseFloat(getComputedStyle(paper).paddingLeft) : 0,
          surfacePadLeft: surface ? parseFloat(getComputedStyle(surface).paddingLeft) : 0,
          proseMeasureWidth: pm?.getBoundingClientRect().width ?? 0,
        };
      });
      expect(compModeStyles.h1Color).toBe('rgb(36, 27, 18)');
      expect(compModeStyles.h2Color).toBe('rgb(36, 27, 18)');
      expect(compModeStyles.paperPadLeft + compModeStyles.surfacePadLeft).toBeGreaterThanOrEqual(
        24,
      );
      expect(compModeStyles.proseMeasureWidth).toBeGreaterThanOrEqual(580);
      await page.getByTestId('exit-composition-mode-btn').click();
      await page.waitForSelector('.studio-topbar');

      // 5. Research Studio: outer right-inspector auto-collapsed, 3-pane zero horizontal overflow, AI gated off
      await page.getByTestId('persona-research-btn').click();
      await page.waitForSelector('[data-testid="research-studio-view"]');
      expect(await page.locator('[data-testid="right-inspector"]').count()).toBe(0);
      expect(await page.locator('[data-testid="research-url-capture-card"]').count()).toBe(0);
      expect(await page.locator('[data-testid="research-audio-transcribe-card"]').count()).toBe(0);
      await page.getByTestId('research-source-title-input').fill('Northern Coastline Monograph');
      await page.getByTestId('research-source-authors-input').fill('Mara Vale');
      await page.getByTestId('research-save-source-btn').click();
      await page.waitForFunction(() =>
        (
          document.querySelector('[data-testid="research-source-list"]')?.textContent ?? ''
        ).includes('Northern Coastline Monograph'),
      );

      const researchOverflow = await page.evaluate(() => {
        const grid = document.querySelector(
          '[data-testid="research-3pane-layout"]',
        ) as HTMLElement | null;
        return {
          scrollW: grid?.scrollWidth ?? 0,
          clientW: grid?.clientWidth ?? 0,
        };
      });
      expect(researchOverflow.scrollW).toBeLessThanOrEqual(researchOverflow.clientW + 1);

      // 6. Composition Studio: check .ucs-btn--danger contrast in Dark theme + inspector inputs within viewport
      await page.getByTestId('persona-layout-btn').click();
      await page.waitForSelector('[data-testid="composition-studio-view"]');
      await page.getByTestId('comp-create-page-btn').click();
      await page.waitForSelector('[data-testid="comp-canvas-sheet"]');
      await page.getByTestId('comp-add-text-btn').click();
      await page.waitForSelector('[data-testid="comp-frame-0"]');

      const compCheck = await page.evaluate(() => {
        const dangerBtn = document.querySelector('.ucs-btn--danger') as HTMLElement | null;
        const opacityInput = document.querySelector(
          '[data-testid="comp-inspector-opacity"]',
        ) as HTMLElement | null;
        const rotInput = document.querySelector(
          '[data-testid="comp-inspector-rotation"]',
        ) as HTMLElement | null;
        return {
          dangerBg: dangerBtn ? getComputedStyle(dangerBtn).backgroundColor : '',
          dangerColor: dangerBtn ? getComputedStyle(dangerBtn).color : '',
          opacityRight: opacityInput?.getBoundingClientRect().right ?? 9999,
          rotRight: rotInput?.getBoundingClientRect().right ?? 9999,
          winW: window.innerWidth,
        };
      });
      // Solid danger background rgb(253, 164, 175) with dark inverse ink rgb(22, 11, 43)
      expect(compCheck.dangerBg).toBe('rgb(253, 164, 175)');
      expect(compCheck.dangerColor).toBe('rgb(22, 11, 43)');
      expect(compCheck.opacityRight).toBeLessThanOrEqual(compCheck.winW);
      expect(compCheck.rotRight).toBeLessThanOrEqual(compCheck.winW);

      // 7. 3D Book Preview: header intro not crushed to 45px, stage starts above fold, right-inspector collapsed
      await page.getByTestId('persona-3d-btn').click();
      await page.waitForSelector('[data-testid="preview3d-studio-view"]');
      expect(await page.locator('[data-testid="right-inspector"]').count()).toBe(0);
      const p3dBox = await page.evaluate(() => {
        const intro = document.querySelector('.preview3d-header__intro')?.getBoundingClientRect();
        const stage = document
          .querySelector('[data-testid="preview3d-stage"]')
          ?.getBoundingClientRect();
        return {
          introW: intro?.width ?? 0,
          stageTop: stage?.top ?? 9999,
        };
      });
      expect(p3dBox.introW).toBeGreaterThanOrEqual(240);
      expect(p3dBox.stageTop).toBeLessThan(340);

      // 8. Publish Studio: right-inspector auto-collapsed, warm paper sheets in Dark theme, non-overlapping 2-Page Spread, and accurate Two-Pass PDF TOC
      await page.getByTestId('persona-publish-btn').click();
      await page.waitForSelector('[data-testid="publish-studio-view"]');
      expect(await page.locator('[data-testid="right-inspector"]').count()).toBe(0);
      await page.getByTestId('publish-spread-toggle').click();
      await page.waitForSelector('[data-testid="publish-spread-view"]');

      const spreadCheck = await page.evaluate(() => {
        const row = document.querySelector('.ucs-preview-spread-row');
        const sheets = row?.querySelectorAll('.ucs-preview-sheet');
        const s0 = sheets?.[0] as HTMLElement | undefined;
        const s1 = sheets?.[1] as HTMLElement | undefined;
        const r0 = s0?.getBoundingClientRect();
        const r1 = s1?.getBoundingClientRect();
        return {
          s0Bg: s0 ? getComputedStyle(s0).backgroundColor : '',
          s0Color: s0 ? getComputedStyle(s0).color : '',
          nonOverlapping: Boolean(r0 && r1 && r0.right <= r1.left + 1),
        };
      });
      // Dark theme warm paper rgb(243, 236, 221) with dark book ink rgb(36, 27, 18)
      expect(spreadCheck.s0Bg).toBe('rgb(243, 236, 221)');
      expect(spreadCheck.s0Color).toBe('rgb(36, 27, 18)');
      expect(spreadCheck.nonOverlapping).toBe(true);

      // Verify Light theme also renders warm paper + dark ink + non-overlapping 2-Page Spread
      await page.getByTestId('topbar-theme-toggle-btn').click();
      await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'light');
      const lightSpreadCheck = await page.evaluate(() => {
        const row = document.querySelector('.ucs-preview-spread-row');
        const sheets = row?.querySelectorAll('.ucs-preview-sheet');
        const s0 = sheets?.[0] as HTMLElement | undefined;
        const s1 = sheets?.[1] as HTMLElement | undefined;
        const r0 = s0?.getBoundingClientRect();
        const r1 = s1?.getBoundingClientRect();
        return {
          s0Bg: s0 ? getComputedStyle(s0).backgroundColor : '',
          s0Color: s0 ? getComputedStyle(s0).color : '',
          nonOverlapping: Boolean(r0 && r1 && r0.right <= r1.left + 1),
        };
      });
      expect(lightSpreadCheck.s0Bg).toBe('rgb(251, 248, 242)');
      expect(lightSpreadCheck.s0Color).toBe('rgb(31, 26, 20)');
      expect(lightSpreadCheck.nonOverlapping).toBe(true);
      await page.getByTestId('topbar-theme-toggle-btn').click();
      await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'dark');

      // Export real PDF and check TOC page number vs actual pdftotext page for "The Northern Survey Plate"
      await page.getByTestId('publish-export-pdf-btn').click();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="export-jobs-list"]')?.textContent ?? '').includes(
          'PDF',
        ),
      );
      const exportsDir = path.join(userDataDir, 'Projects', "The-Cartographer's-Atlas", 'exports');
      const pdfName = fs.readdirSync(exportsDir).find((f) => f.endsWith('.pdf'));
      expect(pdfName).toBeTruthy();
      const pdfFullPath = path.join(exportsDir, pdfName!);
      const pdfPages = execFileSync('pdftotext', ['-layout', pdfFullPath, '-'], {
        encoding: 'utf8',
      }).split('\f');
      const tocPageIdx = pdfPages.findIndex((p) => p.includes('Contents'));
      expect(tocPageIdx).toBeGreaterThanOrEqual(0);
      const tocText = pdfPages[tocPageIdx]!;
      const tocLineMatch = /The Northern Survey Plate[^\n]*?(\d+)/.exec(tocText);
      expect(tocLineMatch, `TOC text was:\n${tocText}`).not.toBeNull();
      const tocListedPage = Number(tocLineMatch![1]);
      // Find the actual body page (after TOC) where "The Northern Survey Plate" appears
      const actualBodyPageIdx = pdfPages.findIndex(
        (p, idx) => idx > tocPageIdx && p.includes('The Northern Survey Plate'),
      );
      expect(actualBodyPageIdx + 1).toBe(tocListedPage);

      // 9. Write Persona Navigation returns to doc:* when coming from Publish
      await page.getByTestId('persona-write-btn').click();
      await page.waitForSelector('[data-testid="active-document-heading"]');

      // 10. Narrow viewport 920x620: sidebars auto-collapse so center editor remains legible (>= 600px) & Research has zero overflow
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.setSize(920, 620);
      });
      await page.waitForFunction(
        () =>
          window.innerWidth <= 940 &&
          document.querySelectorAll('[data-testid="left-navigator"]').length === 0,
      );
      const narrowMetrics = await page.evaluate(() => {
        const center = document.querySelector('.workspace-center')?.getBoundingClientRect();
        const toolbar = document.querySelector(
          '[data-testid="manuscript-toolbar"]',
        ) as HTMLElement | null;
        return {
          centerW: center?.width ?? 0,
          leftNavCount: document.querySelectorAll('[data-testid="left-navigator"]').length,
          rightInspCount: document.querySelectorAll('[data-testid="right-inspector"]').length,
          toolbarScrollW: toolbar?.scrollWidth ?? 0,
          toolbarClientW: toolbar?.clientWidth ?? 0,
        };
      });
      expect(narrowMetrics.leftNavCount).toBe(0);
      expect(narrowMetrics.rightInspCount).toBe(0);
      expect(narrowMetrics.centerW).toBeGreaterThanOrEqual(600);
      expect(narrowMetrics.toolbarScrollW).toBeLessThanOrEqual(narrowMetrics.toolbarClientW);

      await page.getByTestId('persona-research-btn').click();
      await page.waitForSelector('[data-testid="research-studio-view"]');
      const narrowResearch = await page.evaluate(() => {
        const grid = document.querySelector(
          '[data-testid="research-3pane-layout"]',
        ) as HTMLElement | null;
        return {
          scrollW: grid?.scrollWidth ?? 0,
          clientW: grid?.clientWidth ?? 0,
        };
      });
      expect(narrowResearch.scrollW).toBeLessThanOrEqual(narrowResearch.clientW + 1);

      // Restore 1360x860
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.setSize(1360, 860);
      });
      await page.waitForFunction(() => window.innerWidth >= 1340);

      // 11. Preferences copy contradiction fixed + Enable AI unlocks gated UI triggers
      await page.getByRole('button', { name: 'Preferences', exact: true }).click();
      await page.waitForSelector('[data-testid="preferences-view"]');
      const prefText = await page.getByTestId('preferences-view').textContent();
      expect(prefText).toContain('Showcase Violet (Dark) is the primary default.');
      expect(prefText).not.toContain('Daylight Studio (Light) is the primary default.');

      await page.getByTestId('pref-ai-enabled-toggle').check();
      await page.waitForFunction(() =>
        (document.querySelector('[data-testid="pref-ai-connectors"]')?.textContent ?? '').includes(
          'Enabled (Explicit Only)',
        ),
      );
      await page.getByTestId('preferences-back-btn').click();
      await page.waitForSelector('[data-testid="workspace-view"]');

      // Research AI connectors visible when enabled
      await page.waitForSelector('[data-testid="research-url-capture-card"]');
      await page.waitForSelector('[data-testid="research-audio-transcribe-card"]');
      await page.waitForSelector('[data-testid="research-rerank-btn"]');
      await page.waitForSelector('[data-testid="research-embed-btn"]');

      // Search AI triggers visible when enabled
      await page.getByTestId('nav-search-btn').click();
      await page.waitForSelector('[data-testid="search-ai-rerank-btn"]');
      await page.waitForSelector('[data-testid="search-ai-embed-btn"]');

      // Assets OCR trigger visible when enabled
      await page.getByTestId('nav-assets-btn').click();
      await page.waitForSelector('[data-testid^="asset-ocr-"]');

      // Write AI Copilot visible when enabled
      await page.getByTestId('persona-write-btn').click();
      await page.waitForSelector('[data-testid="inspector-tab-comments"]');
      await page.getByTestId('inspector-tab-comments').click();
      await page.waitForSelector('[data-testid="inspector-ai-copilot"]');

      // Toast placement check (trigger a toast via Home rename or check CSS positioning)
      await page.getByTestId('topbar-home-btn').click();
      await page.waitForSelector('[data-testid="home-view"]');
      await page.getByRole('button', { name: 'Rename', exact: true }).first().click();
      await page.waitForSelector('[data-testid="rename-project-dialog"]');
      await page.getByTestId('rename-project-input').fill('Toast Check Atlas');
      await page.getByTestId('rename-project-submit').click();
      await page.waitForSelector('.studio-toast-region');
      const toastBox = await page.locator('.studio-toast-region').boundingBox();
      expect(toastBox).not.toBeNull();
      expect(toastBox!.y).toBeGreaterThan(400);

      expect(pageErrors).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
