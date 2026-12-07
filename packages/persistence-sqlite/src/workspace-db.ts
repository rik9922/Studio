import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  AiConnectorConfigSchema,
  StudioError,
  ThemePreferenceSchema,
  WorkspaceLayoutSchema,
  WorkspacePreferencesSchema,
  WritingRitualsStateSchema,
  type AiConnectorConfig,
  type ExtensionManifest,
  type ExtensionPermission,
  type InstalledExtensionRecord,
  type ProjectType,
  type RecentProjectEntry,
  type SyncConfig,
  type SyncConflictRecord,
  type SyncConflictStatus,
  type SyncMode,
  type ThemePreference,
  type WorkspaceLayout,
  type WorkspacePreferences,
  type WritingRitualsState,
} from '@ucs/contracts';
import {
  createDefaultWorkspaceLayout,
  generateUuidV7,
  type WorkspaceRepository,
} from '@ucs/domain';
import { runMigrations, type SqliteMigration } from './project-db.js';

const WORKSPACE_MIGRATIONS: SqliteMigration[] = [
  {
    version: 1,
    id: '001_workspace_initial',
    description: 'Workspace metadata DB: preferences, recent projects, idempotency records (§27.1)',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS workspace_preferences (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS recent_projects (
          project_id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          project_type TEXT NOT NULL,
          package_path TEXT NOT NULL,
          archived INTEGER NOT NULL DEFAULT 0,
          document_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          last_opened_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_recent_projects_last_opened
          ON recent_projects(last_opened_at DESC);

        CREATE TABLE IF NOT EXISTS command_idempotency (
          idempotency_key TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 2,
    id: '002_extensions_and_sync',
    description: 'M10-M11 Extension registry and optional local-first sync configuration/conflicts',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS installed_extensions (
          id TEXT PRIMARY KEY,
          manifest_json TEXT NOT NULL,
          source_path TEXT NOT NULL,
          entry_sha256 TEXT NOT NULL,
          approved_permissions_json TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          installed_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS project_sync_configs (
          project_id TEXT PRIMARY KEY,
          mode TEXT NOT NULL,
          target_location TEXT,
          auto_sync_on_save INTEGER NOT NULL DEFAULT 0,
          last_synced_at TEXT,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS project_sync_conflicts (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          document_id TEXT NOT NULL,
          document_title TEXT NOT NULL,
          local_plain_text TEXT NOT NULL,
          remote_plain_text TEXT NOT NULL,
          local_updated_at TEXT NOT NULL,
          remote_updated_at TEXT NOT NULL,
          remote_actor TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          resolved_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_sync_conflicts_proj ON project_sync_conflicts(project_id, created_at DESC);
      `);
    },
  },
];

export class SqliteWorkspaceRepository implements WorkspaceRepository {
  private readonly db: DatabaseSync;
  private readonly defaultWorkspacePath: string;
  private closed = false;

  constructor(dbPath: string, defaultWorkspacePath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.defaultWorkspacePath = defaultWorkspacePath;
    this.db = new DatabaseSync(dbPath);
    try {
      this.db.exec('PRAGMA foreign_keys = ON;');
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA synchronous = FULL;');
      this.db.exec('PRAGMA busy_timeout = 5000;');
      runMigrations(this.db, WORKSPACE_MIGRATIONS);
      this.ensureDefaults();
    } catch (err) {
      this.closed = true;
      try {
        this.db.close();
      } catch {
        // ignore close error
      }
      throw err;
    }
  }

  private ensureDefaults(): void {
    const existing = this.readRawPreferences();
    if (!existing['actorId']) {
      this.writePref('actorId', generateUuidV7());
    }
    if (!existing['defaultWorkspacePath']) {
      this.writePref('defaultWorkspacePath', this.defaultWorkspacePath);
    }
    if (!existing['theme']) {
      this.writePref('theme', 'dark');
    }
    if (!existing['setupComplete']) {
      this.writePref('setupComplete', 'false');
    }
    if (!existing['tourCompleted']) {
      this.writePref('tourCompleted', 'false');
    }
    if (!existing['highContrast']) {
      this.writePref('highContrast', 'false');
    }
    if (!existing['reducedMotion']) {
      this.writePref('reducedMotion', 'false');
    }
  }

  private readRawPreferences(): Record<string, string> {
    const rows = this.db.prepare('SELECT key, value FROM workspace_preferences').all() as Array<{
      key: string;
      value: string;
    }>;
    const out: Record<string, string> = {};
    for (const row of rows) {
      out[row.key] = row.value;
    }
    return out;
  }

  private writePref(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO workspace_preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, value);
  }

  getPreferences(): WorkspacePreferences {
    const raw = this.readRawPreferences();
    const parsedTheme = ThemePreferenceSchema.safeParse(raw['theme']);
    const theme: ThemePreference = parsedTheme.success ? parsedTheme.data : 'dark';
    return WorkspacePreferencesSchema.parse({
      setupComplete: raw['setupComplete'] === 'true',
      tourCompleted: raw['tourCompleted'] === 'true',
      defaultWorkspacePath: raw['defaultWorkspacePath'] || this.defaultWorkspacePath,
      theme,
      highContrast: raw['highContrast'] === 'true',
      reducedMotion: raw['reducedMotion'] === 'true',
      actorId: raw['actorId'] || generateUuidV7(),
    });
  }

  savePreferences(patch: Partial<WorkspacePreferences>): WorkspacePreferences {
    const current = this.getPreferences();
    const parsedTheme =
      patch.theme !== undefined ? ThemePreferenceSchema.parse(patch.theme) : current.theme;
    const merged: WorkspacePreferences = {
      ...current,
      ...patch,
      theme: parsedTheme,
    };

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.writePref('setupComplete', String(merged.setupComplete));
      this.writePref('tourCompleted', String(merged.tourCompleted));
      this.writePref('defaultWorkspacePath', merged.defaultWorkspacePath);
      this.writePref('theme', merged.theme);
      this.writePref('highContrast', String(merged.highContrast));
      this.writePref('reducedMotion', String(merged.reducedMotion));
      this.writePref('actorId', merged.actorId);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return this.getPreferences();
  }

  getLayout(): WorkspaceLayout {
    const raw = this.readRawPreferences()['layoutJson'];
    if (!raw) {
      return createDefaultWorkspaceLayout();
    }
    try {
      return WorkspaceLayoutSchema.parse(JSON.parse(raw));
    } catch {
      return createDefaultWorkspaceLayout();
    }
  }

  saveLayout(layout: WorkspaceLayout): WorkspaceLayout {
    const validated = WorkspaceLayoutSchema.parse(layout);
    this.writePref('layoutJson', JSON.stringify(validated));
    return validated;
  }

  resetLayout(): WorkspaceLayout {
    const defaults = createDefaultWorkspaceLayout();
    this.writePref('layoutJson', JSON.stringify(defaults));
    return defaults;
  }

  getWritingRituals(): WritingRitualsState {
    const raw = this.readRawPreferences()['writingRitualsJson'];
    if (!raw) {
      return WritingRitualsStateSchema.parse({});
    }
    try {
      return WritingRitualsStateSchema.parse(JSON.parse(raw));
    } catch {
      return WritingRitualsStateSchema.parse({});
    }
  }

  saveWritingRituals(state: WritingRitualsState): WritingRitualsState {
    const validated = WritingRitualsStateSchema.parse(state);
    this.writePref('writingRitualsJson', JSON.stringify(validated));
    return validated;
  }

  getAiConnectorConfig(): AiConnectorConfig {
    const raw = this.readRawPreferences()['aiConnectorConfigJson'];
    if (!raw) {
      return AiConnectorConfigSchema.parse({});
    }
    try {
      return AiConnectorConfigSchema.parse(JSON.parse(raw));
    } catch {
      return AiConnectorConfigSchema.parse({});
    }
  }

  saveAiConnectorConfig(config: AiConnectorConfig): AiConnectorConfig {
    const validated = AiConnectorConfigSchema.parse(config);
    this.writePref('aiConnectorConfigJson', JSON.stringify(validated));
    return validated;
  }

  private readProjectCardMeta(packagePath: string): {
    existsOnDisk: boolean;
    subtitle?: string;
    author?: string;
    coverDataUrl?: string;
  } {
    const manifestPath = path.join(packagePath, 'project.json');
    if (!fs.existsSync(manifestPath)) {
      return { existsOnDisk: false };
    }
    try {
      const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
        subtitle?: unknown;
        author?: unknown;
        coverAssetId?: unknown;
        database?: { path?: unknown };
      };
      const subtitle =
        typeof raw.subtitle === 'string' && raw.subtitle.trim() ? raw.subtitle : undefined;
      const author = typeof raw.author === 'string' && raw.author.trim() ? raw.author : undefined;
      let coverDataUrl: string | undefined;

      let coverAssetId =
        typeof raw.coverAssetId === 'string' && raw.coverAssetId.trim()
          ? raw.coverAssetId.trim()
          : null;
      const pkgRoot = path.resolve(packagePath);
      const dbRel =
        typeof raw.database?.path === 'string' ? raw.database.path : 'database/project.sqlite';
      const dbPath = path.resolve(pkgRoot, dbRel);

      if (
        fs.existsSync(dbPath) &&
        (dbPath === pkgRoot || dbPath.startsWith(`${pkgRoot}${path.sep}`))
      ) {
        try {
          const ro = new DatabaseSync(dbPath, { readOnly: true });
          try {
            if (!coverAssetId) {
              const profileRows = ro
                .prepare('SELECT profile_json FROM edition_profiles ORDER BY updated_at DESC')
                .all() as Array<{ profile_json: string }>;
              for (const pr of profileRows) {
                try {
                  const cfg = JSON.parse(pr.profile_json) as { coverAssetId?: unknown };
                  if (typeof cfg.coverAssetId === 'string' && cfg.coverAssetId.trim()) {
                    coverAssetId = cfg.coverAssetId.trim();
                    break;
                  }
                } catch {
                  // ignore malformed profile JSON
                }
              }
            }
            if (coverAssetId) {
              const row = ro
                .prepare('SELECT relative_path, mime_type, byte_size FROM assets WHERE id = ?')
                .get(coverAssetId) as
                { relative_path: string; mime_type: string; byte_size: number } | undefined;
              if (row && row.mime_type.startsWith('image/') && row.byte_size <= 2 * 1024 * 1024) {
                const absImg = path.resolve(pkgRoot, row.relative_path);
                if (
                  absImg.startsWith(`${pkgRoot}${path.sep}`) &&
                  fs.existsSync(absImg) &&
                  fs.statSync(absImg).isFile()
                ) {
                  const bytes = fs.readFileSync(absImg);
                  coverDataUrl = `data:${row.mime_type};base64,${bytes.toString('base64')}`;
                }
              }
            }
          } finally {
            ro.close();
          }
        } catch {
          // Non-fatal: keep subtitle/author even if SQLite read fails
        }
      }
      return {
        existsOnDisk: true,
        ...(subtitle ? { subtitle } : {}),
        ...(author ? { author } : {}),
        ...(coverDataUrl ? { coverDataUrl } : {}),
      };
    } catch {
      return { existsOnDisk: true };
    }
  }

  listRecents(): RecentProjectEntry[] {
    const rows = this.db
      .prepare(
        `SELECT project_id, title, project_type, package_path, archived, document_count, created_at, updated_at, last_opened_at
         FROM recent_projects
         ORDER BY last_opened_at DESC`,
      )
      .all() as Array<{
      project_id: string;
      title: string;
      project_type: ProjectType;
      package_path: string;
      archived: number;
      document_count: number;
      created_at: string;
      updated_at: string;
      last_opened_at: string;
    }>;

    return rows.map((row) => {
      const cardMeta = this.readProjectCardMeta(row.package_path);
      return {
        projectId: row.project_id,
        title: row.title,
        projectType: row.project_type,
        packagePath: row.package_path,
        archived: row.archived === 1,
        documentCount: row.document_count,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        lastOpenedAt: row.last_opened_at,
        ...cardMeta,
      };
    });
  }

  getRecentById(projectId: string): RecentProjectEntry | null {
    const row = this.db
      .prepare(
        `SELECT project_id, title, project_type, package_path, archived, document_count, created_at, updated_at, last_opened_at
         FROM recent_projects
         WHERE project_id = ?`,
      )
      .get(projectId) as
      | {
          project_id: string;
          title: string;
          project_type: ProjectType;
          package_path: string;
          archived: number;
          document_count: number;
          created_at: string;
          updated_at: string;
          last_opened_at: string;
        }
      | undefined;

    if (!row) return null;
    const cardMeta = this.readProjectCardMeta(row.package_path);
    return {
      projectId: row.project_id,
      title: row.title,
      projectType: row.project_type,
      packagePath: row.package_path,
      archived: row.archived === 1,
      documentCount: row.document_count,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastOpenedAt: row.last_opened_at,
      ...cardMeta,
    };
  }

  upsertRecent(entry: Omit<RecentProjectEntry, 'existsOnDisk'>): void {
    this.db
      .prepare(
        `INSERT INTO recent_projects (
           project_id, title, project_type, package_path, archived, document_count, created_at, updated_at, last_opened_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id) DO UPDATE SET
           title = excluded.title,
           project_type = excluded.project_type,
           package_path = excluded.package_path,
           archived = excluded.archived,
           document_count = excluded.document_count,
           updated_at = excluded.updated_at,
           last_opened_at = excluded.last_opened_at`,
      )
      .run(
        entry.projectId,
        entry.title,
        entry.projectType,
        entry.packagePath,
        entry.archived ? 1 : 0,
        entry.documentCount,
        entry.createdAt,
        entry.updatedAt,
        entry.lastOpenedAt,
      );
  }

  removeRecent(projectId: string): boolean {
    const res = this.db.prepare('DELETE FROM recent_projects WHERE project_id = ?').run(projectId);
    return Number(res.changes) > 0;
  }

  getIdempotencyResult(key: string): string | null {
    const row = this.db
      .prepare('SELECT project_id FROM command_idempotency WHERE idempotency_key = ?')
      .get(key) as { project_id: string } | undefined;
    return row?.project_id ?? null;
  }

  saveIdempotencyResult(key: string, projectId: string): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO command_idempotency (idempotency_key, project_id, created_at) VALUES (?, ?, ?)',
      )
      .run(key, projectId, new Date().toISOString());
  }

  listExtensions(): InstalledExtensionRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, manifest_json, source_path, entry_sha256, approved_permissions_json, enabled, installed_at, updated_at
         FROM installed_extensions
         ORDER BY updated_at DESC, id ASC`,
      )
      .all() as Array<{
      id: string;
      manifest_json: string;
      source_path: string;
      entry_sha256: string;
      approved_permissions_json: string;
      enabled: number;
      installed_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      manifest: JSON.parse(r.manifest_json) as ExtensionManifest,
      sourcePath: r.source_path,
      entrySha256: r.entry_sha256,
      approvedPermissions: JSON.parse(r.approved_permissions_json) as ExtensionPermission[],
      enabled: r.enabled === 1,
      installedAt: r.installed_at,
      updatedAt: r.updated_at,
    }));
  }

  getExtension(extensionId: string): InstalledExtensionRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, manifest_json, source_path, entry_sha256, approved_permissions_json, enabled, installed_at, updated_at
         FROM installed_extensions
         WHERE id = ?`,
      )
      .get(extensionId) as
      | {
          id: string;
          manifest_json: string;
          source_path: string;
          entry_sha256: string;
          approved_permissions_json: string;
          enabled: number;
          installed_at: string;
          updated_at: string;
        }
      | undefined;

    if (!row) return null;
    return {
      id: row.id,
      manifest: JSON.parse(row.manifest_json) as ExtensionManifest,
      sourcePath: row.source_path,
      entrySha256: row.entry_sha256,
      approvedPermissions: JSON.parse(row.approved_permissions_json) as ExtensionPermission[],
      enabled: row.enabled === 1,
      installedAt: row.installed_at,
      updatedAt: row.updated_at,
    };
  }

  upsertExtension(input: {
    id: string;
    manifest: ExtensionManifest;
    sourcePath: string;
    entrySha256: string;
    approvedPermissions: ExtensionPermission[];
    enabled: boolean;
    nowIso: string;
  }): InstalledExtensionRecord {
    const existing = this.getExtension(input.id);
    const installedAt = existing?.installedAt ?? input.nowIso;
    this.db
      .prepare(
        `INSERT INTO installed_extensions (id, manifest_json, source_path, entry_sha256, approved_permissions_json, enabled, installed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           manifest_json = excluded.manifest_json,
           source_path = excluded.source_path,
           entry_sha256 = excluded.entry_sha256,
           approved_permissions_json = excluded.approved_permissions_json,
           enabled = excluded.enabled,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.id,
        JSON.stringify(input.manifest),
        input.sourcePath,
        input.entrySha256,
        JSON.stringify(input.approvedPermissions),
        input.enabled ? 1 : 0,
        installedAt,
        input.nowIso,
      );
    return this.getExtension(input.id)!;
  }

  setExtensionEnabled(
    extensionId: string,
    enabled: boolean,
    nowIso: string,
  ): InstalledExtensionRecord {
    const existing = this.getExtension(extensionId);
    if (!existing) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Extension "${extensionId}" is not installed.`);
    }
    this.db
      .prepare('UPDATE installed_extensions SET enabled = ?, updated_at = ? WHERE id = ?')
      .run(enabled ? 1 : 0, nowIso, extensionId);
    return this.getExtension(extensionId)!;
  }

  deleteExtension(extensionId: string): boolean {
    const res = this.db.prepare('DELETE FROM installed_extensions WHERE id = ?').run(extensionId);
    return Number(res.changes) > 0;
  }

  getSyncConfig(projectId: string): SyncConfig | null {
    const row = this.db
      .prepare(
        `SELECT project_id, mode, target_location, auto_sync_on_save, last_synced_at, updated_at
         FROM project_sync_configs
         WHERE project_id = ?`,
      )
      .get(projectId) as
      | {
          project_id: string;
          mode: SyncMode;
          target_location: string | null;
          auto_sync_on_save: number;
          last_synced_at: string | null;
          updated_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      projectId: row.project_id,
      mode: row.mode,
      targetLocation: row.target_location,
      autoSyncOnSave: row.auto_sync_on_save === 1,
      lastSyncedAt: row.last_synced_at,
      updatedAt: row.updated_at,
    };
  }

  saveSyncConfig(input: {
    projectId: string;
    mode: SyncMode;
    targetLocation: string | null;
    autoSyncOnSave: boolean;
    lastSyncedAt: string | null;
    nowIso: string;
  }): SyncConfig {
    this.db
      .prepare(
        `INSERT INTO project_sync_configs (project_id, mode, target_location, auto_sync_on_save, last_synced_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id) DO UPDATE SET
           mode = excluded.mode,
           target_location = excluded.target_location,
           auto_sync_on_save = excluded.auto_sync_on_save,
           last_synced_at = excluded.last_synced_at,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.projectId,
        input.mode,
        input.targetLocation,
        input.autoSyncOnSave ? 1 : 0,
        input.lastSyncedAt,
        input.nowIso,
      );
    return this.getSyncConfig(input.projectId)!;
  }

  listSyncConflicts(projectId: string): SyncConflictRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, project_id, document_id, document_title, local_plain_text, remote_plain_text, local_updated_at, remote_updated_at, remote_actor, status, created_at, resolved_at
         FROM project_sync_conflicts
         WHERE project_id = ?
         ORDER BY created_at DESC`,
      )
      .all(projectId) as Array<{
      id: string;
      project_id: string;
      document_id: string;
      document_title: string;
      local_plain_text: string;
      remote_plain_text: string;
      local_updated_at: string;
      remote_updated_at: string;
      remote_actor: string;
      status: SyncConflictStatus;
      created_at: string;
      resolved_at: string | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      documentId: r.document_id,
      documentTitle: r.document_title,
      localPlainText: r.local_plain_text,
      remotePlainText: r.remote_plain_text,
      localUpdatedAt: r.local_updated_at,
      remoteUpdatedAt: r.remote_updated_at,
      remoteActor: r.remote_actor,
      status: r.status,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
    }));
  }

  getSyncConflict(conflictId: string): SyncConflictRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, project_id, document_id, document_title, local_plain_text, remote_plain_text, local_updated_at, remote_updated_at, remote_actor, status, created_at, resolved_at
         FROM project_sync_conflicts
         WHERE id = ?`,
      )
      .get(conflictId) as
      | {
          id: string;
          project_id: string;
          document_id: string;
          document_title: string;
          local_plain_text: string;
          remote_plain_text: string;
          local_updated_at: string;
          remote_updated_at: string;
          remote_actor: string;
          status: SyncConflictStatus;
          created_at: string;
          resolved_at: string | null;
        }
      | undefined;

    if (!row) return null;
    return {
      id: row.id,
      projectId: row.project_id,
      documentId: row.document_id,
      documentTitle: row.document_title,
      localPlainText: row.local_plain_text,
      remotePlainText: row.remote_plain_text,
      localUpdatedAt: row.local_updated_at,
      remoteUpdatedAt: row.remote_updated_at,
      remoteActor: row.remote_actor,
      status: row.status,
      createdAt: row.created_at,
      resolvedAt: row.resolved_at,
    };
  }

  createSyncConflict(input: {
    id: string;
    projectId: string;
    documentId: string;
    documentTitle: string;
    localPlainText: string;
    remotePlainText: string;
    localUpdatedAt: string;
    remoteUpdatedAt: string;
    remoteActor: string;
    nowIso: string;
  }): SyncConflictRecord {
    this.db
      .prepare(
        `INSERT INTO project_sync_conflicts (id, project_id, document_id, document_title, local_plain_text, remote_plain_text, local_updated_at, remote_updated_at, remote_actor, status, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, NULL)`,
      )
      .run(
        input.id,
        input.projectId,
        input.documentId,
        input.documentTitle,
        input.localPlainText,
        input.remotePlainText,
        input.localUpdatedAt,
        input.remoteUpdatedAt,
        input.remoteActor,
        input.nowIso,
      );
    return this.getSyncConflict(input.id)!;
  }

  resolveSyncConflictRecord(input: {
    conflictId: string;
    status: SyncConflictStatus;
    resolvedAt: string;
  }): SyncConflictRecord {
    const existing = this.getSyncConflict(input.conflictId);
    if (!existing) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Sync conflict "${input.conflictId}" not found.`);
    }
    this.db
      .prepare('UPDATE project_sync_conflicts SET status = ?, resolved_at = ? WHERE id = ?')
      .run(input.status, input.resolvedAt, input.conflictId);
    return this.getSyncConflict(input.conflictId)!;
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }
}
