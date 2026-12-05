import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_VERSION, type ManuscriptDocument } from '@ucs/contracts';
import {
  computeBook3DGeometry,
  computeSlidingTextureWindow,
  validateExtensionManifest,
  type DirectoryPickerPort,
} from '@ucs/domain';
import {
  LocalRedactedLogger,
  SqliteProjectDatabaseFactory,
  SqliteWorkspaceRepository,
} from '@ucs/persistence-sqlite';
import { FilesystemProjectPackageStore } from '@ucs/project-format';
import { CommandDispatcher } from '../src/dispatcher.js';
import { NodeEnvironmentProbe } from '../src/environment-probe.js';
import { StudioApplicationService } from '../src/studio-service.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function createHarness() {
  const root = makeTempDir('ucs-m9-m11-');
  const workspaceDir = path.join(root, 'Projects');
  fs.mkdirSync(workspaceDir, { recursive: true });

  const workspaceRepo = new SqliteWorkspaceRepository(
    path.join(root, 'workspace.sqlite'),
    workspaceDir,
  );
  const dbFactory = new SqliteProjectDatabaseFactory();
  const packageStore = new FilesystemProjectPackageStore(dbFactory, APP_VERSION);
  const logger = new LocalRedactedLogger(path.join(root, 'logs'));
  const picker: DirectoryPickerPort = {
    async pickDirectory() {
      return { cancelled: true, path: null };
    },
  };

  const service = new StudioApplicationService({
    workspaceRepo,
    packageStore,
    dbFactory,
    logger,
    directoryPicker: picker,
    environmentProbe: new NodeEnvironmentProbe(() => '3.54.1'),
  });
  const dispatcher = new CommandDispatcher(service, logger);

  const invoke = async <T = unknown>(command: string, payload: unknown): Promise<T> => {
    const res = await dispatcher.dispatch({
      requestId: `req-${Math.random().toString(16).slice(2)}`,
      command,
      schemaVersion: 1,
      payload,
    });
    if (!res.ok) {
      throw new Error(`${res.error.code}: ${res.error.message}`);
    }
    return res.result as T;
  };

  return { root, workspaceDir, service, workspaceRepo, invoke };
}

describe('M9 3D Preview, M10 Extension Manager, and M11 Optional Local-First Sync', () => {
  it('computes 3D book dimensions and bounded sliding texture windows accurately (M9)', () => {
    const geom = computeBook3DGeometry({
      widthMm: 152.4,
      heightMm: 228.6,
      pageCount: 200,
    });
    expect(geom.coverWidthMm).toBe(155.4);
    expect(geom.coverHeightMm).toBe(234.6);
    expect(geom.spineWidthMm).toBeGreaterThan(10);
    expect(geom.totalSpreads).toBe(100);

    const win = computeSlidingTextureWindow(10, 20, 6);
    expect(win.keep).toHaveLength(6);
    expect(win.keep).toContain(10);
    expect(win.evict).toHaveLength(14);
    expect(win.evict).not.toContain(10);
  });

  it('validates extension manifests, enforces explicit permission approvals, and persists install/toggle/uninstall (M10)', async () => {
    const badPathValidation = validateExtensionManifest({
      id: 'bad.plugin',
      name: 'Bad Plugin',
      version: '1.0.0',
      apiVersion: '1.0',
      description: 'Tries path traversal',
      author: 'Tester',
      entryPoint: '../../etc/passwd',
      permissions: ['read-manuscript'],
      capabilities: [],
    });
    expect(badPathValidation.valid).toBe(false);

    const { root, service, workspaceRepo, invoke } = createHarness();
    try {
      const extDir = path.join(root, 'sample-plugin');
      fs.mkdirSync(extDir, { recursive: true });
      fs.writeFileSync(path.join(extDir, 'index.js'), 'export const activate = () => {};\n');
      fs.writeFileSync(
        path.join(extDir, 'manifest.json'),
        JSON.stringify({
          id: 'studio.glossary-helper',
          name: 'Glossary Helper',
          version: '1.2.0',
          apiVersion: '1.0',
          description: 'Offline glossary index builder.',
          author: 'UCS Community',
          entryPoint: 'index.js',
          permissions: ['read-manuscript', 'write-annotations'],
          capabilities: ['glossary'],
        }),
      );

      const inspected = await invoke<{
        valid: boolean;
        riskLevel: string;
        entrySha256: string | null;
      }>('extensions.inspectPackage', { packagePath: extDir });
      expect(inspected.valid).toBe(true);
      expect(inspected.riskLevel).toBe('medium');
      expect(inspected.entrySha256).toHaveLength(64);

      // Installing without approving all requested permissions must be rejected
      await expect(
        invoke('extensions.installLocal', {
          packagePath: extDir,
          approvedPermissions: ['read-manuscript'],
        }),
      ).rejects.toThrow(/PERMISSION_DENIED/);

      const installed = await invoke<{ id: string; enabled: boolean }>('extensions.installLocal', {
        packagePath: extDir,
        approvedPermissions: ['read-manuscript', 'write-annotations'],
      });
      expect(installed.id).toBe('studio.glossary-helper');
      expect(installed.enabled).toBe(true);

      const disabled = await invoke<{ enabled: boolean }>('extensions.setEnabled', {
        extensionId: 'studio.glossary-helper',
        enabled: false,
      });
      expect(disabled.enabled).toBe(false);

      const list = await invoke<Array<{ id: string }>>('extensions.list', {});
      expect(list.map((e) => e.id)).toContain('studio.glossary-helper');

      const removed = await invoke<{ uninstalled: boolean }>('extensions.uninstall', {
        extensionId: 'studio.glossary-helper',
      });
      expect(removed.uninstalled).toBe(true);
      expect(await invoke<Array<unknown>>('extensions.list', {})).toEqual([]);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('keeps offline-only non-blocking, detects divergent peer sync conflicts, resolves conflicts cleanly, and exports audit log (M11)', async () => {
    const { root, workspaceDir, service, workspaceRepo, invoke } = createHarness();
    try {
      const created = await invoke<{
        manifest: { projectId: string };
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'Collaborative Book',
        projectType: 'book',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;
      const docId = created.documents[0]!.id;

      // Default offline-only sync returns clean skip
      const offlineRes = await invoke<{ offlineSkipped: boolean }>('sync.runNow', { projectId });
      expect(offlineRes.offlineSkipped).toBe(true);

      // Save initial local content & configure local-folder-sync
      const syncFolder = path.join(root, 'SharedSync');
      const v1Doc: ManuscriptDocument = {
        schemaVersion: 1,
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Shared baseline draft.' }] },
        ],
      };
      await invoke('document.saveContent', { projectId, documentId: docId, document: v1Doc });

      await invoke('sync.configure', {
        projectId,
        mode: 'local-folder-sync',
        targetLocation: syncFolder,
        autoSyncOnSave: true,
      });

      const firstSync = await invoke<{ pushedDocuments: number; conflictsDetected: number }>(
        'sync.runNow',
        { projectId },
      );
      expect(firstSync.pushedDocuments).toBe(1);
      expect(firstSync.conflictsDetected).toBe(0);

      // Simulate concurrent peer edit + local edit after lastSyncedAt
      const peerPath = path.join(syncFolder, projectId, `${docId}.sync.json`);
      const futureIso = new Date(Date.now() + 60_000).toISOString();
      const peerDoc: ManuscriptDocument = {
        schemaVersion: 1,
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Peer collaborator edit.' }] },
        ],
      };
      fs.writeFileSync(
        peerPath,
        JSON.stringify({
          projectId,
          documentId: docId,
          title: 'Collaborative Book',
          updatedAt: futureIso,
          actorId: 'remote-editor-2',
          plainText: 'Peer collaborator edit.',
          document: peerDoc,
        }),
      );

      const localEdit: ManuscriptDocument = {
        schemaVersion: 1,
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Author local edit.' }] }],
      };
      await invoke('document.saveContent', { projectId, documentId: docId, document: localEdit });

      const conflictSync = await invoke<{ conflictsDetected: number }>('sync.runNow', {
        projectId,
      });
      expect(conflictSync.conflictsDetected).toBe(1);

      const conflicts = await invoke<Array<{ id: string; status: string }>>('sync.listConflicts', {
        projectId,
      });
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0]!.status).toBe('open');

      // Resolve via manual-merge and verify manuscript + revision + audit log
      const resolved = await invoke<{
        conflict: { status: string };
        updatedDocument?: { document: ManuscriptDocument };
      }>('sync.resolveConflict', {
        projectId,
        conflictId: conflicts[0]!.id,
        resolution: 'manual-merge',
        mergedText: 'Merged author + collaborator sentence.',
      });
      expect(resolved.conflict.status).toBe('resolved-merged');
      expect(JSON.stringify(resolved.updatedDocument?.document)).toContain(
        'Merged author + collaborator sentence.',
      );

      const audit = await invoke<{ auditPath: string; conflictCount: number }>(
        'sync.exportAuditLog',
        { projectId },
      );
      expect(audit.conflictCount).toBe(1);
      expect(fs.existsSync(audit.auditPath)).toBe(true);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });
});
