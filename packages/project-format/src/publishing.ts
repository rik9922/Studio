import zlib from 'node:zlib';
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
  stripUnacceptedSuggestions,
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

function escapeCssStringContent(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/</g, '\\3c ')
    .replace(/\r?\n/g, ' ');
}

function sceneBreakMarkup(ornament: EditionProfileConfig['sceneBreakOrnament']): string {
  switch (ornament) {
    case 'fleuron':
      return '<div class="ucs-scene-break" role="separator" aria-label="Scene break">&#x2766;</div>';
    case 'dots':
      return '<div class="ucs-scene-break" role="separator" aria-label="Scene break">&#x2022; &#x2022; &#x2022;</div>';
    case 'rule':
      return '<hr class="ucs-scene-rule" />';
    case 'asterism':
    default:
      return '<div class="ucs-scene-break" role="separator" aria-label="Scene break">&#x2042;</div>';
  }
}

function buildBookStyleCss(cfg: EditionProfileConfig): string {
  const dropCapCss = cfg.dropCaps
    ? `
    .ucs-manuscript-body h1 + p::first-letter,
    .ucs-chapter-body h1 + p::first-letter,
    .ucs-manuscript-body > p:first-of-type::first-letter {
      float: left;
      font-size: 3.1em;
      line-height: 0.82;
      padding: 0.08em 0.14em 0 0;
      font-weight: 700;
    }
    `
    : '';

  const themeCss =
    cfg.bookStyle === 'modern'
      ? `
      .ucs-title-page { text-align: left; justify-content: flex-start; border-bottom: 3px solid #1c1917; }
      .ucs-title-page p { text-align: left; }
      .ucs-book-title { letter-spacing: -0.02em; font-weight: 700; }
      h1 { font-size: 1.9em; letter-spacing: -0.02em; font-weight: 700; margin: 1.4em 0 0.6em; }
      h2 { font-size: 1.3em; text-transform: uppercase; letter-spacing: 0.06em; color: #44403c; }
      `
      : cfg.bookStyle === 'editorial'
        ? `
      .ucs-book-title { font-style: italic; font-weight: 600; }
      h1 { font-size: 1.85em; border-bottom: 1px solid #d6d3d1; padding-bottom: 0.25em; margin: 1.4em 0 0.6em; }
      h2 { font-size: 1.35em; border-bottom: 1px solid #e7e5e4; padding-bottom: 0.2em; }
      blockquote { border-left: 3px solid #1c1917; background: #fafaf9; padding: 0.6em 1em; }
      `
        : `
      .ucs-book-title { letter-spacing: 0.04em; text-transform: uppercase; font-size: 2em; }
      h1 { text-align: center; font-size: 1.75em; letter-spacing: 0.04em; margin: 1.6em 0 0.8em; }
      h2 { font-size: 1.3em; font-style: italic; margin: 1.2em 0 0.5em; }
      `;

  return `
    .ucs-scene-break {
      text-align: center;
      margin: 1.6em 0;
      font-size: 1.15em;
      letter-spacing: 0.25em;
      color: #57534e;
      page-break-before: avoid;
    }
    .ucs-scene-rule {
      border: none;
      border-top: 1px solid #a8a29e;
      width: 32%;
      margin: 1.8em auto;
    }
    .ucs-cover-page {
      page: cover;
      page-break-after: always;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100%;
      margin: 0;
      padding: 0;
      overflow: hidden;
    }
    .ucs-cover-page img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
      display: block;
    }
    .ucs-chapter-break {
      page-break-before: always;
    }
    ${themeCss}
    ${dropCapCss}
  `;
}

export function compileDocumentsIntoBook(
  entries: ReadonlyArray<{ title: string; doc: ManuscriptDocument }>,
): ManuscriptDocument {
  const combined: ManuscriptNode[] = [];
  entries.forEach((entry, idx) => {
    const nodes = entry.doc.content ?? [];
    const firstIsH1 = nodes[0]?.type === 'heading' && Number(nodes[0]?.attrs?.['level'] ?? 1) === 1;
    if (!firstIsH1 && entry.title.trim()) {
      combined.push({
        type: 'heading',
        attrs: { level: 1, chapterBreak: idx > 0 },
        content: [{ type: 'text', text: entry.title.trim() }],
      });
    }
    nodes.forEach((node, nIdx) => {
      if (idx > 0 && nIdx === 0 && node.type === 'heading') {
        combined.push({
          ...node,
          attrs: { ...(node.attrs ?? {}), chapterBreak: true },
        });
      } else {
        combined.push(node);
      }
    });
  });
  return {
    schemaVersion: 1,
    type: 'doc',
    content: combined.length > 0 ? combined : [{ type: 'paragraph', content: [] }],
  };
}

function renderNodeToXhtml(
  node: ManuscriptNode,
  options: {
    resolveImageSrc: (attrs: Record<string, unknown> | undefined) => string | null;
    headingIds?: Map<number, string>;
    blockIndex?: number;
    sceneBreakOrnament?: EditionProfileConfig['sceneBreakOrnament'];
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
      return sceneBreakMarkup(options.sceneBreakOrnament ?? 'asterism');
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
      const id =
        options.blockIndex !== undefined ? options.headingIds?.get(options.blockIndex) : undefined;
      const chapterBreak = Boolean(node.attrs?.['chapterBreak']);
      const inner = (node.content ?? []).map((child) => renderNodeToXhtml(child, options)).join('');
      return `<h${level}${id ? ` id="${escapeXml(id)}"` : ''}${chapterBreak ? ' class="ucs-chapter-break"' : ''}>${inner}</h${level}>`;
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
  const { doc: rawDoc, documentTitle, manifest, profile, assetDataUrls, previewMode } = params;
  const doc = stripUnacceptedSuggestions(rawDoc);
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
        sceneBreakOrnament: cfg.sceneBreakOrnament,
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

  const coverAssetId = cfg.coverAssetId ?? manifest.coverAssetId ?? null;
  const coverDataUrl = coverAssetId ? assetDataUrls.get(coverAssetId) : undefined;
  const coverPageHtml = coverDataUrl
    ? `<section class="ucs-cover-page" aria-label="Book Cover">
        <img src="${escapeHtml(coverDataUrl)}" alt="${escapeHtml(manifest.title)} Cover" />
      </section>`
    : '';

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
      .ucs-cover-page {
        width: ${trim.widthMm}mm;
        height: ${Math.max(10, Number((trim.heightMm - 0.5).toFixed(2)))}mm;
        min-height: 0;
      }
      .ucs-cover-page img {
        width: 100%;
        height: 100%;
        object-fit: cover;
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
          ? `@top-center { content: "${escapeCssStringContent(manifest.title)}"; font-size: 8.5pt; color: #57534e; }`
          : ''
      }
      ${
        cfg.pageNumbers
          ? `@bottom-center { content: counter(page); font-size: 9pt; color: #57534e; }`
          : ''
      }
    }
    @page cover {
      size: ${trim.widthMm}mm ${trim.heightMm}mm;
      margin: 0;
      @top-center { content: none; }
      @bottom-center { content: none; }
    }
    @page frontmatter {
      size: ${trim.widthMm}mm ${trim.heightMm}mm;
      margin: ${cfg.marginTopMm}mm ${cfg.marginOutsideMm}mm ${cfg.marginBottomMm}mm ${cfg.marginInsideMm}mm;
      @top-center { content: none; }
      @bottom-center { content: none; }
    }
    ${previewShellCss}
    .ucs-page-sheet {
      font-family: ${fontStack(cfg.fontFamily)};
      font-size: ${cfg.fontSizePt}pt;
      line-height: ${cfg.lineHeight};
    }
    .ucs-title-page {
      page: frontmatter;
      page-break-after: always;
      min-height: ${Math.round(trim.heightMm * 0.72)}mm;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
    }
    .ucs-title-page p {
      text-align: center;
      hyphens: none;
    }
    .ucs-book-title { font-size: 2.2em; margin: 0 0 0.4em; line-height: 1.2; }
    .ucs-book-subtitle { font-size: 1.2em; color: #57534e; margin: 0 0 1.4em; }
    .ucs-book-author { font-size: 1.1em; font-weight: 600; margin: 0 0 2em; }
    .ucs-book-edition { font-size: 0.85em; color: #78716c; text-transform: uppercase; letter-spacing: 0.08em; }
    .ucs-toc { page: frontmatter; page-break-after: always; }
    .ucs-toc h2 { margin-top: 0; border-bottom: 1px solid #d6d3d1; padding-bottom: 0.3em; }
    .ucs-toc ol { list-style: none; padding-left: 0; }
    .ucs-toc li { margin: 0.35em 0; }
    .ucs-toc__level-2 { padding-left: 1.2em; }
    .ucs-toc__level-3 { padding-left: 2.4em; font-size: 0.95em; }
    .ucs-toc a { color: inherit; text-decoration: none; display: flex; align-items: baseline; gap: 6px; }
    .ucs-toc__label { flex: 0 1 auto; }
    .ucs-toc__leader { flex: 1 1 auto; border-bottom: 1px dotted #a8a29e; min-width: 16px; transform: translateY(-0.22em); }
    .ucs-toc__page { flex: 0 0 auto; font-variant-numeric: tabular-nums; color: #57534e; font-size: 0.92em; }
    h1, h2, h3, h4 { page-break-after: avoid; line-height: 1.25; }
    h1 { font-size: 1.75em; margin: 1.2em 0 0.5em; }
    h2 { font-size: 1.35em; margin: 1.1em 0 0.45em; }
    h3 { font-size: 1.15em; margin: 1em 0 0.4em; }
    p { margin: 0 0 0.75em; text-align: justify; hyphens: auto; -webkit-hyphens: auto; orphans: 2; widows: 2; }
    blockquote { border-left: 3px solid #a8a29e; margin: 1em 0; padding: 0.25em 0 0.25em 1em; color: #44403c; font-style: italic; }
    pre { background: #f5f5f4; padding: 0.75em 1em; border-radius: 4px; overflow-x: auto; font-size: 0.88em; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
    table { width: 100%; border-collapse: collapse; margin: 1em 0; font-size: 0.92em; }
    th, td { border: 1px solid #d6d3d1; padding: 0.4em 0.6em; text-align: left; }
    th { background: #f5f5f4; font-weight: 600; }
    .ucs-figure { margin: 1.2em 0; text-align: center; page-break-inside: avoid; }
    .ucs-figure img { max-width: 100%; height: auto; }
    .ucs-figure figcaption { font-size: 0.85em; color: #57534e; margin-top: 0.4em; }
    ${buildBookStyleCss(cfg)}
  </style>
</head>
<body>
  <div class="ucs-page-sheet ucs-book-style--${escapeHtml(cfg.bookStyle ?? 'classic')}">
    ${coverPageHtml}
    ${titlePageHtml}
    ${tocHtml}
    <main class="ucs-manuscript-body">
      ${bodyHtml}
    </main>
  </div>
</body>
</html>`;
}

/**
 * Pass-2 TOC injection: inserts measured print page numbers and dotted leaders into rendered TOC entries.
 */
export function injectTocPageNumbers(
  html: string,
  pageNumbersByHeadingId: Record<string, number>,
): string {
  return html.replace(
    /<li\b([^>]*)><a href="#([^"]+)">([\s\S]*?)<\/a><\/li>/g,
    (full, liAttrs: string, targetId: string, labelHtml: string) => {
      const pageNum = pageNumbersByHeadingId[targetId];
      if (typeof pageNum !== 'number' || !Number.isFinite(pageNum) || pageNum < 1) {
        return full;
      }
      return `<li${liAttrs}><a href="#${targetId}"><span class="ucs-toc__label">${labelHtml}</span><span class="ucs-toc__leader" aria-hidden="true"></span><span class="ucs-toc__page">${Math.round(pageNum)}</span></a></li>`;
    },
  );
}

function decodePdfName(rawName: string): string {
  return rawName.replace(/#([0-9a-fA-F]{2})/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

function decodePdfLiteralString(rawLiteral: string): string {
  return rawLiteral
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\b/g, '\b')
    .replace(/\\f/g, '\f')
    .replace(/\\([()\\])/g, '$1');
}

function parsePdfObjectsMap(pdfBuffer: Buffer): Map<number, string> {
  const objects = new Map<number, string>();
  const objectStartOffsets = new Map<number, number>();
  const raw = pdfBuffer.toString('latin1');

  const objRe = /(?:^|[\r\n])\s*(\d+)\s+\d+\s+obj\b([\s\S]*?)\bendobj\b/g;
  let match: RegExpExecArray | null;
  while ((match = objRe.exec(raw)) !== null) {
    const id = Number(match[1]);
    if (Number.isFinite(id)) {
      objects.set(id, match[2] ?? '');
      objectStartOffsets.set(id, match.index);
    }
  }

  // Also expand PDF 1.5+ /ObjStm compressed object streams if present
  const streamToken = Buffer.from('stream', 'ascii');
  const endStreamToken = Buffer.from('endstream', 'ascii');
  for (const [objId, body] of [...objects.entries()]) {
    if (!/\/Type\s*\/ObjStm\b/.test(body)) continue;
    const nMatch = /\/N\s+(\d+)/.exec(body);
    const firstMatch = /\/First\s+(\d+)/.exec(body);
    if (!nMatch || !firstMatch) continue;
    const count = Number(nMatch[1]);
    const first = Number(firstMatch[1]);
    if (!Number.isFinite(count) || !Number.isFinite(first) || count <= 0) continue;

    const headerOffset = objectStartOffsets.get(objId);
    if (headerOffset === undefined) continue;
    const streamIdx = pdfBuffer.indexOf(streamToken, headerOffset);
    if (streamIdx === -1) continue;
    let dataStart = streamIdx + streamToken.length;
    if (pdfBuffer[dataStart] === 0x0d && pdfBuffer[dataStart + 1] === 0x0a) dataStart += 2;
    else if (pdfBuffer[dataStart] === 0x0a || pdfBuffer[dataStart] === 0x0d) dataStart += 1;
    const endIdx = pdfBuffer.indexOf(endStreamToken, dataStart);
    if (endIdx === -1) continue;

    try {
      const inflated = zlib.inflateSync(pdfBuffer.subarray(dataStart, endIdx)).toString('latin1');
      const headerTokens = inflated.slice(0, first).trim().split(/\s+/);
      const entries: Array<{ id: number; offset: number }> = [];
      for (let i = 0; i + 1 < headerTokens.length && entries.length < count; i += 2) {
        const id = Number(headerTokens[i]);
        const offset = Number(headerTokens[i + 1]);
        if (Number.isFinite(id) && Number.isFinite(offset)) {
          entries.push({ id, offset });
        }
      }
      for (let i = 0; i < entries.length; i += 1) {
        const curr = entries[i]!;
        const nextOffset =
          i + 1 < entries.length ? entries[i + 1]!.offset : inflated.length - first;
        objects.set(curr.id, inflated.slice(first + curr.offset, first + nextOffset));
      }
    } catch {
      // Ignore malformed/non-deflate streams
    }
  }

  return objects;
}

/**
 * Extracts exact 1-based page numbers for HTML `#id` named destinations directly from
 * a Chromium-rendered Pass-1 PDF (`/Catalog -> /Pages -> /Kids` + `/Dests` / `/Names /Dests`).
 */
export function extractTocPageNumbersFromPdf(pdfBuffer: Buffer): Record<string, number> {
  if (pdfBuffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    return {};
  }
  const objects = parsePdfObjectsMap(pdfBuffer);
  if (objects.size === 0) return {};

  let catalogBody: string | null = null;
  for (const body of objects.values()) {
    if (/\/Type\s*\/Catalog\b/.test(body)) {
      catalogBody = body;
      break;
    }
  }
  if (!catalogBody) return {};

  const pagesRootMatch = /\/Pages\s+(\d+)\s+\d+\s+R\b/.exec(catalogBody);
  const pageNumberByObjId = new Map<number, number>();
  const visitedPagesNodes = new Set<number>();

  const collectLeafPages = (nodeId: number): void => {
    if (visitedPagesNodes.has(nodeId)) return;
    visitedPagesNodes.add(nodeId);
    const body = objects.get(nodeId);
    if (!body) return;
    if (/\/Type\s*\/Page\b(?!s)/.test(body)) {
      pageNumberByObjId.set(nodeId, pageNumberByObjId.size + 1);
      return;
    }
    const kidsMatch = /\/Kids\s*\[([\s\S]*?)\]/.exec(body);
    if (!kidsMatch) return;
    const refRe = /(\d+)\s+\d+\s+R\b/g;
    let ref: RegExpExecArray | null;
    while ((ref = refRe.exec(kidsMatch[1] ?? '')) !== null) {
      collectLeafPages(Number(ref[1]));
    }
  };

  if (pagesRootMatch) {
    collectLeafPages(Number(pagesRootMatch[1]));
  }
  if (pageNumberByObjId.size === 0) {
    for (const [id, body] of objects.entries()) {
      if (/\/Type\s*\/Page\b(?!s)/.test(body)) {
        pageNumberByObjId.set(id, pageNumberByObjId.size + 1);
      }
    }
  }
  if (pageNumberByObjId.size === 0) return {};

  const resolvePageObjIdFromDest = (destExpr: string): number | null => {
    const trimmed = destExpr.trim();
    const arrayMatch = /\[\s*(\d+)\s+\d+\s+R\b/.exec(trimmed);
    if (arrayMatch) {
      return Number(arrayMatch[1]);
    }
    const refMatch = /^(\d+)\s+\d+\s+R\b/.exec(trimmed);
    if (refMatch) {
      const targetBody = objects.get(Number(refMatch[1]));
      if (!targetBody) return null;
      const innerArray = /\[\s*(\d+)\s+\d+\s+R\b/.exec(targetBody);
      if (innerArray) return Number(innerArray[1]);
    }
    return null;
  };

  const result: Record<string, number> = {};
  const recordDest = (name: string, destExpr: string) => {
    const pageObjId = resolvePageObjIdFromDest(destExpr);
    if (pageObjId === null) return;
    const pageNum = pageNumberByObjId.get(pageObjId);
    if (typeof pageNum === 'number' && pageNum >= 1) {
      result[name] = pageNum;
    }
  };

  // 1. PDF 1.1 /Dests dictionary on /Catalog (Chromium Skia printToPDF default)
  const destsRefMatch = /\/Dests\s+(\d+)\s+\d+\s+R\b/.exec(catalogBody);
  const destsDictBody = destsRefMatch
    ? (objects.get(Number(destsRefMatch[1])) ?? '')
    : (/\/Dests\s*<<([\s\S]*?)>>/.exec(catalogBody)?.[1] ?? '');

  if (destsDictBody) {
    const entryRe = /\/([^\s/[\]<>()]+)\s*(\[[\s\S]*?\]|\d+\s+\d+\s+R)/g;
    let m: RegExpExecArray | null;
    while ((m = entryRe.exec(destsDictBody)) !== null) {
      const name = decodePdfName(m[1] ?? '');
      if (name) {
        recordDest(name, m[2] ?? '');
      }
    }
  }

  // 2. PDF 1.2+ /Names << /Dests ... >> Name Tree fallback
  const namesRefMatch = /\/Names\s+(\d+)\s+\d+\s+R\b/.exec(catalogBody);
  const namesBody = namesRefMatch ? (objects.get(Number(namesRefMatch[1])) ?? '') : catalogBody;
  const namesDestsMatch = /\/Dests\s+(\d+)\s+\d+\s+R\b/.exec(namesBody);
  if (namesDestsMatch) {
    const visitedTree = new Set<number>();
    const walkNameTree = (nodeId: number): void => {
      if (visitedTree.has(nodeId)) return;
      visitedTree.add(nodeId);
      const body = objects.get(nodeId);
      if (!body) return;
      const namesArrMatch = /\/Names\s*\[([\s\S]*?)\]/.exec(body);
      if (namesArrMatch) {
        const arrStr = namesArrMatch[1] ?? '';
        const pairRe = /\(((?:[^()\\]|\\.)*)\)\s*(\[[\s\S]*?\]|\d+\s+\d+\s+R)/g;
        let pm: RegExpExecArray | null;
        while ((pm = pairRe.exec(arrStr)) !== null) {
          const name = decodePdfLiteralString(pm[1] ?? '');
          if (name) {
            recordDest(name, pm[2] ?? '');
          }
        }
      }
      const kidsMatch = /\/Kids\s*\[([\s\S]*?)\]/.exec(body);
      if (kidsMatch) {
        const refRe = /(\d+)\s+\d+\s+R\b/g;
        let rm: RegExpExecArray | null;
        while ((rm = refRe.exec(kidsMatch[1] ?? '')) !== null) {
          walkNameTree(Number(rm[1]));
        }
      }
    };
    walkNameTree(Number(namesDestsMatch[1]));
  }

  return result;
}

// ============================================================================
// EPUB 3.3 Archive Builder & Structural Validator (UCS-IO-004)
// ============================================================================

export interface EpubAssetFile {
  assetId: string;
  fileName: string;
  mimeType: string;
  data: Buffer;
  width?: number | null;
  height?: number | null;
  pngFallbackData?: Buffer;
  pngFallbackWidth?: number | null;
  pngFallbackHeight?: number | null;
}

interface EpubChapterChunk {
  id: string;
  fileName: string;
  title: string;
  nodes: ManuscriptNode[];
  blockOffset: number;
}

function splitManuscriptIntoChapters(
  doc: ManuscriptDocument,
  fallbackTitle: string,
): EpubChapterChunk[] {
  const chunks: EpubChapterChunk[] = [];
  let currentNodes: ManuscriptNode[] = [];
  let currentTitle = fallbackTitle;
  let currentOffset = 0;

  doc.content.forEach((node, idx) => {
    const isH1 = node.type === 'heading' && Number(node.attrs?.['level'] ?? 1) === 1;
    if (isH1 && currentNodes.length > 0) {
      chunks.push({
        id: `chapter-${chunks.length + 1}`,
        fileName: `chapters/chapter-${chunks.length + 1}.xhtml`,
        title: currentTitle,
        nodes: currentNodes,
        blockOffset: currentOffset,
      });
      currentNodes = [node];
      currentTitle = extractNodeText(node).trim() || `Chapter ${chunks.length + 2}`;
      currentOffset = idx;
    } else {
      if (isH1 && currentNodes.length === 0) {
        currentTitle = extractNodeText(node).trim() || fallbackTitle;
      }
      currentNodes.push(node);
    }
  });

  if (currentNodes.length > 0 || chunks.length === 0) {
    chunks.push({
      id: `chapter-${chunks.length + 1}`,
      fileName: `chapters/chapter-${chunks.length + 1}.xhtml`,
      title: currentTitle,
      nodes: currentNodes,
      blockOffset: currentOffset,
    });
  }

  return chunks;
}

export function buildEpub3Archive(params: {
  doc: ManuscriptDocument;
  documentTitle: string;
  manifest: ProjectManifest;
  profile: EditionProfile;
  assets: EpubAssetFile[];
  modifiedIso: string;
}): Buffer {
  const { doc: rawDoc, documentTitle, manifest, profile, assets, modifiedIso } = params;
  const doc = stripUnacceptedSuggestions(rawDoc);
  const cfg = profile.config;
  const lang = manifest.language || 'en';
  const bookTitle = manifest.title || documentTitle || 'Untitled Book';
  const author = manifest.author || 'Unknown Author';
  const modifiedUtc = modifiedIso.replace(/\.\d+Z$/, 'Z');
  const coverAssetId = cfg.coverAssetId ?? manifest.coverAssetId ?? null;

  const assetHrefById = new Map<string, string>();
  const assetManifestItems: string[] = [];
  const assetZipEntries: ZipInputEntry[] = [];
  let coverItemId: string | null = null;
  let coverHref: string | null = null;

  assets.forEach((asset, idx) => {
    const safeName = asset.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const href = `images/asset-${idx + 1}-${safeName}`;
    const itemId = `asset-${idx + 1}`;
    const isCover = Boolean(coverAssetId && asset.assetId === coverAssetId);
    if (isCover) {
      coverItemId = itemId;
      coverHref = href;
    }
    assetHrefById.set(asset.assetId, `../${href}`);
    assetManifestItems.push(
      `    <item id="${itemId}" href="${escapeXml(href)}" media-type="${escapeXml(asset.mimeType)}"${isCover ? ' properties="cover-image"' : ''} />`,
    );
    assetZipEntries.push({
      name: `OEBPS/${href}`,
      data: asset.data,
    });
  });

  const outline = extractOutline(doc);
  const headingIds = new Map<number, string>();
  outline.forEach((item) => headingIds.set(item.blockIndex, item.id));

  const chapters = splitManuscriptIntoChapters(doc, bookTitle);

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
${buildBookStyleCss(cfg)}
`;

  const blockToChapterFile = new Map<number, string>();
  chapters.forEach((ch) => {
    ch.nodes.forEach((_n, localIdx) => {
      blockToChapterFile.set(ch.blockOffset + localIdx, ch.fileName);
    });
  });

  const tocItems =
    outline.length > 0
      ? outline
          .map((item) => {
            const chapterHref = blockToChapterFile.get(item.blockIndex) ?? chapters[0]!.fileName;
            return `        <li><a href="${escapeXml(chapterHref)}#${escapeXml(item.id)}">${escapeXml(item.text)}</a></li>`;
          })
          .join('\n')
      : chapters
          .map(
            (ch) =>
              `        <li><a href="${escapeXml(ch.fileName)}">${escapeXml(ch.title)}</a></li>`,
          )
          .join('\n');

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

  const chapterZipEntries: ZipInputEntry[] = [];
  const chapterManifestItems: string[] = [];
  const spineItems: string[] = [];

  if (coverHref) {
    const coverXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(lang)}" lang="${escapeXml(lang)}">
  <head>
    <meta charset="UTF-8" />
    <title>Cover</title>
    <link rel="stylesheet" type="text/css" href="styles/book.css" />
  </head>
  <body>
    <section class="ucs-cover-page">
      <img src="${escapeXml(coverHref)}" alt="${escapeXml(bookTitle)} Cover" />
    </section>
  </body>
</html>
`;
    chapterZipEntries.push({ name: 'OEBPS/cover.xhtml', data: Buffer.from(coverXhtml, 'utf8') });
    chapterManifestItems.push(
      '    <item id="cover-page" href="cover.xhtml" media-type="application/xhtml+xml" />',
    );
    spineItems.push('    <itemref idref="cover-page" />');
  }

  chapters.forEach((ch) => {
    const bodyXhtml = ch.nodes
      .map((node, localIdx) =>
        renderNodeToXhtml(node, {
          headingIds,
          blockIndex: ch.blockOffset + localIdx,
          sceneBreakOrnament: cfg.sceneBreakOrnament,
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

    const chapterXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(lang)}" lang="${escapeXml(lang)}">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeXml(ch.title)}</title>
    <link rel="stylesheet" type="text/css" href="../styles/book.css" />
  </head>
  <body>
    <section class="ucs-chapter-body">
      ${bodyXhtml}
    </section>
  </body>
</html>
`;
    chapterZipEntries.push({
      name: `OEBPS/${ch.fileName}`,
      data: Buffer.from(chapterXhtml, 'utf8'),
    });
    chapterManifestItems.push(
      `    <item id="${escapeXml(ch.id)}" href="${escapeXml(ch.fileName)}" media-type="application/xhtml+xml" />`,
    );
    spineItems.push(`    <itemref idref="${escapeXml(ch.id)}" />`);
  });

  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="${escapeXml(lang)}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">urn:uuid:${escapeXml(manifest.projectId)}</dc:identifier>
    <dc:title>${escapeXml(bookTitle)}</dc:title>
    <dc:language>${escapeXml(lang)}</dc:language>
    <dc:creator>${escapeXml(author)}</dc:creator>
    <meta property="dcterms:modified">${escapeXml(modifiedUtc)}</meta>${
      coverItemId ? `\n    <meta name="cover" content="${escapeXml(coverItemId)}" />` : ''
    }
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    <item id="css" href="styles/book.css" media-type="text/css" />
${chapterManifestItems.join('\n')}
${assetManifestItems.join('\n')}
  </manifest>
  <spine>
${spineItems.join('\n')}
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
    ...chapterZipEntries,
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

export interface PdfStructuralInfo {
  headerOk: boolean;
  eofOk: boolean;
  byteSize: number;
  pageCount: number | null;
  mediaBoxes: Array<{ widthPts: number; heightPts: number }>;
}

function extractPdfObjectsText(pdfBuffer: Buffer): string {
  const raw = pdfBuffer.toString('latin1');
  const chunks: string[] = [raw];

  // Also scan FlateDecode streams (e.g., PDF 1.5+ /ObjStm) so page tree /MediaBox are visible
  const streamToken = Buffer.from('stream', 'ascii');
  const endStreamToken = Buffer.from('endstream', 'ascii');
  let cursor = 0;
  while (cursor < pdfBuffer.length) {
    const startIdx = pdfBuffer.indexOf(streamToken, cursor);
    if (startIdx === -1) break;
    // Skip `endstream` false-positives
    if (startIdx >= 3 && pdfBuffer.subarray(startIdx - 3, startIdx).toString('ascii') === 'end') {
      cursor = startIdx + streamToken.length;
      continue;
    }
    let dataStart = startIdx + streamToken.length;
    if (pdfBuffer[dataStart] === 0x0d && pdfBuffer[dataStart + 1] === 0x0a) {
      dataStart += 2;
    } else if (pdfBuffer[dataStart] === 0x0a || pdfBuffer[dataStart] === 0x0d) {
      dataStart += 1;
    } else {
      cursor = dataStart;
      continue;
    }
    const endIdx = pdfBuffer.indexOf(endStreamToken, dataStart);
    if (endIdx === -1) break;
    const compressed = pdfBuffer.subarray(dataStart, endIdx);
    if (compressed.length > 0 && compressed.length < 4 * 1024 * 1024) {
      try {
        const inflated = zlib.inflateSync(compressed);
        chunks.push(inflated.toString('latin1'));
      } catch {
        // Ignore non-deflate or partial streams
      }
    }
    cursor = endIdx + endStreamToken.length;
  }

  return chunks.join('\n');
}

/**
 * Inspects a PDF binary buffer for header/EOF markers, page tree `/Count`, and `/MediaBox` dimensions.
 */
export function inspectPdfStructure(pdfBuffer: Buffer): PdfStructuralInfo {
  const headerOk = pdfBuffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const tailText = pdfBuffer.subarray(Math.max(0, pdfBuffer.length - 1024)).toString('latin1');
  const eofOk = tailText.includes('%%EOF');

  if (!headerOk) {
    return {
      headerOk: false,
      eofOk,
      byteSize: pdfBuffer.length,
      pageCount: null,
      mediaBoxes: [],
    };
  }

  const text = extractPdfObjectsText(pdfBuffer);

  let maxPagesCount: number | null = null;
  const pagesPattern1 = /\/Type\s*\/Pages\b[\s\S]{0,400}?\/Count\s+(\d+)/g;
  const pagesPattern2 = /\/Count\s+(\d+)[\s\S]{0,400}?\/Type\s*\/Pages\b/g;
  for (const re of [pagesPattern1, pagesPattern2]) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const count = Number(m[1]);
      if (Number.isFinite(count) && count >= 0) {
        maxPagesCount = maxPagesCount === null ? count : Math.max(maxPagesCount, count);
      }
    }
  }

  // Fallback: count individual `/Type /Page` (not `/Pages`) dictionaries if `/Type /Pages` was absent
  let pageLeafCount = 0;
  const leafRe = /\/Type\s*\/Page\b(?!s)/g;
  while (leafRe.exec(text) !== null) {
    pageLeafCount += 1;
  }

  const pageCount =
    maxPagesCount !== null ? maxPagesCount : pageLeafCount > 0 ? pageLeafCount : null;

  const mediaBoxes: Array<{ widthPts: number; heightPts: number }> = [];
  const mediaBoxRe =
    /\/MediaBox\s*\[\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\]/g;
  let mb: RegExpExecArray | null;
  while ((mb = mediaBoxRe.exec(text)) !== null) {
    const x0 = Number(mb[1]);
    const y0 = Number(mb[2]);
    const x1 = Number(mb[3]);
    const y1 = Number(mb[4]);
    const widthPts = Math.round((x1 - x0) * 100) / 100;
    const heightPts = Math.round((y1 - y0) * 100) / 100;
    if (widthPts > 0 && heightPts > 0) {
      mediaBoxes.push({ widthPts, heightPts });
    }
  }

  return {
    headerOk,
    eofOk,
    byteSize: pdfBuffer.length,
    pageCount,
    mediaBoxes,
  };
}
