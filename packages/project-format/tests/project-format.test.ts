import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { StudioError, type EditionProfile } from '@ucs/contracts';
import { createInitialManifest, DEFAULT_EDITION_CONFIG, generateUuidV7 } from '@ucs/domain';
import { SqliteProjectDatabaseFactory } from '@ucs/persistence-sqlite';
import {
  buildDocxArchive,
  cleanupIncompleteStagingPackages,
  createZipBuffer,
  FilesystemProjectPackageStore,
  extractTocPageNumbersFromPdf,
  injectTocPageNumbers,
  inspectPdfStructure,
  parseDocxToManuscript,
  readZipBuffer,
  renderManuscriptToPagedHtml,
  resolveSafeProjectPath,
  STANDARD_PROJECT_DIRECTORIES,
  validateDocxArchive,
} from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // ignore
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('@ucs/project-format', () => {
  describe('resolveSafeProjectPath (§5.2, §9.2)', () => {
    it('resolves valid relative paths strictly inside project root', () => {
      const root = makeTempDir('ucs-path-');
      const resolved = resolveSafeProjectPath(root, 'database/project.sqlite');
      expect(resolved).toBe(path.join(fs.realpathSync(root), 'database', 'project.sqlite'));
    });

    it('rejects parent traversal, absolute paths, Windows drive paths, root self-ref, and null bytes', () => {
      const root = makeTempDir('ucs-path-bad-');
      const malicious = [
        '../outside.txt',
        'database/../../etc/passwd',
        '/etc/passwd',
        '\\Windows\\System32',
        'C:\\Users\\secret.txt',
        'C:relative.sqlite',
        '.',
        './',
        'database/file\0.sqlite',
      ];
      for (const candidate of malicious) {
        expect(() => resolveSafeProjectPath(root, candidate)).toThrow(StudioError);
        try {
          resolveSafeProjectPath(root, candidate);
        } catch (err) {
          expect((err as StudioError).code).toBe('PERMISSION_DENIED');
        }
      }
    });

    it('rejects live and dangling symlinks that escape project root', () => {
      const root = makeTempDir('ucs-sym-root-');
      const outside = makeTempDir('ucs-sym-out-');
      const linkPath = path.join(root, 'escape');
      fs.symlinkSync(outside, linkPath, 'dir');

      expect(() => resolveSafeProjectPath(root, 'escape/secret.txt')).toThrow(StudioError);

      // Dangling symlink pointing to a non-existent file outside root
      fs.mkdirSync(path.join(root, 'database'), { recursive: true });
      const danglingTarget = path.join(outside, 'does-not-exist-yet.sqlite');
      fs.symlinkSync(danglingTarget, path.join(root, 'database', 'project.sqlite'));
      expect(() => resolveSafeProjectPath(root, 'database/project.sqlite')).toThrow(StudioError);
    });
  });

  describe('FilesystemProjectPackageStore', () => {
    const dbFactory = new SqliteProjectDatabaseFactory();
    const store = new FilesystemProjectPackageStore(dbFactory);

    it('creates atomic portable packages with standard directories and unique folder naming', async () => {
      const workspace = makeTempDir('ucs-pkg-');
      const now = new Date().toISOString();

      const m1 = createInitialManifest({
        projectId: generateUuidV7(),
        title: 'Atlas of Wind',
        language: 'en',
        projectType: 'book',
        nowIso: now,
      });

      const first = await store.createAtomicPackage({
        parentDirectory: workspace,
        manifest: m1,
        starterStructure: 'book-starter',
      });

      expect(path.basename(first.packagePath)).toBe('Atlas-of-Wind');
      expect(first.integrity.valid).toBe(true);
      for (const rel of STANDARD_PROJECT_DIRECTORIES) {
        expect(fs.existsSync(path.join(first.packagePath, rel))).toBe(true);
      }

      const m2 = createInitialManifest({
        projectId: generateUuidV7(),
        title: 'Atlas of Wind',
        language: 'en',
        projectType: 'book',
        nowIso: now,
      });
      const second = await store.createAtomicPackage({
        parentDirectory: workspace,
        manifest: m2,
        starterStructure: 'blank',
      });
      expect(path.basename(second.packagePath)).toBe('Atlas-of-Wind-2');

      // Ensure zero leftover staging directories
      const entries = fs.readdirSync(workspace);
      expect(entries.filter((e) => e.startsWith('.ucs-tmp-'))).toEqual([]);
    });

    it('cleans up temporary staging artifacts on failed creation (read-only parent)', async () => {
      if (process.platform === 'win32') return; // POSIX chmod 0500 check
      const roWorkspace = makeTempDir('ucs-ro-');
      fs.chmodSync(roWorkspace, 0o500);

      const m = createInitialManifest({
        projectId: generateUuidV7(),
        title: 'Blocked Project',
        language: 'en',
        projectType: 'book',
        nowIso: new Date().toISOString(),
      });

      await expect(
        store.createAtomicPackage({
          parentDirectory: roWorkspace,
          manifest: m,
          starterStructure: 'blank',
        }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      expect(fs.readdirSync(roWorkspace)).toEqual([]);
    });

    it('rejects untrusted manifests declaring path-traversal database paths', async () => {
      const pkg = makeTempDir('ucs-evil-manifest-');
      const badManifest = {
        ...createInitialManifest({
          projectId: generateUuidV7(),
          title: 'Evil',
          language: 'en',
          projectType: 'book',
          nowIso: new Date().toISOString(),
        }),
        database: {
          path: '../../etc/passwd',
          schemaVersion: 1,
        },
      };
      fs.writeFileSync(path.join(pkg, 'project.json'), JSON.stringify(badManifest), 'utf8');

      await expect(store.readManifest(pkg)).rejects.toMatchObject({
        code: 'PERMISSION_DENIED',
      });
    });

    it('rejects symlinked project.json escaping project root', async () => {
      const pkg = makeTempDir('ucs-sym-manifest-');
      const outside = makeTempDir('ucs-sym-manifest-out-');
      const outsideManifest = path.join(outside, 'project.json');
      fs.writeFileSync(
        outsideManifest,
        JSON.stringify(
          createInitialManifest({
            projectId: generateUuidV7(),
            title: 'Outside',
            language: 'en',
            projectType: 'book',
            nowIso: new Date().toISOString(),
          }),
        ),
        'utf8',
      );
      fs.symlinkSync(outsideManifest, path.join(pkg, 'project.json'));

      await expect(store.readManifest(pkg)).rejects.toMatchObject({
        code: 'PERMISSION_DENIED',
      });
    });

    it('handles concurrent atomic creations with identical titles cleanly', async () => {
      const workspace = makeTempDir('ucs-concurrent-');
      const now = new Date().toISOString();
      const creations = Array.from({ length: 4 }, () =>
        store.createAtomicPackage({
          parentDirectory: workspace,
          manifest: createInitialManifest({
            projectId: generateUuidV7(),
            title: 'Parallel Book',
            language: 'en',
            projectType: 'book',
            nowIso: now,
          }),
          starterStructure: 'blank',
        }),
      );
      const results = await Promise.all(creations);
      const uniquePaths = new Set(results.map((r) => r.packagePath));
      expect(uniquePaths.size).toBe(4);
    });

    it('enforces exclusive project locks and recovers stale dead-PID locks', async () => {
      const workspace = makeTempDir('ucs-lock-');
      const m = createInitialManifest({
        projectId: generateUuidV7(),
        title: 'Locked Book',
        language: 'en',
        projectType: 'book',
        nowIso: new Date().toISOString(),
      });
      const { packagePath } = await store.createAtomicPackage({
        parentDirectory: workspace,
        manifest: m,
        starterStructure: 'blank',
      });

      await store.acquireLock(packagePath, 'actor-A');
      // Re-entrant acquire by same actor & process succeeds
      await store.acquireLock(packagePath, 'actor-A');
      // Another actor is rejected with PROJECT_LOCKED
      await expect(store.acquireLock(packagePath, 'actor-B')).rejects.toMatchObject({
        code: 'PROJECT_LOCKED',
      });

      await store.releaseLock(packagePath, 'actor-A');

      // Simulate stale lock from a dead process PID
      fs.writeFileSync(
        path.join(packagePath, '.project.lock'),
        JSON.stringify({
          pid: 999_999,
          actorId: 'crashed-actor',
          acquiredAt: new Date().toISOString(),
        }),
      );
      await store.acquireLock(packagePath, 'actor-B');
      await store.releaseLock(packagePath, 'actor-B');
    });

    it('removes incomplete .ucs-tmp-* directories without harming real projects', () => {
      const workspace = makeTempDir('ucs-cleanup-');
      fs.mkdirSync(path.join(workspace, '.ucs-tmp-interrupted-1'));
      fs.mkdirSync(path.join(workspace, 'Real-Project'));

      const removed = cleanupIncompleteStagingPackages(workspace);
      expect(removed).toEqual(['.ucs-tmp-interrupted-1']);
      expect(fs.existsSync(path.join(workspace, 'Real-Project'))).toBe(true);
    });
  });

  describe('Publishing CSS Paged Media, DOCX SVG MIME & PDF Structural Inspection', () => {
    it('emits named @page cover and @page frontmatter rules for full-bleed cover and clean frontmatter', () => {
      const now = new Date().toISOString();
      const manifest = createInitialManifest({
        projectId: generateUuidV7(),
        title: 'Paged Edition',
        language: 'en',
        projectType: 'book',
        nowIso: now,
      });
      manifest.author = 'Ada Lovelace';
      manifest.coverAssetId = 'cover-1';
      const profile: EditionProfile = {
        id: generateUuidV7(),
        projectId: manifest.projectId,
        name: 'Trade Paperback',
        target: 'print-pdf',
        createdAt: now,
        updatedAt: now,
        config: { ...DEFAULT_EDITION_CONFIG },
      };
      const html = renderManuscriptToPagedHtml({
        doc: {
          schemaVersion: 1,
          type: 'doc',
          content: [
            {
              type: 'heading',
              attrs: { level: 1 },
              content: [{ type: 'text', text: 'Chapter One' }],
            },
            { type: 'paragraph', content: [{ type: 'text', text: 'Opening prose.' }] },
          ],
        },
        documentTitle: 'Chapter One',
        manifest,
        profile,
        assetDataUrls: new Map([['cover-1', 'data:image/svg+xml;base64,PHN2Zy8+']]),
        previewMode: false,
      });

      expect(html).toContain('@page cover {');
      expect(html).toContain('@page frontmatter {');
      expect(html).toContain('page: cover;');
      expect(html).toContain('page: frontmatter;');
      expect(html).toContain('@top-center { content: none; }');
      expect(html).toContain('@bottom-center { content: none; }');
      expect(html).toContain('.ucs-title-page p {\n      text-align: center;');
      expect(html).toContain('hyphens: auto;');

      manifest.title = 'Arts & "Letters" </style>';
      const escapedHtml = renderManuscriptToPagedHtml({
        doc: {
          schemaVersion: 1,
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Body' }] }],
        },
        documentTitle: 'Test',
        manifest,
        profile,
        assetDataUrls: new Map(),
        previewMode: false,
      });
      expect(escapedHtml).toContain('content: "Arts & \\"Letters\\" \\3c /style>";');
    });

    it('maps .svg in DOCX [Content_Types].xml and validates embedded word/media/* extensions dynamically', () => {
      const now = new Date().toISOString();
      const manifest = createInitialManifest({
        projectId: generateUuidV7(),
        title: 'Illustrated DOCX',
        language: 'en',
        projectType: 'book',
        nowIso: now,
      });
      const svgBytes = Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80"/></svg>',
        'utf8',
      );
      const docxBuf = buildDocxArchive({
        doc: {
          schemaVersion: 1,
          type: 'doc',
          content: [
            {
              type: 'image',
              attrs: { assetId: 'svg-asset-1', alt: 'Vector Diagram' },
            },
          ],
        },
        documentTitle: 'Vector Chapter',
        manifest,
        assets: [
          {
            assetId: 'svg-asset-1',
            fileName: 'diagram.SVG',
            mimeType: 'image/svg+xml',
            data: svgBytes,
            width: 120,
            height: 80,
          },
        ],
      });

      const report = validateDocxArchive(docxBuf);
      expect(report.valid).toBe(true);
      expect(report.checks.find((c) => c.name === 'docx.mediaContentTypes')?.passed).toBe(true);

      const entries = readZipBuffer(docxBuf);
      const contentTypes =
        entries.find((e) => e.name === '[Content_Types].xml')?.data.toString('utf8') ?? '';
      expect(contentTypes).toContain('<Default Extension="svg" ContentType="image/svg+xml"/>');
      expect(entries.some((e) => e.name === 'word/media/asset-1.svg')).toBe(true);

      // Inject an unmapped .tiff media file and confirm validateDocxArchive catches the missing MIME mapping
      const brokenBuf = createZipBuffer([
        ...entries.map((e) => ({ name: e.name, data: e.data })),
        { name: 'word/media/unmapped.tiff', data: Buffer.from('II*\0', 'ascii') },
      ]);
      const brokenReport = validateDocxArchive(brokenBuf);
      expect(brokenReport.valid).toBe(false);
      const mediaCheck = brokenReport.checks.find((c) => c.name === 'docx.mediaContentTypes');
      expect(mediaCheck?.passed).toBe(false);
      expect(mediaCheck?.detail).toContain('.tiff');
    });

    it('inspects PDF headers, page counts, MediaBox dimensions, and compressed object streams', () => {
      const minimalMock = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n', 'ascii');
      const mockInfo = inspectPdfStructure(minimalMock);
      expect(mockInfo.headerOk).toBe(true);
      expect(mockInfo.eofOk).toBe(true);
      expect(mockInfo.pageCount).toBeNull();

      const objStreamBytes = zlib.deflateSync(
        Buffer.from(
          '<< /Type /Pages /Count 3 /Kids [2 0 R 3 0 R 4 0 R] >> /MediaBox [0 0 432 648]',
          'ascii',
        ),
      );
      const compressedPdf = Buffer.concat([
        Buffer.from(
          '%PDF-1.5\n1 0 obj\n<< /Type /ObjStm /Filter /FlateDecode >>\nstream\n',
          'ascii',
        ),
        objStreamBytes,
        Buffer.from('\nendstream\nendobj\n%%EOF\n', 'ascii'),
      ]);
      const info = inspectPdfStructure(compressedPdf);
      expect(info.headerOk).toBe(true);
      expect(info.eofOk).toBe(true);
      expect(info.pageCount).toBe(3);
      expect(info.mediaBoxes).toEqual([{ widthPts: 432, heightPts: 648 }]);
    });

    it('injects measured print page numbers with dotted leaders into TOC HTML (P1)', () => {
      const sampleHtml =
        '<nav class="ucs-toc"><ol><li class="ucs-toc__level-1"><a href="#heading-0">Prologue</a></li></ol></nav>';
      const injected = injectTocPageNumbers(sampleHtml, { 'heading-0': 7 });
      expect(injected).toContain('ucs-toc__leader');
      expect(injected).toContain('<span class="ucs-toc__page">7</span>');
    });

    it('extracts exact 1-based page numbers from Chromium /Dests and nested /Pages trees in PDF buffers', () => {
      const pdfSample = Buffer.from(
        `%PDF-1.4
2 0 obj
<</Type /Page /Parent 10 0 R /MediaBox [0 0 432 648]>>
endobj
8 0 obj
<</Type /Page /Parent 11 0 R /MediaBox [0 0 432 648]>>
endobj
9 0 obj
<</Type /Page /Parent 11 0 R /MediaBox [0 0 432 648]>>
endobj
10 0 obj
<</Type /Pages /Count 1 /Kids [2 0 R] /Parent 14 0 R>>
endobj
11 0 obj
<</Type /Pages /Count 2 /Kids [8 0 R 9 0 R] /Parent 14 0 R>>
endobj
14 0 obj
<</Type /Pages /Count 3 /Kids [10 0 R 11 0 R]>>
endobj
15 0 obj
<</heading-0 [8 0 R /XYZ 6 632 0]
/heading#2D1 [9 0 R /XYZ 6 648 0]>>
endobj
16 0 obj
<</Type /Catalog /Pages 14 0 R /Dests 15 0 R>>
endobj
%%EOF`,
        'latin1',
      );
      expect(extractTocPageNumbersFromPdf(pdfSample)).toEqual({
        'heading-0': 2,
        'heading-1': 3,
      });
    });

    it('embeds PNG raster fallback for SVG images in DOCX and preserves <w:pBdr> scene breaks on DOCX import (P1)', () => {
      const now = new Date().toISOString();
      const manifest = createInitialManifest({
        projectId: generateUuidV7(),
        title: 'Roundtrip DOCX',
        language: 'en',
        projectType: 'book',
        nowIso: now,
      });
      const tinyPng = Buffer.from(
        '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
        'hex',
      );
      const docxBuf = buildDocxArchive({
        doc: {
          schemaVersion: 1,
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Before break.' }] },
            { type: 'horizontalRule' },
            { type: 'paragraph', content: [{ type: 'text', text: 'After break.' }] },
            { type: 'image', attrs: { assetId: 'svg-1', alt: 'Chart' } },
          ],
        },
        documentTitle: 'Roundtrip',
        manifest,
        assets: [
          {
            assetId: 'svg-1',
            fileName: 'chart.svg',
            mimeType: 'image/svg+xml',
            data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'),
            width: 10,
            height: 10,
            pngFallbackData: tinyPng,
            pngFallbackWidth: 10,
            pngFallbackHeight: 10,
          },
        ],
      });
      expect(validateDocxArchive(docxBuf).valid).toBe(true);
      const entries = readZipBuffer(docxBuf);
      expect(entries.some((e) => e.name === 'word/media/asset-1.png')).toBe(true);

      const imported = parseDocxToManuscript(docxBuf, 'Imported');
      expect(imported.document.content.some((n) => n.type === 'horizontalRule')).toBe(true);
    });

    it('extracts destinations across multiple compressed /ObjStm streams with identical headers', () => {
      const makeObjStm = (id: number, entries: Array<{ id: number; body: string }>): Buffer => {
        let header = '';
        let payload = '';
        for (const entry of entries) {
          header += `${entry.id} ${payload.length} `;
          payload += `${entry.body} `;
        }
        const first = Buffer.byteLength(header, 'latin1');
        const compressed = zlib.deflateSync(Buffer.from(`${header}${payload}`, 'latin1'));
        return Buffer.concat([
          Buffer.from(
            `${id} 0 obj\n<< /Type /ObjStm /N ${entries.length} /First ${first} /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`,
            'latin1',
          ),
          compressed,
          Buffer.from('\nendstream\nendobj\n', 'latin1'),
        ]);
      };

      const stm1 = makeObjStm(20, [
        { id: 2, body: '<</Type /Page /Parent 10 0 R>>' },
        { id: 3, body: '<</Type /Page /Parent 10 0 R>>' },
      ]);
      const stm2 = makeObjStm(21, [
        { id: 10, body: '<</Type /Pages /Count 2 /Kids [2 0 R 3 0 R]>>' },
        { id: 15, body: '<</sec-a [2 0 R /XYZ 0 700 0] /sec-b [3 0 R /XYZ 0 700 0]>>' },
        { id: 16, body: '<</Type /Catalog /Pages 10 0 R /Dests 15 0 R>>' },
      ]);
      const pdfBuf = Buffer.concat([
        Buffer.from('%PDF-1.5\n', 'latin1'),
        stm1,
        stm2,
        Buffer.from('%%EOF\n', 'latin1'),
      ]);
      expect(extractTocPageNumbersFromPdf(pdfBuf)).toEqual({
        'sec-a': 1,
        'sec-b': 2,
      });
    });
  });
});
