import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_VERSION, PROJECT_DB_SCHEMA_VERSION, type ManuscriptDocument } from '@ucs/contracts';
import {
  computeSmartSnapGuides,
  computeWritingStreak,
  snapMmToGrid,
  type DirectoryPickerPort,
  type PdfRendererPort,
} from '@ucs/domain';
import {
  LocalRedactedLogger,
  SqliteProjectDatabaseFactory,
  SqliteWorkspaceRepository,
} from '@ucs/persistence-sqlite';
import {
  FilesystemProjectPackageStore,
  readZipBuffer,
  renderCompositionPagesToHtml,
} from '@ucs/project-format';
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

      // Full-bleed master page frames extending into bleed must NOT trigger OUTSIDE_MARGINS warnings
      const bleedPage = await invoke<{ id: string }>('composition.createPage', {
        projectId,
        masterName: 'full-bleed',
      });
      const bleedPreflight = await invoke<{
        ok: boolean;
        issues: Array<{ pageId: string; code: string }>;
      }>('composition.preflight', { projectId });
      expect(
        bleedPreflight.issues.some(
          (i) => i.pageId === bleedPage.id && i.code === 'OUTSIDE_MARGINS',
        ),
      ).toBe(false);

      // Clean up bleed page before PDF test if needed, or verify composed HTML includes hyphens: auto on justified frames
      const justifiedHtml = renderCompositionPagesToHtml({
        pages: [
          {
            id: 'p1',
            projectId,
            editionProfileId: null,
            pageNumber: 1,
            masterName: 'two-column',
            widthMm: 152.4,
            heightMm: 228.6,
            marginTopMm: 20,
            marginBottomMm: 20,
            marginInsideMm: 22,
            marginOutsideMm: 18,
            bleedMm: 3,
            frames: [
              {
                id: 'f1',
                pageId: 'p1',
                frameType: 'text',
                xMm: 22,
                yMm: 20,
                widthMm: 112.4,
                heightMm: 100,
                zIndex: 0,
                locked: false,
                visible: true,
                columns: 2,
                textContent: 'Hyphenation prevents wide rivers in narrow justified columns.',
                assetId: null,
                fillColor: null,
                strokeColor: null,
                fontSizePt: 10.5,
                fontFamily: 'serif',
                textAlign: 'justify',
                opacity: 1,
                rotationDeg: 0,
                imageFit: 'cover',
              },
            ],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
        manifest: {
          format: 'universal-creative-project',
          formatVersion: '1.0.0',
          minimumReaderVersion: '0.1.0',
          createdByVersion: '0.1.0',
          lastSavedByVersion: '0.1.0',
          schemaVersion: 1,
          projectId,
          title: 'Hyphen Test',
          language: 'en',
          projectType: 'book',
          archived: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          application: { name: 'UCS', version: '0.1.0' },
          database: { path: 'database/project.sqlite', schemaVersion: 3 },
          assetStore: { path: 'assets/sha256', algorithm: 'sha256' },
          features: [],
        },
        assetDataUrls: new Map(),
      });
      expect(justifiedHtml).toContain('hyphens:auto;');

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

  it('persists expanded composition frame properties, reusable master pages, and press-grade composed HTML/PDF output', async () => {
    const { root, workspaceDir, service, workspaceRepo, invoke } = createHarness();
    try {
      const created = await invoke<{
        manifest: { projectId: string; language: string; title: string };
      }>('project.create', {
        title: 'DTP Typography Volume',
        projectType: 'magazine',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;

      const imgPath = path.join(root, 'plate.png');
      fs.writeFileSync(imgPath, TINY_PNG);
      const asset = await invoke<{ id: string }>('asset.import', {
        projectId,
        sourcePath: imgPath,
      });

      const page1 = await invoke<{ id: string }>('composition.createPage', {
        projectId,
        masterName: 'standard',
        widthMm: 152.4,
        heightMm: 228.6,
      });
      const page2 = await invoke<{ id: string }>('composition.createPage', {
        projectId,
        masterName: 'standard',
        widthMm: 210,
        heightMm: 297,
      });

      const saved = await invoke<{
        frames: Array<{
          id: string;
          fontFamily: string;
          textAlign: string;
          opacity: number;
          rotationDeg: number;
          imageFit: string;
          strokeColor: string | null;
        }>;
      }>('composition.saveFrames', {
        projectId,
        pageId: page1.id,
        frames: [
          {
            frameType: 'text',
            xMm: 22,
            yMm: 25,
            widthMm: 100,
            heightMm: 60,
            zIndex: 0,
            locked: false,
            visible: true,
            columns: 1,
            fontSizePt: 14,
            fontFamily: 'mono',
            textAlign: 'center',
            opacity: 0.75,
            rotationDeg: 5,
            strokeColor: '#1E293B',
            textContent: 'Rotated bordered mono frame.',
          },
          {
            frameType: 'image',
            xMm: 22,
            yMm: 95,
            widthMm: 80,
            heightMm: 50,
            zIndex: 1,
            locked: false,
            visible: true,
            columns: 1,
            fontSizePt: 11,
            assetId: asset.id,
            imageFit: 'contain',
          },
        ],
      });

      expect(saved.frames[0]).toMatchObject({
        fontFamily: 'mono',
        textAlign: 'center',
        opacity: 0.75,
        rotationDeg: 5,
        strokeColor: '#1E293B',
      });
      expect(saved.frames[1]?.imageFit).toBe('contain');

      // Save as custom master page and apply to page 2
      const customMaster = await invoke<{ id: string; name: string }>('composition.saveMaster', {
        projectId,
        sourcePageId: page1.id,
        name: 'Archival Plate Spread',
      });
      const masters = await invoke<Array<{ id: string; builtIn: boolean }>>(
        'composition.listMasters',
        { projectId },
      );
      expect(masters.some((m) => m.builtIn)).toBe(true);
      expect(masters.some((m) => m.id === customMaster.id && !m.builtIn)).toBe(true);

      const appliedPage2 = await invoke<{
        masterName: string;
        frames: Array<{ fontFamily: string; rotationDeg: number }>;
      }>('composition.applyMaster', {
        projectId,
        pageId: page2.id,
        masterId: customMaster.id,
        applyDimensions: false,
      });
      expect(appliedPage2.masterName).toBe('Archival Plate Spread');
      expect(appliedPage2.frames[0]).toMatchObject({ fontFamily: 'mono', rotationDeg: 5 });

      const allPages = await invoke<
        Array<Parameters<typeof renderCompositionPagesToHtml>[0]['pages'][number]>
      >('composition.listPages', { projectId });
      const html = renderCompositionPagesToHtml({
        pages: allPages,
        manifest: created.manifest as Parameters<
          typeof renderCompositionPagesToHtml
        >[0]['manifest'],
        assetDataUrls: new Map([[asset.id, 'data:image/png;base64,AA==']]),
      });
      expect(html).toContain('@page comp_page_0 { size: 152.4mm 228.6mm;');
      expect(html).toContain('@page comp_page_1 { size: 210mm 297mm;');
      expect(html).toContain('JetBrains Mono');
      expect(html).toContain('text-align:center');
      expect(html).toContain('opacity:0.75');
      expect(html).toContain('transform:rotate(5deg)');
      expect(html).toContain('border:0.3mm solid #1E293B');
      expect(html).toContain('object-fit:contain');

      const delMaster = await invoke<{ deleted: boolean }>('composition.deleteMaster', {
        projectId,
        masterId: customMaster.id,
      });
      expect(delMaster.deleted).toBe(true);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('creates and opens the built-in sample book with cover art, multi-chapter prose, research, composition spreads, and valid EPUB cover', async () => {
    const { service, workspaceRepo, invoke } = createHarness();
    try {
      const opened = await invoke<{
        manifest: { projectId: string; title: string; coverAssetId?: string | null };
        documents: Array<{ id: string; title: string }>;
      }>('project.createDemo', {});
      const projectId = opened.manifest.projectId;
      expect(opened.manifest.title).toContain('Cartographer');
      expect(opened.manifest.coverAssetId).toBeTruthy();
      expect(opened.documents.length).toBeGreaterThanOrEqual(2);

      const assets = await invoke<Array<{ id: string }>>('asset.list', { projectId });
      expect(assets.length).toBeGreaterThanOrEqual(2);

      const sources = await invoke<Array<{ title: string }>>('research.listSources', { projectId });
      expect(sources.length).toBeGreaterThanOrEqual(2);

      const compPages = await invoke<Array<{ id: string }>>('composition.listPages', { projectId });
      expect(compPages.length).toBeGreaterThanOrEqual(2);

      const profiles = await invoke<
        Array<{ id: string; config: { coverAssetId?: string | null } }>
      >('edition.list', { projectId });
      expect(profiles[0]?.config.coverAssetId).toBe(opened.manifest.coverAssetId);

      const preflight = await invoke<{ ok: boolean }>('publish.preflight', {
        projectId,
        documentId: opened.documents[0]!.id,
        editionProfileId: profiles[0]!.id,
        compileAllDocuments: true,
      });
      expect(preflight.ok).toBe(true);

      const epubJob = await invoke<{ outputPath: string; report: { valid: boolean } }>(
        'publish.exportEpub',
        {
          projectId,
          documentId: opened.documents[0]!.id,
          editionProfileId: profiles[0]!.id,
          compileAllDocuments: true,
        },
      );
      expect(epubJob.report.valid).toBe(true);
      const epubEntries = readZipBuffer(fs.readFileSync(epubJob.outputPath));
      const names = epubEntries.map((e) => e.name);
      expect(names).toContain('OEBPS/cover.xhtml');
      const opf =
        epubEntries.find((e) => e.name === 'OEBPS/content.opf')?.data.toString('utf8') ?? '';
      expect(opf).toContain('properties="cover-image"');

      const recents = await invoke<Array<{ projectId: string; coverDataUrl?: string }>>(
        'workspace.listRecents',
        {},
      );
      const demoRecent = recents.find((r) => r.projectId === projectId);
      expect(demoRecent?.coverDataUrl).toMatch(/^data:image\/svg\+xml;base64,/);
      const decodedSvg = Buffer.from(
        demoRecent!.coverDataUrl!.replace(/^data:image\/svg\+xml;base64,/, ''),
        'base64',
      ).toString('utf8');
      expect(decodedSvg).toContain('font-size="28"');
      expect(decodedSvg).toContain("THE CARTOGRAPHER'S");
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('resolves cover thumbnails on Recents from Edition Profiles and prevents accidental deletion of assigned cover assets', async () => {
    const { root, workspaceDir, service, workspaceRepo, invoke } = createHarness();
    try {
      const created = await invoke<{
        manifest: { projectId: string };
      }>('project.create', {
        title: 'Profile Cover Volume',
        subtitle: 'Testing Edition Profile Cover Fallback',
        author: 'A. Author',
        projectType: 'book',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;
      const imgPath = path.join(root, 'cover.png');
      fs.writeFileSync(imgPath, TINY_PNG);
      const asset = await invoke<{ id: string }>('asset.import', {
        projectId,
        sourcePath: imgPath,
      });

      const profiles = await invoke<Array<{ id: string }>>('edition.list', { projectId });
      await invoke('edition.update', {
        projectId,
        profileId: profiles[0]!.id,
        config: { coverAssetId: asset.id },
      });

      await expect(invoke('asset.delete', { projectId, assetId: asset.id })).rejects.toThrow(
        /Book Cover/i,
      );

      const recents = await invoke<
        Array<{ projectId: string; author?: string; subtitle?: string; coverDataUrl?: string }>
      >('workspace.listRecents', {});
      const entry = recents.find((r) => r.projectId === projectId);
      expect(entry?.author).toBe('A. Author');
      expect(entry?.subtitle).toBe('Testing Edition Profile Cover Fallback');
      expect(entry?.coverDataUrl).toMatch(/^data:image\/png;base64,/);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('reorders documents, excludes Material Notes from book compilation, and persists writing rituals & streaks (P1)', async () => {
    const { workspaceDir, service, workspaceRepo, invoke } = createHarness();
    try {
      const created = await invoke<{
        manifest: { projectId: string };
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'Binder & Rituals Book',
        projectType: 'book',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;
      const ch1Id = created.documents[0]!.id;

      await invoke('document.saveContent', {
        projectId,
        documentId: ch1Id,
        document: {
          schemaVersion: 1,
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Chapter one prose.' }] }],
        },
      });

      const ch2 = await invoke<{ id: string }>('document.create', {
        projectId,
        title: 'Chapter Two',
        documentType: 'chapter',
        language: 'en',
      });
      const noteDoc = await invoke<{ id: string }>('document.create', {
        projectId,
        title: 'Secret Material Note',
        documentType: 'notes',
        language: 'en',
      });
      await invoke('document.saveContent', {
        projectId,
        documentId: noteDoc.id,
        document: {
          schemaVersion: 1,
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'EXCLUDE_THIS_NOTE_TEXT' }] },
          ],
        },
      });

      const reordered = await invoke<Array<{ id: string }>>('document.reorder', {
        projectId,
        orderedDocumentIds: [ch2.id, ch1Id, noteDoc.id],
      });
      expect(reordered.map((d) => d.id)).toEqual([ch2.id, ch1Id, noteDoc.id]);

      const profiles = await invoke<Array<{ id: string }>>('edition.list', { projectId });
      const mdJob = await invoke<{ outputPath: string }>('publish.exportMarkdown', {
        projectId,
        documentId: ch1Id,
        editionProfileId: profiles[0]!.id,
        compileAllDocuments: true,
      });
      const exportedMd = fs.readFileSync(mdJob.outputPath, 'utf8');
      expect(exportedMd).toContain('Chapter one prose.');
      expect(exportedMd).not.toContain('EXCLUDE_THIS_NOTE_TEXT');

      const rituals1 = await invoke<{
        dailyGoalWords: number;
        history: Array<{ date: string; wordsWritten: number }>;
      }>('workspace.updateWritingRituals', {
        dailyGoalWords: 600,
        addWordsDelta: 250,
        sprintDurationMinutes: 15,
      });
      expect(rituals1.dailyGoalWords).toBe(600);
      const streak = computeWritingStreak(rituals1.history, 600);
      expect(streak.todayWords).toBe(250);
      expect(streak.streakDays).toBe(1);

      // Verify publish.preview strips unaccepted Suggesting Mode marks & demo cover SVG fits cleanly
      await invoke('document.saveContent', {
        projectId,
        documentId: ch1Id,
        document: {
          schemaVersion: 1,
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Committed prose. ' },
                {
                  type: 'text',
                  text: 'UNACCEPTED_INSERTION',
                  marks: [
                    { type: 'suggestionInsert', suggestionId: 'sug-1', authorName: 'Author' },
                  ],
                },
                {
                  type: 'text',
                  text: 'ORIGINAL_KEPT',
                  marks: [
                    { type: 'suggestionDelete', suggestionId: 'sug-2', authorName: 'Author' },
                  ],
                },
              ],
            },
          ],
        },
      });
      const preview = await invoke<{
        html: string;
        compiledDocument?: unknown;
      }>('publish.preview', {
        projectId,
        documentId: ch1Id,
        editionProfileId: profiles[0]!.id,
        compileAllDocuments: false,
      });
      expect(preview.html).toContain('ORIGINAL_KEPT');
      expect(preview.html).not.toContain('UNACCEPTED_INSERTION');
      expect(JSON.stringify(preview.compiledDocument)).toContain('ORIGINAL_KEPT');
      expect(JSON.stringify(preview.compiledDocument)).not.toContain('UNACCEPTED_INSERTION');

      const demo = await invoke<{ manifest: { projectId: string; coverAssetId?: string | null } }>(
        'project.createDemo',
        {},
      );
      const coverUrl = await invoke<{ dataUrl: string }>('asset.readDataUrl', {
        projectId: demo.manifest.projectId,
        assetId: demo.manifest.coverAssetId!,
      });
      const svgText = Buffer.from(
        coverUrl.dataUrl.replace(/^data:image\/svg\+xml;base64,/, ''),
        'base64',
      ).toString('utf8');
      expect(svgText).toContain('font-size="28"');
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });
});
