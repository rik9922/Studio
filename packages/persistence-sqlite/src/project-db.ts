import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import {
  PROJECT_DB_SCHEMA_VERSION,
  StudioError,
  type DocumentSummary,
  type DocumentType,
  type ProjectManifest,
  type SectionKind,
  type SectionSummary,
  type StarterStructure,
} from '@ucs/contracts';
import {
  generateUuidV7,
  type ProjectDatabaseFactory,
  type ProjectDatabaseHandle,
} from '@ucs/domain';

export interface SqliteMigration {
  version: number;
  id: string;
  description: string;
  up(db: DatabaseSync): void;
}

const PROJECT_MIGRATIONS: SqliteMigration[] = [
  {
    version: 1,
    id: '001_initial_schema',
    description: 'Spec §7.1 initial project schema with WAL, foreign keys, and FTS5 unicode61',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS project_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS documents (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          title TEXT NOT NULL,
          document_type TEXT NOT NULL,
          language TEXT NOT NULL DEFAULT 'en',
          schema_version INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sections (
          id TEXT PRIMARY KEY,
          document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          parent_id TEXT REFERENCES sections(id) ON DELETE CASCADE,
          position INTEGER NOT NULL,
          title TEXT NOT NULL,
          kind TEXT NOT NULL,
          UNIQUE(document_id, parent_id, position)
        );

        CREATE TABLE IF NOT EXISTS content_nodes (
          id TEXT PRIMARY KEY,
          document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          section_id TEXT REFERENCES sections(id) ON DELETE CASCADE,
          parent_node_id TEXT REFERENCES content_nodes(id) ON DELETE CASCADE,
          position INTEGER NOT NULL,
          node_type TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(document_id, parent_node_id, position)
        );

        CREATE INDEX IF NOT EXISTS idx_content_nodes_document ON content_nodes(document_id);
        CREATE INDEX IF NOT EXISTS idx_content_nodes_parent ON content_nodes(parent_node_id);

        CREATE TABLE IF NOT EXISTS assets (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          sha256 TEXT NOT NULL UNIQUE,
          relative_path TEXT NOT NULL,
          original_name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          byte_size INTEGER NOT NULL CHECK(byte_size >= 0),
          width INTEGER,
          height INTEGER,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS asset_references (
          id TEXT PRIMARY KEY,
          asset_id TEXT NOT NULL REFERENCES assets(id),
          owner_type TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          role TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(asset_id, owner_type, owner_id, role)
        );

        CREATE TABLE IF NOT EXISTS revisions (
          id TEXT PRIMARY KEY,
          document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          parent_revision_id TEXT REFERENCES revisions(id),
          revision_number INTEGER NOT NULL,
          snapshot_path TEXT NOT NULL,
          snapshot_sha256 TEXT NOT NULL,
          source TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(document_id, revision_number)
        );

        CREATE TABLE IF NOT EXISTS edition_profiles (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          name TEXT NOT NULL,
          target TEXT NOT NULL,
          profile_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS import_jobs (
          id TEXT PRIMARY KEY,
          source_name TEXT NOT NULL,
          source_sha256 TEXT,
          status TEXT NOT NULL,
          report_json TEXT,
          created_at TEXT NOT NULL,
          completed_at TEXT
        );

        CREATE TABLE IF NOT EXISTS export_jobs (
          id TEXT PRIMARY KEY,
          document_id TEXT NOT NULL REFERENCES documents(id),
          edition_profile_id TEXT REFERENCES edition_profiles(id),
          snapshot_revision_id TEXT REFERENCES revisions(id),
          target_format TEXT NOT NULL,
          status TEXT NOT NULL,
          output_path TEXT,
          report_json TEXT,
          created_at TEXT NOT NULL,
          completed_at TEXT
        );

        CREATE VIRTUAL TABLE IF NOT EXISTS document_search USING fts5(
          document_id UNINDEXED,
          node_id UNINDEXED,
          title,
          body,
          tokenize = 'unicode61'
        );
      `);
    },
  },
];

export function getSqliteVersion(): string {
  const mem = new DatabaseSync(':memory:');
  try {
    const row = mem.prepare('SELECT sqlite_version() AS version').get() as { version: string };
    return row.version;
  } finally {
    mem.close();
  }
}

export function runMigrations(db: DatabaseSync, migrations: SqliteMigration[]): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      id TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedStmt = db.prepare('SELECT version FROM schema_migrations');
  const appliedVersions = new Set(
    (appliedStmt.all() as Array<{ version: number }>).map((r) => r.version),
  );

  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (version, id, description, applied_at) VALUES (?, ?, ?, ?)',
  );

  for (const migration of migrations) {
    if (appliedVersions.has(migration.version)) {
      continue;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      migration.up(db);
      insertMigration.run(
        migration.version,
        migration.id,
        migration.description,
        new Date().toISOString(),
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw new StudioError(
        'INTERNAL_ERROR',
        `Database migration ${migration.id} failed and was rolled back.`,
        { cause: err },
      );
    }
  }

  // Post-migration integrity verification (§37.2)
  const checkRows = db.prepare('PRAGMA integrity_check').all() as Array<{
    integrity_check: string;
  }>;
  const ok = checkRows.length === 1 && checkRows[0]?.integrity_check === 'ok';
  if (!ok) {
    throw new StudioError('INTERNAL_ERROR', 'Post-migration SQLite integrity check failed.');
  }
}

function configureConnectionPragmas(db: DatabaseSync, readOnly: boolean): void {
  db.exec('PRAGMA foreign_keys = ON;');
  if (!readOnly) {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = FULL;');
    db.exec('PRAGMA busy_timeout = 5000;');
  }
}

class SqliteProjectDatabaseHandle implements ProjectDatabaseHandle {
  public readonly projectId: string;
  public readonly dbPath: string;
  public readonly readOnly: boolean;
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(dbPath: string, readOnly: boolean) {
    this.dbPath = dbPath;
    this.readOnly = readOnly;
    this.db = new DatabaseSync(dbPath, { readOnly });
    try {
      configureConnectionPragmas(this.db, readOnly);
      if (!readOnly) {
        runMigrations(this.db, PROJECT_MIGRATIONS);
      }
      const meta = this.getProjectMeta();
      this.projectId = meta['project_id'] ?? '';
    } catch (err) {
      this.closed = true;
      try {
        this.db.close();
      } catch {
        // ignore close error during failed initialization
      }
      if (err instanceof StudioError) {
        throw err;
      }
      throw new StudioError(
        'SCHEMA_UNSUPPORTED',
        `Project database is corrupted or invalid: ${err instanceof Error ? err.message : 'unreadable SQLite database'}. Restore from a verified backup or inspect the package before opening.`,
        { cause: err },
      );
    }
  }

  private assertWritable(): void {
    if (this.closed) {
      throw new StudioError('INTERNAL_ERROR', 'Project database handle is closed.');
    }
    if (this.readOnly) {
      throw new StudioError(
        'PERMISSION_DENIED',
        'Project is opened in read-only mode and cannot be modified.',
      );
    }
  }

  getProjectMeta(): Record<string, string> {
    const rows = this.db.prepare('SELECT key, value FROM project_meta').all() as Array<{
      key: string;
      value: string;
    }>;
    const out: Record<string, string> = {};
    for (const row of rows) {
      out[row.key] = row.value;
    }
    return out;
  }

  setProjectMeta(key: string, value: string): void {
    this.assertWritable();
    this.db
      .prepare(
        'INSERT INTO project_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, value);
  }

  listDocuments(): DocumentSummary[] {
    const docs = this.db
      .prepare(
        `SELECT id, project_id, title, document_type, language, schema_version, created_at, updated_at
         FROM documents
         ORDER BY created_at ASC`,
      )
      .all() as Array<{
      id: string;
      project_id: string;
      title: string;
      document_type: DocumentType;
      language: string;
      schema_version: number;
      created_at: string;
      updated_at: string;
    }>;

    const sectionStmt = this.db.prepare(
      `SELECT id, document_id, parent_id, position, title, kind
       FROM sections
       WHERE document_id = ?
       ORDER BY position ASC`,
    );

    return docs.map((doc) => {
      const sections = sectionStmt.all(doc.id) as Array<{
        id: string;
        document_id: string;
        parent_id: string | null;
        position: number;
        title: string;
        kind: SectionKind;
      }>;
      return {
        id: doc.id,
        projectId: doc.project_id,
        title: doc.title,
        documentType: doc.document_type,
        language: doc.language,
        schemaVersion: doc.schema_version,
        createdAt: doc.created_at,
        updatedAt: doc.updated_at,
        sections: sections.map((s) => ({
          id: s.id,
          documentId: s.document_id,
          parentId: s.parent_id,
          position: s.position,
          title: s.title,
          kind: s.kind,
        })),
      };
    });
  }

  getDocument(documentId: string): DocumentSummary | null {
    const doc = this.db
      .prepare(
        `SELECT id, project_id, title, document_type, language, schema_version, created_at, updated_at
         FROM documents
         WHERE id = ?`,
      )
      .get(documentId) as
      | {
          id: string;
          project_id: string;
          title: string;
          document_type: DocumentType;
          language: string;
          schema_version: number;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!doc) return null;

    const sections = this.db
      .prepare(
        `SELECT id, document_id, parent_id, position, title, kind
         FROM sections
         WHERE document_id = ?
         ORDER BY position ASC`,
      )
      .all(documentId) as Array<{
      id: string;
      document_id: string;
      parent_id: string | null;
      position: number;
      title: string;
      kind: SectionKind;
    }>;

    return {
      id: doc.id,
      projectId: doc.project_id,
      title: doc.title,
      documentType: doc.document_type,
      language: doc.language,
      schemaVersion: doc.schema_version,
      createdAt: doc.created_at,
      updatedAt: doc.updated_at,
      sections: sections.map((s) => ({
        id: s.id,
        documentId: s.document_id,
        parentId: s.parent_id,
        position: s.position,
        title: s.title,
        kind: s.kind,
      })),
    };
  }

  createDocument(input: {
    id: string;
    projectId: string;
    title: string;
    documentType: DocumentType;
    language: string;
    nowIso: string;
  }): DocumentSummary {
    this.assertWritable();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO documents (id, project_id, title, document_type, language, schema_version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.projectId,
          input.title,
          input.documentType,
          input.language,
          PROJECT_DB_SCHEMA_VERSION,
          input.nowIso,
          input.nowIso,
        );

      this.db
        .prepare(
          'INSERT INTO document_search (document_id, node_id, title, body) VALUES (?, ?, ?, ?)',
        )
        .run(input.id, input.id, input.title, '');

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const created = this.getDocument(input.id);
    if (!created) {
      throw new StudioError('INTERNAL_ERROR', 'Created document could not be read back.');
    }
    return created;
  }

  updateDocument(input: {
    documentId: string;
    title: string;
    language?: string;
    nowIso: string;
  }): DocumentSummary {
    this.assertWritable();
    const existing = this.getDocument(input.documentId);
    if (!existing) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${input.documentId}" was not found.`);
    }
    const nextLang = input.language ?? existing.language;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('UPDATE documents SET title = ?, language = ?, updated_at = ? WHERE id = ?')
        .run(input.title, nextLang, input.nowIso, input.documentId);

      this.db
        .prepare('DELETE FROM document_search WHERE document_id = ? AND node_id = ?')
        .run(input.documentId, input.documentId);
      this.db
        .prepare(
          'INSERT INTO document_search (document_id, node_id, title, body) VALUES (?, ?, ?, ?)',
        )
        .run(input.documentId, input.documentId, input.title, '');

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getDocument(input.documentId)!;
  }

  deleteDocument(documentId: string): boolean {
    this.assertWritable();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM document_search WHERE document_id = ?').run(documentId);
      const res = this.db.prepare('DELETE FROM documents WHERE id = ?').run(documentId);
      this.db.exec('COMMIT');
      return Number(res.changes) > 0;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  createSection(input: {
    id: string;
    documentId: string;
    parentId?: string | null;
    title: string;
    kind: SectionKind;
  }): SectionSummary {
    this.assertWritable();
    const doc = this.getDocument(input.documentId);
    if (!doc) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${input.documentId}" was not found.`);
    }

    const parentId = input.parentId ?? null;
    let nextPosition: number;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const maxRow =
        parentId === null
          ? (this.db
              .prepare(
                'SELECT COALESCE(MAX(position), -1) AS max_pos FROM sections WHERE document_id = ? AND parent_id IS NULL',
              )
              .get(input.documentId) as { max_pos: number })
          : (this.db
              .prepare(
                'SELECT COALESCE(MAX(position), -1) AS max_pos FROM sections WHERE document_id = ? AND parent_id = ?',
              )
              .get(input.documentId, parentId) as { max_pos: number });

      nextPosition = Number(maxRow.max_pos) + 1;

      this.db
        .prepare(
          'INSERT INTO sections (id, document_id, parent_id, position, title, kind) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(input.id, input.documentId, parentId, nextPosition, input.title, input.kind);

      this.db
        .prepare('UPDATE documents SET updated_at = ? WHERE id = ?')
        .run(new Date().toISOString(), input.documentId);

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      id: input.id,
      documentId: input.documentId,
      parentId,
      position: nextPosition,
      title: input.title,
      kind: input.kind,
    };
  }

  checkIntegrity(): { ok: boolean; details: string[] } {
    const rows = this.db.prepare('PRAGMA integrity_check').all() as Array<{
      integrity_check: string;
    }>;
    const details = rows.map((r) => r.integrity_check);
    const ok = details.length === 1 && details[0] === 'ok';
    return { ok, details };
  }

  rebindProjectIdentity(newProjectId: string, newTitle: string, nowIso: string): void {
    this.assertWritable();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const setMeta = this.db.prepare(
        'INSERT INTO project_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      );
      setMeta.run('project_id', newProjectId);
      setMeta.run('title', newTitle);
      setMeta.run('updated_at', nowIso);
      this.db
        .prepare('UPDATE documents SET project_id = ?, updated_at = ?')
        .run(newProjectId, nowIso);
      this.db.prepare('UPDATE assets SET project_id = ?').run(newProjectId);
      this.db.prepare('UPDATE edition_profiles SET project_id = ?').run(newProjectId);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async backupTo(destinationPath: string): Promise<void> {
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    await backup(this.db, destinationPath);
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }
}

export class SqliteProjectDatabaseFactory implements ProjectDatabaseFactory {
  initializeProjectDatabase(
    dbPath: string,
    manifest: ProjectManifest,
    starterStructure: StarterStructure,
  ): void {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    try {
      configureConnectionPragmas(db, false);
      runMigrations(db, PROJECT_MIGRATIONS);

      db.exec('BEGIN IMMEDIATE');
      try {
        const setMeta = db.prepare(
          'INSERT INTO project_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        );
        setMeta.run('project_id', manifest.projectId);
        setMeta.run('title', manifest.title);
        setMeta.run('project_type', manifest.projectType);
        setMeta.run('schema_version', String(PROJECT_DB_SCHEMA_VERSION));
        setMeta.run('created_at', manifest.createdAt);
        setMeta.run('updated_at', manifest.updatedAt);

        if (starterStructure === 'book-starter') {
          const docId = generateUuidV7();
          const sectionId = generateUuidV7();
          db.prepare(
            `INSERT INTO documents (id, project_id, title, document_type, language, schema_version, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            docId,
            manifest.projectId,
            manifest.title,
            'manuscript',
            manifest.language,
            PROJECT_DB_SCHEMA_VERSION,
            manifest.createdAt,
            manifest.updatedAt,
          );

          db.prepare(
            `INSERT INTO sections (id, document_id, parent_id, position, title, kind)
             VALUES (?, ?, ?, ?, ?, ?)`,
          ).run(sectionId, docId, null, 0, 'Chapter 1', 'chapter');

          db.prepare(
            'INSERT INTO document_search (document_id, node_id, title, body) VALUES (?, ?, ?, ?)',
          ).run(docId, docId, manifest.title, '');
        }

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      const check = db.prepare('PRAGMA integrity_check').all() as Array<{
        integrity_check: string;
      }>;
      if (check.length !== 1 || check[0]?.integrity_check !== 'ok') {
        throw new StudioError(
          'INTERNAL_ERROR',
          'Newly initialized project database failed integrity check.',
        );
      }
    } finally {
      db.close();
    }
  }

  openProjectDatabase(dbPath: string, options?: { readOnly?: boolean }): ProjectDatabaseHandle {
    return new SqliteProjectDatabaseHandle(dbPath, options?.readOnly ?? false);
  }
}
