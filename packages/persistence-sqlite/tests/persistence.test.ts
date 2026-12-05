import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createInitialManifest, generateUuidV7 } from '@ucs/domain';
import {
  getSqliteVersion,
  LocalRedactedLogger,
  SqliteProjectDatabaseFactory,
  SqliteWorkspaceRepository,
} from '../src/index.js';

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

describe('@ucs/persistence-sqlite', () => {
  it('reports native SQLite version via node:sqlite', () => {
    expect(getSqliteVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('persists workspace preferences, layout, and recents across restarts', () => {
    const dir = makeTempDir('ucs-ws-db-');
    const dbPath = path.join(dir, 'workspace.sqlite');
    const defaultProjects = path.join(dir, 'Projects');

    const repo1 = new SqliteWorkspaceRepository(dbPath, defaultProjects);
    const initialPrefs = repo1.getPreferences();
    expect(initialPrefs.setupComplete).toBe(false);
    expect(initialPrefs.theme).toBe('light');

    repo1.savePreferences({ setupComplete: true, theme: 'dark', highContrast: true });
    repo1.saveLayout({
      leftPanelOpen: false,
      leftPanelWidth: 310,
      rightPanelOpen: true,
      rightPanelWidth: 340,
      focusMode: true,
      activeNavSection: 'package',
      openTabIds: ['overview'],
      activeTabId: 'overview',
    });

    const projectDir = path.join(defaultProjects, 'Novel');
    fs.mkdirSync(projectDir, { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'project.json'), '{}');

    const now = new Date().toISOString();
    repo1.upsertRecent({
      projectId: 'proj-1',
      title: 'Novel',
      projectType: 'book',
      packagePath: projectDir,
      archived: false,
      documentCount: 2,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
    });
    repo1.close();

    // Reopen fresh handle to verify durability
    const repo2 = new SqliteWorkspaceRepository(dbPath, defaultProjects);
    expect(repo2.getPreferences().setupComplete).toBe(true);
    expect(repo2.getPreferences().theme).toBe('dark');
    expect(repo2.getPreferences().highContrast).toBe(true);

    // Verify system & light theme round-trip persistence (UCS-SHELL-009)
    expect(repo2.savePreferences({ theme: 'system' }).theme).toBe('system');
    expect(repo2.getPreferences().theme).toBe('system');
    expect(repo2.savePreferences({ theme: 'light' }).theme).toBe('light');
    expect(repo2.getPreferences().theme).toBe('light');
    expect(repo2.getLayout().leftPanelWidth).toBe(310);
    expect(repo2.getLayout().focusMode).toBe(true);
    expect(repo2.listRecents()[0]?.existsOnDisk).toBe(true);

    // Delete project.json and verify existsOnDisk accurately updates
    fs.rmSync(path.join(projectDir, 'project.json'));
    expect(repo2.listRecents()[0]?.existsOnDisk).toBe(false);

    const reset = repo2.resetLayout();
    expect(reset.leftPanelOpen).toBe(true);
    expect(reset.focusMode).toBe(false);
    repo2.close();

    // Direct raw-SQL corruption of workspace_preferences.theme recovers safely to 'light' (§34.1)
    const rawDb = new DatabaseSync(dbPath);
    rawDb
      .prepare("UPDATE workspace_preferences SET value = 'corrupted-theme' WHERE key = 'theme'")
      .run();
    rawDb.close();

    const repo3 = new SqliteWorkspaceRepository(dbPath, defaultProjects);
    expect(repo3.getPreferences().theme).toBe('light');
    repo3.close();
  });

  it('initializes §7.1 SQLite schema, supports document/section CRUD, read-only guard, and online WAL backup()', async () => {
    const dir = makeTempDir('ucs-proj-db-');
    const dbPath = path.join(dir, 'project.sqlite');
    const factory = new SqliteProjectDatabaseFactory();
    const manifest = createInitialManifest({
      projectId: generateUuidV7(),
      title: 'Chronicle',
      language: 'en',
      projectType: 'book',
      nowIso: new Date().toISOString(),
    });

    factory.initializeProjectDatabase(dbPath, manifest, 'book-starter');
    const handle = factory.openProjectDatabase(dbPath);
    expect(handle.checkIntegrity().ok).toBe(true);

    const docs = handle.listDocuments();
    expect(docs).toHaveLength(1);
    expect(docs[0]?.sections).toHaveLength(1);
    expect(docs[0]?.sections[0]?.title).toBe('Chapter 1');

    const secondDoc = handle.createDocument({
      id: generateUuidV7(),
      projectId: manifest.projectId,
      title: 'Appendix',
      documentType: 'backmatter',
      language: 'en',
      nowIso: new Date().toISOString(),
    });
    const sec = handle.createSection({
      id: generateUuidV7(),
      documentId: secondDoc.id,
      title: 'Glossary',
      kind: 'backmatter',
    });
    expect(sec.position).toBe(0);

    // Online WAL backup while DB is open with active WAL writes
    const backupPath = path.join(dir, 'backup.sqlite');
    await handle.backupTo(backupPath);
    handle.close();

    // Verify backup in read-only mode
    const ro = factory.openProjectDatabase(backupPath, { readOnly: true });
    expect(ro.checkIntegrity().ok).toBe(true);
    expect(ro.listDocuments()).toHaveLength(2);
    expect(() => ro.setProjectMeta('title', 'Illegal Write')).toThrow();
    ro.close();
  });

  it('redacts sensitive fields, titles, paths, and arrays in local diagnostics logger (§9.4)', () => {
    const dir = makeTempDir('ucs-logs-');
    const logger = new LocalRedactedLogger(dir);
    logger.info('test.event', {
      correlationId: 'corr-1',
      content: 'SECRET MANUSCRIPT TEXT',
      title: 'Private Novel Title',
      author: 'Jane Doe',
      packagePath: '/Users/alice/Documents/SecretBook',
      token: 'super-secret-token',
      nestedList: [{ sourceName: 'confidential.docx', safeItem: 'ok' }],
      safeField: 'visible',
    });

    const rawFile = fs.readFileSync(path.join(dir, 'studio.log.jsonl'), 'utf8');
    expect(rawFile).not.toContain('SECRET MANUSCRIPT TEXT');
    expect(rawFile).not.toContain('Private Novel Title');
    expect(rawFile).not.toContain('Jane Doe');
    expect(rawFile).not.toContain('/Users/alice/Documents/SecretBook');
    expect(rawFile).not.toContain('super-secret-token');
    expect(rawFile).not.toContain('confidential.docx');
    expect(rawFile).toContain('[REDACTED]');
    expect(rawFile).toContain('visible');
    expect(rawFile).toContain('ok');

    const summary = logger.getDiagnosticsSummary();
    expect(summary.recentEvents).toHaveLength(1);
    expect(summary.logDirectory).not.toContain(os.homedir());
  });

  it('rejects corrupted or truncated SQLite database files cleanly with StudioError', () => {
    const dir = makeTempDir('ucs-corrupt-db-');
    const factory = new SqliteProjectDatabaseFactory();

    const garbagePath = path.join(dir, 'garbage.sqlite');
    fs.writeFileSync(garbagePath, 'NOT A VALID SQLITE DATABASE');
    expect(() => factory.openProjectDatabase(garbagePath, { readOnly: true })).toThrow(
      /corrupted or invalid/i,
    );

    const emptyPath = path.join(dir, 'empty.sqlite');
    fs.writeFileSync(emptyPath, '');
    expect(() => factory.openProjectDatabase(emptyPath, { readOnly: true })).toThrow(
      /corrupted or invalid/i,
    );
  });
});
