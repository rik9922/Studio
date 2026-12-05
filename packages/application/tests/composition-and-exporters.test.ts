import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_VERSION, PROJECT_DB_SCHEMA_VERSION, type ManuscriptDocument } from '@ucs/contracts';
import {
  computeSmartSnapGuides,
  snapMmToGrid,
  type DirectoryPickerPort,
  type PdfRendererPort,
} from '@ucs/domain';
import {
  LocalRedactedLogger,
  SqliteProjectDatabaseFactory,
  SqliteWorkspaceRepository,
} from '@ucs/persistence-sqlite';
import { FilesystemProjectPackageStore, readZipBuffer } from '@ucs/project-format';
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
  const root = makeTempDir('ucs-waveb-');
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

  const pdfRenderer: PdfRendererPort = {
    async renderHtmlToPdf({ html, outputPath }) {
      expect(html).toContain('<!DOCTYPE html>');
      const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n', 'ascii');
      fs.writeFileSync(outputPath, pdfBytes);
      return { byteSize: pdfBytes.length, validator: 'Test Mock PDF Renderer' };
    },
  };

  const service = new StudioApplicationService({
    workspaceRepo,
    packageStore,
    dbFactory,
    logger,
    directoryPicker: picker,
    environmentProbe: new NodeEnvironmentProbe(() => '3.54.1'),
    pdfRenderer,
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

describe('Wave B: HTML/Markdown/DOCX Exporters, Edition Delete & M6 Composition Studio', () => {
  it('exports validated HTML, Markdown, and DOCX packages and supports edition profile deletion', async () => {
    const { root, workspaceDir, service, workspaceRepo, invoke } = createHarness();
    try {
      const created = await invoke<{
        manifest: { projectId: string };
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'Multi-Format Book',
        projectType: 'book',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;
      const docId = created.documents[0]!.id;

      const imgPath = path.join(root, 'diagram.png');
      fs.writeFileSync(imgPath, TINY_PNG);
      const asset = await invoke<{ id: string }>('asset.import', {
        projectId,
        sourcePath: imgPath,
      });

      const doc: ManuscriptDocument = {
        schemaVersion: 1,
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Prologue' }] },
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Structured ' },
              { type: 'text', text: 'publication', marks: [{ type: 'strong' }] },
              { type: 'text', text: ' manuscript.' },
            ],
          },
          {
            type: 'image',
            attrs: { assetId: asset.id, alt: 'Diagram', caption: 'Plate 1' },
          },
        ],
      };
      await invoke('document.saveContent', { projectId, documentId: docId, document: doc });

      const profiles = await invoke<Array<{ id: string }>>('edition.list', { projectId });
      const defaultProfileId = profiles[0]!.id;

      // Create extra profile then delete it cleanly
      const extraProfile = await invoke<{ id: string }>('edition.create', {
        projectId,
        name: 'Temporary Profile',
        target: 'ebook-epub',
        config: { trimSize: 'a5' },
      });
      const deleted = await invoke<{ deleted: boolean }>('edition.delete', {
        projectId,
        profileId: extraProfile.id,
      });
      expect(deleted.deleted).toBe(true);
      expect((await invoke<Array<{ id: string }>>('edition.list', { projectId })).length).toBe(1);

      // HTML export
      const htmlJob = await invoke<{
        targetFormat: string;
        outputPath: string;
        report: { valid: boolean };
      }>('publish.exportHtml', {
        projectId,
        documentId: docId,
        editionProfileId: defaultProfileId,
      });
      expect(htmlJob.targetFormat).toBe('html');
      expect(htmlJob.report.valid).toBe(true);
      const htmlContent = fs.readFileSync(htmlJob.outputPath, 'utf8');
      expect(htmlContent).toContain('Multi-Format Book');
      expect(htmlContent).toContain('<strong>publication</strong>');

      // Markdown export
      const mdJob = await invoke<{
        targetFormat: string;
        outputPath: string;
        report: { valid: boolean };
      }>('publish.exportMarkdown', {
        projectId,
        documentId: docId,
        editionProfileId: defaultProfileId,
      });
      expect(mdJob.targetFormat).toBe('markdown');
      expect(mdJob.report.valid).toBe(true);
      const mdContent = fs.readFileSync(mdJob.outputPath, 'utf8');
      expect(mdContent).toContain('# Prologue');
      expect(mdContent).toContain('**publication**');

      // DOCX export
      const docxJob = await invoke<{
        targetFormat: string;
        outputPath: string;
        report: { valid: boolean };
      }>('publish.exportDocx', {
        projectId,
        documentId: docId,
        editionProfileId: defaultProfileId,
      });
      expect(docxJob.targetFormat).toBe('docx');
      expect(docxJob.report.valid).toBe(true);
      const zipEntries = readZipBuffer(fs.readFileSync(docxJob.outputPath));
      const names = zipEntries.map((e) => e.name);
      expect(names).toContain('[Content_Types].xml');
      expect(names).toContain('word/document.xml');
      expect(names).toContain('word/styles.xml');
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('supports Composition Studio page CRUD, snap-to-grid math, frame persistence, and geometric preflight checks', async () => {
    const { workspaceDir, service, workspaceRepo, invoke } = createHarness();
    try {
      expect(snapMmToGrid(17.4, 5)).toBe(15);
      expect(snapMmToGrid(17.6, 5)).toBe(20);

      const created = await invoke<{ manifest: { projectId: string } }>('project.create', {
        title: 'Composed Atlas',
        projectType: 'comic',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;

      const page = await invoke<{ id: string; pageNumber: number }>('composition.createPage', {
        projectId,
        masterName: 'standard',
      });
      expect(page.pageNumber).toBe(1);

      // Save frames triggering OUT_OF_BOUNDS, ASSET_MISSING, FRAME_OVERLAP, and TEXT_OVERFLOW
      const updated = await invoke<{ frames: Array<{ id: string }> }>('composition.saveFrames', {
        projectId,
        pageId: page.id,
        frames: [
          {
            frameType: 'text',
            xMm: 22,
            yMm: 20,
            widthMm: 40,
            heightMm: 20,
            zIndex: 0,
            locked: false,
            visible: true,
            columns: 1,
            fontSizePt: 14,
            textContent: 'Overflow text '.repeat(35),
          },
          {
            frameType: 'image',
            xMm: 30,
            yMm: 25,
            widthMm: 140,
            heightMm: 60,
            zIndex: 1,
            locked: false,
            visible: true,
            columns: 1,
            fontSizePt: 11,
            assetId: 'missing-image-id',
          },
        ],
      });
      expect(updated.frames).toHaveLength(2);

      const preflight = await invoke<{
        ok: boolean;
        pageCount: number;
        frameCount: number;
        issues: Array<{ code: string }>;
      }>('composition.preflight', { projectId });
      expect(preflight.ok).toBe(false);
      expect(preflight.pageCount).toBe(1);
      expect(preflight.frameCount).toBe(2);
      const codes = new Set(preflight.issues.map((i) => i.code));
      expect(codes.has('OUT_OF_BOUNDS')).toBe(true);
      expect(codes.has('ASSET_MISSING')).toBe(true);
      expect(codes.has('FRAME_OVERLAP')).toBe(true);
      expect(codes.has('TEXT_OVERFLOW')).toBe(true);

      // Fix frames cleanly and verify preflight passes
      await invoke('composition.saveFrames', {
        projectId,
        pageId: page.id,
        frames: [
          {
            frameType: 'text',
            xMm: 22,
            yMm: 20,
            widthMm: 100,
            heightMm: 150,
            zIndex: 0,
            locked: false,
            visible: true,
            columns: 1,
            fontSizePt: 11,
            textContent: 'Short clean caption.',
          },
        ],
      });
      const cleanPreflight = await invoke<{ ok: boolean; issues: unknown[] }>(
        'composition.preflight',
        { projectId },
      );
      expect(cleanPreflight.ok).toBe(true);
      expect(cleanPreflight.issues).toEqual([]);

      // Smart snap guide calculation snaps near page center
      const snapRes = computeSmartSnapGuides(
        { xMm: 27, yMm: 50, widthMm: 100, heightMm: 40 },
        [],
        152.4,
        228.6,
        2.5,
      );
      expect(
        snapRes.guides.some((g) => g.orientation === 'vertical' && g.positionMm === 76.2),
      ).toBe(true);

      // Export composed pages to PDF via composition.exportPdf
      const compPdfJob = await invoke<{
        targetFormat: string;
        outputPath: string;
        report: { valid: boolean };
      }>('composition.exportPdf', { projectId });
      expect(compPdfJob.targetFormat).toBe('pdf');
      expect(compPdfJob.report.valid).toBe(true);
      expect(fs.existsSync(compPdfJob.outputPath)).toBe(true);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('migrates an existing v2 SQLite database to v3 cleanly on project.open', async () => {
    const { workspaceDir, service, workspaceRepo, invoke } = createHarness();
    try {
      const created = await invoke<{
        manifest: { projectId: string };
        packagePath: string;
      }>('project.create', {
        title: 'Legacy v2 Package',
        projectType: 'book',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;
      const pkgPath = created.packagePath;

      await invoke('research.createSource', {
        projectId,
        sourceType: 'book',
        title: 'Surviving Research Source',
      });
      await invoke('project.close', { projectId });

      const sqlitePath = path.join(pkgPath, 'database', 'project.sqlite');
      const db = new DatabaseSync(sqlitePath);
      db.exec(`
        DROP TABLE IF EXISTS composition_frames;
        DROP TABLE IF EXISTS composition_pages;
        DELETE FROM schema_migrations WHERE version > 2;
        UPDATE project_meta SET value = '2' WHERE key = 'schema_version';
      `);
      db.close();

      const manifestPath = path.join(pkgPath, 'project.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest.schemaVersion = 2;
      manifest.database.schemaVersion = 2;
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

      const reopened = await invoke<{ readOnly: boolean }>('project.open', {
        projectPath: pkgPath,
      });
      expect(reopened.readOnly).toBe(false);

      expect(PROJECT_DB_SCHEMA_VERSION).toBe(3);
      const sources = await invoke<Array<{ title: string }>>('research.listSources', { projectId });
      expect(sources.map((s) => s.title)).toContain('Surviving Research Source');

      const page = await invoke<{ pageNumber: number }>('composition.createPage', {
        projectId,
        masterName: 'title',
      });
      expect(page.pageNumber).toBe(1);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });
});
