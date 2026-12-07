import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, screen, session } from 'electron';
import {
  CommandDispatcher,
  NodeEnvironmentProbe,
  StudioApplicationService,
} from '@ucs/application';
import {
  APP_NAME,
  APP_VERSION,
  IPC_CHANNEL_COMMAND,
  IPC_CHANNEL_EVENT,
  IPC_SCHEMA_VERSION,
  type DomainEvent,
  type PickDirectoryResult,
  type PickFileResult,
  type PickSavePathResult,
  type ThemePreference,
} from '@ucs/contracts';
import type { DirectoryPickerPort, PdfRendererPort, SvgRasterizerPort } from '@ucs/domain';
import {
  getSqliteVersion,
  LocalRedactedLogger,
  SqliteProjectDatabaseFactory,
  SqliteWorkspaceRepository,
} from '@ucs/persistence-sqlite';
import {
  cleanupIncompleteStagingPackages,
  extractTocPageNumbersFromPdf,
  FilesystemProjectPackageStore,
  injectTocPageNumbers,
} from '@ucs/project-format';
import {
  attachWindowSecurityGuards,
  buildContentSecurityPolicy,
  buildPdfRendererContentSecurityPolicy,
  getHardenedWebPreferences,
  isAllowedAppUrl,
} from './security.js';
import { ElectronSecretVault } from './secret-vault.js';
import { MainAiProviderAdapter } from './ai-provider.js';
import { buildContextMenuTemplate } from './context-menu.js';

let mainWindow: BrowserWindow | null = null;
let appService: StudioApplicationService | null = null;
let workspaceRepo: SqliteWorkspaceRepository | null = null;

function resolveDataDirectories(): {
  userDataDir: string;
  defaultWorkspaceDir: string;
  workspaceDbPath: string;
  logDir: string;
} {
  const customUserData = process.env['UCS_USER_DATA_DIR'];
  const userDataDir = customUserData ? path.resolve(customUserData) : app.getPath('userData');
  if (customUserData) {
    app.setPath('userData', userDataDir);
  }

  const defaultWorkspaceDir = customUserData
    ? path.join(userDataDir, 'Projects')
    : path.join(app.getPath('documents'), 'Universal Creative Studio Projects');

  return {
    userDataDir,
    defaultWorkspaceDir,
    workspaceDbPath: path.join(userDataDir, 'workspace', 'workspace.sqlite'),
    logDir: path.join(userDataDir, 'logs'),
  };
}

class ElectronDirectoryPicker implements DirectoryPickerPort {
  async pickDirectory(options: {
    title?: string;
    defaultPath?: string;
  }): Promise<PickDirectoryResult> {
    const owner = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined;
    const dialogOptions: Electron.OpenDialogOptions = {
      title: options.title ?? 'Select Folder',
      defaultPath: options.defaultPath,
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = owner
      ? await dialog.showOpenDialog(owner, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);
    if (result.canceled || result.filePaths.length === 0) {
      return { cancelled: true, path: null };
    }
    return { cancelled: false, path: result.filePaths[0] ?? null };
  }

  async pickFile(options: {
    title?: string;
    defaultPath?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<PickFileResult> {
    const owner = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined;
    const dialogOptions: Electron.OpenDialogOptions = {
      title: options.title ?? 'Select File',
      defaultPath: options.defaultPath,
      filters: options.filters,
      properties: ['openFile'],
    };
    const result = owner
      ? await dialog.showOpenDialog(owner, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);
    if (result.canceled || result.filePaths.length === 0) {
      return { cancelled: true, path: null };
    }
    return { cancelled: false, path: result.filePaths[0] ?? null };
  }

  async pickSavePath(options: {
    title?: string;
    defaultPath?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<PickSavePathResult> {
    const owner = BrowserWindow.getFocusedWindow() ?? mainWindow ?? undefined;
    const dialogOptions: Electron.SaveDialogOptions = {
      title: options.title ?? 'Save File',
      defaultPath: options.defaultPath,
      filters: options.filters,
    };
    const result = owner
      ? await dialog.showSaveDialog(owner, dialogOptions)
      : await dialog.showSaveDialog(dialogOptions);
    if (result.canceled || !result.filePath) {
      return { cancelled: true, path: null };
    }
    return { cancelled: false, path: result.filePath };
  }
}

const PDF_RENDER_PARTITION = 'ucs-pdf-render';
let pdfRenderSessionConfigured = false;

function ensurePdfRenderPartition(): string {
  if (!pdfRenderSessionConfigured) {
    pdfRenderSessionConfigured = true;
    const pdfSession = session.fromPartition(PDF_RENDER_PARTITION);
    const pdfCsp = buildPdfRendererContentSecurityPolicy();
    pdfSession.webRequest.onHeadersReceived((details, callback) => {
      const cleanedHeaders: Record<string, string | string[]> = {};
      for (const [key, value] of Object.entries(details.responseHeaders ?? {})) {
        if (key.toLowerCase() !== 'content-security-policy') {
          cleanedHeaders[key] = value;
        }
      }
      cleanedHeaders['Content-Security-Policy'] = [pdfCsp];
      callback({
        responseHeaders: cleanedHeaders,
      });
    });
  }
  return PDF_RENDER_PARTITION;
}

class ElectronPdfRenderer implements PdfRendererPort {
  private async measureTocPageNumbers(options: {
    tempHtmlPath: string;
    pageWidthInches: number;
    pageHeightInches: number;
    marginTopMm?: number;
    marginBottomMm?: number;
    marginInsideMm?: number;
    marginOutsideMm?: number;
  }): Promise<Record<string, number>> {
    const pxPerIn = 96;
    const mmToPx = (mm: number) => (mm / 25.4) * pxPerIn;
    const printableWidthPx = Math.max(
      200,
      Math.round(
        options.pageWidthInches * pxPerIn -
          mmToPx((options.marginInsideMm ?? 22) + (options.marginOutsideMm ?? 18)),
      ),
    );
    const printableHeightPx = Math.max(
      200,
      Math.round(
        options.pageHeightInches * pxPerIn -
          mmToPx((options.marginTopMm ?? 20) + (options.marginBottomMm ?? 20)),
      ),
    );

    const partition = ensurePdfRenderPartition();
    const measureWin = new BrowserWindow({
      show: false,
      width: printableWidthPx,
      height: printableHeightPx,
      useContentSize: true,
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    });
    measureWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    measureWin.webContents.on('will-navigate', (event) => {
      event.preventDefault();
    });

    try {
      await measureWin.loadFile(options.tempHtmlPath);
      const result = (await measureWin.webContents.executeJavaScript(`
        (async () => {
          if (document.fonts && document.fonts.ready) {
            await document.fonts.ready;
          }
          const pageH = ${printableHeightPx};
          const coverEl = document.querySelector('.ucs-cover-page');
          const titleEl = document.querySelector('.ucs-title-page');
          const tocEl = document.querySelector('.ucs-toc');
          const bodyEl = document.querySelector('.ucs-manuscript-body');
          let frontPages = 0;
          if (coverEl) frontPages += 1;
          if (titleEl) frontPages += Math.max(1, Math.ceil(titleEl.getBoundingClientRect().height / pageH));
          if (tocEl) frontPages += Math.max(1, Math.ceil(tocEl.getBoundingClientRect().height / pageH));
          if (!bodyEl) return {};
          const bodyStartTop = bodyEl.getBoundingClientRect().top + window.scrollY;
          const headings = Array.from(bodyEl.querySelectorAll('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]'));
          const map = {};
          let sectionBaseTop = bodyStartTop;
          let currentPageOffset = 0;
          for (const h of headings) {
            const top = h.getBoundingClientRect().top + window.scrollY;
            if (h.classList.contains('ucs-chapter-break') && h.previousElementSibling) {
              const prevBottom = h.previousElementSibling.getBoundingClientRect().bottom + window.scrollY;
              const prevHeight = Math.max(1, prevBottom - sectionBaseTop);
              const prevPages = Math.max(1, Math.ceil(prevHeight / pageH));
              currentPageOffset += prevPages;
              sectionBaseTop = top;
            }
            const localPage = Math.floor(Math.max(0, top - sectionBaseTop) / pageH) + 1;
            map[h.id] = frontPages + currentPageOffset + localPage;
          }
          return map;
        })()
      `)) as Record<string, number>;
      return result && typeof result === 'object' ? result : {};
    } catch {
      return {};
    } finally {
      if (!measureWin.isDestroyed()) {
        measureWin.destroy();
      }
    }
  }

  async renderHtmlToPdf(options: {
    html: string;
    outputPath: string;
    pageWidthInches: number;
    pageHeightInches: number;
    marginTopMm?: number;
    marginBottomMm?: number;
    marginInsideMm?: number;
    marginOutsideMm?: number;
  }): Promise<{ byteSize: number; validator: string }> {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-pdf-render-'));
    const tempHtmlPath = path.join(tempDir, 'edition.html');
    fs.writeFileSync(tempHtmlPath, options.html, 'utf8');

    const partition = ensurePdfRenderPartition();
    const hasToc = options.html.includes('class="ucs-toc"') && options.html.includes('href="#');

    const pdfWin = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        javascript: false,
      },
    });
    pdfWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    pdfWin.webContents.on('will-navigate', (event) => {
      event.preventDefault();
    });

    const printOptions: Electron.PrintToPDFOptions = {
      printBackground: true,
      preferCSSPageSize: true,
      pageSize: {
        width: options.pageWidthInches,
        height: options.pageHeightInches,
      },
    };

    try {
      await pdfWin.loadFile(tempHtmlPath);
      let pdfBuf = await pdfWin.webContents.printToPDF(printOptions);

      if (hasToc) {
        let pageMap = extractTocPageNumbersFromPdf(pdfBuf);
        if (Object.keys(pageMap).length === 0) {
          pageMap = await this.measureTocPageNumbers({
            tempHtmlPath,
            pageWidthInches: options.pageWidthInches,
            pageHeightInches: options.pageHeightInches,
            marginTopMm: options.marginTopMm,
            marginBottomMm: options.marginBottomMm,
            marginInsideMm: options.marginInsideMm,
            marginOutsideMm: options.marginOutsideMm,
          });
        }
        if (Object.keys(pageMap).length > 0) {
          const pass2Html = injectTocPageNumbers(options.html, pageMap);
          fs.writeFileSync(tempHtmlPath, pass2Html, 'utf8');
          await pdfWin.loadFile(tempHtmlPath);
          pdfBuf = await pdfWin.webContents.printToPDF(printOptions);

          // Stabilize if injecting TOC page numbers altered frontmatter pagination
          const verifiedMap = extractTocPageNumbersFromPdf(pdfBuf);
          const changed =
            Object.keys(verifiedMap).length > 0 &&
            Object.keys(verifiedMap).some((id) => verifiedMap[id] !== pageMap[id]);
          if (changed) {
            const pass3Html = injectTocPageNumbers(options.html, verifiedMap);
            fs.writeFileSync(tempHtmlPath, pass3Html, 'utf8');
            await pdfWin.loadFile(tempHtmlPath);
            pdfBuf = await pdfWin.webContents.printToPDF(printOptions);
          }
        }
      }

      fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });
      const tmpDest = `${options.outputPath}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmpDest, pdfBuf);
      fs.renameSync(tmpDest, options.outputPath);
      return {
        byteSize: pdfBuf.length,
        validator: 'Electron Chromium Two-Pass Print-to-PDF (ADR-006)',
      };
    } finally {
      if (!pdfWin.isDestroyed()) {
        pdfWin.destroy();
      }
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
}

class ElectronSvgRasterizer implements SvgRasterizerPort {
  async rasterizeSvgToPng(
    svgData: Buffer,
    width?: number | null,
    height?: number | null,
  ): Promise<{ data: Buffer; width: number; height: number } | null> {
    const targetW = Math.max(120, Math.min(1600, Math.round(width ?? 600)));
    const targetH = Math.max(120, Math.min(2000, Math.round(height ?? 800)));
    const partition = ensurePdfRenderPartition();
    const win = new BrowserWindow({
      show: false,
      width: targetW,
      height: targetH,
      useContentSize: true,
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        javascript: false,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-svg-png-'));
    try {
      const dataUrl = `data:image/svg+xml;base64,${svgData.toString('base64')}`;
      const htmlPath = path.join(tempDir, 'svg.html');
      fs.writeFileSync(
        htmlPath,
        `<!DOCTYPE html><html><body style="margin:0;padding:0;overflow:hidden;background:#ffffff;"><img src="${dataUrl}" style="width:${targetW}px;height:${targetH}px;display:block;object-fit:contain;" /></body></html>`,
        'utf8',
      );
      await win.loadFile(htmlPath);
      const image = await win.webContents.capturePage({
        x: 0,
        y: 0,
        width: targetW,
        height: targetH,
      });
      return { data: image.toPNG(), width: targetW, height: targetH };
    } catch {
      return null;
    } finally {
      if (!win.isDestroyed()) {
        win.destroy();
      }
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
}

function broadcastEvent(event: DomainEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(IPC_CHANNEL_EVENT, event);
    }
  }
}

function emitMenuAction(action: string): void {
  const target = BrowserWindow.getFocusedWindow() ?? mainWindow;
  if (!target || target.isDestroyed()) return;
  const event: DomainEvent = {
    eventId: crypto.randomUUID(),
    type: 'MenuAction',
    aggregateId: 'desktop-shell',
    aggregateRevision: 0,
    timestamp: new Date().toISOString(),
    schemaVersion: IPC_SCHEMA_VERSION,
    correlationId: `menu-${action}`,
    payload: { action },
  };
  target.webContents.send(IPC_CHANNEL_EVENT, event);
}

interface PersistedWindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized?: boolean;
}

function loadPersistedWindowBounds(statePath: string): PersistedWindowBounds {
  const fallback: PersistedWindowBounds = { width: 1360, height: 860 };
  try {
    if (!fs.existsSync(statePath)) return fallback;
    const raw = JSON.parse(fs.readFileSync(statePath, 'utf8')) as Partial<PersistedWindowBounds>;
    const width =
      typeof raw.width === 'number' && Number.isFinite(raw.width)
        ? Math.max(920, Math.min(3840, Math.round(raw.width)))
        : fallback.width;
    const height =
      typeof raw.height === 'number' && Number.isFinite(raw.height)
        ? Math.max(620, Math.min(2400, Math.round(raw.height)))
        : fallback.height;

    const result: PersistedWindowBounds = {
      width,
      height,
      isMaximized: Boolean(raw.isMaximized),
    };

    if (
      typeof raw.x === 'number' &&
      typeof raw.y === 'number' &&
      Number.isFinite(raw.x) &&
      Number.isFinite(raw.y)
    ) {
      const displays = screen.getAllDisplays();
      const visible = displays.some((d) => {
        const b = d.workArea;
        return (
          raw.x! + width > b.x + 80 &&
          raw.x! < b.x + b.width - 80 &&
          raw.y! + height > b.y + 80 &&
          raw.y! < b.y + b.height - 80
        );
      });
      if (visible) {
        result.x = Math.round(raw.x);
        result.y = Math.round(raw.y);
      }
    }
    return result;
  } catch {
    return fallback;
  }
}

function savePersistedWindowBounds(statePath: string, win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    const payload: PersistedWindowBounds = {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      isMaximized,
    };
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // Non-fatal window bounds persistence failure
  }
}

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '..', '..', 'resources', 'icon.png'),
    path.join(process.resourcesPath ?? '', 'icon.png'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function installApplicationMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: APP_NAME,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              {
                label: 'Preferences…',
                accelerator: 'CmdOrCtrl+,',
                click: () => emitMenuAction('preferences'),
              },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Project…',
          accelerator: 'CmdOrCtrl+N',
          click: () => emitMenuAction('new-project'),
        },
        {
          label: 'New Document…',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => emitMenuAction('new-document'),
        },
        { type: 'separator' as const },
        {
          label: 'Close Tab',
          accelerator: 'CmdOrCtrl+W',
          click: () => emitMenuAction('close-tab'),
        },
        ...(isMac
          ? []
          : [
              { type: 'separator' as const },
              {
                label: 'Preferences…',
                accelerator: 'CmdOrCtrl+,',
                click: () => emitMenuAction('preferences'),
              },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' as const },
        { role: 'redo' as const },
        { type: 'separator' as const },
        { role: 'cut' as const },
        { role: 'copy' as const },
        { role: 'paste' as const },
        { role: 'selectAll' as const },
        { type: 'separator' as const },
        {
          label: 'Find & Replace…',
          accelerator: 'CmdOrCtrl+F',
          click: () => emitMenuAction('find'),
        },
      ],
    },
    {
      label: 'Format',
      submenu: [
        { label: 'Bold', click: () => emitMenuAction('format-bold') },
        { label: 'Italic', click: () => emitMenuAction('format-italic') },
        { label: 'Inline Code', click: () => emitMenuAction('format-code') },
        { type: 'separator' as const },
        { label: 'Heading 1', click: () => emitMenuAction('format-h1') },
        { label: 'Heading 2', click: () => emitMenuAction('format-h2') },
        { label: 'Paragraph', click: () => emitMenuAction('format-paragraph') },
        { type: 'separator' as const },
        { label: 'Bullet List', click: () => emitMenuAction('format-bullet') },
        { label: 'Numbered List', click: () => emitMenuAction('format-ordered') },
        { label: 'Blockquote', click: () => emitMenuAction('format-quote') },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Command Search…',
          accelerator: 'CmdOrCtrl+K',
          click: () => emitMenuAction('command-palette'),
        },
        { type: 'separator' as const },
        {
          label: 'Toggle Navigator',
          accelerator: 'CmdOrCtrl+Alt+B',
          click: () => emitMenuAction('toggle-left'),
        },
        {
          label: 'Toggle Inspector',
          accelerator: 'CmdOrCtrl+Alt+I',
          click: () => emitMenuAction('toggle-right'),
        },
        {
          label: 'Toggle Focus Mode',
          accelerator: 'CmdOrCtrl+Shift+F',
          click: () => emitMenuAction('toggle-focus'),
        },
        { type: 'separator' as const },
        { role: 'resetZoom' as const },
        { role: 'zoomIn' as const },
        { role: 'zoomOut' as const },
        { type: 'separator' as const },
        { role: 'togglefullscreen' as const },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' as const }, { role: 'zoom' as const }],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Interactive Studio Tour',
          click: () => emitMenuAction('tour'),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const LIGHT_WINDOW_BG = '#f7f4ee';
const DARK_WINDOW_BG = '#080615';
const LIGHT_HC_WINDOW_BG = '#ffffff';
const DARK_HC_WINDOW_BG = '#000000';

function resolveWindowBackgroundColor(theme: ThemePreference, highContrast = false): string {
  const isDark = theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors);
  if (highContrast) {
    return isDark ? DARK_HC_WINDOW_BG : LIGHT_HC_WINDOW_BG;
  }
  return isDark ? DARK_WINDOW_BG : LIGHT_WINDOW_BG;
}

function syncNativeTheme(theme: ThemePreference, highContrast = false): void {
  nativeTheme.themeSource = theme;
  const bg = resolveWindowBackgroundColor(theme, highContrast);
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.setBackgroundColor(bg);
    }
  }
}

function createMainWindow(
  initialTheme: ThemePreference = 'dark',
  initialHighContrast = false,
  windowStatePath?: string,
): BrowserWindow {
  const preloadPath = path.join(__dirname, '..', 'preload', 'index.cjs');
  const devServerUrl = process.env['UCS_DEV_SERVER_URL'];
  const devOrigin = devServerUrl ? new URL(devServerUrl).origin : undefined;
  const isMac = process.platform === 'darwin';
  const savedBounds = windowStatePath
    ? loadPersistedWindowBounds(windowStatePath)
    : { width: 1360, height: 860 };
  const iconPath = resolveAppIconPath();

  const win = new BrowserWindow({
    width: savedBounds.width,
    height: savedBounds.height,
    ...(typeof savedBounds.x === 'number' && typeof savedBounds.y === 'number'
      ? { x: savedBounds.x, y: savedBounds.y }
      : {}),
    minWidth: 920,
    minHeight: 620,
    title: APP_NAME,
    ...(iconPath ? { icon: iconPath } : {}),
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 14, y: 15 },
        }
      : {}),
    backgroundColor: resolveWindowBackgroundColor(initialTheme, initialHighContrast),
    show: false,
    webPreferences: getHardenedWebPreferences(preloadPath),
  });

  attachWindowSecurityGuards(win, devOrigin);

  win.webContents.on('context-menu', (_event, params) => {
    const template = buildContextMenuTemplate(params, win.webContents);
    if (template.length === 0) return;
    const menu = Menu.buildFromTemplate(template);
    menu.popup({ window: win });
  });

  if (windowStatePath) {
    let persistTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleSave = () => {
      if (persistTimer) clearTimeout(persistTimer);
      persistTimer = setTimeout(() => {
        savePersistedWindowBounds(windowStatePath, win);
      }, 250);
    };
    win.on('resize', scheduleSave);
    win.on('move', scheduleSave);
    win.on('close', () => {
      if (persistTimer) clearTimeout(persistTimer);
      savePersistedWindowBounds(windowStatePath, win);
    });
  }

  win.once('ready-to-show', () => {
    if (savedBounds.isMaximized) {
      win.maximize();
    }
    win.show();
  });

  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    const rendererIndex = path.join(__dirname, '..', 'renderer', 'index.html');
    void win.loadFile(rendererIndex);
  }

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
    // Release active project locks & DB handles if no studio windows remain open (e.g. macOS window close)
    if (BrowserWindow.getAllWindows().length === 0) {
      void appService?.closeAllProjects();
    }
  });

  return win;
}

async function bootstrap(): Promise<void> {
  const dirs = resolveDataDirectories();
  const logger = new LocalRedactedLogger(dirs.logDir);
  workspaceRepo = new SqliteWorkspaceRepository(dirs.workspaceDbPath, dirs.defaultWorkspaceDir);
  const dbFactory = new SqliteProjectDatabaseFactory();
  const packageStore = new FilesystemProjectPackageStore(dbFactory, APP_VERSION);
  const envProbe = new NodeEnvironmentProbe(getSqliteVersion);
  const picker = new ElectronDirectoryPicker();

  // Clean up any stale temporary packages from prior interrupted creations (§27.2)
  const prefs = workspaceRepo.getPreferences();
  const cleaned = cleanupIncompleteStagingPackages(prefs.defaultWorkspacePath);
  if (cleaned.length > 0) {
    logger.warn('startup.cleaned_incomplete_staging', { count: cleaned.length });
  }

  const pdfRenderer = new ElectronPdfRenderer();
  const svgRasterizer = new ElectronSvgRasterizer();
  const secretVault = new ElectronSecretVault(
    path.join(dirs.userDataDir, 'vault', 'byok-secrets.json'),
  );
  const aiProvider = new MainAiProviderAdapter();

  appService = new StudioApplicationService({
    workspaceRepo,
    packageStore,
    dbFactory,
    logger,
    directoryPicker: picker,
    environmentProbe: envProbe,
    pdfRenderer,
    svgRasterizer,
    secretVault,
    aiProvider,
    emitEvent: broadcastEvent,
  });

  const dispatcher = new CommandDispatcher(appService, logger);

  // Enforce strict Content Security Policy on all loaded documents (§9.1)
  const devServerUrl = process.env['UCS_DEV_SERVER_URL'];
  const devOrigin = devServerUrl ? new URL(devServerUrl).origin : undefined;
  const cspHeader = buildContentSecurityPolicy(devOrigin);

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [cspHeader],
      },
    });
  });

  // Single allowlisted IPC command channel validated by sender origin and Zod (§9.1, §36.1)
  ipcMain.handle(IPC_CHANNEL_COMMAND, async (event, rawRequest: unknown) => {
    const senderUrl = event.senderFrame?.url ?? '';
    if (!isAllowedAppUrl(senderUrl, devOrigin)) {
      logger.warn('ipc.sender_rejected', { event: 'untrusted_sender_frame' });
      return {
        requestId:
          typeof (rawRequest as { requestId?: unknown })?.requestId === 'string'
            ? (rawRequest as { requestId: string }).requestId
            : 'untrusted-sender',
        ok: false,
        correlationId: 'sender-guard',
        error: {
          code: 'PERMISSION_DENIED',
          message: 'IPC request rejected from untrusted renderer frame.',
          retryable: false,
        },
      };
    }
    const response = await dispatcher.dispatch(rawRequest);
    if (
      response.ok &&
      typeof (rawRequest as { command?: unknown })?.command === 'string' &&
      (rawRequest as { command: string }).command === 'workspace.updatePreferences' &&
      workspaceRepo
    ) {
      const updatedPrefs = workspaceRepo.getPreferences();
      syncNativeTheme(updatedPrefs.theme, updatedPrefs.highContrast);
    }
    return response;
  });

  syncNativeTheme(prefs.theme, prefs.highContrast);
  nativeTheme.on('updated', () => {
    if (!workspaceRepo) return;
    const currentPrefs = workspaceRepo.getPreferences();
    if (currentPrefs.theme === 'system') {
      const bg = resolveWindowBackgroundColor('system', currentPrefs.highContrast);
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.setBackgroundColor(bg);
        }
      }
    }
  });

  installApplicationMenu();
  const windowStatePath = path.join(dirs.userDataDir, 'workspace', 'window-state.json');
  mainWindow = createMainWindow(prefs.theme, prefs.highContrast, windowStatePath);
  logger.info('app.ready', { appVersion: APP_VERSION, platform: process.platform });
}

app.whenReady().then(() => {
  void bootstrap();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const currentPrefs = workspaceRepo?.getPreferences();
      const dirs = resolveDataDirectories();
      const windowStatePath = path.join(dirs.userDataDir, 'workspace', 'window-state.json');
      mainWindow = createMainWindow(
        currentPrefs?.theme ?? 'dark',
        currentPrefs?.highContrast ?? false,
        windowStatePath,
      );
    }
  });
});

let shuttingDown = false;
app.on('before-quit', (event) => {
  if (shuttingDown) return;
  shuttingDown = true;
  event.preventDefault();
  void (async () => {
    try {
      await appService?.closeAllProjects();
      workspaceRepo?.close();
    } finally {
      app.exit(0);
    }
  })();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
