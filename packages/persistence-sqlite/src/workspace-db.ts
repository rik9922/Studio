import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  ThemePreferenceSchema,
  WorkspaceLayoutSchema,
  WorkspacePreferencesSchema,
  type ProjectType,
  type RecentProjectEntry,
  type ThemePreference,
  type WorkspaceLayout,
  type WorkspacePreferences,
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
      this.writePref('theme', 'light');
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
    const theme: ThemePreference = parsedTheme.success ? parsedTheme.data : 'light';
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

    return rows.map((row) => ({
      projectId: row.project_id,
      title: row.title,
      projectType: row.project_type,
      packagePath: row.package_path,
      archived: row.archived === 1,
      documentCount: row.document_count,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastOpenedAt: row.last_opened_at,
      existsOnDisk: fs.existsSync(path.join(row.package_path, 'project.json')),
    }));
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
      existsOnDisk: fs.existsSync(path.join(row.package_path, 'project.json')),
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

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }
}
