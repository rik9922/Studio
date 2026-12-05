import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_VERSION, type ManuscriptDocument } from '@ucs/contracts';
import type { DirectoryPickerPort, PdfRendererPort } from '@ucs/domain';
import {
  LocalRedactedLogger,
  SqliteProjectDatabaseFactory,
  SqliteWorkspaceRepository,
} from '@ucs/persistence-sqlite';
import {
  FilesystemProjectPackageStore,
  createZipBuffer,
  readZipBuffer,
  validateEpub3Archive,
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

// Minimal valid 1x1 PNG binary
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

function buildSampleDocxBuffer(): Buffer {
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
            xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>The Alpine Atlas</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:rPr><w:b/></w:rPr><w:t>Bold intro</w:t></w:r>
      <w:r><w:t> with a footnote</w:t></w:r>
      <w:r><w:footnoteReference w:id="1"/></w:r>
      <w:ins w:id="2"><w:r><w:t> tracked addition</w:t></w:r></w:ins>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>First ridge waypoint</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:drawing><a:blip r:embed="rIdImg1"/></w:drawing></w:r>
    </w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Peak</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Elevation</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Mont Blanc</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>4808m</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/map.png"/>
</Relationships>`;

  return createZipBuffer([
    { name: 'word/document.xml', data: Buffer.from(docXml, 'utf8') },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(relsXml, 'utf8') },
    { name: 'word/media/map.png', data: TINY_PNG },
  ]);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function createHarness() {
  const root = makeTempDir('ucs-m2-m7-');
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

describe('Full-Stack M2–M7 Studio Workflows (Document Engine, FTS5, Revisions, Assets, Importers, Editions, PDF/EPUB, Archives)', () => {
  it('supports canonical manuscript editing, FTS5 search, revision snapshots/restore, and section reordering (M2-M3)', async () => {
    const { service, workspaceRepo, invoke } = createHarness();
    try {
      const project = await invoke<{
        manifest: { projectId: string };
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'Structured Novel',
        projectType: 'book',
        starterStructure: 'book-starter',
      });
      const projectId = project.manifest.projectId;
      const docId = project.documents[0]!.id;

      // Save canonical structured document
      const manuscript: ManuscriptDocument = {
        schemaVersion: 1,
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 1 },
            content: [{ type: 'text', text: 'Chapter One: Dawn' }],
          },
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'The expedition reached ' },
              { type: 'text', text: 'Glacier Pass', marks: [{ type: 'strong' }] },
              { type: 'text', text: ' before sunrise.' },
            ],
          },
        ],
      };

      const saved = await invoke<{
        stats: { wordCount: number };
        outline: Array<{ text: string; level: number }>;
      }>('document.saveContent', {
        projectId,
        documentId: docId,
        document: manuscript,
        createRevision: true,
        revisionSource: 'manual',
      });

      expect(saved.stats.wordCount).toBe(10);
      expect(saved.outline).toEqual([
        { id: 'heading-0', level: 1, text: 'Chapter One: Dawn', blockIndex: 0 },
      ]);

      // FTS5 search finds the saved passage
      const hits = await invoke<Array<{ documentId: string; snippet: string }>>('document.search', {
        projectId,
        query: 'Glacier Pass',
      });
      expect(hits.length).toBe(1);
      expect(hits[0]?.documentId).toBe(docId);
      expect(hits[0]?.snippet).toContain('Glacier');

      // Overwrite content, then restore revision #1 non-destructively
      const revs = await invoke<Array<{ id: string; revisionNumber: number }>>('revision.list', {
        projectId,
        documentId: docId,
      });
      expect(revs.length).toBe(1);

      await invoke('document.saveContent', {
        projectId,
        documentId: docId,
        document: {
          schemaVersion: 1,
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Temporary draft' }] }],
        },
      });

      const restored = await invoke<{ stats: { wordCount: number } }>('revision.restore', {
        projectId,
        documentId: docId,
        revisionId: revs[0]!.id,
      });
      expect(restored.stats.wordCount).toBe(10);

      // Reorder & delete sections
      const sec2 = await invoke<{ id: string }>('document.createSection', {
        projectId,
        documentId: docId,
        title: 'Chapter 2',
        kind: 'chapter',
      });
      const reordered = await invoke<Array<{ id: string; title: string }>>(
        'document.updateSection',
        {
          projectId,
          documentId: docId,
          sectionId: sec2.id,
          moveDirection: 'up',
        },
      );
      expect(reordered[0]?.title).toBe('Chapter 2');

      const delRes = await invoke<{ deleted: boolean }>('document.deleteSection', {
        projectId,
        documentId: docId,
        sectionId: sec2.id,
      });
      expect(delRes.deleted).toBe(true);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('imports SHA-256 assets with dimension metadata, audits corruption/missing refs, and round-trips portable archives (M4)', async () => {
    const { root, service, workspaceRepo, invoke } = createHarness();
    try {
      const project = await invoke<{
        manifest: { projectId: string };
        packagePath: string;
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'Illustrated Field Guide',
        projectType: 'book',
        starterStructure: 'book-starter',
      });
      const projectId = project.manifest.projectId;
      const docId = project.documents[0]!.id;

      const pngPath = path.join(root, 'sample.png');
      fs.writeFileSync(pngPath, TINY_PNG);

      // Import asset twice -> SHA-256 deduplicates
      const asset1 = await invoke<{ id: string; sha256: string; width: number; height: number }>(
        'asset.import',
        { projectId, sourcePath: pngPath },
      );
      const asset2 = await invoke<{ id: string }>('asset.import', {
        projectId,
        sourcePath: pngPath,
      });
      expect(asset1.id).toBe(asset2.id);
      expect(asset1.width).toBe(1);
      expect(asset1.height).toBe(1);

      // Embed asset in document & audit passes
      await invoke('document.saveContent', {
        projectId,
        documentId: docId,
        document: {
          schemaVersion: 1,
          type: 'doc',
          content: [
            { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Plates' }] },
            { type: 'image', attrs: { assetId: asset1.id, alt: 'Sample Plate' } },
          ],
        },
      });

      const auditOk = await invoke<{ ok: boolean; totalAssets: number; totalReferences: number }>(
        'asset.audit',
        { projectId },
      );
      expect(auditOk.ok).toBe(true);
      expect(auditOk.totalAssets).toBe(1);
      expect(auditOk.totalReferences).toBe(1);

      // Create SQLite backup & export portable .ucs-archive.zip
      const backupRes = await invoke<{ backupPath: string; integrityOk: boolean }>(
        'backup.create',
        {
          projectId,
        },
      );
      expect(backupRes.integrityOk).toBe(true);
      expect(fs.existsSync(backupRes.backupPath)).toBe(true);

      const archiveRes = await invoke<{ archivePath: string; fileCount: number }>(
        'backup.exportArchive',
        { projectId },
      );
      expect(fs.existsSync(archiveRes.archivePath)).toBe(true);
      expect(archiveRes.fileCount).toBeGreaterThanOrEqual(3);

      // Restore archive into a brand-new independent project
      const restored = await invoke<{
        manifest: { projectId: string; title: string };
        documents: Array<{ id: string }>;
      }>('backup.restoreArchive', {
        archivePath: archiveRes.archivePath,
        newTitle: 'Restored Field Guide',
      });
      expect(restored.manifest.projectId).not.toBe(projectId);
      expect(restored.manifest.title).toBe('Restored Field Guide');
      expect(restored.documents.length).toBe(1);

      // Inject orphan reference -> audit flags ORPHAN_REFERENCE
      await invoke('document.saveContent', {
        projectId: restored.manifest.projectId,
        documentId: restored.documents[0]!.id,
        document: {
          schemaVersion: 1,
          type: 'doc',
          content: [{ type: 'image', attrs: { assetId: 'non-existent-asset', alt: 'Broken' } }],
        },
      });
      const auditFail = await invoke<{ ok: boolean; issues: Array<{ code: string }> }>(
        'asset.audit',
        { projectId: restored.manifest.projectId },
      );
      expect(auditFail.ok).toBe(false);
      expect(auditFail.issues.some((i) => i.code === 'ORPHAN_REFERENCE')).toBe(true);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('imports Markdown & DOCX non-destructively with conversion reports and exports validated PDF & EPUB 3 (M5-M7)', async () => {
    const { root, service, workspaceRepo, invoke } = createHarness();
    try {
      const project = await invoke<{ manifest: { projectId: string } }>('project.create', {
        title: 'Publishing Test Book',
        author: 'Jane Author',
        projectType: 'book',
        starterStructure: 'blank',
      });
      const projectId = project.manifest.projectId;

      // 1. Non-destructive Markdown import with unsupported constructs
      const mdPath = path.join(root, 'chapter.md');
      fs.writeFileSync(
        mdPath,
        [
          '# Mountain Stories',
          '',
          'A paragraph with **bold**, *italic*, and a footnote[^1].',
          '',
          '<div class="raw">Raw HTML block</div>',
          '',
          '| Peak | Meters |',
          '| --- | --- |',
          '| K2 | 8611 |',
          '',
          '[^1]: Footnote text.',
        ].join('\n'),
        'utf8',
      );

      const mdRes = await invoke<{
        job: {
          status: string;
          report: {
            convertedCounts: { headings: number; tables: number };
            unsupportedConstructs: Array<{ construct: string }>;
          };
        };
        document: { id: string; title: string };
      }>('import.markdown', { projectId, sourcePath: mdPath });

      expect(mdRes.document.title).toBe('Mountain Stories');
      expect(mdRes.job.status).toBe('partial');
      expect(mdRes.job.report.convertedCounts.headings).toBe(1);
      expect(mdRes.job.report.convertedCounts.tables).toBe(1);
      expect(
        mdRes.job.report.unsupportedConstructs.some((u) => u.construct === 'raw_html_block'),
      ).toBe(true);

      // 2. Non-destructive DOCX import with embedded media & unsupported constructs
      const docxPath = path.join(root, 'alpine.docx');
      fs.writeFileSync(docxPath, buildSampleDocxBuffer());

      const docxRes = await invoke<{
        job: {
          status: string;
          report: {
            convertedCounts: { headings: number; tables: number; images: number; lists: number };
            unsupportedConstructs: Array<{ construct: string }>;
          };
        };
        document: { id: string; title: string };
      }>('import.docx', { projectId, sourcePath: docxPath });

      expect(docxRes.document.title).toBe('The Alpine Atlas');
      expect(docxRes.job.report.convertedCounts.headings).toBe(1);
      expect(docxRes.job.report.convertedCounts.tables).toBe(1);
      expect(docxRes.job.report.convertedCounts.images).toBe(1);
      expect(docxRes.job.report.convertedCounts.lists).toBe(1);
      expect(
        docxRes.job.report.unsupportedConstructs.some((u) => u.construct === 'docx_footnote'),
      ).toBe(true);
      expect(
        docxRes.job.report.unsupportedConstructs.some(
          (u) => u.construct === 'docx_tracked_changes',
        ),
      ).toBe(true);

      // 3. Edition profiles, Preflight, Page Preview, PDF & EPUB 3 export
      const profiles = await invoke<Array<{ id: string; name: string }>>('edition.list', {
        projectId,
      });
      expect(profiles.length).toBeGreaterThanOrEqual(1);
      const profileId = profiles[0]!.id;

      const preflight = await invoke<{ ok: boolean; wordCount: number }>('publish.preflight', {
        projectId,
        documentId: docxRes.document.id,
        editionProfileId: profileId,
      });
      expect(preflight.ok).toBe(true);
      expect(preflight.wordCount).toBeGreaterThan(0);

      const preview = await invoke<{ html: string; estimatedPages: number }>('publish.preview', {
        projectId,
        documentId: docxRes.document.id,
        editionProfileId: profileId,
      });
      expect(preview.html).toContain('The Alpine Atlas');
      expect(preview.estimatedPages).toBeGreaterThanOrEqual(1);

      const pdfJob = await invoke<{
        status: string;
        outputPath: string;
        snapshotRevisionId: string;
        report: { valid: boolean };
      }>('publish.exportPdf', {
        projectId,
        documentId: docxRes.document.id,
        editionProfileId: profileId,
      });
      expect(pdfJob.status).toBe('completed');
      expect(pdfJob.report.valid).toBe(true);
      expect(pdfJob.snapshotRevisionId).toBeTruthy();
      expect(fs.readFileSync(pdfJob.outputPath).subarray(0, 5).toString('ascii')).toBe('%PDF-');

      const epubJob = await invoke<{
        status: string;
        outputPath: string;
        report: { valid: boolean };
      }>('publish.exportEpub', {
        projectId,
        documentId: docxRes.document.id,
        editionProfileId: profileId,
      });
      expect(epubJob.status).toBe('completed');
      expect(epubJob.report.valid).toBe(true);

      const epubBytes = fs.readFileSync(epubJob.outputPath);
      const epubValidation = validateEpub3Archive(epubBytes);
      expect(epubValidation.valid).toBe(true);
      const zipEntries = readZipBuffer(epubBytes);
      expect(zipEntries[0]?.name).toBe('mimetype');
      expect(zipEntries[0]?.compressionMethod).toBe(0); // OCF uncompressed first entry!
      expect(zipEntries.some((e) => e.name.startsWith('OEBPS/images/'))).toBe(true);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('handles FTS5 rename consistency, FK-safe delete after export, preflight SHA-256 tampering, DOCX edge cases, link sanitization, and archive/ZIP hardening', async () => {
    const { root, service, workspaceRepo, invoke } = createHarness();
    try {
      const project = await invoke<{
        manifest: { projectId: string };
        packagePath: string;
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'Hardening Test Book',
        author: 'Reviewer',
        projectType: 'book',
        starterStructure: 'book-starter',
      });
      const projectId = project.manifest.projectId;
      const docId = project.documents[0]!.id;

      // 1. Save content + rename document -> FTS5 should update title and preserve body with zero stale hits
      await invoke('document.saveContent', {
        projectId,
        documentId: docId,
        document: {
          schemaVersion: 1,
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Obsidian valley expedition notes.' }],
            },
          ],
        },
      });
      await invoke('document.rename', {
        projectId,
        documentId: docId,
        title: 'Renamed Chronicle',
      });

      const byNewTitle = await invoke<Array<{ documentId: string; snippet: string }>>(
        'document.search',
        { projectId, query: 'Renamed Obsidian' },
      );
      expect(byNewTitle.length).toBe(1);
      expect(byNewTitle[0]?.snippet).toContain('Obsidian');

      const byOldTitle = await invoke<Array<{ documentId: string }>>('document.search', {
        projectId,
        query: 'Hardening',
      });
      expect(byOldTitle.length).toBe(0);

      // 2. Import asset, embed it, export PDF & EPUB, then verify FK-safe profile & document deletion
      const pngPath = path.join(root, 'plate.png');
      fs.writeFileSync(pngPath, TINY_PNG);
      const asset = await invoke<{ id: string; relativePath: string }>('asset.import', {
        projectId,
        sourcePath: pngPath,
      });

      await invoke('document.saveContent', {
        projectId,
        documentId: docId,
        document: {
          schemaVersion: 1,
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Plate text' }] },
            { type: 'image', attrs: { assetId: asset.id, alt: 'Plate' } },
          ],
        },
      });

      const customProfile = await invoke<{ id: string }>('edition.create', {
        projectId,
        name: 'Custom Digest',
        target: 'both',
        config: { trimSize: '5.5x8.5-digest' },
      });

      await invoke('publish.exportEpub', {
        projectId,
        documentId: docId,
        editionProfileId: customProfile.id,
      });

      // Deleting edition profile with existing export_jobs must NOT fail FK constraint
      const delProfile = await invoke<{ deleted: boolean }>('edition.delete', {
        projectId,
        profileId: customProfile.id,
      });
      expect(delProfile.deleted).toBe(true);

      // Tamper with asset on disk -> preflight MUST catch ASSET_HASH_MISMATCH
      const profiles = await invoke<Array<{ id: string }>>('edition.list', { projectId });
      const assetAbsPath = path.join(project.packagePath, asset.relativePath);
      fs.writeFileSync(assetAbsPath, Buffer.from('corrupted-bytes'));
      const tamperedPreflight = await invoke<{
        ok: boolean;
        issues: Array<{ code: string }>;
      }>('publish.preflight', {
        projectId,
        documentId: docId,
        editionProfileId: profiles[0]!.id,
      });
      expect(tamperedPreflight.ok).toBe(false);
      expect(tamperedPreflight.issues.some((i) => i.code === 'ASSET_HASH_MISMATCH')).toBe(true);

      // Deleting document with existing export_jobs & asset_references must NOT fail FK constraint
      const delDoc = await invoke<{ deleted: boolean }>('document.delete', {
        projectId,
        documentId: docId,
      });
      expect(delDoc.deleted).toBe(true);

      // Orphan asset reference was cleaned up, so asset can now be deleted without force
      const delAsset = await invoke<{ deleted: boolean }>('asset.delete', {
        projectId,
        assetId: asset.id,
      });
      expect(delAsset.deleted).toBe(true);

      // 3. Corrupted DOCX import must fail without polluting Project Assets
      const badDocxPath = path.join(root, 'corrupt.docx');
      fs.writeFileSync(badDocxPath, Buffer.from('not-a-zip'));
      await expect(invoke('import.docx', { projectId, sourcePath: badDocxPath })).rejects.toThrow(
        /IMPORT_UNSUPPORTED/,
      );
      const assetsAfterFailedDocx = await invoke<Array<{ id: string }>>('asset.list', {
        projectId,
      });
      expect(assetsAfterFailedDocx.length).toBe(0);

      // 4. DOCX with reversed Relationship attributes, /word/media/ target, &amp;#65; entity, and javascript: link
      const trickyDocXml = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
            xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>Literal &amp;#65; and </w:t></w:r><w:hyperlink r:id="rIdBadLink"><w:r><w:t>click</w:t></w:r></w:hyperlink></w:p>
    <w:p><w:r><w:drawing><a:blip r:embed="rIdRevImg"/></w:drawing></w:r></w:p>
  </w:body>
</w:document>`;
      const trickyRelsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/word/media/rev.png" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Id="rIdRevImg"/>
  <Relationship Target="javascript:alert(1)" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Id="rIdBadLink"/>
</Relationships>`;
      const trickyDocxPath = path.join(root, 'tricky.docx');
      fs.writeFileSync(
        trickyDocxPath,
        createZipBuffer([
          { name: 'word/document.xml', data: Buffer.from(trickyDocXml, 'utf8') },
          { name: 'word/_rels/document.xml.rels', data: Buffer.from(trickyRelsXml, 'utf8') },
          { name: 'word/media/rev.png', data: TINY_PNG },
        ]),
      );
      const trickyRes = await invoke<{
        job: { report: { convertedCounts: { images: number } } };
        document: { id: string };
      }>('import.docx', { projectId, sourcePath: trickyDocxPath });
      expect(trickyRes.job.report.convertedCounts.images).toBe(1);
      const trickyContent = await invoke<{ document: ManuscriptDocument }>('document.getContent', {
        projectId,
        documentId: trickyRes.document.id,
      });
      const jsonStr = JSON.stringify(trickyContent.document);
      expect(jsonStr).toContain('Literal &#65;');
      expect(jsonStr).not.toContain('javascript:');

      // 5. Markdown snake_case preservation + javascript: link stripping
      const mdTrickyPath = path.join(root, 'tricky.md');
      fs.writeFileSync(
        mdTrickyPath,
        'Identifier my_variable_name and [bad](javascript:alert(1)) and [ok](https://example.com).',
        'utf8',
      );
      const mdTricky = await invoke<{ document: { id: string } }>('import.markdown', {
        projectId,
        sourcePath: mdTrickyPath,
      });
      const mdContent = await invoke<{ document: ManuscriptDocument }>('document.getContent', {
        projectId,
        documentId: mdTricky.document.id,
      });
      const mdJson = JSON.stringify(mdContent.document);
      expect(mdJson).toContain('my_variable_name');
      expect(mdJson).not.toContain('"type":"em"');
      expect(mdJson).not.toContain('javascript:');
      expect(mdJson).toContain('https://example.com');

      // 6. ZIP path traversal / absolute paths rejected + missing archive-manifest.json rejected
      expect(() => createZipBuffer([{ name: '/etc/passwd', data: Buffer.from('x') }])).toThrow(
        /Unsafe ZIP entry path/,
      );
      expect(() => createZipBuffer([{ name: 'C:/evil.txt', data: Buffer.from('x') }])).toThrow(
        /Unsafe ZIP entry path/,
      );

      const manifestlessArchive = path.join(root, 'no-manifest.ucs-archive.zip');
      fs.writeFileSync(
        manifestlessArchive,
        createZipBuffer([
          { name: 'project.json', data: Buffer.from('{}') },
          { name: 'database/project.sqlite', data: Buffer.from('fake') },
        ]),
      );
      await expect(
        invoke('backup.restoreArchive', { archivePath: manifestlessArchive }),
      ).rejects.toThrow(/missing required archive-manifest\.json/);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });
});
