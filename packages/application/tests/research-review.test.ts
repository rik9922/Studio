import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_VERSION, PROJECT_DB_SCHEMA_VERSION, type ManuscriptDocument } from '@ucs/contracts';
import {
  analyzeProseDiagnostics,
  computeLinkedTextFlows,
  detectCodexMentions,
  extractInlineSuggestions,
  resolveInlineSuggestionMarksInDoc,
  stripUnacceptedSuggestions,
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

  it('strips unaccepted inline suggestions from exports, imports BibTeX/RIS/DOI, runs offline prose diagnostics & codex, and threads composition frames', async () => {
    const { workspaceDir, service, workspaceRepo, invoke } = createHarness();
    try {
      const created = await invoke<{
        manifest: { projectId: string };
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'P2 Verification Book',
        projectType: 'book',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;
      const docId = created.documents[0]!.id;

      // Inline suggestion marks: originalText preserved when unaccepted; inserted text NEVER leaks into exports!
      const docWithInlineSug: ManuscriptDocument = {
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
            content: [
              { type: 'text', text: 'Elena Vance walked across the ' },
              {
                type: 'text',
                text: 'misty ',
                marks: [
                  { type: 'suggestionDelete', suggestionId: 'sug-p2-1', authorName: 'Editor' },
                ],
              },
              {
                type: 'text',
                text: 'sunlit ',
                marks: [
                  { type: 'suggestionInsert', suggestionId: 'sug-p2-1', authorName: 'Editor' },
                ],
              },
              {
                type: 'text',
                text: 'bridge. She felt it was built by ancient guilds.',
              },
            ],
          },
        ],
      };

      const stripped = stripUnacceptedSuggestions(docWithInlineSug);
      const strippedPlain = JSON.stringify(stripped);
      expect(strippedPlain).toContain('misty');
      expect(strippedPlain).not.toContain('sunlit');

      await invoke('document.saveContent', {
        projectId,
        documentId: docId,
        document: docWithInlineSug,
        createRevision: true,
        revisionSource: 'manual',
      });

      const editions = await invoke<Array<{ id: string }>>('edition.list', { projectId });
      const mdJob = await invoke<{ outputPath: string }>('publish.exportMarkdown', {
        projectId,
        documentId: docId,
        editionProfileId: editions[0]!.id,
      });
      const exportedMd = fs.readFileSync(mdJob.outputPath, 'utf8');
      expect(exportedMd).toContain('misty bridge');
      expect(exportedMd).not.toContain('sunlit');

      // Extract & accept inline suggestion
      const extracted = extractInlineSuggestions(docWithInlineSug);
      expect(extracted).toHaveLength(1);
      expect(extracted[0]!.deletedText).toBe('misty ');
      expect(extracted[0]!.insertedText).toBe('sunlit ');
      const accepted = resolveInlineSuggestionMarksInDoc(docWithInlineSug, 'sug-p2-1', 'accept');
      expect(accepted.matched).toBe(true);
      expect(JSON.stringify(accepted.updatedDoc)).toContain('sunlit');
      expect(JSON.stringify(accepted.updatedDoc)).not.toContain('misty');

      // Offline Prose Diagnostics
      const diag = analyzeProseDiagnostics(docWithInlineSug);
      expect(diag.wordCount).toBeGreaterThan(8);
      expect(diag.passiveVoiceHits.length).toBeGreaterThanOrEqual(1);
      expect(diag.filterWordHits.length).toBeGreaterThanOrEqual(1);

      // BibTeX / RIS / DOI offline imports
      const bibRes = await invoke<{ importedCount: number }>('research.importText', {
        projectId,
        format: 'bibtex',
        rawText: `@book{bringhurst2004, title={The Elements of Typographic Style}, author={Robert Bringhurst}, publisher={Hartley & Marks}, year={2004}}`,
      });
      expect(bibRes.importedCount).toBe(1);
      const risRes = await invoke<{ importedCount: number }>('research.importText', {
        projectId,
        format: 'ris',
        rawText: `TY  - JOUR\nTI  - Paged Media Typography\nAU  - Ellen Lupton\nPY  - 2023\nDO  - 10.1000/typo2023\nER  -`,
      });
      expect(risRes.importedCount).toBe(1);
      const doiRes = await invoke<{ importedCount: number; skippedDuplicates: number }>(
        'research.importText',
        {
          projectId,
          format: 'doi',
          rawText: `10.1000/typo2023\nhttps://doi.org/10.5555/newpaper`,
        },
      );
      expect(doiRes.importedCount).toBe(1);
      expect(doiRes.skippedDuplicates).toBe(1);

      // Project Codex CRUD + automatic prose mention detection
      const codex = await invoke<{ id: string; name: string }>('codex.upsert', {
        projectId,
        kind: 'character',
        name: 'Elena Vance',
        aliases: ['Elena'],
        summary: 'Lead cartographer.',
        notes: '',
      });
      const codexList = await invoke<
        Array<{
          id: string;
          projectId: string;
          kind: 'character';
          name: string;
          aliases: string[];
          summary: string;
          notes: string;
          createdAt: string;
          updatedAt: string;
        }>
      >('codex.list', { projectId });
      expect(codexList).toHaveLength(1);
      const mentions = detectCodexMentions(docWithInlineSug, codexList);
      expect(mentions[0]!.mentionCount).toBe(1);
      const del = await invoke<{ deleted: boolean }>('codex.delete', {
        projectId,
        entryId: codex.id,
      });
      expect(del.deleted).toBe(true);

      // Linked text-frame threading in Composition Studio
      const p1 = await invoke<{ id: string; pageNumber: number; frames: Array<{ id: string }> }>(
        'composition.createPage',
        { projectId, masterName: 'standard' },
      );
      const p2 = await invoke<{ id: string; pageNumber: number; frames: Array<{ id: string }> }>(
        'composition.createPage',
        { projectId, masterName: 'standard' },
      );
      const longText = 'Word '.repeat(1400).trim();
      const savedP2 = await invoke<{
        id: string;
        frames: Array<{ id: string }>;
      }>('composition.saveFrames', {
        projectId,
        pageId: p2.id,
        frames: [
          {
            frameType: 'text',
            xMm: 22,
            yMm: 20,
            widthMm: 100,
            heightMm: 180,
            textContent: '',
          },
        ],
      });
      const targetFrameId = savedP2.frames[0]!.id;
      const savedP1 = await invoke<{
        id: string;
        frames: Array<{ id: string; linkedNextFrameId: string | null }>;
      }>('composition.saveFrames', {
        projectId,
        pageId: p1.id,
        frames: [
          {
            frameType: 'text',
            xMm: 22,
            yMm: 20,
            widthMm: 100,
            heightMm: 50,
            textContent: longText,
            linkedNextFrameId: targetFrameId,
          },
        ],
      });
      expect(savedP1.frames[0]!.linkedNextFrameId).toBe(targetFrameId);
      const allPages = await invoke<Array<Parameters<typeof computeLinkedTextFlows>[0][number]>>(
        'composition.listPages',
        { projectId },
      );
      const flows = computeLinkedTextFlows(allPages);
      expect((flows.displayedTextByFrameId.get(targetFrameId) ?? '').length).toBeGreaterThan(20);
      expect(flows.overflowingFrameIds.has(savedP1.frames[0]!.id)).toBe(false);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });
});
