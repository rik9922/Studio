import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import {
  CompositionMasterPageSchema,
  EditionProfileConfigSchema,
  ManuscriptDocumentSchema,
  PROJECT_DB_SCHEMA_VERSION,
  StudioError,
  type AssetRecord,
  type CodexEntry,
  type CodexEntryKind,
  type CompositionFrame,
  type CompositionFrameFontFamily,
  type CompositionFrameImageFit,
  type CompositionFrameTextAlign,
  type CompositionFrameType,
  type CompositionMasterPage,
  type CompositionPage,
  type DocumentStatus,
  type DocumentSummary,
  type DocumentType,
  type EditionProfile,
  type EditionProfileConfig,
  type EditionTarget,
  type EditorialGate,
  type EditorialGateStage,
  type ExportJobRecord,
  type ExportValidationReport,
  type ImportConversionReport,
  type ImportJobRecord,
  type ManuscriptDocument,
  type ProjectManifest,
  type ResearchAnnotation,
  type ResearchAnnotationKind,
  type ResearchSource,
  type ResearchSourceType,
  type ReviewComment,
  type ReviewSuggestion,
  type ReviewSuggestionStatus,
  type ReviewThread,
  type RevisionSource,
  type RevisionSummary,
  type SearchHit,
  type SectionKind,
  type SectionSummary,
  type StarterStructure,
} from '@ucs/contracts';
import {
  DEFAULT_EDITION_CONFIG,
  createStarterManuscriptDocument,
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
  {
    version: 2,
    id: '002_research_and_review',
    description:
      'M8 Research Studio sources/annotations, Review threads/suggestions, and editorial gates',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS research_sources (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          source_type TEXT NOT NULL,
          title TEXT NOT NULL,
          authors_json TEXT NOT NULL,
          publisher TEXT,
          publication_date TEXT,
          url TEXT,
          asset_id TEXT,
          identifier TEXT,
          language TEXT NOT NULL DEFAULT 'en',
          license_note TEXT,
          provenance TEXT,
          accessed_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS research_annotations (
          id TEXT PRIMARY KEY,
          source_id TEXT NOT NULL REFERENCES research_sources(id) ON DELETE CASCADE,
          document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
          node_id TEXT,
          kind TEXT NOT NULL,
          locator TEXT,
          quote_text TEXT,
          note_text TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_research_annotations_source ON research_annotations(source_id);
        CREATE INDEX IF NOT EXISTS idx_research_annotations_doc ON research_annotations(document_id);

        CREATE TABLE IF NOT EXISTS review_threads (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          anchor_node_id TEXT,
          anchor_quote TEXT,
          status TEXT NOT NULL,
          author_name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_review_threads_doc ON review_threads(document_id);

        CREATE TABLE IF NOT EXISTS review_comments (
          id TEXT PRIMARY KEY,
          thread_id TEXT NOT NULL REFERENCES review_threads(id) ON DELETE CASCADE,
          author_name TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS review_suggestions (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          target_node_id TEXT,
          original_text TEXT NOT NULL,
          proposed_text TEXT NOT NULL,
          status TEXT NOT NULL,
          author_name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          resolved_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_review_suggestions_doc ON review_suggestions(document_id);

        CREATE TABLE IF NOT EXISTS editorial_gates (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          edition_profile_id TEXT REFERENCES edition_profiles(id) ON DELETE CASCADE,
          stage TEXT NOT NULL,
          approved_by TEXT,
          notes TEXT,
          updated_at TEXT NOT NULL
        );

        UPDATE project_meta SET value = '2' WHERE key = 'schema_version';
      `);
    },
  },
  {
    version: 3,
    id: '003_composition_studio',
    description: 'M6 Composition Studio pages and ordered spatial frames',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS composition_pages (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          edition_profile_id TEXT REFERENCES edition_profiles(id) ON DELETE SET NULL,
          page_number INTEGER NOT NULL,
          master_name TEXT NOT NULL,
          width_mm REAL NOT NULL,
          height_mm REAL NOT NULL,
          margin_top_mm REAL NOT NULL,
          margin_bottom_mm REAL NOT NULL,
          margin_inside_mm REAL NOT NULL,
          margin_outside_mm REAL NOT NULL,
          bleed_mm REAL NOT NULL DEFAULT 3,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_composition_pages_num ON composition_pages(page_number);

        CREATE TABLE IF NOT EXISTS composition_frames (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL REFERENCES composition_pages(id) ON DELETE CASCADE,
          frame_type TEXT NOT NULL,
          x_mm REAL NOT NULL,
          y_mm REAL NOT NULL,
          width_mm REAL NOT NULL,
          height_mm REAL NOT NULL,
          z_index INTEGER NOT NULL DEFAULT 0,
          locked INTEGER NOT NULL DEFAULT 0,
          visible INTEGER NOT NULL DEFAULT 1,
          columns INTEGER NOT NULL DEFAULT 1,
          text_content TEXT,
          asset_id TEXT,
          fill_color TEXT,
          stroke_color TEXT,
          font_size_pt REAL NOT NULL DEFAULT 11
        );

        CREATE INDEX IF NOT EXISTS idx_composition_frames_page ON composition_frames(page_id, z_index);

        UPDATE project_meta SET value = '3' WHERE key = 'schema_version';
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

function ensureColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  definitionSql: string,
): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definitionSql}`);
  }
}

function ensureAdditiveColumns(db: DatabaseSync): void {
  ensureColumn(db, 'documents', 'word_goal', 'INTEGER NOT NULL DEFAULT 1500');
  ensureColumn(db, 'documents', 'status', "TEXT NOT NULL DEFAULT 'draft'");
  ensureColumn(db, 'documents', 'synopsis', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'documents', 'excerpt', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'documents', 'word_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'documents', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'sections', 'synopsis', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'composition_frames', 'font_family', "TEXT NOT NULL DEFAULT 'serif'");
  ensureColumn(db, 'composition_frames', 'text_align', "TEXT NOT NULL DEFAULT 'left'");
  ensureColumn(db, 'composition_frames', 'opacity', 'REAL NOT NULL DEFAULT 1');
  ensureColumn(db, 'composition_frames', 'rotation_deg', 'REAL NOT NULL DEFAULT 0');
  ensureColumn(db, 'composition_frames', 'image_fit', "TEXT NOT NULL DEFAULT 'cover'");
  ensureColumn(db, 'composition_frames', 'linked_next_frame_id', 'TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS codex_entries (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('character', 'location', 'term')),
      name TEXT NOT NULL,
      aliases_json TEXT NOT NULL DEFAULT '[]',
      summary TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_codex_entries_kind ON codex_entries(kind, name);
  `);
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
        ensureAdditiveColumns(this.db);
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

  private hasColumn(table: string, column: string): boolean {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    return cols.some((c) => c.name === column);
  }

  listDocuments(): DocumentSummary[] {
    const hasWordGoal = this.hasColumn('documents', 'word_goal');
    const hasStatus = this.hasColumn('documents', 'status');
    const hasDocSynopsis = this.hasColumn('documents', 'synopsis');
    const hasExcerpt = this.hasColumn('documents', 'excerpt');
    const hasWordCount = this.hasColumn('documents', 'word_count');
    const hasSortOrder = this.hasColumn('documents', 'sort_order');
    const hasSynopsis = this.hasColumn('sections', 'synopsis');
    const docs = this.db
      .prepare(
        `SELECT id, project_id, title, document_type, language, ${
          hasWordGoal ? 'word_goal' : '1500 AS word_goal'
        }, ${hasStatus ? 'status' : "'draft' AS status"}, ${
          hasDocSynopsis ? 'synopsis' : "'' AS synopsis"
        }, ${hasExcerpt ? 'excerpt' : "'' AS excerpt"}, ${
          hasWordCount ? 'word_count' : '0 AS word_count'
        }, ${hasSortOrder ? 'sort_order' : '0 AS sort_order'}, schema_version, created_at, updated_at
         FROM documents
         ORDER BY ${hasSortOrder ? 'sort_order ASC, ' : ''}created_at ASC`,
      )
      .all() as Array<{
      id: string;
      project_id: string;
      title: string;
      document_type: DocumentType;
      language: string;
      word_goal: number;
      status: DocumentStatus;
      synopsis: string;
      excerpt: string;
      word_count: number;
      sort_order: number;
      schema_version: number;
      created_at: string;
      updated_at: string;
    }>;

    const sectionStmt = this.db.prepare(
      `SELECT id, document_id, parent_id, position, title, kind, ${
        hasSynopsis ? 'synopsis' : "'' AS synopsis"
      }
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
        synopsis: string;
      }>;
      return {
        id: doc.id,
        projectId: doc.project_id,
        title: doc.title,
        documentType: doc.document_type,
        status: (doc.status ?? 'draft') as DocumentStatus,
        synopsis: doc.synopsis ?? '',
        excerpt: doc.excerpt ?? '',
        wordCount: Number(doc.word_count ?? 0),
        sortOrder: Number(doc.sort_order ?? 0),
        language: doc.language,
        wordGoal: Number(doc.word_goal ?? 1500),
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
          synopsis: s.synopsis ?? '',
        })),
      };
    });
  }

  getDocument(documentId: string): DocumentSummary | null {
    const hasWordGoal = this.hasColumn('documents', 'word_goal');
    const hasStatus = this.hasColumn('documents', 'status');
    const hasDocSynopsis = this.hasColumn('documents', 'synopsis');
    const hasExcerpt = this.hasColumn('documents', 'excerpt');
    const hasWordCount = this.hasColumn('documents', 'word_count');
    const hasSortOrder = this.hasColumn('documents', 'sort_order');
    const hasSynopsis = this.hasColumn('sections', 'synopsis');
    const doc = this.db
      .prepare(
        `SELECT id, project_id, title, document_type, language, ${
          hasWordGoal ? 'word_goal' : '1500 AS word_goal'
        }, ${hasStatus ? 'status' : "'draft' AS status"}, ${
          hasDocSynopsis ? 'synopsis' : "'' AS synopsis"
        }, ${hasExcerpt ? 'excerpt' : "'' AS excerpt"}, ${
          hasWordCount ? 'word_count' : '0 AS word_count'
        }, ${hasSortOrder ? 'sort_order' : '0 AS sort_order'}, schema_version, created_at, updated_at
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
          word_goal: number;
          status: DocumentStatus;
          synopsis: string;
          excerpt: string;
          word_count: number;
          sort_order: number;
          schema_version: number;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!doc) return null;

    const sections = this.db
      .prepare(
        `SELECT id, document_id, parent_id, position, title, kind, ${
          hasSynopsis ? 'synopsis' : "'' AS synopsis"
        }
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
      synopsis: string;
    }>;

    return {
      id: doc.id,
      projectId: doc.project_id,
      title: doc.title,
      documentType: doc.document_type,
      status: (doc.status ?? 'draft') as DocumentStatus,
      synopsis: doc.synopsis ?? '',
      excerpt: doc.excerpt ?? '',
      wordCount: Number(doc.word_count ?? 0),
      sortOrder: Number(doc.sort_order ?? 0),
      language: doc.language,
      wordGoal: Number(doc.word_goal ?? 1500),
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
        synopsis: s.synopsis ?? '',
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
    const maxOrderRow = this.db
      .prepare(
        'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM documents WHERE project_id = ?',
      )
      .get(input.projectId) as { max_order: number };
    const nextSortOrder = Number(maxOrderRow?.max_order ?? -1) + 1;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO documents (id, project_id, title, document_type, language, sort_order, schema_version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.projectId,
          input.title,
          input.documentType,
          input.language,
          nextSortOrder,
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
    title?: string;
    documentType?: DocumentType;
    status?: DocumentStatus;
    synopsis?: string;
    sortOrder?: number;
    language?: string;
    wordGoal?: number;
    nowIso: string;
  }): DocumentSummary {
    this.assertWritable();
    const existing = this.getDocument(input.documentId);
    if (!existing) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${input.documentId}" was not found.`);
    }
    const nextTitle = input.title ?? existing.title;
    const nextType = input.documentType ?? existing.documentType;
    const nextStatus = input.status ?? existing.status;
    const nextSynopsis = input.synopsis ?? existing.synopsis;
    const nextSortOrder = input.sortOrder ?? existing.sortOrder;
    const nextLang = input.language ?? existing.language;
    const nextWordGoal = input.wordGoal ?? existing.wordGoal;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          'UPDATE documents SET title = ?, document_type = ?, status = ?, synopsis = ?, sort_order = ?, language = ?, word_goal = ?, updated_at = ? WHERE id = ?',
        )
        .run(
          nextTitle,
          nextType,
          nextStatus,
          nextSynopsis,
          nextSortOrder,
          nextLang,
          nextWordGoal,
          input.nowIso,
          input.documentId,
        );

      // Preserve existing indexed body text while updating title atomically (no duplicate/stale FTS5 rows)
      const existingSearch = this.db
        .prepare(
          'SELECT node_id, body FROM document_search WHERE document_id = ? ORDER BY length(body) DESC LIMIT 1',
        )
        .get(input.documentId) as { node_id: string; body: string } | undefined;

      this.db.prepare('DELETE FROM document_search WHERE document_id = ?').run(input.documentId);
      this.db
        .prepare(
          'INSERT INTO document_search (document_id, node_id, title, body) VALUES (?, ?, ?, ?)',
        )
        .run(
          input.documentId,
          existingSearch?.node_id ?? input.documentId,
          nextTitle,
          existingSearch?.body ?? '',
        );

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getDocument(input.documentId)!;
  }

  reorderDocuments(orderedDocumentIds: string[], nowIso: string): DocumentSummary[] {
    this.assertWritable();
    const existingDocs = this.listDocuments();
    const existingSet = new Set(existingDocs.map((d) => d.id));
    const orderedUnique: string[] = [];
    for (const id of orderedDocumentIds) {
      if (existingSet.has(id) && !orderedUnique.includes(id)) {
        orderedUnique.push(id);
      }
    }
    for (const doc of existingDocs) {
      if (!orderedUnique.includes(doc.id)) {
        orderedUnique.push(doc.id);
      }
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const stmt = this.db.prepare(
        'UPDATE documents SET sort_order = ?, updated_at = ? WHERE id = ?',
      );
      orderedUnique.forEach((id, idx) => {
        stmt.run(idx, nowIso, id);
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return this.listDocuments();
  }

  deleteDocument(documentId: string): boolean {
    this.assertWritable();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM document_search WHERE document_id = ?').run(documentId);
      this.db
        .prepare("DELETE FROM asset_references WHERE owner_type = 'document' AND owner_id = ?")
        .run(documentId);
      this.db.prepare('DELETE FROM export_jobs WHERE document_id = ?').run(documentId);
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
      synopsis: '',
    };
  }

  updateSection(input: {
    documentId: string;
    sectionId: string;
    title?: string;
    kind?: SectionKind;
    synopsis?: string;
    moveDirection?: 'up' | 'down';
    targetPosition?: number;
    nowIso: string;
  }): SectionSummary[] {
    this.assertWritable();
    const doc = this.getDocument(input.documentId);
    if (!doc) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${input.documentId}" was not found.`);
    }

    const idx = doc.sections.findIndex((s) => s.id === input.sectionId);
    if (idx === -1) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Section "${input.sectionId}" was not found.`);
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const target = doc.sections[idx]!;
      const nextTitle = input.title ?? target.title;
      const nextKind = input.kind ?? target.kind;
      const nextSynopsis = input.synopsis ?? target.synopsis;

      this.db
        .prepare(
          'UPDATE sections SET title = ?, kind = ?, synopsis = ? WHERE id = ? AND document_id = ?',
        )
        .run(nextTitle, nextKind, nextSynopsis, input.sectionId, input.documentId);

      if (typeof input.targetPosition === 'number') {
        const clampedTarget = Math.max(0, Math.min(doc.sections.length - 1, input.targetPosition));
        if (clampedTarget !== idx) {
          const reordered = [...doc.sections];
          const [moved] = reordered.splice(idx, 1);
          reordered.splice(clampedTarget, 0, moved!);
          // Shift to temporary negative positions first to satisfy UNIQUE(document_id, parent_id, position)
          for (let i = 0; i < reordered.length; i += 1) {
            this.db
              .prepare('UPDATE sections SET position = ? WHERE id = ?')
              .run(-(i + 1000), reordered[i]!.id);
          }
          for (let i = 0; i < reordered.length; i += 1) {
            this.db
              .prepare('UPDATE sections SET position = ? WHERE id = ?')
              .run(i, reordered[i]!.id);
          }
        }
      } else if (input.moveDirection) {
        const swapIdx = input.moveDirection === 'up' ? idx - 1 : idx + 1;
        if (swapIdx >= 0 && swapIdx < doc.sections.length) {
          const other = doc.sections[swapIdx]!;
          // Use temporary negative position to respect UNIQUE(document_id, parent_id, position)
          this.db.prepare('UPDATE sections SET position = ? WHERE id = ?').run(-999999, target.id);
          this.db
            .prepare('UPDATE sections SET position = ? WHERE id = ?')
            .run(target.position, other.id);
          this.db
            .prepare('UPDATE sections SET position = ? WHERE id = ?')
            .run(other.position, target.id);
        }
      }

      this.db
        .prepare('UPDATE documents SET updated_at = ? WHERE id = ?')
        .run(input.nowIso, input.documentId);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getDocument(input.documentId)!.sections;
  }

  deleteSection(documentId: string, sectionId: string, nowIso: string): boolean {
    this.assertWritable();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const res = this.db
        .prepare('DELETE FROM sections WHERE id = ? AND document_id = ?')
        .run(sectionId, documentId);
      if (Number(res.changes) > 0) {
        this.db.prepare('UPDATE documents SET updated_at = ? WHERE id = ?').run(nowIso, documentId);
      }
      this.db.exec('COMMIT');
      return Number(res.changes) > 0;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // ============================================================================
  // M2-M3: Canonical ManuscriptDocument Content, FTS5 Search & Revisions
  // ============================================================================

  getDocumentContent(documentId: string): {
    document: ManuscriptDocument;
    revisionNumber: number;
    updatedAt: string;
  } | null {
    const doc = this.getDocument(documentId);
    if (!doc) return null;

    const row = this.db
      .prepare(
        `SELECT payload_json, updated_at
         FROM content_nodes
         WHERE document_id = ? AND parent_node_id IS NULL AND node_type = 'manuscript_root'
         ORDER BY position ASC
         LIMIT 1`,
      )
      .get(documentId) as { payload_json: string; updated_at: string } | undefined;

    const revRow = this.db
      .prepare(
        'SELECT COALESCE(MAX(revision_number), 0) AS max_rev FROM revisions WHERE document_id = ?',
      )
      .get(documentId) as { max_rev: number };

    if (!row) {
      return {
        document: createStarterManuscriptDocument(doc.title, doc.sections),
        revisionNumber: Number(revRow.max_rev),
        updatedAt: doc.updatedAt,
      };
    }

    const parsed = ManuscriptDocumentSchema.safeParse(JSON.parse(row.payload_json));
    if (!parsed.success) {
      throw new StudioError(
        'SCHEMA_UNSUPPORTED',
        `Document "${documentId}" content node failed canonical schema validation.`,
      );
    }

    return {
      document: parsed.data,
      revisionNumber: Number(revRow.max_rev),
      updatedAt: row.updated_at,
    };
  }

  saveDocumentContent(input: {
    documentId: string;
    title: string;
    document: ManuscriptDocument;
    plainText: string;
    wordCount?: number;
    excerpt?: string;
    assetIds: string[];
    nowIso: string;
  }): { updatedAt: string } {
    this.assertWritable();
    const doc = this.getDocument(input.documentId);
    if (!doc) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${input.documentId}" was not found.`);
    }

    const rootNodeId = `root:${input.documentId}`;
    const payloadJson = JSON.stringify(input.document);
    const computedWords =
      input.wordCount ?? (input.plainText.trim() ? input.plainText.trim().split(/\s+/).length : 0);
    const computedExcerpt =
      input.excerpt ?? input.plainText.replace(/\s+/g, ' ').trim().slice(0, 140);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO content_nodes (id, document_id, section_id, parent_node_id, position, node_type, payload_json, created_at, updated_at)
           VALUES (?, ?, NULL, NULL, 0, 'manuscript_root', ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             payload_json = excluded.payload_json,
             updated_at = excluded.updated_at`,
        )
        .run(rootNodeId, input.documentId, payloadJson, input.nowIso, input.nowIso);

      this.db
        .prepare('UPDATE documents SET word_count = ?, excerpt = ?, updated_at = ? WHERE id = ?')
        .run(computedWords, computedExcerpt, input.nowIso, input.documentId);

      // Update FTS5 full-text search index atomically
      this.db.prepare('DELETE FROM document_search WHERE document_id = ?').run(input.documentId);
      this.db
        .prepare(
          'INSERT INTO document_search (document_id, node_id, title, body) VALUES (?, ?, ?, ?)',
        )
        .run(input.documentId, rootNodeId, input.title, input.plainText);

      // Sync asset_references for this document (only for assets that exist in assets table)
      this.db
        .prepare("DELETE FROM asset_references WHERE owner_type = 'document' AND owner_id = ?")
        .run(input.documentId);

      const existsAssetStmt = this.db.prepare('SELECT id FROM assets WHERE id = ?');
      const insertRefStmt = this.db.prepare(
        `INSERT OR IGNORE INTO asset_references (id, asset_id, owner_type, owner_id, role, created_at)
         VALUES (?, ?, 'document', ?, 'embedded-image', ?)`,
      );
      for (const assetId of input.assetIds) {
        const found = existsAssetStmt.get(assetId) as { id: string } | undefined;
        if (found) {
          insertRefStmt.run(generateUuidV7(), assetId, input.documentId, input.nowIso);
        }
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return { updatedAt: input.nowIso };
  }

  searchDocuments(query: string, limit: number): SearchHit[] {
    // Sanitize FTS5 query into safe prefix/phrase tokens so punctuation never causes syntax errors
    const tokens = query
      .trim()
      .split(/\s+/)
      .map((t) => t.replace(/[^0-9A-Za-z_\u00C0-\u024F\u0400-\u04FF\u4E00-\u9FFF-]/g, ''))
      .filter((t) => t.length > 0);
    if (tokens.length === 0) return [];

    const ftsQuery = tokens.map((t) => `"${t}"*`).join(' AND ');

    const rows = this.db
      .prepare(
        `SELECT
           ds.document_id,
           d.title AS document_title,
           ds.node_id,
           snippet(document_search, 3, '«', '»', '…', 24) AS body_snippet,
           snippet(document_search, 2, '«', '»', '…', 12) AS title_snippet,
           bm25(document_search) AS rank
         FROM document_search ds
         JOIN documents d ON d.id = ds.document_id
         WHERE document_search MATCH ?
         ORDER BY rank ASC
         LIMIT ?`,
      )
      .all(ftsQuery, limit) as Array<{
      document_id: string;
      document_title: string;
      node_id: string;
      body_snippet: string;
      title_snippet: string;
      rank: number;
    }>;

    return rows.map((r) => ({
      documentId: r.document_id,
      documentTitle: r.document_title,
      nodeId: r.node_id,
      snippet: r.body_snippet?.trim() ? r.body_snippet : r.title_snippet || r.document_title,
      rank: Number(r.rank),
    }));
  }

  listRevisions(documentId: string): RevisionSummary[] {
    const rows = this.db
      .prepare(
        `SELECT id, document_id, parent_revision_id, revision_number, snapshot_path, snapshot_sha256, source, created_at
         FROM revisions
         WHERE document_id = ?
         ORDER BY revision_number DESC`,
      )
      .all(documentId) as Array<{
      id: string;
      document_id: string;
      parent_revision_id: string | null;
      revision_number: number;
      snapshot_path: string;
      snapshot_sha256: string;
      source: RevisionSource;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      documentId: r.document_id,
      parentRevisionId: r.parent_revision_id,
      revisionNumber: r.revision_number,
      snapshotPath: r.snapshot_path,
      snapshotSha256: r.snapshot_sha256,
      source: r.source,
      createdAt: r.created_at,
    }));
  }

  getRevision(revisionId: string): RevisionSummary | null {
    const r = this.db
      .prepare(
        `SELECT id, document_id, parent_revision_id, revision_number, snapshot_path, snapshot_sha256, source, created_at
         FROM revisions
         WHERE id = ?`,
      )
      .get(revisionId) as
      | {
          id: string;
          document_id: string;
          parent_revision_id: string | null;
          revision_number: number;
          snapshot_path: string;
          snapshot_sha256: string;
          source: RevisionSource;
          created_at: string;
        }
      | undefined;

    if (!r) return null;
    return {
      id: r.id,
      documentId: r.document_id,
      parentRevisionId: r.parent_revision_id,
      revisionNumber: r.revision_number,
      snapshotPath: r.snapshot_path,
      snapshotSha256: r.snapshot_sha256,
      source: r.source,
      createdAt: r.created_at,
    };
  }

  createRevision(input: {
    id: string;
    documentId: string;
    snapshotPath: string;
    snapshotSha256: string;
    source: RevisionSource;
    nowIso: string;
  }): RevisionSummary {
    this.assertWritable();
    let parentId: string | null = null;
    let nextRevNum = 1;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const latest = this.db
        .prepare(
          `SELECT id, revision_number
           FROM revisions
           WHERE document_id = ?
           ORDER BY revision_number DESC
           LIMIT 1`,
        )
        .get(input.documentId) as { id: string; revision_number: number } | undefined;

      if (latest) {
        parentId = latest.id;
        nextRevNum = Number(latest.revision_number) + 1;
      }

      this.db
        .prepare(
          `INSERT INTO revisions (id, document_id, parent_revision_id, revision_number, snapshot_path, snapshot_sha256, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.documentId,
          parentId,
          nextRevNum,
          input.snapshotPath,
          input.snapshotSha256,
          input.source,
          input.nowIso,
        );
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      id: input.id,
      documentId: input.documentId,
      parentRevisionId: parentId,
      revisionNumber: nextRevNum,
      snapshotPath: input.snapshotPath,
      snapshotSha256: input.snapshotSha256,
      source: input.source,
      createdAt: input.nowIso,
    };
  }

  // ============================================================================
  // M4: Assets & Asset References
  // ============================================================================

  listAssets(): AssetRecord[] {
    const rows = this.db
      .prepare(
        `SELECT a.id, a.project_id, a.sha256, a.relative_path, a.original_name, a.mime_type,
                a.byte_size, a.width, a.height, a.created_at,
                (SELECT COUNT(*) FROM asset_references ar WHERE ar.asset_id = a.id) AS ref_count
         FROM assets a
         ORDER BY a.created_at DESC`,
      )
      .all() as Array<{
      id: string;
      project_id: string;
      sha256: string;
      relative_path: string;
      original_name: string;
      mime_type: string;
      byte_size: number;
      width: number | null;
      height: number | null;
      created_at: string;
      ref_count: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      sha256: r.sha256,
      relativePath: r.relative_path,
      originalName: r.original_name,
      mimeType: r.mime_type,
      byteSize: Number(r.byte_size),
      width: r.width !== null ? Number(r.width) : null,
      height: r.height !== null ? Number(r.height) : null,
      createdAt: r.created_at,
      referenceCount: Number(r.ref_count),
    }));
  }

  getAsset(assetId: string): AssetRecord | null {
    const r = this.db
      .prepare(
        `SELECT a.id, a.project_id, a.sha256, a.relative_path, a.original_name, a.mime_type,
                a.byte_size, a.width, a.height, a.created_at,
                (SELECT COUNT(*) FROM asset_references ar WHERE ar.asset_id = a.id) AS ref_count
         FROM assets a
         WHERE a.id = ?`,
      )
      .get(assetId) as
      | {
          id: string;
          project_id: string;
          sha256: string;
          relative_path: string;
          original_name: string;
          mime_type: string;
          byte_size: number;
          width: number | null;
          height: number | null;
          created_at: string;
          ref_count: number;
        }
      | undefined;

    if (!r) return null;
    return {
      id: r.id,
      projectId: r.project_id,
      sha256: r.sha256,
      relativePath: r.relative_path,
      originalName: r.original_name,
      mimeType: r.mime_type,
      byteSize: Number(r.byte_size),
      width: r.width !== null ? Number(r.width) : null,
      height: r.height !== null ? Number(r.height) : null,
      createdAt: r.created_at,
      referenceCount: Number(r.ref_count),
    };
  }

  getAssetBySha256(sha256: string): AssetRecord | null {
    const row = this.db.prepare('SELECT id FROM assets WHERE sha256 = ?').get(sha256) as
      { id: string } | undefined;
    return row ? this.getAsset(row.id) : null;
  }

  insertAsset(input: {
    id: string;
    projectId: string;
    sha256: string;
    relativePath: string;
    originalName: string;
    mimeType: string;
    byteSize: number;
    width: number | null;
    height: number | null;
    nowIso: string;
  }): AssetRecord {
    this.assertWritable();
    this.db
      .prepare(
        `INSERT INTO assets (id, project_id, sha256, relative_path, original_name, mime_type, byte_size, width, height, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.projectId,
        input.sha256,
        input.relativePath,
        input.originalName,
        input.mimeType,
        input.byteSize,
        input.width,
        input.height,
        input.nowIso,
      );
    return this.getAsset(input.id)!;
  }

  deleteAsset(assetId: string): boolean {
    this.assertWritable();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM asset_references WHERE asset_id = ?').run(assetId);
      const res = this.db.prepare('DELETE FROM assets WHERE id = ?').run(assetId);
      this.db.exec('COMMIT');
      return Number(res.changes) > 0;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  listAssetReferences(): Array<{
    id: string;
    assetId: string;
    ownerType: string;
    ownerId: string;
    role: string;
  }> {
    const rows = this.db
      .prepare('SELECT id, asset_id, owner_type, owner_id, role FROM asset_references')
      .all() as Array<{
      id: string;
      asset_id: string;
      owner_type: string;
      owner_id: string;
      role: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      assetId: r.asset_id,
      ownerType: r.owner_type,
      ownerId: r.owner_id,
      role: r.role,
    }));
  }

  // ============================================================================
  // M5: Import Jobs
  // ============================================================================

  insertImportJob(input: {
    id: string;
    sourceName: string;
    sourceSha256: string | null;
    status: 'completed' | 'partial' | 'failed';
    report: ImportConversionReport | null;
    createdAt: string;
    completedAt: string | null;
  }): ImportJobRecord {
    this.assertWritable();
    this.db
      .prepare(
        `INSERT INTO import_jobs (id, source_name, source_sha256, status, report_json, created_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.sourceName,
        input.sourceSha256,
        input.status,
        input.report ? JSON.stringify(input.report) : null,
        input.createdAt,
        input.completedAt,
      );
    return {
      id: input.id,
      sourceName: input.sourceName,
      sourceSha256: input.sourceSha256,
      status: input.status,
      report: input.report,
      createdAt: input.createdAt,
      completedAt: input.completedAt,
    };
  }

  listImportJobs(): ImportJobRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, source_name, source_sha256, status, report_json, created_at, completed_at
         FROM import_jobs
         ORDER BY created_at DESC`,
      )
      .all() as Array<{
      id: string;
      source_name: string;
      source_sha256: string | null;
      status: 'completed' | 'partial' | 'failed';
      report_json: string | null;
      created_at: string;
      completed_at: string | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      sourceName: r.source_name,
      sourceSha256: r.source_sha256,
      status: r.status,
      report: r.report_json ? (JSON.parse(r.report_json) as ImportConversionReport) : null,
      createdAt: r.created_at,
      completedAt: r.completed_at,
    }));
  }

  // ============================================================================
  // M6-M7: Edition Profiles & Export Jobs
  // ============================================================================

  listEditionProfiles(): EditionProfile[] {
    const rows = this.db
      .prepare(
        `SELECT id, project_id, name, target, profile_json, created_at, updated_at
         FROM edition_profiles
         ORDER BY created_at ASC`,
      )
      .all() as Array<{
      id: string;
      project_id: string;
      name: string;
      target: EditionTarget;
      profile_json: string;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      name: r.name,
      target: r.target,
      config: EditionProfileConfigSchema.parse(JSON.parse(r.profile_json)),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  getEditionProfile(profileId: string): EditionProfile | null {
    const r = this.db
      .prepare(
        `SELECT id, project_id, name, target, profile_json, created_at, updated_at
         FROM edition_profiles
         WHERE id = ?`,
      )
      .get(profileId) as
      | {
          id: string;
          project_id: string;
          name: string;
          target: EditionTarget;
          profile_json: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!r) return null;
    return {
      id: r.id,
      projectId: r.project_id,
      name: r.name,
      target: r.target,
      config: EditionProfileConfigSchema.parse(JSON.parse(r.profile_json)),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  createEditionProfile(input: {
    id: string;
    projectId: string;
    name: string;
    target: EditionTarget;
    config: EditionProfileConfig;
    nowIso: string;
  }): EditionProfile {
    this.assertWritable();
    this.db
      .prepare(
        `INSERT INTO edition_profiles (id, project_id, name, target, profile_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.projectId,
        input.name,
        input.target,
        JSON.stringify(input.config),
        input.nowIso,
        input.nowIso,
      );
    return this.getEditionProfile(input.id)!;
  }

  updateEditionProfile(input: {
    profileId: string;
    name?: string;
    target?: EditionTarget;
    config?: EditionProfileConfig;
    nowIso: string;
  }): EditionProfile {
    this.assertWritable();
    const existing = this.getEditionProfile(input.profileId);
    if (!existing) {
      throw new StudioError(
        'DOCUMENT_NOT_FOUND',
        `Edition profile "${input.profileId}" not found.`,
      );
    }
    const nextName = input.name ?? existing.name;
    const nextTarget = input.target ?? existing.target;
    const nextConfig = input.config ?? existing.config;

    this.db
      .prepare(
        `UPDATE edition_profiles
         SET name = ?, target = ?, profile_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(nextName, nextTarget, JSON.stringify(nextConfig), input.nowIso, input.profileId);

    return this.getEditionProfile(input.profileId)!;
  }

  deleteEditionProfile(profileId: string): boolean {
    this.assertWritable();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('UPDATE export_jobs SET edition_profile_id = NULL WHERE edition_profile_id = ?')
        .run(profileId);
      const res = this.db.prepare('DELETE FROM edition_profiles WHERE id = ?').run(profileId);
      this.db.exec('COMMIT');
      return Number(res.changes) > 0;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  insertExportJob(input: {
    id: string;
    documentId: string;
    editionProfileId: string | null;
    snapshotRevisionId: string | null;
    targetFormat: 'pdf' | 'epub' | 'html' | 'markdown' | 'docx';
    status: 'completed' | 'failed';
    outputPath: string | null;
    report: ExportValidationReport | null;
    createdAt: string;
    completedAt: string | null;
  }): ExportJobRecord {
    this.assertWritable();
    this.db
      .prepare(
        `INSERT INTO export_jobs (id, document_id, edition_profile_id, snapshot_revision_id, target_format, status, output_path, report_json, created_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.documentId,
        input.editionProfileId,
        input.snapshotRevisionId,
        input.targetFormat,
        input.status,
        input.outputPath,
        input.report ? JSON.stringify(input.report) : null,
        input.createdAt,
        input.completedAt,
      );
    return {
      id: input.id,
      documentId: input.documentId,
      editionProfileId: input.editionProfileId,
      snapshotRevisionId: input.snapshotRevisionId,
      targetFormat: input.targetFormat,
      status: input.status,
      outputPath: input.outputPath,
      report: input.report,
      createdAt: input.createdAt,
      completedAt: input.completedAt,
    };
  }

  listExportJobs(): ExportJobRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, document_id, edition_profile_id, snapshot_revision_id, target_format, status, output_path, report_json, created_at, completed_at
         FROM export_jobs
         ORDER BY created_at DESC`,
      )
      .all() as Array<{
      id: string;
      document_id: string;
      edition_profile_id: string | null;
      snapshot_revision_id: string | null;
      target_format: 'pdf' | 'epub' | 'html' | 'markdown' | 'docx';
      status: 'completed' | 'failed';
      output_path: string | null;
      report_json: string | null;
      created_at: string;
      completed_at: string | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      documentId: r.document_id,
      editionProfileId: r.edition_profile_id,
      snapshotRevisionId: r.snapshot_revision_id,
      targetFormat: r.target_format,
      status: r.status,
      outputPath: r.output_path,
      report: r.report_json ? (JSON.parse(r.report_json) as ExportValidationReport) : null,
      createdAt: r.created_at,
      completedAt: r.completed_at,
    }));
  }

  private hasTable(tableName: string): boolean {
    const row = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(tableName) as { name: string } | undefined;
    return Boolean(row);
  }

  listResearchSources(): ResearchSource[] {
    if (!this.hasTable('research_sources')) return [];
    const rows = this.db
      .prepare(
        `SELECT id, project_id, source_type, title, authors_json, publisher, publication_date, url, asset_id, identifier, language, license_note, provenance, accessed_at, created_at, updated_at
         FROM research_sources
         ORDER BY updated_at DESC`,
      )
      .all() as Array<{
      id: string;
      project_id: string;
      source_type: ResearchSourceType;
      title: string;
      authors_json: string;
      publisher: string | null;
      publication_date: string | null;
      url: string | null;
      asset_id: string | null;
      identifier: string | null;
      language: string;
      license_note: string | null;
      provenance: string | null;
      accessed_at: string;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      sourceType: r.source_type,
      title: r.title,
      authors: JSON.parse(r.authors_json) as string[],
      publisher: r.publisher,
      publicationDate: r.publication_date,
      url: r.url,
      assetId: r.asset_id,
      identifier: r.identifier,
      language: r.language,
      licenseNote: r.license_note,
      provenance: r.provenance,
      accessedAt: r.accessed_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  getResearchSource(sourceId: string): ResearchSource | null {
    if (!this.hasTable('research_sources')) return null;
    const r = this.db
      .prepare(
        `SELECT id, project_id, source_type, title, authors_json, publisher, publication_date, url, asset_id, identifier, language, license_note, provenance, accessed_at, created_at, updated_at
         FROM research_sources
         WHERE id = ?`,
      )
      .get(sourceId) as
      | {
          id: string;
          project_id: string;
          source_type: ResearchSourceType;
          title: string;
          authors_json: string;
          publisher: string | null;
          publication_date: string | null;
          url: string | null;
          asset_id: string | null;
          identifier: string | null;
          language: string;
          license_note: string | null;
          provenance: string | null;
          accessed_at: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!r) return null;
    return {
      id: r.id,
      projectId: r.project_id,
      sourceType: r.source_type,
      title: r.title,
      authors: JSON.parse(r.authors_json) as string[],
      publisher: r.publisher,
      publicationDate: r.publication_date,
      url: r.url,
      assetId: r.asset_id,
      identifier: r.identifier,
      language: r.language,
      licenseNote: r.license_note,
      provenance: r.provenance,
      accessedAt: r.accessed_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  createResearchSource(input: {
    id: string;
    projectId: string;
    sourceType: ResearchSourceType;
    title: string;
    authors: string[];
    publisher: string | null;
    publicationDate: string | null;
    url: string | null;
    assetId: string | null;
    identifier: string | null;
    language: string;
    licenseNote: string | null;
    provenance: string | null;
    nowIso: string;
  }): ResearchSource {
    this.assertWritable();
    this.db
      .prepare(
        `INSERT INTO research_sources (
          id, project_id, source_type, title, authors_json, publisher, publication_date, url, asset_id, identifier, language, license_note, provenance, accessed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.projectId,
        input.sourceType,
        input.title,
        JSON.stringify(input.authors),
        input.publisher,
        input.publicationDate,
        input.url,
        input.assetId,
        input.identifier,
        input.language,
        input.licenseNote,
        input.provenance,
        input.nowIso,
        input.nowIso,
        input.nowIso,
      );

    return this.getResearchSource(input.id)!;
  }

  updateResearchSource(input: {
    sourceId: string;
    sourceType?: ResearchSourceType;
    title?: string;
    authors?: string[];
    publisher?: string | null;
    publicationDate?: string | null;
    url?: string | null;
    assetId?: string | null;
    identifier?: string | null;
    language?: string;
    licenseNote?: string | null;
    provenance?: string | null;
    nowIso: string;
  }): ResearchSource {
    this.assertWritable();
    const existing = this.getResearchSource(input.sourceId);
    if (!existing) {
      throw new StudioError('VALIDATION_ERROR', `Research source "${input.sourceId}" not found.`);
    }

    const nextSourceType = input.sourceType ?? existing.sourceType;
    const nextTitle = input.title ?? existing.title;
    const nextAuthors = input.authors ?? existing.authors;
    const nextPublisher = input.publisher !== undefined ? input.publisher : existing.publisher;
    const nextPubDate =
      input.publicationDate !== undefined ? input.publicationDate : existing.publicationDate;
    const nextUrl = input.url !== undefined ? input.url : existing.url;
    const nextAssetId = input.assetId !== undefined ? input.assetId : existing.assetId;
    const nextIdentifier = input.identifier !== undefined ? input.identifier : existing.identifier;
    const nextLanguage = input.language ?? existing.language;
    const nextLicense = input.licenseNote !== undefined ? input.licenseNote : existing.licenseNote;
    const nextProvenance = input.provenance !== undefined ? input.provenance : existing.provenance;

    this.db
      .prepare(
        `UPDATE research_sources
         SET source_type = ?, title = ?, authors_json = ?, publisher = ?, publication_date = ?, url = ?, asset_id = ?, identifier = ?, language = ?, license_note = ?, provenance = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        nextSourceType,
        nextTitle,
        JSON.stringify(nextAuthors),
        nextPublisher,
        nextPubDate,
        nextUrl,
        nextAssetId,
        nextIdentifier,
        nextLanguage,
        nextLicense,
        nextProvenance,
        input.nowIso,
        input.sourceId,
      );

    return this.getResearchSource(input.sourceId)!;
  }

  deleteResearchSource(sourceId: string): boolean {
    this.assertWritable();
    const res = this.db.prepare('DELETE FROM research_sources WHERE id = ?').run(sourceId);
    return Number(res.changes) > 0;
  }

  listResearchAnnotations(filter?: {
    sourceId?: string;
    documentId?: string;
  }): ResearchAnnotation[] {
    if (!this.hasTable('research_annotations')) return [];
    const clauses: string[] = [];
    const params: string[] = [];
    if (filter?.sourceId) {
      clauses.push('source_id = ?');
      params.push(filter.sourceId);
    }
    if (filter?.documentId) {
      clauses.push('document_id = ?');
      params.push(filter.documentId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT id, source_id, document_id, node_id, kind, locator, quote_text, note_text, created_at, updated_at
         FROM research_annotations
         ${whereSql}
         ORDER BY created_at DESC`,
      )
      .all(...params) as Array<{
      id: string;
      source_id: string;
      document_id: string | null;
      node_id: string | null;
      kind: ResearchAnnotationKind;
      locator: string | null;
      quote_text: string | null;
      note_text: string;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      sourceId: r.source_id,
      documentId: r.document_id,
      nodeId: r.node_id,
      kind: r.kind,
      locator: r.locator,
      quoteText: r.quote_text,
      noteText: r.note_text,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  createResearchAnnotation(input: {
    id: string;
    sourceId: string;
    documentId: string | null;
    nodeId: string | null;
    kind: ResearchAnnotationKind;
    locator: string | null;
    quoteText: string | null;
    noteText: string;
    nowIso: string;
  }): ResearchAnnotation {
    this.assertWritable();
    if (!this.getResearchSource(input.sourceId)) {
      throw new StudioError('VALIDATION_ERROR', `Research source "${input.sourceId}" not found.`);
    }
    this.db
      .prepare(
        `INSERT INTO research_annotations (
          id, source_id, document_id, node_id, kind, locator, quote_text, note_text, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.sourceId,
        input.documentId,
        input.nodeId,
        input.kind,
        input.locator,
        input.quoteText,
        input.noteText,
        input.nowIso,
        input.nowIso,
      );

    return {
      id: input.id,
      sourceId: input.sourceId,
      documentId: input.documentId,
      nodeId: input.nodeId,
      kind: input.kind,
      locator: input.locator,
      quoteText: input.quoteText,
      noteText: input.noteText,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    };
  }

  deleteResearchAnnotation(annotationId: string): boolean {
    this.assertWritable();
    const res = this.db.prepare('DELETE FROM research_annotations WHERE id = ?').run(annotationId);
    return Number(res.changes) > 0;
  }

  private hydrateThread(row: {
    id: string;
    project_id: string;
    document_id: string;
    anchor_node_id: string | null;
    anchor_quote: string | null;
    status: 'open' | 'resolved';
    author_name: string;
    created_at: string;
    updated_at: string;
  }): ReviewThread {
    const commentRows = this.db
      .prepare(
        `SELECT id, thread_id, author_name, body, created_at
         FROM review_comments
         WHERE thread_id = ?
         ORDER BY created_at ASC`,
      )
      .all(row.id) as Array<{
      id: string;
      thread_id: string;
      author_name: string;
      body: string;
      created_at: string;
    }>;

    const comments: ReviewComment[] = commentRows.map((c) => ({
      id: c.id,
      threadId: c.thread_id,
      authorName: c.author_name,
      body: c.body,
      createdAt: c.created_at,
    }));

    return {
      id: row.id,
      projectId: row.project_id,
      documentId: row.document_id,
      anchorNodeId: row.anchor_node_id,
      anchorQuote: row.anchor_quote,
      anchorStatus: 'active',
      status: row.status,
      authorName: row.author_name,
      comments,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listReviewThreads(documentId?: string): ReviewThread[] {
    if (!this.hasTable('review_threads')) return [];
    const rows = (
      documentId
        ? this.db
            .prepare(
              `SELECT id, project_id, document_id, anchor_node_id, anchor_quote, status, author_name, created_at, updated_at
               FROM review_threads
               WHERE document_id = ?
               ORDER BY updated_at DESC`,
            )
            .all(documentId)
        : this.db
            .prepare(
              `SELECT id, project_id, document_id, anchor_node_id, anchor_quote, status, author_name, created_at, updated_at
               FROM review_threads
               ORDER BY updated_at DESC`,
            )
            .all()
    ) as Array<{
      id: string;
      project_id: string;
      document_id: string;
      anchor_node_id: string | null;
      anchor_quote: string | null;
      status: 'open' | 'resolved';
      author_name: string;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => this.hydrateThread(r));
  }

  getReviewThread(threadId: string): ReviewThread | null {
    if (!this.hasTable('review_threads')) return null;
    const row = this.db
      .prepare(
        `SELECT id, project_id, document_id, anchor_node_id, anchor_quote, status, author_name, created_at, updated_at
         FROM review_threads
         WHERE id = ?`,
      )
      .get(threadId) as
      | {
          id: string;
          project_id: string;
          document_id: string;
          anchor_node_id: string | null;
          anchor_quote: string | null;
          status: 'open' | 'resolved';
          author_name: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    return row ? this.hydrateThread(row) : null;
  }

  createReviewThread(input: {
    id: string;
    commentId: string;
    projectId: string;
    documentId: string;
    anchorNodeId: string | null;
    anchorQuote: string | null;
    authorName: string;
    body: string;
    nowIso: string;
  }): ReviewThread {
    this.assertWritable();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO review_threads (
            id, project_id, document_id, anchor_node_id, anchor_quote, status, author_name, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
        )
        .run(
          input.id,
          input.projectId,
          input.documentId,
          input.anchorNodeId,
          input.anchorQuote,
          input.authorName,
          input.nowIso,
          input.nowIso,
        );

      this.db
        .prepare(
          `INSERT INTO review_comments (id, thread_id, author_name, body, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(input.commentId, input.id, input.authorName, input.body, input.nowIso);

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getReviewThread(input.id)!;
  }

  addReviewComment(input: {
    id: string;
    threadId: string;
    authorName: string;
    body: string;
    nowIso: string;
  }): ReviewThread {
    this.assertWritable();
    const existing = this.getReviewThread(input.threadId);
    if (!existing) {
      throw new StudioError('VALIDATION_ERROR', `Review thread "${input.threadId}" not found.`);
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO review_comments (id, thread_id, author_name, body, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(input.id, input.threadId, input.authorName, input.body, input.nowIso);

      this.db
        .prepare('UPDATE review_threads SET updated_at = ? WHERE id = ?')
        .run(input.nowIso, input.threadId);

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getReviewThread(input.threadId)!;
  }

  setReviewThreadStatus(input: {
    threadId: string;
    status: 'open' | 'resolved';
    nowIso: string;
  }): ReviewThread {
    this.assertWritable();
    const existing = this.getReviewThread(input.threadId);
    if (!existing) {
      throw new StudioError('VALIDATION_ERROR', `Review thread "${input.threadId}" not found.`);
    }
    this.db
      .prepare('UPDATE review_threads SET status = ?, updated_at = ? WHERE id = ?')
      .run(input.status, input.nowIso, input.threadId);
    return this.getReviewThread(input.threadId)!;
  }

  listReviewSuggestions(documentId?: string): ReviewSuggestion[] {
    if (!this.hasTable('review_suggestions')) return [];
    const rows = (
      documentId
        ? this.db
            .prepare(
              `SELECT id, project_id, document_id, target_node_id, original_text, proposed_text, status, author_name, created_at, resolved_at
               FROM review_suggestions
               WHERE document_id = ?
               ORDER BY created_at DESC`,
            )
            .all(documentId)
        : this.db
            .prepare(
              `SELECT id, project_id, document_id, target_node_id, original_text, proposed_text, status, author_name, created_at, resolved_at
               FROM review_suggestions
               ORDER BY created_at DESC`,
            )
            .all()
    ) as Array<{
      id: string;
      project_id: string;
      document_id: string;
      target_node_id: string | null;
      original_text: string;
      proposed_text: string;
      status: ReviewSuggestionStatus;
      author_name: string;
      created_at: string;
      resolved_at: string | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      documentId: r.document_id,
      targetNodeId: r.target_node_id,
      originalText: r.original_text,
      proposedText: r.proposed_text,
      status: r.status,
      authorName: r.author_name,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
    }));
  }

  getReviewSuggestion(suggestionId: string): ReviewSuggestion | null {
    if (!this.hasTable('review_suggestions')) return null;
    const r = this.db
      .prepare(
        `SELECT id, project_id, document_id, target_node_id, original_text, proposed_text, status, author_name, created_at, resolved_at
         FROM review_suggestions
         WHERE id = ?`,
      )
      .get(suggestionId) as
      | {
          id: string;
          project_id: string;
          document_id: string;
          target_node_id: string | null;
          original_text: string;
          proposed_text: string;
          status: ReviewSuggestionStatus;
          author_name: string;
          created_at: string;
          resolved_at: string | null;
        }
      | undefined;

    if (!r) return null;
    return {
      id: r.id,
      projectId: r.project_id,
      documentId: r.document_id,
      targetNodeId: r.target_node_id,
      originalText: r.original_text,
      proposedText: r.proposed_text,
      status: r.status,
      authorName: r.author_name,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
    };
  }

  createReviewSuggestion(input: {
    id: string;
    projectId: string;
    documentId: string;
    targetNodeId: string | null;
    originalText: string;
    proposedText: string;
    authorName: string;
    nowIso: string;
  }): ReviewSuggestion {
    this.assertWritable();
    this.db
      .prepare(
        `INSERT INTO review_suggestions (
          id, project_id, document_id, target_node_id, original_text, proposed_text, status, author_name, created_at, resolved_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, NULL)`,
      )
      .run(
        input.id,
        input.projectId,
        input.documentId,
        input.targetNodeId,
        input.originalText,
        input.proposedText,
        input.authorName,
        input.nowIso,
      );

    return this.getReviewSuggestion(input.id)!;
  }

  updateReviewSuggestionStatus(input: {
    suggestionId: string;
    status: ReviewSuggestionStatus;
    resolvedAt: string | null;
  }): ReviewSuggestion {
    this.assertWritable();
    const existing = this.getReviewSuggestion(input.suggestionId);
    if (!existing) {
      throw new StudioError('VALIDATION_ERROR', `Suggestion "${input.suggestionId}" not found.`);
    }
    this.db
      .prepare('UPDATE review_suggestions SET status = ?, resolved_at = ? WHERE id = ?')
      .run(input.status, input.resolvedAt, input.suggestionId);
    return this.getReviewSuggestion(input.suggestionId)!;
  }

  listEditorialGates(): EditorialGate[] {
    if (!this.hasTable('editorial_gates')) return [];
    const rows = this.db
      .prepare(
        `SELECT id, project_id, edition_profile_id, stage, approved_by, notes, updated_at
         FROM editorial_gates
         ORDER BY updated_at DESC`,
      )
      .all() as Array<{
      id: string;
      project_id: string;
      edition_profile_id: string | null;
      stage: EditorialGateStage;
      approved_by: string | null;
      notes: string | null;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      editionProfileId: r.edition_profile_id,
      stage: r.stage,
      approvedBy: r.approved_by,
      notes: r.notes,
      updatedAt: r.updated_at,
    }));
  }

  setEditorialGateStage(input: {
    id: string;
    projectId: string;
    editionProfileId: string | null;
    stage: EditorialGateStage;
    approvedBy: string | null;
    notes: string | null;
    nowIso: string;
  }): EditorialGate {
    this.assertWritable();
    const existing = (
      input.editionProfileId
        ? this.db
            .prepare(
              'SELECT id FROM editorial_gates WHERE project_id = ? AND edition_profile_id = ?',
            )
            .get(input.projectId, input.editionProfileId)
        : this.db
            .prepare(
              'SELECT id FROM editorial_gates WHERE project_id = ? AND edition_profile_id IS NULL',
            )
            .get(input.projectId)
    ) as { id: string } | undefined;

    if (existing) {
      this.db
        .prepare(
          `UPDATE editorial_gates
           SET stage = ?, approved_by = ?, notes = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(input.stage, input.approvedBy, input.notes, input.nowIso, existing.id);
      return {
        id: existing.id,
        projectId: input.projectId,
        editionProfileId: input.editionProfileId,
        stage: input.stage,
        approvedBy: input.approvedBy,
        notes: input.notes,
        updatedAt: input.nowIso,
      };
    }

    this.db
      .prepare(
        `INSERT INTO editorial_gates (
          id, project_id, edition_profile_id, stage, approved_by, notes, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.projectId,
        input.editionProfileId,
        input.stage,
        input.approvedBy,
        input.notes,
        input.nowIso,
      );

    return {
      id: input.id,
      projectId: input.projectId,
      editionProfileId: input.editionProfileId,
      stage: input.stage,
      approvedBy: input.approvedBy,
      notes: input.notes,
      updatedAt: input.nowIso,
    };
  }

  // ============================================================================
  // M6: Composition Pages & Frames Persistence
  // ============================================================================

  private listFramesForPage(pageId: string): CompositionFrame[] {
    if (!this.hasTable('composition_frames')) return [];
    const hasExtended = this.hasColumn('composition_frames', 'font_family');
    const hasLinked = this.hasColumn('composition_frames', 'linked_next_frame_id');
    const rows = this.db
      .prepare(
        hasExtended
          ? `SELECT id, page_id, frame_type, x_mm, y_mm, width_mm, height_mm, z_index, locked, visible, columns, text_content, asset_id, fill_color, stroke_color, font_size_pt, font_family, text_align, opacity, rotation_deg, image_fit, ${hasLinked ? 'linked_next_frame_id' : 'NULL AS linked_next_frame_id'}
             FROM composition_frames
             WHERE page_id = ?
             ORDER BY z_index ASC, id ASC`
          : `SELECT id, page_id, frame_type, x_mm, y_mm, width_mm, height_mm, z_index, locked, visible, columns, text_content, asset_id, fill_color, stroke_color, font_size_pt, 'serif' AS font_family, 'left' AS text_align, 1 AS opacity, 0 AS rotation_deg, 'cover' AS image_fit, NULL AS linked_next_frame_id
             FROM composition_frames
             WHERE page_id = ?
             ORDER BY z_index ASC, id ASC`,
      )
      .all(pageId) as Array<{
      id: string;
      page_id: string;
      frame_type: CompositionFrameType;
      x_mm: number;
      y_mm: number;
      width_mm: number;
      height_mm: number;
      z_index: number;
      locked: number;
      visible: number;
      columns: number;
      text_content: string | null;
      asset_id: string | null;
      fill_color: string | null;
      stroke_color: string | null;
      font_size_pt: number;
      font_family: CompositionFrameFontFamily;
      text_align: CompositionFrameTextAlign;
      opacity: number;
      rotation_deg: number;
      image_fit: CompositionFrameImageFit;
      linked_next_frame_id: string | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      pageId: r.page_id,
      frameType: r.frame_type,
      xMm: r.x_mm,
      yMm: r.y_mm,
      widthMm: r.width_mm,
      heightMm: r.height_mm,
      zIndex: r.z_index,
      locked: Boolean(r.locked),
      visible: Boolean(r.visible),
      columns: r.columns,
      textContent: r.text_content,
      assetId: r.asset_id,
      fillColor: r.fill_color,
      strokeColor: r.stroke_color,
      fontSizePt: r.font_size_pt,
      fontFamily: r.font_family ?? 'serif',
      textAlign: r.text_align ?? 'left',
      opacity: typeof r.opacity === 'number' ? r.opacity : 1,
      rotationDeg: typeof r.rotation_deg === 'number' ? r.rotation_deg : 0,
      imageFit: r.image_fit ?? 'cover',
      linkedNextFrameId: r.linked_next_frame_id ?? null,
    }));
  }

  private mapCompositionPageRow(row: {
    id: string;
    project_id: string;
    edition_profile_id: string | null;
    page_number: number;
    master_name: string;
    width_mm: number;
    height_mm: number;
    margin_top_mm: number;
    margin_bottom_mm: number;
    margin_inside_mm: number;
    margin_outside_mm: number;
    bleed_mm: number;
    created_at: string;
    updated_at: string;
  }): CompositionPage {
    return {
      id: row.id,
      projectId: row.project_id,
      editionProfileId: row.edition_profile_id,
      pageNumber: row.page_number,
      masterName: row.master_name,
      widthMm: row.width_mm,
      heightMm: row.height_mm,
      marginTopMm: row.margin_top_mm,
      marginBottomMm: row.margin_bottom_mm,
      marginInsideMm: row.margin_inside_mm,
      marginOutsideMm: row.margin_outside_mm,
      bleedMm: row.bleed_mm,
      frames: this.listFramesForPage(row.id),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listCompositionPages(): CompositionPage[] {
    if (!this.hasTable('composition_pages')) return [];
    const rows = this.db
      .prepare(
        `SELECT id, project_id, edition_profile_id, page_number, master_name, width_mm, height_mm, margin_top_mm, margin_bottom_mm, margin_inside_mm, margin_outside_mm, bleed_mm, created_at, updated_at
         FROM composition_pages
         ORDER BY page_number ASC, created_at ASC`,
      )
      .all() as Array<{
      id: string;
      project_id: string;
      edition_profile_id: string | null;
      page_number: number;
      master_name: string;
      width_mm: number;
      height_mm: number;
      margin_top_mm: number;
      margin_bottom_mm: number;
      margin_inside_mm: number;
      margin_outside_mm: number;
      bleed_mm: number;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => this.mapCompositionPageRow(r));
  }

  getCompositionPage(pageId: string): CompositionPage | null {
    if (!this.hasTable('composition_pages')) return null;
    const row = this.db
      .prepare(
        `SELECT id, project_id, edition_profile_id, page_number, master_name, width_mm, height_mm, margin_top_mm, margin_bottom_mm, margin_inside_mm, margin_outside_mm, bleed_mm, created_at, updated_at
         FROM composition_pages
         WHERE id = ?`,
      )
      .get(pageId) as
      | {
          id: string;
          project_id: string;
          edition_profile_id: string | null;
          page_number: number;
          master_name: string;
          width_mm: number;
          height_mm: number;
          margin_top_mm: number;
          margin_bottom_mm: number;
          margin_inside_mm: number;
          margin_outside_mm: number;
          bleed_mm: number;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    return row ? this.mapCompositionPageRow(row) : null;
  }

  createCompositionPage(input: {
    id: string;
    projectId: string;
    editionProfileId: string | null;
    pageNumber: number;
    masterName: string;
    widthMm: number;
    heightMm: number;
    marginTopMm: number;
    marginBottomMm: number;
    marginInsideMm: number;
    marginOutsideMm: number;
    bleedMm: number;
    nowIso: string;
  }): CompositionPage {
    this.assertWritable();
    this.db
      .prepare(
        `INSERT INTO composition_pages (id, project_id, edition_profile_id, page_number, master_name, width_mm, height_mm, margin_top_mm, margin_bottom_mm, margin_inside_mm, margin_outside_mm, bleed_mm, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.projectId,
        input.editionProfileId,
        input.pageNumber,
        input.masterName,
        input.widthMm,
        input.heightMm,
        input.marginTopMm,
        input.marginBottomMm,
        input.marginInsideMm,
        input.marginOutsideMm,
        input.bleedMm,
        input.nowIso,
        input.nowIso,
      );
    return this.getCompositionPage(input.id)!;
  }

  updateCompositionPage(input: {
    pageId: string;
    masterName?: string;
    pageNumber?: number;
    widthMm?: number;
    heightMm?: number;
    marginTopMm?: number;
    marginBottomMm?: number;
    marginInsideMm?: number;
    marginOutsideMm?: number;
    bleedMm?: number;
    nowIso: string;
  }): CompositionPage {
    this.assertWritable();
    const existing = this.getCompositionPage(input.pageId);
    if (!existing) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Composition page "${input.pageId}" not found.`);
    }
    this.db
      .prepare(
        `UPDATE composition_pages
         SET master_name = ?, page_number = ?, width_mm = ?, height_mm = ?, margin_top_mm = ?, margin_bottom_mm = ?, margin_inside_mm = ?, margin_outside_mm = ?, bleed_mm = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.masterName ?? existing.masterName,
        input.pageNumber ?? existing.pageNumber,
        input.widthMm ?? existing.widthMm,
        input.heightMm ?? existing.heightMm,
        input.marginTopMm ?? existing.marginTopMm,
        input.marginBottomMm ?? existing.marginBottomMm,
        input.marginInsideMm ?? existing.marginInsideMm,
        input.marginOutsideMm ?? existing.marginOutsideMm,
        input.bleedMm ?? existing.bleedMm,
        input.nowIso,
        input.pageId,
      );
    return this.getCompositionPage(input.pageId)!;
  }

  deleteCompositionPage(pageId: string): boolean {
    this.assertWritable();
    if (!this.hasTable('composition_pages')) return false;
    const res = this.db.prepare('DELETE FROM composition_pages WHERE id = ?').run(pageId);
    return Number(res.changes) > 0;
  }

  replaceCompositionPageFrames(input: {
    pageId: string;
    frames: Array<{
      id: string;
      frameType: CompositionFrameType;
      xMm: number;
      yMm: number;
      widthMm: number;
      heightMm: number;
      zIndex: number;
      locked: boolean;
      visible: boolean;
      columns: number;
      textContent: string | null;
      assetId: string | null;
      fillColor: string | null;
      strokeColor: string | null;
      fontSizePt: number;
      fontFamily: CompositionFrameFontFamily;
      textAlign: CompositionFrameTextAlign;
      opacity: number;
      rotationDeg: number;
      imageFit: CompositionFrameImageFit;
      linkedNextFrameId: string | null;
    }>;
    nowIso: string;
  }): CompositionPage {
    this.assertWritable();
    const existing = this.getCompositionPage(input.pageId);
    if (!existing) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Composition page "${input.pageId}" not found.`);
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM composition_frames WHERE page_id = ?').run(input.pageId);
      const insertFrame = this.db.prepare(
        `INSERT INTO composition_frames (id, page_id, frame_type, x_mm, y_mm, width_mm, height_mm, z_index, locked, visible, columns, text_content, asset_id, fill_color, stroke_color, font_size_pt, font_family, text_align, opacity, rotation_deg, image_fit, linked_next_frame_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const frame of input.frames) {
        insertFrame.run(
          frame.id,
          input.pageId,
          frame.frameType,
          frame.xMm,
          frame.yMm,
          frame.widthMm,
          frame.heightMm,
          frame.zIndex,
          frame.locked ? 1 : 0,
          frame.visible ? 1 : 0,
          frame.columns,
          frame.textContent,
          frame.assetId,
          frame.fillColor,
          frame.strokeColor,
          frame.fontSizePt,
          frame.fontFamily,
          frame.textAlign,
          frame.opacity,
          frame.rotationDeg,
          frame.imageFit,
          frame.linkedNextFrameId ?? null,
        );
      }
      this.db
        .prepare('UPDATE composition_pages SET updated_at = ? WHERE id = ?')
        .run(input.nowIso, input.pageId);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getCompositionPage(input.pageId)!;
  }

  listCustomCompositionMasters(): CompositionMasterPage[] {
    const raw = this.getProjectMeta()['composition_masters'];
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const out: CompositionMasterPage[] = [];
      for (const item of parsed) {
        const res = CompositionMasterPageSchema.safeParse(item);
        if (res.success) {
          out.push(res.data);
        }
      }
      return out;
    } catch {
      return [];
    }
  }

  saveCustomCompositionMaster(master: CompositionMasterPage): CompositionMasterPage {
    this.assertWritable();
    const validated = CompositionMasterPageSchema.parse({ ...master, builtIn: false });
    const existing = this.listCustomCompositionMasters();
    const next = [...existing.filter((m) => m.id !== validated.id), validated];
    this.setProjectMeta('composition_masters', JSON.stringify(next));
    return validated;
  }

  deleteCustomCompositionMaster(masterId: string): boolean {
    this.assertWritable();
    const existing = this.listCustomCompositionMasters();
    const next = existing.filter((m) => m.id !== masterId);
    if (next.length === existing.length) return false;
    this.setProjectMeta('composition_masters', JSON.stringify(next));
    return true;
  }

  listCodexEntries(kind?: CodexEntryKind): CodexEntry[] {
    if (!this.hasTable('codex_entries')) return [];
    const rows = (
      kind
        ? this.db
            .prepare(
              `SELECT id, project_id, kind, name, aliases_json, summary, notes, created_at, updated_at
               FROM codex_entries WHERE kind = ? ORDER BY name COLLATE NOCASE ASC`,
            )
            .all(kind)
        : this.db
            .prepare(
              `SELECT id, project_id, kind, name, aliases_json, summary, notes, created_at, updated_at
               FROM codex_entries ORDER BY kind ASC, name COLLATE NOCASE ASC`,
            )
            .all()
    ) as Array<{
      id: string;
      project_id: string;
      kind: CodexEntryKind;
      name: string;
      aliases_json: string;
      summary: string;
      notes: string;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      kind: r.kind,
      name: r.name,
      aliases: (() => {
        try {
          const parsed = JSON.parse(r.aliases_json) as unknown;
          return Array.isArray(parsed) ? parsed.map(String) : [];
        } catch {
          return [];
        }
      })(),
      summary: r.summary,
      notes: r.notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  upsertCodexEntry(input: {
    id: string;
    projectId: string;
    kind: CodexEntryKind;
    name: string;
    aliases: string[];
    summary: string;
    notes: string;
    nowIso: string;
  }): CodexEntry {
    this.assertWritable();
    const aliasesJson = JSON.stringify(input.aliases);
    const existing = this.db
      .prepare('SELECT id, created_at FROM codex_entries WHERE id = ?')
      .get(input.id) as { id: string; created_at: string } | undefined;

    if (existing) {
      this.db
        .prepare(
          `UPDATE codex_entries
           SET kind = ?, name = ?, aliases_json = ?, summary = ?, notes = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          input.kind,
          input.name,
          aliasesJson,
          input.summary,
          input.notes,
          input.nowIso,
          input.id,
        );
      return {
        id: input.id,
        projectId: input.projectId,
        kind: input.kind,
        name: input.name,
        aliases: input.aliases,
        summary: input.summary,
        notes: input.notes,
        createdAt: existing.created_at,
        updatedAt: input.nowIso,
      };
    }

    this.db
      .prepare(
        `INSERT INTO codex_entries (id, project_id, kind, name, aliases_json, summary, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.projectId,
        input.kind,
        input.name,
        aliasesJson,
        input.summary,
        input.notes,
        input.nowIso,
        input.nowIso,
      );
    return {
      id: input.id,
      projectId: input.projectId,
      kind: input.kind,
      name: input.name,
      aliases: input.aliases,
      summary: input.summary,
      notes: input.notes,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    };
  }

  deleteCodexEntry(entryId: string): boolean {
    this.assertWritable();
    if (!this.hasTable('codex_entries')) return false;
    const res = this.db.prepare('DELETE FROM codex_entries WHERE id = ?').run(entryId);
    return Number(res.changes ?? 0) > 0;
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
      if (this.hasTable('research_sources')) {
        this.db.prepare('UPDATE research_sources SET project_id = ?').run(newProjectId);
      }
      if (this.hasTable('review_threads')) {
        this.db.prepare('UPDATE review_threads SET project_id = ?').run(newProjectId);
      }
      if (this.hasTable('review_suggestions')) {
        this.db.prepare('UPDATE review_suggestions SET project_id = ?').run(newProjectId);
      }
      if (this.hasTable('editorial_gates')) {
        this.db.prepare('UPDATE editorial_gates SET project_id = ?').run(newProjectId);
      }
      if (this.hasTable('composition_pages')) {
        this.db.prepare('UPDATE composition_pages SET project_id = ?').run(newProjectId);
      }
      if (this.hasTable('codex_entries')) {
        this.db.prepare('UPDATE codex_entries SET project_id = ?').run(newProjectId);
      }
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

        // Seed default Trade Paperback edition profile for immediate preview & publishing (M6-M7)
        db.prepare(
          `INSERT INTO edition_profiles (id, project_id, name, target, profile_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          generateUuidV7(),
          manifest.projectId,
          'Trade Paperback (6 × 9 in)',
          'both',
          JSON.stringify(DEFAULT_EDITION_CONFIG),
          manifest.createdAt,
          manifest.updatedAt,
        );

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
