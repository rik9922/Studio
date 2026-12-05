import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_VERSION, PROJECT_DB_SCHEMA_VERSION, type ManuscriptDocument } from '@ucs/contracts';
import type { DirectoryPickerPort } from '@ucs/domain';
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

const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function createHarness() {
  const root = makeTempDir('ucs-m8-');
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

describe('M8 Research Studio & Editorial Review Workflows', () => {
  it('supports source CRUD, URL validation, duplicate detection, bibliography formats, annotations, and preflight', async () => {
    const { root, workspaceDir, service, workspaceRepo, invoke } = createHarness();
    try {
      const created = await invoke<{
        manifest: { projectId: string; packagePath?: string };
        packagePath: string;
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'Research Book',
        projectType: 'book',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;
      const docId = created.documents[0]!.id;

      // Reject unsafe URL schemes
      await expect(
        invoke('research.createSource', {
          projectId,
          sourceType: 'web',
          title: 'Bad Link',
          url: 'javascript:alert(1)',
        }),
      ).rejects.toThrow(/VALIDATION_ERROR/);

      // Reject missing linked asset
      await expect(
        invoke('research.createSource', {
          projectId,
          sourceType: 'pdf',
          title: 'Missing Asset',
          assetId: 'nonexistent-asset',
        }),
      ).rejects.toThrow(/ASSET_MISSING/);

      const imgPath = path.join(root, 'plate.png');
      fs.writeFileSync(imgPath, TINY_PNG);
      const asset = await invoke<{ id: string }>('asset.import', {
        projectId,
        sourcePath: imgPath,
      });

      const s1 = await invoke<{ id: string; title: string }>('research.createSource', {
        projectId,
        sourceType: 'book',
        title: 'Elements of Typographic Style',
        authors: ['Robert Bringhurst'],
        publisher: 'Hartley & Marks',
        publicationDate: '2004',
        identifier: 'ISBN-978-0881792065',
        url: 'https://example.org/typography',
        assetId: asset.id,
      });

      const s2 = await invoke<{ id: string }>('research.createSource', {
        projectId,
        sourceType: 'book',
        title: 'Elements of Typographic Style (Copy)',
        authors: ['Robert Bringhurst'],
        identifier: 'isbn-978-0881792065',
      });

      // Update s2 title and verify update works
      const updatedS2 = await invoke<{ title: string }>('research.updateSource', {
        projectId,
        sourceId: s2.id,
        title: 'Elements of Typographic Style — Reprint',
      });
      expect(updatedS2.title).toBe('Elements of Typographic Style — Reprint');

      // Duplicate detection by normalized identifier
      const dupes = await invoke<Array<{ reason: string; sourceIds: string[] }>>(
        'research.detectDuplicates',
        { projectId },
      );
      expect(
        dupes.some(
          (d) =>
            d.reason === 'identifier' && d.sourceIds.includes(s1.id) && d.sourceIds.includes(s2.id),
        ),
      ).toBe(true);

      // Bibliography generation in all 4 formats
      for (const style of ['apa', 'chicago', 'mla', 'bibtex'] as const) {
        const bib = await invoke<{
          style: string;
          entries: Array<{ citation: string }>;
          formattedText: string;
        }>('research.generateBibliography', { projectId, style });
        expect(bib.style).toBe(style);
        expect(bib.entries.length).toBe(2);
        expect(bib.formattedText).toContain('Bringhurst');
      }

      // Attach annotation linking s1 to docId; leave s2 uncited
      const ann = await invoke<{ id: string }>('research.createAnnotation', {
        projectId,
        sourceId: s1.id,
        documentId: docId,
        kind: 'quote',
        locator: 'p. 24',
        quoteText: 'Typography exists to honor content.',
        noteText: 'Use in foreword epigraph.',
      });
      expect(ann.id).toBeTruthy();

      const preflight = await invoke<{
        totalSources: number;
        citedSources: number;
        uncitedSourceIds: string[];
        missingMetadataFindings: Array<{ sourceId: string; missingFields: string[] }>;
        brokenAssetLinkIds: string[];
      }>('research.preflight', { projectId });
      expect(preflight.totalSources).toBe(2);
      expect(preflight.citedSources).toBe(1);
      expect(preflight.uncitedSourceIds).toEqual([s2.id]);
      expect(preflight.brokenAssetLinkIds).toEqual([]);
      expect(
        preflight.missingMetadataFindings.some(
          (f) => f.sourceId === s2.id && f.missingFields.includes('publicationDate'),
        ),
      ).toBe(true);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('supports review threads with stale-anchor detection, accepting suggestions with revision snapshots, and editorial gates', async () => {
    const { workspaceDir, service, workspaceRepo, invoke } = createHarness();
    try {
      const created = await invoke<{
        manifest: { projectId: string };
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'Editorial Review Book',
        projectType: 'book',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;
      const docId = created.documents[0]!.id;

      const initialDoc: ManuscriptDocument = {
        schemaVersion: 1,
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 1 },
            content: [{ type: 'text', text: 'Chapter One' }],
          },
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'The misty harbor awaited the quiet dawn.' }],
          },
        ],
      };
      await invoke('document.saveContent', {
        projectId,
        documentId: docId,
        document: initialDoc,
      });

      // Create an anchored review thread
      const thread = await invoke<{
        id: string;
        anchorStatus: string;
        status: string;
        comments: unknown[];
      }>('review.createThread', {
        projectId,
        documentId: docId,
        anchorQuote: 'misty harbor',
        authorName: 'Copy Editor',
        body: 'Consider strengthening this adjective.',
      });
      expect(thread.anchorStatus).toBe('active');
      expect(thread.comments).toHaveLength(1);

      // Reply and resolve thread
      const withReply = await invoke<{ comments: unknown[] }>('review.addComment', {
        projectId,
        threadId: thread.id,
        authorName: 'Author',
        body: 'Good idea, updating via suggestion.',
      });
      expect(withReply.comments).toHaveLength(2);

      // Propose suggestion replacing "misty harbor" -> "lantern-lit harbor"
      const sug = await invoke<{ id: string; status: string }>('review.createSuggestion', {
        projectId,
        documentId: docId,
        originalText: 'misty harbor',
        proposedText: 'lantern-lit harbor',
        authorName: 'Copy Editor',
      });
      expect(sug.status).toBe('open');

      // Accept suggestion -> updates manuscript, FTS5 index, creates 'suggestion' revision
      const resolved = await invoke<{
        suggestion: { status: string };
        updatedDocument?: { stats: { wordCount: number }; document: ManuscriptDocument };
      }>('review.resolveSuggestion', {
        projectId,
        suggestionId: sug.id,
        action: 'accept',
      });
      expect(resolved.suggestion.status).toBe('accepted');
      expect(JSON.stringify(resolved.updatedDocument?.document)).toContain('lantern-lit harbor');

      const searchHits = await invoke<Array<{ documentId: string }>>('document.search', {
        projectId,
        query: 'lantern',
      });
      expect(searchHits.some((h) => h.documentId === docId)).toBe(true);

      const revisions = await invoke<Array<{ source: string }>>('revision.list', {
        projectId,
        documentId: docId,
      });
      expect(revisions.some((r) => r.source === 'suggestion')).toBe(true);

      // Thread anchorQuote ("misty harbor") is now missing -> stale-anchor detected!
      const threadsAfterEdit = await invoke<Array<{ id: string; anchorStatus: string }>>(
        'review.listThreads',
        { projectId, documentId: docId },
      );
      expect(threadsAfterEdit.find((t) => t.id === thread.id)?.anchorStatus).toBe('stale');

      // Record Editorial Gate & close thread
      const resolvedThread = await invoke<{ status: string }>('review.setThreadStatus', {
        projectId,
        threadId: thread.id,
        status: 'resolved',
      });
      expect(resolvedThread.status).toBe('resolved');

      const gate = await invoke<{ stage: string; approvedBy: string | null }>(
        'review.setGateStage',
        {
          projectId,
          stage: 'approved',
          approvedBy: 'Chief Editor',
          notes: 'All copy edits applied.',
        },
      );
      expect(gate.stage).toBe('approved');
      expect(gate.approvedBy).toBe('Chief Editor');
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('migrates an existing v1 project SQLite database to v2 cleanly on project.open', async () => {
    const { workspaceDir, service, workspaceRepo, invoke } = createHarness();
    try {
      const created = await invoke<{
        manifest: { projectId: string };
        packagePath: string;
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'Legacy v1 Project',
        projectType: 'book',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;
      const pkgPath = created.packagePath;

      await invoke('project.close', { projectId });

      // Downgrade project on disk to v1 state to simulate opening an older package
      const sqlitePath = path.join(pkgPath, 'database', 'project.sqlite');
      const db = new DatabaseSync(sqlitePath);
      db.exec(`
        DROP TABLE IF EXISTS research_annotations;
        DROP TABLE IF EXISTS research_sources;
        DROP TABLE IF EXISTS review_comments;
        DROP TABLE IF EXISTS review_threads;
        DROP TABLE IF EXISTS review_suggestions;
        DROP TABLE IF EXISTS editorial_gates;
        DELETE FROM schema_migrations WHERE version > 1;
        UPDATE project_meta SET value = '1' WHERE key = 'schema_version';
      `);
      db.close();

      const manifestPath = path.join(pkgPath, 'project.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest.schemaVersion = 1;
      manifest.database.schemaVersion = 1;
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

      const reopened = await invoke<{
        readOnly: boolean;
        documents: Array<{ id: string }>;
      }>('project.open', { projectPath: pkgPath });
      expect(reopened.readOnly).toBe(false);
      expect(reopened.documents).toHaveLength(1);

      // Verify schema_version upgraded to current and research creation works immediately
      const dbAfter = new DatabaseSync(sqlitePath);
      const row = dbAfter
        .prepare("SELECT value FROM project_meta WHERE key = 'schema_version'")
        .get() as { value: string };
      dbAfter.close();
      expect(Number(row.value)).toBeGreaterThanOrEqual(2);
      expect(PROJECT_DB_SCHEMA_VERSION).toBeGreaterThanOrEqual(2);

      const src = await invoke<{ id: string }>('research.createSource', {
        projectId,
        sourceType: 'archive',
        title: 'Post-Migration Source',
      });
      expect(src.id).toBeTruthy();
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });
});
