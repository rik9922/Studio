import type {
  CompositionPage,
  EditionProfile,
  ExportValidationReport,
  ManuscriptDocument,
  ManuscriptNode,
  ProjectManifest,
} from '@ucs/contracts';
import {
  computeLinkedTextFlows,
  escapeHtml,
  escapeXml,
  sanitizeLinkHref,
  stripUnacceptedSuggestions,
} from '@ucs/domain';
import { renderManuscriptToPagedHtml, TRIM_DIMENSIONS, type EpubAssetFile } from './publishing.js';
import { inspectFileMetadata } from './image-meta.js';
import { createZipBuffer, readZipBuffer, type ZipInputEntry } from './zip.js';

export function renderManuscriptToStandaloneHtml(params: {
  doc: ManuscriptDocument;
  documentTitle: string;
  manifest: ProjectManifest;
  profile: EditionProfile;
  assetDataUrls: Map<string, string>;
}): string {
  return renderManuscriptToPagedHtml({
    ...params,
    previewMode: true,
  });
}

export function validateHtmlExport(htmlText: string): ExportValidationReport {
  const byteSize = Buffer.byteLength(htmlText, 'utf8');
  const checks = [
    {
      name: 'html.doctype',
      passed: /^<!DOCTYPE html>/i.test(htmlText.trim()),
      detail: 'Document starts with HTML5 <!DOCTYPE html> declaration',
    },
    {
      name: 'html.rootStructure',
      passed:
        htmlText.includes('<html') && htmlText.includes('</html>') && htmlText.includes('<body'),
      detail: 'Contains valid <html> and <body> root structure',
    },
    {
      name: 'html.nonEmpty',
      passed: byteSize > 120,
      detail: `Serialized ${byteSize} UTF-8 bytes`,
    },
  ];
  return {
    valid: checks.every((c) => c.passed),
    validator: 'UCS HTML5 Structural Validator',
    byteSize,
    checks,
    warnings: [],
  };
}

function renderInlineMarkdown(node: ManuscriptNode): string {
  if (node.type === 'hardBreak') return '  \n';
  if (node.type !== 'text') return '';
  let out = node.text ?? '';
  for (const mark of node.marks ?? []) {
    if (mark.type === 'code') {
      out = `\`${out.replace(/`/g, '\\`')}\``;
    } else if (mark.type === 'strong') {
      out = `**${out}**`;
    } else if (mark.type === 'em') {
      out = `*${out}*`;
    } else if (mark.type === 'strike') {
      out = `~~${out}~~`;
    } else if (mark.type === 'underline') {
      out = `<u>${out}</u>`;
    } else if (mark.type === 'link') {
      const safe = sanitizeLinkHref(mark.href);
      if (safe) {
        out = `[${out}](${safe})`;
      }
    }
  }
  return out;
}

function renderInlineNodesMarkdown(nodes: ManuscriptNode[] | undefined): string {
  return (nodes ?? []).map((n) => renderInlineMarkdown(n)).join('');
}

function renderBlockMarkdown(node: ManuscriptNode, listPrefix = ''): string {
  switch (node.type) {
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
      return `${'#'.repeat(level)} ${renderInlineNodesMarkdown(node.content)}\n\n`;
    }
    case 'paragraph':
      return `${renderInlineNodesMarkdown(node.content)}\n\n`;
    case 'blockquote': {
      const inner = (node.content ?? [])
        .map((c) => renderBlockMarkdown(c))
        .join('')
        .trim();
      const quoted = inner
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
      return `${quoted}\n\n`;
    }
    case 'bulletList':
      return (
        (node.content ?? [])
          .map((item) => {
            const text = (item.content ?? [])
              .map((c) => renderBlockMarkdown(c).trim())
              .filter(Boolean)
              .join('\n  ');
            return `${listPrefix}- ${text}`;
          })
          .join('\n') + '\n\n'
      );
    case 'orderedList':
      return (
        (node.content ?? [])
          .map((item, idx) => {
            const text = (item.content ?? [])
              .map((c) => renderBlockMarkdown(c).trim())
              .filter(Boolean)
              .join('\n   ');
            return `${listPrefix}${idx + 1}. ${text}`;
          })
          .join('\n') + '\n\n'
      );
    case 'codeBlock': {
      const code = (node.content ?? []).map((c) => c.text ?? '').join('');
      return `\`\`\`\n${code}\n\`\`\`\n\n`;
    }
    case 'horizontalRule':
      return '---\n\n';
    case 'table': {
      const rows = node.content ?? [];
      if (rows.length === 0) return '';
      const lines: string[] = [];
      rows.forEach((row, rIdx) => {
        const cells = (row.content ?? []).map((cell) =>
          (cell.content ?? [])
            .map((c) => renderBlockMarkdown(c).trim())
            .join(' ')
            .replace(/\|/g, '\\|'),
        );
        lines.push(`| ${cells.join(' | ')} |`);
        if (rIdx === 0) {
          lines.push(`| ${cells.map(() => '---').join(' | ')} |`);
        }
      });
      return `${lines.join('\n')}\n\n`;
    }
    case 'image': {
      const alt = typeof node.attrs?.['alt'] === 'string' ? node.attrs['alt'] : 'Figure';
      const assetId = typeof node.attrs?.['assetId'] === 'string' ? node.attrs['assetId'] : '';
      const caption = typeof node.attrs?.['caption'] === 'string' ? node.attrs['caption'] : '';
      const src = assetId ? `assets/${assetId}` : '';
      return `![${alt}](${src})${caption ? `\n*${caption}*` : ''}\n\n`;
    }
    default:
      return '';
  }
}

export function renderManuscriptToMarkdown(params: {
  doc: ManuscriptDocument;
  documentTitle: string;
  manifest: ProjectManifest;
  profile: EditionProfile;
}): string {
  const { doc: rawDoc, documentTitle, manifest, profile } = params;
  const doc = stripUnacceptedSuggestions(rawDoc);
  const frontmatter = [
    '---',
    `title: "${manifest.title.replace(/"/g, '\\"')}"`,
    `document: "${documentTitle.replace(/"/g, '\\"')}"`,
    ...(manifest.author ? [`author: "${manifest.author.replace(/"/g, '\\"')}"`] : []),
    `language: "${manifest.language}"`,
    `edition: "${profile.name.replace(/"/g, '\\"')}"`,
    '---',
    '',
  ].join('\n');

  const body = doc.content.map((node) => renderBlockMarkdown(node)).join('');
  return `${frontmatter}${body}`.trimEnd() + '\n';
}

export function validateMarkdownExport(markdownText: string): ExportValidationReport {
  const byteSize = Buffer.byteLength(markdownText, 'utf8');
  const checks = [
    {
      name: 'markdown.frontmatter',
      passed: markdownText.startsWith('---\n'),
      detail: 'Includes YAML document metadata header',
    },
    {
      name: 'markdown.utf8Content',
      passed: byteSize > 20 && !markdownText.includes('\u0000'),
      detail: `Serialized ${byteSize} UTF-8 bytes without control nulls`,
    },
  ];
  return {
    valid: checks.every((c) => c.passed),
    validator: 'UCS CommonMark Exporter Validator',
    byteSize,
    checks,
    warnings: [],
  };
}

interface DocxRenderContext {
  assetRelIds: Map<string, string>;
  assetDims: Map<string, { width: number; height: number }>;
  hyperlinks: Array<{ id: string; href: string }>;
  hyperlinkByHref: Map<string, string>;
  nextDrawingId: number;
}

function getOrCreateHyperlinkRel(ctx: DocxRenderContext, href: string): string {
  const existing = ctx.hyperlinkByHref.get(href);
  if (existing) return existing;
  const id = `rIdLink${ctx.hyperlinks.length + 1}`;
  ctx.hyperlinkByHref.set(href, id);
  ctx.hyperlinks.push({ id, href });
  return id;
}

function renderRunXml(node: ManuscriptNode, ctx: DocxRenderContext): string {
  if (node.type === 'hardBreak') {
    return '<w:r><w:br/></w:r>';
  }
  if (node.type !== 'text') return '';
  const text = node.text ?? '';
  const marks = node.marks ?? [];
  const rPrParts: string[] = [];
  let linkHref: string | null = null;
  for (const mark of marks) {
    if (mark.type === 'strong') rPrParts.push('<w:b/>');
    else if (mark.type === 'em') rPrParts.push('<w:i/>');
    else if (mark.type === 'strike') rPrParts.push('<w:strike/>');
    else if (mark.type === 'underline') rPrParts.push('<w:u w:val="single"/>');
    else if (mark.type === 'code')
      rPrParts.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>');
    else if (mark.type === 'link') {
      const safe = sanitizeLinkHref(mark.href);
      if (safe) {
        linkHref = safe;
      }
    }
  }
  if (linkHref) {
    rPrParts.push('<w:color w:val="1D4ED8"/><w:u w:val="single"/>');
  }
  const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';
  const run = `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
  if (linkHref) {
    const relId = getOrCreateHyperlinkRel(ctx, linkHref);
    return `<w:hyperlink r:id="${escapeXml(relId)}">${run}</w:hyperlink>`;
  }
  return run;
}

function renderParagraphXml(
  nodes: ManuscriptNode[] | undefined,
  ctx: DocxRenderContext,
  options?: { styleId?: string; numId?: 1 | 2 },
): string {
  const pPrParts: string[] = [];
  if (options?.styleId) {
    pPrParts.push(`<w:pStyle w:val="${escapeXml(options.styleId)}"/>`);
  }
  if (options?.numId) {
    pPrParts.push(`<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${options.numId}"/></w:numPr>`);
  }
  const pPr = pPrParts.length > 0 ? `<w:pPr>${pPrParts.join('')}</w:pPr>` : '';
  const runs = (nodes ?? []).map((n) => renderRunXml(n, ctx)).join('');
  return `<w:p>${pPr}${runs}</w:p>`;
}

function renderDocxBlockXml(node: ManuscriptNode, ctx: DocxRenderContext): string {
  switch (node.type) {
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
      return renderParagraphXml(node.content, ctx, { styleId: `Heading${level}` });
    }
    case 'paragraph':
      return renderParagraphXml(node.content, ctx);
    case 'blockquote':
      return (node.content ?? [])
        .map((c) => renderParagraphXml(c.content, ctx, { styleId: 'Quote' }))
        .join('');
    case 'bulletList':
      return (node.content ?? [])
        .map((item) =>
          (item.content ?? [])
            .map((c) => renderParagraphXml(c.content, ctx, { styleId: 'ListParagraph', numId: 1 }))
            .join(''),
        )
        .join('');
    case 'orderedList':
      return (node.content ?? [])
        .map((item) =>
          (item.content ?? [])
            .map((c) => renderParagraphXml(c.content, ctx, { styleId: 'ListParagraph', numId: 2 }))
            .join(''),
        )
        .join('');
    case 'codeBlock': {
      const text = (node.content ?? []).map((c) => c.text ?? '').join('');
      return text
        .split('\n')
        .map((line) =>
          renderParagraphXml([{ type: 'text', text: line, marks: [{ type: 'code' }] }], ctx, {
            styleId: 'CodeBlock',
          }),
        )
        .join('');
    }
    case 'horizontalRule':
      return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr></w:p>';
    case 'table': {
      const rows = (node.content ?? [])
        .map((row) => {
          const cells = (row.content ?? [])
            .map((cell) => {
              const inner = (cell.content ?? []).map((c) => renderDocxBlockXml(c, ctx)).join('');
              return `<w:tc><w:tcPr><w:tcMar><w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr>${inner || '<w:p/>'}</w:tc>`;
            })
            .join('');
          return `<w:tr>${cells}</w:tr>`;
        })
        .join('');
      const tblPr =
        '<w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>' +
        '<w:top w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>' +
        '<w:left w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>' +
        '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>' +
        '<w:right w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>' +
        '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="D9D9D9"/>' +
        '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="D9D9D9"/>' +
        '</w:tblBorders></w:tblPr>';
      return `<w:tbl>${tblPr}${rows}</w:tbl>`;
    }
    case 'image': {
      const assetId = typeof node.attrs?.['assetId'] === 'string' ? node.attrs['assetId'] : '';
      const alt = typeof node.attrs?.['alt'] === 'string' ? node.attrs['alt'] : 'Figure';
      const relId = assetId ? ctx.assetRelIds.get(assetId) : undefined;
      if (!relId) {
        return renderParagraphXml([{ type: 'text', text: `[Image: ${alt}]` }], ctx);
      }
      const dims = ctx.assetDims.get(assetId);
      const maxWidthEmu = 4572000; // 5 inches
      const maxHeightEmu = 5486400; // 6 inches
      let cx = 3600000;
      let cy = 2400000;
      if (dims && dims.width > 0 && dims.height > 0) {
        const aspect = dims.width / dims.height;
        cx = Math.min(maxWidthEmu, Math.round(dims.width * 9525));
        cy = Math.round(cx / aspect);
        if (cy > maxHeightEmu) {
          cy = maxHeightEmu;
          cx = Math.round(cy * aspect);
        }
        cx = Math.max(457200, cx);
        cy = Math.max(457200, cy);
      }
      const drawingId = ctx.nextDrawingId;
      ctx.nextDrawingId += 1;
      return `<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${drawingId}" name="${escapeXml(alt)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${drawingId}" name="${escapeXml(alt)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${escapeXml(relId)}"/></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    }
    default:
      return '';
  }
}

function mmToTwips(mm: number): number {
  return Math.round((mm / 25.4) * 1440);
}

export function buildDocxArchive(params: {
  doc: ManuscriptDocument;
  documentTitle: string;
  manifest: ProjectManifest;
  assets: EpubAssetFile[];
  profile?: EditionProfile;
}): Buffer {
  const { doc: rawDoc, documentTitle, manifest, assets, profile } = params;
  const doc = stripUnacceptedSuggestions(rawDoc);
  const entries: ZipInputEntry[] = [];
  const assetRelIds = new Map<string, string>();
  const assetDims = new Map<string, { width: number; height: number }>();
  const relsLines: string[] = [
    '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '<Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>',
  ];

  assets.forEach((asset, idx) => {
    const relId = `rIdImg${idx + 1}`;
    const usePngFallback =
      asset.mimeType === 'image/svg+xml' &&
      Boolean(asset.pngFallbackData && asset.pngFallbackData.length > 0);
    const effectiveData = usePngFallback ? asset.pngFallbackData! : asset.data;
    const rawExt = asset.fileName.includes('.') ? asset.fileName.split('.').pop()! : '';
    const ext = usePngFallback
      ? 'png'
      : rawExt.trim().toLowerCase() ||
        (asset.mimeType === 'image/svg+xml'
          ? 'svg'
          : asset.mimeType === 'image/jpeg'
            ? 'jpg'
            : asset.mimeType === 'image/webp'
              ? 'webp'
              : asset.mimeType === 'image/gif'
                ? 'gif'
                : 'png');
    const mediaPath = `media/asset-${idx + 1}.${ext}`;
    assetRelIds.set(asset.assetId, relId);
    const w = usePngFallback ? (asset.pngFallbackWidth ?? asset.width) : asset.width;
    const h = usePngFallback ? (asset.pngFallbackHeight ?? asset.height) : asset.height;
    if (w && h) {
      assetDims.set(asset.assetId, { width: w, height: h });
    } else {
      const detected = inspectFileMetadata(`asset.${ext}`, effectiveData);
      if (detected.width && detected.height) {
        assetDims.set(asset.assetId, { width: detected.width, height: detected.height });
      }
    }
    relsLines.push(
      `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${mediaPath}"/>`,
    );
    entries.push({ name: `word/${mediaPath}`, data: effectiveData });
  });

  const ctx: DocxRenderContext = {
    assetRelIds,
    assetDims,
    hyperlinks: [],
    hyperlinkByHref: new Map(),
    nextDrawingId: 1,
  };

  const cfg = profile?.config;
  const trim = cfg ? TRIM_DIMENSIONS[cfg.trimSize] : null;
  const pgW = trim ? Math.round(trim.widthInches * 1440) : 12240;
  const pgH = trim ? Math.round(trim.heightInches * 1440) : 15840;
  const marTop = cfg ? mmToTwips(cfg.marginTopMm) : 1440;
  const marBottom = cfg ? mmToTwips(cfg.marginBottomMm) : 1440;
  const marLeft = cfg ? mmToTwips(cfg.marginInsideMm) : 1440;
  const marRight = cfg ? mmToTwips(cfg.marginOutsideMm) : 1440;

  const bodyXml = [
    renderParagraphXml([{ type: 'text', text: manifest.title || documentTitle }], ctx, {
      styleId: 'Title',
    }),
    ...(manifest.author
      ? [
          renderParagraphXml([{ type: 'text', text: manifest.author }], ctx, {
            styleId: 'Subtitle',
          }),
        ]
      : []),
    ...doc.content.map((node) => renderDocxBlockXml(node, ctx)),
    `<w:sectPr><w:pgSz w:w="${pgW}" w:h="${pgH}"/><w:pgMar w:top="${marTop}" w:right="${marRight}" w:bottom="${marBottom}" w:left="${marLeft}"/></w:sectPr>`,
  ].join('');

  for (const link of ctx.hyperlinks) {
    relsLines.push(
      `<Relationship Id="${escapeXml(link.id)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(link.href)}" TargetMode="External"/>`,
    );
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>${bodyXml}</w:body>
</w:document>`;

  const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0">
      <w:start w:val="1"/>
      <w:numFmt w:val="bullet"/>
      <w:lvlText w:val="•"/>
      <w:lvlJc w:val="left"/>
      <w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>
    </w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0">
      <w:start w:val="1"/>
      <w:numFmt w:val="decimal"/>
      <w:lvlText w:val="%1."/>
      <w:lvlJc w:val="left"/>
      <w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>
    </w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="44"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:rPr><w:i/><w:sz w:val="26"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:rPr><w:i/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/></w:style>
  <w:style w:type="paragraph" w:styleId="CodeBlock"><w:name w:val="Code Block"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/></w:rPr></w:style>
</w:styles>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Default Extension="webp" ContentType="image/webp"/>
  <Default Extension="gif" ContentType="image/gif"/>
  <Default Extension="svg" ContentType="image/svg+xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${relsLines.join('\n  ')}
</Relationships>`;

  entries.push(
    { name: '[Content_Types].xml', data: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRelsXml, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(documentXml, 'utf8') },
    { name: 'word/styles.xml', data: Buffer.from(stylesXml, 'utf8') },
    { name: 'word/numbering.xml', data: Buffer.from(numberingXml, 'utf8') },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(docRelsXml, 'utf8') },
  );

  return createZipBuffer(entries);
}

export function validateDocxArchive(docxBuffer: Buffer): ExportValidationReport {
  const byName = new Map<string, Buffer>();
  let zipReadable: boolean;
  try {
    const entries = readZipBuffer(docxBuffer);
    zipReadable = entries.length > 0;
    for (const entry of entries) {
      byName.set(entry.name, entry.data);
    }
  } catch {
    zipReadable = false;
  }

  const docXml = byName.get('word/document.xml')?.toString('utf8') ?? '';
  const contentTypesXml = byName.get('[Content_Types].xml')?.toString('utf8') ?? '';

  // Parse declared <Default Extension="..." ContentType="..."/> entries dynamically
  const declaredDefaultTypes = new Map<string, string>();
  const defaultTypeRe = /<Default\b[^>]*\bExtension="([^"]+)"[^>]*\bContentType="([^"]+)"/gi;
  const defaultTypeReRev = /<Default\b[^>]*\bContentType="([^"]+)"[^>]*\bExtension="([^"]+)"/gi;
  let dm: RegExpExecArray | null;
  while ((dm = defaultTypeRe.exec(contentTypesXml)) !== null) {
    declaredDefaultTypes.set(dm[1]!.toLowerCase(), dm[2]!);
  }
  while ((dm = defaultTypeReRev.exec(contentTypesXml)) !== null) {
    declaredDefaultTypes.set(dm[2]!.toLowerCase(), dm[1]!);
  }

  const mediaFiles = Array.from(byName.keys()).filter((name) => name.startsWith('word/media/'));
  const missingMediaExtensions: string[] = [];
  for (const mediaName of mediaFiles) {
    const base = mediaName.slice('word/media/'.length);
    const ext = base.includes('.') ? base.split('.').pop()!.toLowerCase() : '';
    if (!ext || !declaredDefaultTypes.get(ext)) {
      missingMediaExtensions.push(ext ? `.${ext} (${mediaName})` : `(no extension: ${mediaName})`);
    }
  }

  const checks = [
    {
      name: 'docx.zipContainer',
      passed: zipReadable,
      detail: 'DOCX ZIP archive parsed cleanly',
    },
    {
      name: 'docx.contentTypes',
      passed: byName.has('[Content_Types].xml') && byName.has('_rels/.rels'),
      detail: 'OpenXML package descriptors ([Content_Types].xml and _rels/.rels) present',
    },
    {
      name: 'docx.mediaContentTypes',
      passed: missingMediaExtensions.length === 0,
      detail:
        missingMediaExtensions.length === 0
          ? `All ${mediaFiles.length} embedded media asset(s) have declared [Content_Types].xml MIME mappings`
          : `Missing [Content_Types].xml Default Extension mapping for: ${missingMediaExtensions.join(', ')}`,
    },
    {
      name: 'docx.documentXml',
      passed: docXml.includes('<w:document') && docXml.includes('<w:body'),
      detail: 'word/document.xml contains valid WordprocessingML root',
    },
    {
      name: 'docx.stylesXml',
      passed: byName.has('word/styles.xml'),
      detail: 'word/styles.xml present',
    },
  ];

  return {
    valid: checks.every((c) => c.passed),
    validator: 'UCS OpenXML (.docx) Validator',
    byteSize: docxBuffer.length,
    checks,
    warnings: [],
  };
}

function compositionFontStack(family: 'serif' | 'sans' | 'mono' | undefined): string {
  switch (family) {
    case 'sans':
      return "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    case 'mono':
      return "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
    case 'serif':
    default:
      return "'Georgia', 'Iowan Old Style', 'Palatino Linotype', serif";
  }
}

export function renderCompositionPagesToHtml(params: {
  pages: readonly CompositionPage[];
  manifest: ProjectManifest;
  assetDataUrls: Map<string, string>;
}): string {
  const { pages, manifest, assetDataUrls } = params;
  const linkedFlows = computeLinkedTextFlows(pages);
  const firstPage = pages[0];
  const widthMm = firstPage?.widthMm ?? 152.4;
  const heightMm = firstPage?.heightMm ?? 228.6;

  const pageSizeRules = pages
    .map(
      (page, idx) =>
        `@page comp_page_${idx} { size: ${page.widthMm}mm ${page.heightMm}mm; margin: 0; }`,
    )
    .join('\n    ');

  const pageDivs = pages
    .map((page, pageIdx) => {
      const framesHtml = page.frames
        .filter((f) => f.visible)
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((frame) => {
          const opacity = typeof frame.opacity === 'number' ? frame.opacity : 1;
          const rotationDeg = typeof frame.rotationDeg === 'number' ? frame.rotationDeg : 0;
          const baseStyle = [
            'position:absolute',
            `left:${frame.xMm}mm`,
            `top:${frame.yMm}mm`,
            `width:${frame.widthMm}mm`,
            `height:${frame.heightMm}mm`,
            `z-index:${frame.zIndex}`,
            'box-sizing:border-box',
            'overflow:hidden',
            ...(opacity < 1 ? [`opacity:${opacity}`] : []),
            ...(rotationDeg !== 0
              ? [`transform:rotate(${rotationDeg}deg)`, 'transform-origin:center center']
              : []),
            ...(frame.fillColor ? [`background:${escapeHtml(frame.fillColor)}`] : []),
            ...(frame.strokeColor ? [`border:0.3mm solid ${escapeHtml(frame.strokeColor)}`] : []),
          ].join(';');

          if (frame.frameType === 'image') {
            const url = frame.assetId ? assetDataUrls.get(frame.assetId) : undefined;
            const fit = frame.imageFit ?? 'cover';
            return `<div style="${baseStyle}">${
              url
                ? `<img src="${url}" alt="" style="width:100%;height:100%;object-fit:${fit};display:block;" />`
                : ''
            }</div>`;
          }

          if (frame.frameType === 'shape') {
            return `<div style="${baseStyle}"></div>`;
          }

          const font = compositionFontStack(frame.fontFamily);
          const align = frame.textAlign ?? 'left';
          const hyphenCss =
            align === 'justify'
              ? 'hyphens:auto;-webkit-hyphens:auto;overflow-wrap:break-word;'
              : '';
          const textStyle = `${baseStyle};font-family:${font};font-size:${frame.fontSizePt}pt;text-align:${align};${hyphenCss}line-height:1.38;column-count:${frame.columns};column-gap:4mm;white-space:pre-wrap;padding:1mm;`;
          const flowedText =
            linkedFlows.displayedTextByFrameId.get(frame.id) ?? frame.textContent ?? '';
          return `<div style="${textStyle}">${escapeHtml(flowedText)}</div>`;
        })
        .join('\n');

      return `<section class="comp-print-page" style="page:comp_page_${pageIdx};position:relative;width:${page.widthMm}mm;height:${page.heightMm}mm;margin:0 auto;background:#ffffff;color:#111827;overflow:hidden;page-break-after:always;">${framesHtml}</section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="${escapeHtml(manifest.language)}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(manifest.title)} — Composed Edition</title>
  <style>
    @page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }
    ${pageSizeRules}
    html, body { margin: 0; padding: 0; background: #ffffff; font-family: Georgia, serif; }
    .comp-print-page:last-child { page-break-after: auto; }
  </style>
</head>
<body>
${pageDivs}
</body>
</html>`;
}
