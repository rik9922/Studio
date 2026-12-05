import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  APP_VERSION,
  IPC_SCHEMA_VERSION,
  type CommandResponse,
  type OpenedProject,
  type RecentProjectEntry,
} from '@ucs/contracts';
import {
  getSqliteVersion,
  LocalRedactedLogger,
  SqliteProjectDatabaseFactory,
  SqliteWorkspaceRepository,
} from '@ucs/persistence-sqlite';
import { FilesystemProjectPackageStore } from '@ucs/project-format';
import { CommandDispatcher, NodeEnvironmentProbe, StudioApplicationService } from '../src/index.js';

const tempDirs: string[] = [];

function createTestHarness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-app-'));
  tempDirs.push(root);

  const defaultProjectsDir = path.join(root, 'Projects');
  const workspaceDbPath = path.join(root, 'workspace', 'workspace.sqlite');
  const logDir = path.join(root, 'logs');

  const workspaceRepo = new SqliteWorkspaceRepository(workspaceDbPath, defaultProjectsDir);
  const dbFactory = new SqliteProjectDatabaseFactory();
  const packageStore = new FilesystemProjectPackageStore(dbFactory, APP_VERSION);
  const logger = new LocalRedactedLogger(logDir);
  const envProbe = new NodeEnvironmentProbe(getSqliteVersion);
  const events: unknown[] = [];

  const service = new StudioApplicationService({
    workspaceRepo,
    packageStore,
    dbFactory,
    logger,
    directoryPicker: {
      async pickDirectory() {
        return { cancelled: true, path: null };
      },
    },
    environmentProbe: envProbe,
    emitEvent: (evt) => events.push(evt),
  });

  const dispatcher = new CommandDispatcher(service, logger);

  const call = async <T = unknown>(command: string, payload: unknown = {}) =>
    (await dispatcher.dispatch({
      requestId: `req-${Math.random().toString(16).slice(2)}`,
      command,
      schemaVersion: IPC_SCHEMA_VERSION,
      payload,
    })) as CommandResponse<T>;

  return {
    root,
    defaultProjectsDir,
    service,
    workspaceRepo,
    dispatcher,
    events,
    call,
    async cleanup() {
      await service.closeAllProjects();
      workspaceRepo.close();
    },
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // ignore
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('@ucs/application — CommandDispatcher & StudioApplicationService', () => {
  it('enforces IPC envelope validation and explicit command allowlist (§9.1, §36.1)', async () => {
    const h = createTestHarness();
    try {
      const badEnvelope = await h.dispatcher.dispatch({ command: 'workspace.getState' });
      expect(badEnvelope.ok).toBe(false);
      if (!badEnvelope.ok) expect(badEnvelope.error.code).toBe('VALIDATION_ERROR');

      const disallowed = await h.call('system.exec', { cmd: 'whoami' });
      expect(disallowed.ok).toBe(false);
      if (!disallowed.ok) expect(disallowed.error.code).toBe('PERMISSION_DENIED');

      const invalidPayload = await h.call('project.create', {
        title: '   ',
        unexpectedExtraField: true,
      });
      expect(invalidPayload.ok).toBe(false);
      if (!invalidPayload.ok) expect(invalidPayload.error.code).toBe('VALIDATION_ERROR');

      // Theme preference updates via allowlisted IPC command (UCS-SHELL-009)
      const darkPref = await h.call<{ theme: string }>('workspace.updatePreferences', {
        theme: 'dark',
      });
      expect(darkPref.ok).toBe(true);
      if (darkPref.ok) expect(darkPref.result.theme).toBe('dark');

      const systemPref = await h.call<{ theme: string }>('workspace.updatePreferences', {
        theme: 'system',
      });
      expect(systemPref.ok).toBe(true);
      if (systemPref.ok) expect(systemPref.result.theme).toBe('system');

      const invalidTheme = await h.call('workspace.updatePreferences', {
        theme: 'neon-invalid',
      });
      expect(invalidTheme.ok).toBe(false);
      if (!invalidTheme.ok) expect(invalidTheme.error.code).toBe('VALIDATION_ERROR');
    } finally {
      await h.cleanup();
    }
  });

  it('executes full offline lifecycle: create (idempotent), documents, rename, duplicate, archive, relocate & reopen', async () => {
    const h = createTestHarness();
    try {
      // 1. Complete first-launch setup
      const setup = await h.call('workspace.completeSetup', {
        defaultWorkspacePath: h.defaultProjectsDir,
        tourCompleted: true,
      });
      expect(setup.ok).toBe(true);

      // 2. Create project with idempotency key (§36.3)
      const created1 = await h.call<OpenedProject>('project.create', {
        title: 'The Quiet Observatory',
        author: 'A. Writer',
        language: 'en',
        projectType: 'book',
        starterStructure: 'book-starter',
        idempotencyKey: 'create-key-1',
      });
      expect(created1.ok).toBe(true);
      if (!created1.ok) throw new Error('Expected create success');
      const projectId = created1.result.manifest.projectId;
      const originalPath = created1.result.packagePath;

      // Repeating same idempotency key returns identical project without duplicate folder
      const createdDupKey = await h.call<OpenedProject>('project.create', {
        title: 'The Quiet Observatory',
        language: 'en',
        projectType: 'book',
        starterStructure: 'book-starter',
        idempotencyKey: 'create-key-1',
      });
      expect(createdDupKey.ok).toBe(true);
      if (createdDupKey.ok) {
        expect(createdDupKey.result.manifest.projectId).toBe(projectId);
      }

      // 3. Create second document & section
      const doc2 = await h.call('document.create', {
        projectId,
        title: 'Field Notes',
        documentType: 'notes',
        language: 'en',
      });
      expect(doc2.ok).toBe(true);

      // 4. Rename project
      const renamed = await h.call<OpenedProject>('project.rename', {
        projectId,
        title: 'The Quiet Observatory — Revised',
      });
      expect(renamed.ok).toBe(true);
      if (renamed.ok) {
        expect(renamed.result.manifest.title).toBe('The Quiet Observatory — Revised');
      }

      // 5. Duplicate while currently open (WAL-safe online backup)
      const duplicated = await h.call<RecentProjectEntry>('project.duplicate', {
        projectId,
        newTitle: 'Observatory Backup Copy',
      });
      expect(duplicated.ok).toBe(true);
      if (!duplicated.ok) throw new Error('Expected duplicate success');
      expect(duplicated.result.projectId).not.toBe(projectId);
      expect(duplicated.result.documentCount).toBe(2);

      // 6. Archive & unarchive
      const archived = await h.call<RecentProjectEntry>('project.archive', {
        projectId,
        archived: true,
      });
      expect(archived.ok).toBe(true);
      if (archived.ok) expect(archived.result.archived).toBe(true);

      // 7. Close, relocate folder on disk, and reopen from new path (portability §27.5)
      const closed = await h.call('project.close', { projectId });
      expect(closed.ok).toBe(true);

      const relocatedDir = path.join(h.root, 'Relocated', 'Moved-Observatory');
      fs.mkdirSync(path.dirname(relocatedDir), { recursive: true });
      fs.renameSync(originalPath, relocatedDir);

      const reopened = await h.call<OpenedProject>('project.open', { projectPath: relocatedDir });
      expect(reopened.ok).toBe(true);
      if (reopened.ok) {
        expect(reopened.result.manifest.projectId).toBe(projectId);
        expect(reopened.result.documents).toHaveLength(2);
        expect(reopened.result.integrity.valid).toBe(true);
      }
    } finally {
      await h.cleanup();
    }
  });

  it('never leaves failed creations in Recents (§23.2)', async () => {
    if (process.platform === 'win32') return;
    const h = createTestHarness();
    try {
      const blockedDir = path.join(h.root, 'ReadOnlyDir');
      fs.mkdirSync(blockedDir, { recursive: true });
      fs.chmodSync(blockedDir, 0o500);

      const res = await h.call('project.create', {
        title: 'Should Fail Cleanly',
        parentDirectory: blockedDir,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('PERMISSION_DENIED');

      const recents = await h.call<RecentProjectEntry[]>('workspace.listRecents', {});
      expect(recents.ok).toBe(true);
      if (recents.ok) expect(recents.result).toEqual([]);
    } finally {
      await h.cleanup();
    }
  });

  it('opens future minimumReaderVersion projects read-only and rejects unknown major format versions (§37.3)', async () => {
    const h = createTestHarness();
    try {
      const created = await h.call<OpenedProject>('project.create', {
        title: 'Compat Project',
        starterStructure: 'book-starter',
      });
      expect(created.ok).toBe(true);
      if (!created.ok) throw new Error('create failed');
      const pkgPath = created.result.packagePath;
      const projectId = created.result.manifest.projectId;
      await h.call('project.close', { projectId });

      // Bump minimumReaderVersion to future 0.9.0 -> must open read-only
      const manifestPath = path.join(pkgPath, 'project.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest.minimumReaderVersion = '0.9.0';
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

      const openedRo = await h.call<OpenedProject>('project.open', { projectPath: pkgPath });
      expect(openedRo.ok).toBe(true);
      if (openedRo.ok) {
        expect(openedRo.result.readOnly).toBe(true);
        expect(openedRo.result.compatibilityMode).toBe('read-only');
      }

      const blockedWrite = await h.call('project.rename', { projectId, title: 'Illegal Rename' });
      expect(blockedWrite.ok).toBe(false);
      if (!blockedWrite.ok) expect(blockedWrite.error.code).toBe('PERMISSION_DENIED');

      await h.call('project.close', { projectId });

      // Bump formatVersion major to 2.0.0 -> must reject with SCHEMA_UNSUPPORTED
      manifest.formatVersion = '2.0.0';
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

      const rejected = await h.call('project.open', { projectPath: pkgPath });
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) expect(rejected.error.code).toBe('SCHEMA_UNSUPPORTED');
    } finally {
      await h.cleanup();
    }
  });

  it('refuses to open missing, truncated, or corrupted project.sqlite without destroying evidence or leaking locks (§27.4)', async () => {
    const h = createTestHarness();
    try {
      const created = await h.call<OpenedProject>('project.create', {
        title: 'Fault Injection Book',
        starterStructure: 'book-starter',
      });
      expect(created.ok).toBe(true);
      if (!created.ok) throw new Error('create failed');
      const pkgPath = created.result.packagePath;
      const projectId = created.result.manifest.projectId;
      const dbPath = path.join(pkgPath, 'database', 'project.sqlite');
      await h.call('project.close', { projectId });

      // 1. Missing database file must fail with SCHEMA_UNSUPPORTED and NOT recreate empty DB
      fs.rmSync(dbPath, { force: true });
      const missingRes = await h.call('project.open', { projectPath: pkgPath });
      expect(missingRes.ok).toBe(false);
      if (!missingRes.ok) expect(missingRes.error.code).toBe('SCHEMA_UNSUPPORTED');
      expect(fs.existsSync(dbPath)).toBe(false);
      expect(fs.existsSync(path.join(pkgPath, '.project.lock'))).toBe(false);

      // 2. Truncated 0-byte DB must fail and remain 0 bytes (not overwritten with empty schema)
      fs.writeFileSync(dbPath, '');
      const emptyRes = await h.call('project.open', { projectPath: pkgPath });
      expect(emptyRes.ok).toBe(false);
      if (!emptyRes.ok) expect(emptyRes.error.code).toBe('SCHEMA_UNSUPPORTED');
      expect(fs.statSync(dbPath).size).toBe(0);
      expect(fs.existsSync(path.join(pkgPath, '.project.lock'))).toBe(false);

      // 3. Corrupted bytes must fail with actionable SCHEMA_UNSUPPORTED
      fs.writeFileSync(dbPath, 'CORRUPTED BYTES');
      const corruptRes = await h.call('project.open', { projectPath: pkgPath });
      expect(corruptRes.ok).toBe(false);
      if (!corruptRes.ok) expect(corruptRes.error.code).toBe('SCHEMA_UNSUPPORTED');
      expect(fs.readFileSync(dbPath, 'utf8')).toBe('CORRUPTED BYTES');
      expect(fs.existsSync(path.join(pkgPath, '.project.lock'))).toBe(false);
    } finally {
      await h.cleanup();
    }
  });

  it('deduplicates concurrent project.create calls sharing an idempotencyKey and guards closed-project lock/session hygiene', async () => {
    const h = createTestHarness();
    try {
      // Concurrent create with same idempotencyKey -> single package created
      const [r1, r2] = await Promise.all([
        h.call<OpenedProject>('project.create', {
          title: 'Concurrent Idempotent Book',
          starterStructure: 'book-starter',
          idempotencyKey: 'concurrent-idem-1',
        }),
        h.call<OpenedProject>('project.create', {
          title: 'Concurrent Idempotent Book',
          starterStructure: 'book-starter',
          idempotencyKey: 'concurrent-idem-1',
        }),
      ]);
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      if (!r1.ok || !r2.ok) throw new Error('expected concurrent create success');
      expect(r1.result.manifest.projectId).toBe(r2.result.manifest.projectId);
      expect(fs.readdirSync(h.defaultProjectsDir)).toHaveLength(1);

      const pkgPath = r1.result.packagePath;
      const projectId = r1.result.manifest.projectId;
      await h.call('project.close', { projectId });

      // Simulate another active process holding the lock -> archive on closed project must fail with PROJECT_LOCKED
      fs.writeFileSync(
        path.join(pkgPath, '.project.lock'),
        JSON.stringify({
          pid: process.pid,
          actorId: 'other-studio-window',
          acquiredAt: new Date().toISOString(),
        }),
      );
      const lockedArchive = await h.call('project.archive', { projectId, archived: true });
      expect(lockedArchive.ok).toBe(false);
      if (!lockedArchive.ok) expect(lockedArchive.error.code).toBe('PROJECT_LOCKED');
      fs.rmSync(path.join(pkgPath, '.project.lock'), { force: true });

      // Closed read-only project rename must fail AND close its temporary session cleanly
      const manifestPath = path.join(pkgPath, 'project.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest.minimumReaderVersion = '0.9.0';
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

      const roRename = await h.call('project.rename', { projectId, title: 'Blocked' });
      expect(roRename.ok).toBe(false);
      if (!roRename.ok) expect(roRename.error.code).toBe('PERMISSION_DENIED');

      // Calling project.close afterwards confirms no leaked active session remained open
      const closeAfter = await h.call<{ closed: boolean }>('project.close', { projectId });
      expect(closeAfter.ok).toBe(true);
      if (closeAfter.ok) expect(closeAfter.result.closed).toBe(false);
    } finally {
      await h.cleanup();
    }
  });
});
