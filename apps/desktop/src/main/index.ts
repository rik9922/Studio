import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, session } from 'electron';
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
  type DomainEvent,
  type PickDirectoryResult,
  type PickFileResult,
  type PickSavePathResult,
  type ThemePreference,
} from '@ucs/contracts';
import type { DirectoryPickerPort, PdfRendererPort } from '@ucs/domain';
import {
  getSqliteVersion,
  LocalRedactedLogger,
  SqliteProjectDatabaseFactory,
  SqliteWorkspaceRepository,
} from '@ucs/persistence-sqlite';
import {
  cleanupIncompleteStagingPackages,
  FilesystemProjectPackageStore,
} from '@ucs/project-format';
import {
  attachWindowSecurityGuards,
  buildContentSecurityPolicy,
  getHardenedWebPreferences,
  isAllowedAppUrl,
} from './security.js';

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

class ElectronPdfRenderer implements PdfRendererPort {
  async renderHtmlToPdf(options: {
    html: string;
    outputPath: string;
    pageWidthInches: number;
    pageHeightInches: number;
  }): Promise<{ byteSize: number; validator: string }> {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-pdf-render-'));
    const tempHtmlPath = path.join(tempDir, 'edition.html');
    fs.writeFileSync(tempHtmlPath, options.html, 'utf8');

    const pdfWin = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        javascript: false,
      },
    });

    try {
      await pdfWin.loadFile(tempHtmlPath);
      const pdfBuf = await pdfWin.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        pageSize: {
          width: options.pageWidthInches,
          height: options.pageHeightInches,
        },
      });
      fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });
      const tmpDest = `${options.outputPath}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmpDest, pdfBuf);
      fs.renameSync(tmpDest, options.outputPath);
      return {
        byteSize: pdfBuf.length,
        validator: 'Electron Chromium Print-to-PDF (ADR-006)',
      };
    } finally {
      if (!pdfWin.isDestroyed()) {
        pdfWin.destroy();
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
      submenu: [isMac ? { role: 'close' as const } : { role: 'quit' as const }],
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
      ],
    },
    {
      label: 'View',
      submenu: [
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
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const LIGHT_WINDOW_BG = '#f7f4ee';
const DARK_WINDOW_BG = '#111318';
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
  initialTheme: ThemePreference = 'light',
  initialHighContrast = false,
): BrowserWindow {
  const preloadPath = path.join(__dirname, '..', 'preload', 'index.cjs');
  const devServerUrl = process.env['UCS_DEV_SERVER_URL'];
  const devOrigin = devServerUrl ? new URL(devServerUrl).origin : undefined;

  const win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 920,
    minHeight: 620,
    title: APP_NAME,
    backgroundColor: resolveWindowBackgroundColor(initialTheme, initialHighContrast),
    show: false,
    webPreferences: getHardenedWebPreferences(preloadPath),
  });

  attachWindowSecurityGuards(win, devOrigin);

  win.once('ready-to-show', () => {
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

  appService = new StudioApplicationService({
    workspaceRepo,
    packageStore,
    dbFactory,
    logger,
    directoryPicker: picker,
    environmentProbe: envProbe,
    pdfRenderer,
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
  mainWindow = createMainWindow(prefs.theme, prefs.highContrast);
  logger.info('app.ready', { appVersion: APP_VERSION, platform: process.platform });
}

app.whenReady().then(() => {
  void bootstrap();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const currentPrefs = workspaceRepo?.getPreferences();
      mainWindow = createMainWindow(
        currentPrefs?.theme ?? 'light',
        currentPrefs?.highContrast ?? false,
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
