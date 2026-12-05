import type {
  EditionProfile,
  EditionProfileConfig,
  ExportValidationReport,
  ManuscriptDocument,
  ManuscriptNode,
  ProjectManifest,
  TrimSizePreset,
} from '@ucs/contracts';
import {
  escapeHtml,
  escapeXml,
  extractNodeText,
  extractOutline,
  sanitizeLinkHref,
} from '@ucs/domain';
import { createZipBuffer, readZipBuffer, type ZipInputEntry } from './zip.js';

export interface TrimDimensions {
  widthMm: number;
  heightMm: number;
  widthInches: number;
  heightInches: number;
  label: string;
}

export const TRIM_DIMENSIONS: Record<TrimSizePreset, TrimDimensions> = {
  '6x9-trade': {
    widthMm: 152.4,
    heightMm: 228.6,
    widthInches: 6,
    heightInches: 9,
    label: '6 × 9 in (Trade Paperback)',
  },
  '5.5x8.5-digest': {
    widthMm: 139.7,
    heightMm: 215.9,
    widthInches: 5.5,
    heightInches: 8.5,
    label: '5.5 × 8.5 in (Digest)',
  },
  '8.5x11-letter': {
    widthMm: 215.9,
    heightMm: 279.4,
    widthInches: 8.5,
    heightInches: 11,
    label: '8.5 × 11 in (US Letter)',
  },
  a5: {
    widthMm: 148,
    heightMm: 210,
    widthInches: 5.83,
    heightInches: 8.27,
    label: 'A5 (148 × 210 mm)',
  },
  a4: {
    widthMm: 210,
    heightMm: 297,
    widthInches: 8.27,
    heightInches: 11.69,
    label: 'A4 (210 × 297 mm)',
  },
};

function fontStack(family: EditionProfileConfig['fontFamily']): string {
  switch (family) {
    case 'sans':
      return "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    case 'mono':
      return "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
    case 'serif':
    default:
      return "'Georgia', 'Iowan Old Style', 'Palatino Linotype', 'Times New Roman', serif";
  }
}

function renderNodeToXhtml(
  node: ManuscriptNode,
  options: {
    resolveImageSrc: (attrs: Record<string, unknown> | undefined) => string | null;
    headingIds?: Map<number, string>;
    blockIndex?: number;
  },
): string {
  switch (node.type) {
    case 'text': {
      let html = escapeXml(node.text ?? '');
      for (const mark of node.marks ?? []) {
        if (mark.type === 'strong') html = `<strong>${html}</strong>`;
        else if (mark.type === 'em') html = `<em>${html}</em>`;
        else if (mark.type === 'code') html = `<code>${html}</code>`;
        else if (mark.type === 'underline') html = `<u>${html}</u>`;
        else if (mark.type === 'strike') html = `<s>${html}</s>`;
        else if (mark.type === 'link') {
          const safeUrl = sanitizeLinkHref(mark.href);
          if (safeUrl) {
            html = `<a href="${escapeXml(safeUrl)}">${html}</a>`;
          }
        }
      }
      return html;
    }
    case 'hardBreak':
      return '<br />';
    case 'horizontalRule':
      return '<hr />';
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
      const id =
        options.blockIndex !== undefined ? options.headingIds?.get(options.blockIndex) : undefined;
      const inner = (node.content ?? []).map((child) => renderNodeToXhtml(child, options)).join('');
      return `<h${level}${id ? ` id="${escapeXml(id)}"` : ''}>${inner}</h${level}>`;
    }
    case 'paragraph': {
      const inner = (node.content ?? []).map((child) => renderNodeToXhtml(child, options)).join('');
      return `<p>${inner || '&#160;'}</p>`;
    }
    case 'blockquote': {
      const inner = (node.content ?? []).map((child) => renderNodeToXhtml(child, options)).join('');
      return `<blockquote>${inner}</blockquote>`;
    }
    case 'bulletList': {
      const inner = (node.content ?? []).map((child) => renderNodeToXhtml(child, options)).join('');
      return `<ul>${inner}</ul>`;
    }
    case 'orderedList': {
      const inner = (node.content ?? []).map((child) => renderNodeToXhtml(child, options)).join('');
      return `<ol>${inner}</ol>`;
    }
    case 'listItem': {
      const inner = (node.content ?? []).map((child) => renderNodeToXhtml(child, options)).join('');
      return `<li>${inner}</li>`;
    }
    case 'codeBlock': {
      const codeText = escapeXml(extractNodeText(node));
      return `<pre><code>${codeText}</code></pre>`;
    }
    case 'table': {
      const inner = (node.content ?? []).map((child) => renderNodeToXhtml(child, options)).join('');
      return `<table><tbody>${inner}</tbody></table>`;
    }
    case 'tableRow': {
      const inner = (node.content ?? []).map((child) => renderNodeToXhtml(child, options)).join('');
      return `<tr>${inner}</tr>`;
    }
    case 'tableHeader': {
      const inner = (node.content ?? []).map((child) => renderNodeToXhtml(child, options)).join('');
      return `<th>${inner}</th>`;
    }
    case 'tableCell': {
      const inner = (node.content ?? []).map((child) => renderNodeToXhtml(child, options)).join('');
      return `<td>${inner}</td>`;
    }
    case 'image': {
      const src = options.resolveImageSrc(node.attrs);
      const alt = escapeXml(String(node.attrs?.['alt'] ?? ''));
      const caption = typeof node.attrs?.['caption'] === 'string' ? node.attrs['caption'] : '';
      if (!src) {
        return `<figure class="ucs-figure ucs-figure--missing"><figcaption>[Missing image asset: ${alt || 'unnamed'}]</figcaption></figure>`;
      }
      return `<figure class="ucs-figure"><img src="${escapeXml(src)}" alt="${alt}" />${
        caption ? `<figcaption>${escapeXml(caption)}</figcaption>` : ''
      }</figure>`;
    }
    default:
      return '';
  }
}

/**
 * Generates self-contained HTML5 + CSS Paged Media (@page) for Live Page Preview & Chromium PDF export (M6-M7).
 */
export function renderManuscriptToPagedHtml(params: {
  doc: ManuscriptDocument;
  documentTitle: string;
  manifest: ProjectManifest;
  profile: EditionProfile;
  assetDataUrls: Map<string, string>;
  previewMode?: boolean;
}): string {
  const { doc, documentTitle, manifest, profile, assetDataUrls, previewMode } = params;
  const cfg = profile.config;
  const trim = TRIM_DIMENSIONS[cfg.trimSize];
  const outline = extractOutline(doc);
  const headingIds = new Map<number, string>();
  outline.forEach((item) => headingIds.set(item.blockIndex, item.id));

  const bodyHtml = doc.content
    .map((node, idx) =>
      renderNodeToXhtml(node, {
        headingIds,
        blockIndex: idx,
        resolveImageSrc: (attrs) => {
          const assetId = typeof attrs?.['assetId'] === 'string' ? attrs['assetId'] : null;
          if (assetId && assetDataUrls.has(assetId)) {
            return assetDataUrls.get(assetId)!;
          }
          return null;
        },
      }),
    )
    .join('\n');

  const titlePageHtml = cfg.includeTitlePage
    ? `<section class="ucs-title-page">
        <div class="ucs-title-page__inner">
          <h1 class="ucs-book-title">${escapeHtml(manifest.title)}</h1>
          ${manifest.subtitle ? `<p class="ucs-book-subtitle">${escapeHtml(manifest.subtitle)}</p>` : ''}
          ${manifest.author ? `<p class="ucs-book-author">${escapeHtml(manifest.author)}</p>` : ''}
          <p class="ucs-book-edition">${escapeHtml(profile.name)}</p>
        </div>
      </section>`
    : '';

  const tocHtml =
    cfg.includeToc && outline.length > 0
      ? `<nav class="ucs-toc" aria-label="Table of Contents">
          <h2>Contents</h2>
          <ol>
            ${outline
              .map(
                (item) =>
                  `<li class="ucs-toc__level-${item.level}"><a href="#${escapeHtml(item.id)}">${escapeHtml(item.text)}</a></li>`,
              )
              .join('\n')}
          </ol>
        </nav>`
      : '';

  const previewShellCss = previewMode
    ? `
      body {
        background: #e9e4da;
        padding: 24px 16px;
        margin: 0;
      }
      .ucs-page-sheet {
        width: ${trim.widthMm}mm;
        min-height: ${trim.heightMm}mm;
        margin: 0 auto 24px auto;
        padding: ${cfg.marginTopMm}mm ${cfg.marginOutsideMm}mm ${cfg.marginBottomMm}mm ${cfg.marginInsideMm}mm;
        background: #ffffff;
        color: #1c1917;
        box-shadow: 0 8px 28px rgba(0, 0, 0, 0.14);
        box-sizing: border-box;
      }
    `
    : `
      body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        color: #1c1917;
      }
      .ucs-page-sheet {
        padding: 0;
      }
    `;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(manifest.language || 'en')}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(documentTitle || manifest.title)}</title>
  <style>
    @page {
      size: ${trim.widthMm}mm ${trim.heightMm}mm;
      margin: ${cfg.marginTopMm}mm ${cfg.marginOutsideMm}mm ${cfg.marginBottomMm}mm ${cfg.marginInsideMm}mm;
      ${
        cfg.runningHeader
          ? `@top-center { content: "${escapeHtml(manifest.title)}"; font-size: 8.5pt; color: #57534e; }`
          : ''
      }
      ${
        cfg.pageNumbers
          ? `@bottom-center { content: counter(page); font-size: 9pt; color: #57534e; }`
          : ''
      }
    }
    ${previewShellCss}
    .ucs-page-sheet {
      font-family: ${fontStack(cfg.fontFamily)};
      font-size: ${cfg.fontSizePt}pt;
      line-height: ${cfg.lineHeight};
    }
    .ucs-title-page {
      page-break-after: always;
      min-height: ${Math.round(trim.heightMm * 0.72)}mm;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
    }
    .ucs-book-title { font-size: 2.2em; margin: 0 0 0.4em; line-height: 1.2; }
    .ucs-book-subtitle { font-size: 1.2em; color: #57534e; margin: 0 0 1.4em; }
    .ucs-book-author { font-size: 1.1em; font-weight: 600; margin: 0 0 2em; }
    .ucs-book-edition { font-size: 0.85em; color: #78716c; text-transform: uppercase; letter-spacing: 0.08em; }
    .ucs-toc { page-break-after: always; }
    .ucs-toc h2 { margin-top: 0; border-bottom: 1px solid #d6d3d1; padding-bottom: 0.3em; }
    .ucs-toc ol { list-style: none; padding-left: 0; }
    .ucs-toc li { margin: 0.35em 0; }
    .ucs-toc__level-2 { padding-left: 1.2em; }
    .ucs-toc__level-3 { padding-left: 2.4em; font-size: 0.95em; }
    .ucs-toc a { color: inherit; text-decoration: none; }
    h1, h2, h3, h4 { page-break-after: avoid; line-height: 1.25; }
    h1 { font-size: 1.75em; margin: 1.2em 0 0.5em; }
    h2 { font-size: 1.35em; margin: 1.1em 0 0.45em; }
    h3 { font-size: 1.15em; margin: 1em 0 0.4em; }
    p { margin: 0 0 0.75em; text-align: justify; orphans: 2; widows: 2; }
    blockquote { border-left: 3px solid #a8a29e; margin: 1em 0; padding: 0.25em 0 0.25em 1em; color: #44403c; font-style: italic; }
    pre { background: #f5f5f4; padding: 0.75em 1em; border-radius: 4px; overflow-x: auto; font-size: 0.88em; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
    table { width: 100%; border-collapse: collapse; margin: 1em 0; font-size: 0.92em; }
    th, td { border: 1px solid #d6d3d1; padding: 0.4em 0.6em; text-align: left; }
    th { background: #f5f5f4; font-weight: 600; }
    .ucs-figure { margin: 1.2em 0; text-align: center; page-break-inside: avoid; }
    .ucs-figure img { max-width: 100%; height: auto; }
    .ucs-figure figcaption { font-size: 0.85em; color: #57534e; margin-top: 0.4em; }
  </style>
</head>
<body>
  <div class="ucs-page-sheet">
    ${titlePageHtml}
    ${tocHtml}
    <main class="ucs-manuscript-body">
      ${bodyHtml}
    </main>
  </div>
</body>
</html>`;
}

// ============================================================================
// EPUB 3.3 Archive Builder & Structural Validator (UCS-IO-004)
// ============================================================================

export interface EpubAssetFile {
  assetId: string;
  fileName: string;
  mimeType: string;
  data: Buffer;
}

export function buildEpub3Archive(params: {
  doc: ManuscriptDocument;
  documentTitle: string;
  manifest: ProjectManifest;
  profile: EditionProfile;
  assets: EpubAssetFile[];
  modifiedIso: string;
}): Buffer {
  const { doc, documentTitle, manifest, profile, assets, modifiedIso } = params;
  const cfg = profile.config;
  const lang = manifest.language || 'en';
  const bookTitle = manifest.title || documentTitle || 'Untitled Book';
  const author = manifest.author || 'Unknown Author';
  const modifiedUtc = modifiedIso.replace(/\.\d+Z$/, 'Z');

  const assetHrefById = new Map<string, string>();
  const assetManifestItems: string[] = [];
  const assetZipEntries: ZipInputEntry[] = [];

  assets.forEach((asset, idx) => {
    const safeName = asset.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const href = `images/asset-${idx + 1}-${safeName}`;
    assetHrefById.set(asset.assetId, `../${href}`);
    assetManifestItems.push(
      `    <item id="asset-${idx + 1}" href="${escapeXml(href)}" media-type="${escapeXml(asset.mimeType)}" />`,
    );
    assetZipEntries.push({
      name: `OEBPS/${href}`,
      data: asset.data,
    });
  });

  const outline = extractOutline(doc);
  const headingIds = new Map<number, string>();
  outline.forEach((item) => headingIds.set(item.blockIndex, item.id));

  const bodyXhtml = doc.content
    .map((node, idx) =>
      renderNodeToXhtml(node, {
        headingIds,
        blockIndex: idx,
        resolveImageSrc: (attrs) => {
          const assetId = typeof attrs?.['assetId'] === 'string' ? attrs['assetId'] : null;
          if (assetId && assetHrefById.has(assetId)) {
            return assetHrefById.get(assetId)!;
          }
          return null;
        },
      }),
    )
    .join('\n      ');

  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
  </rootfiles>
</container>
`;

  const bookCss = `body {
  font-family: ${fontStack(cfg.fontFamily)};
  font-size: ${cfg.fontSizePt}pt;
  line-height: ${cfg.lineHeight};
  color: #1c1917;
  margin: 1.5em;
}
h1, h2, h3, h4 { line-height: 1.25; }
p { margin: 0 0 0.8em; }
blockquote { border-left: 3px solid #a8a29e; margin: 1em 0; padding-left: 1em; font-style: italic; }
table { width: 100%; border-collapse: collapse; margin: 1em 0; }
th, td { border: 1px solid #d6d3d1; padding: 0.4em; text-align: left; }
figure { margin: 1em 0; text-align: center; }
figure img { max-width: 100%; height: auto; }
`;

  const tocItems =
    outline.length > 0
      ? outline
          .map(
            (item) =>
              `        <li><a href="chapters/manuscript.xhtml#${escapeXml(item.id)}">${escapeXml(item.text)}</a></li>`,
          )
          .join('\n')
      : `        <li><a href="chapters/manuscript.xhtml">${escapeXml(bookTitle)}</a></li>`;

  const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(lang)}" lang="${escapeXml(lang)}">
  <head>
    <meta charset="UTF-8" />
    <title>Table of Contents</title>
    <link rel="stylesheet" type="text/css" href="styles/book.css" />
  </head>
  <body>
    <nav epub:type="toc" id="toc">
      <h1>Contents</h1>
      <ol>
${tocItems}
      </ol>
    </nav>
  </body>
</html>
`;

  const manuscriptXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(lang)}" lang="${escapeXml(lang)}">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeXml(bookTitle)}</title>
    <link rel="stylesheet" type="text/css" href="../styles/book.css" />
  </head>
  <body>
    <section>
      ${bodyXhtml}
    </section>
  </body>
</html>
`;

  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="${escapeXml(lang)}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">urn:uuid:${escapeXml(manifest.projectId)}</dc:identifier>
    <dc:title>${escapeXml(bookTitle)}</dc:title>
    <dc:language>${escapeXml(lang)}</dc:language>
    <dc:creator>${escapeXml(author)}</dc:creator>
    <meta property="dcterms:modified">${escapeXml(modifiedUtc)}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    <item id="css" href="styles/book.css" media-type="text/css" />
    <item id="manuscript" href="chapters/manuscript.xhtml" media-type="application/xhtml+xml" />
${assetManifestItems.join('\n')}
  </manifest>
  <spine>
    <itemref idref="manuscript" />
  </spine>
</package>
`;

  // OCF spec mandates `mimetype` MUST be the first entry and MUST be uncompressed (store: true)
  const zipEntries: ZipInputEntry[] = [
    { name: 'mimetype', data: Buffer.from('application/epub+zip', 'ascii'), store: true },
    { name: 'META-INF/container.xml', data: Buffer.from(containerXml, 'utf8') },
    { name: 'OEBPS/content.opf', data: Buffer.from(contentOpf, 'utf8') },
    { name: 'OEBPS/nav.xhtml', data: Buffer.from(navXhtml, 'utf8') },
    { name: 'OEBPS/styles/book.css', data: Buffer.from(bookCss, 'utf8') },
    { name: 'OEBPS/chapters/manuscript.xhtml', data: Buffer.from(manuscriptXhtml, 'utf8') },
    ...assetZipEntries,
  ];

  return createZipBuffer(zipEntries);
}

/**
 * Built-in structural EPUB 3.3 validator checking OCF packaging, OPF manifest/spine, and XHTML structure.
 */
export function validateEpub3Archive(epubBuffer: Buffer): ExportValidationReport {
  const checks: Array<{ name: string; passed: boolean; detail: string }> = [];
  const warnings: string[] = [];

  let entries;
  try {
    entries = readZipBuffer(epubBuffer);
  } catch (err) {
    return {
      valid: false,
      validator: 'UCS Built-in EPUB 3.3 Structural Validator',
      byteSize: epubBuffer.length,
      checks: [
        {
          name: 'ZIP container readable',
          passed: false,
          detail: err instanceof Error ? err.message : 'Invalid ZIP archive',
        },
      ],
      warnings,
    };
  }

  const byName = new Map(entries.map((e) => [e.name, e]));

  // 1. First entry MUST be uncompressed `mimetype` === 'application/epub+zip'
  const first = entries[0];
  const mimetypeOk =
    first?.name === 'mimetype' &&
    first.compressionMethod === 0 &&
    first.data.toString('ascii') === 'application/epub+zip';
  checks.push({
    name: 'OCF uncompressed mimetype first entry',
    passed: mimetypeOk,
    detail: mimetypeOk
      ? 'First ZIP entry is uncompressed `mimetype` = application/epub+zip'
      : 'OCF violation: `mimetype` must be the first uncompressed ZIP entry.',
  });

  // 2. META-INF/container.xml points to OEBPS/content.opf
  const container = byName.get('META-INF/container.xml')?.data.toString('utf8') ?? '';
  const containerOk = container.includes('OEBPS/content.opf');
  checks.push({
    name: 'META-INF/container.xml rootfile',
    passed: containerOk,
    detail: containerOk
      ? 'Container references OEBPS/content.opf'
      : 'Missing or invalid META-INF/container.xml',
  });

  // 3. OEBPS/content.opf manifest & required Dublin Core metadata
  const opf = byName.get('OEBPS/content.opf')?.data.toString('utf8') ?? '';
  const opfMetaOk =
    opf.includes('<dc:identifier') &&
    opf.includes('<dc:title>') &&
    opf.includes('<dc:language>') &&
    opf.includes('dcterms:modified') &&
    opf.includes('properties="nav"');
  checks.push({
    name: 'OPF 3.0 Dublin Core metadata & nav item',
    passed: opfMetaOk,
    detail: opfMetaOk
      ? 'Required dc:identifier, dc:title, dc:language, dcterms:modified, and nav present'
      : 'Missing required OPF 3.0 metadata or nav declaration',
  });

  // 4. All manifest hrefs exist in archive
  const hrefRegex = /<item\b[^>]*\bhref="([^"]+)"/g;
  const missingManifestFiles: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = hrefRegex.exec(opf)) !== null) {
    const fullPath = `OEBPS/${m[1]!}`;
    if (!byName.has(fullPath)) {
      missingManifestFiles.push(fullPath);
    }
  }
  const manifestFilesOk = missingManifestFiles.length === 0;
  checks.push({
    name: 'OPF manifest file integrity',
    passed: manifestFilesOk,
    detail: manifestFilesOk
      ? 'All OPF manifest items exist inside archive'
      : `Missing files: ${missingManifestFiles.join(', ')}`,
  });

  // 5. Navigation document exists and has epub:type="toc"
  const nav = byName.get('OEBPS/nav.xhtml')?.data.toString('utf8') ?? '';
  const navOk = nav.includes('epub:type="toc"') && nav.includes('<ol>');
  checks.push({
    name: 'EPUB 3 Navigation Document (nav.xhtml)',
    passed: navOk,
    detail: navOk
      ? 'Valid epub:type="toc" navigation list present'
      : 'Missing or invalid OEBPS/nav.xhtml',
  });

  const valid = checks.every((c) => c.passed);
  return {
    valid,
    validator: 'UCS Built-in EPUB 3.3 Structural Validator',
    byteSize: epubBuffer.length,
    checks,
    warnings,
  };
}
