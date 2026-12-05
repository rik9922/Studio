import type {
  CompositionPage,
  EditionProfile,
  ExportValidationReport,
  ManuscriptDocument,
  ManuscriptNode,
  ProjectManifest,
} from '@ucs/contracts';
import { escapeHtml, escapeXml, sanitizeLinkHref } from '@ucs/domain';
import { renderManuscriptToPagedHtml, type EpubAssetFile } from './publishing.js';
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
  const { doc, documentTitle, manifest, profile } = params;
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

function renderRunXml(node: ManuscriptNode): string {
  if (node.type === 'hardBreak') {
    return '<w:r><w:br/></w:r>';
  }
  if (node.type !== 'text') return '';
  const text = node.text ?? '';
  const marks = node.marks ?? [];
  const rPrParts: string[] = [];
  for (const mark of marks) {
    if (mark.type === 'strong') rPrParts.push('<w:b/>');
    else if (mark.type === 'em') rPrParts.push('<w:i/>');
    else if (mark.type === 'strike') rPrParts.push('<w:strike/>');
    else if (mark.type === 'underline') rPrParts.push('<w:u w:val="single"/>');
    else if (mark.type === 'code')
      rPrParts.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>');
  }
  const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';
  return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function renderParagraphXml(nodes: ManuscriptNode[] | undefined, styleId?: string): string {
  const pPr = styleId ? `<w:pPr><w:pStyle w:val="${escapeXml(styleId)}"/></w:pPr>` : '';
  const runs = (nodes ?? []).map((n) => renderRunXml(n)).join('');
  return `<w:p>${pPr}${runs}</w:p>`;
}

function renderDocxBlockXml(node: ManuscriptNode, assetRelIds: Map<string, string>): string {
  switch (node.type) {
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
      return renderParagraphXml(node.content, `Heading${level}`);
    }
    case 'paragraph':
      return renderParagraphXml(node.content);
    case 'blockquote':
      return (node.content ?? []).map((c) => renderParagraphXml(c.content, 'Quote')).join('');
    case 'bulletList':
      return (node.content ?? [])
        .map((item) =>
          (item.content ?? [])
            .map((c) =>
              renderParagraphXml(
                [{ type: 'text', text: '• ' }, ...(c.content ?? [])],
                'ListParagraph',
              ),
            )
            .join(''),
        )
        .join('');
    case 'orderedList':
      return (node.content ?? [])
        .map((item, idx) =>
          (item.content ?? [])
            .map((c) =>
              renderParagraphXml(
                [{ type: 'text', text: `${idx + 1}. ` }, ...(c.content ?? [])],
                'ListParagraph',
              ),
            )
            .join(''),
        )
        .join('');
    case 'codeBlock': {
      const text = (node.content ?? []).map((c) => c.text ?? '').join('');
      return text
        .split('\n')
        .map((line) =>
          renderParagraphXml(
            [{ type: 'text', text: line, marks: [{ type: 'code' }] }],
            'CodeBlock',
          ),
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
              const inner = (cell.content ?? [])
                .map((c) => renderDocxBlockXml(c, assetRelIds))
                .join('');
              return `<w:tc>${inner || '<w:p/>'}</w:tc>`;
            })
            .join('');
          return `<w:tr>${cells}</w:tr>`;
        })
        .join('');
      return `<w:tbl>${rows}</w:tbl>`;
    }
    case 'image': {
      const assetId = typeof node.attrs?.['assetId'] === 'string' ? node.attrs['assetId'] : '';
      const alt = typeof node.attrs?.['alt'] === 'string' ? node.attrs['alt'] : 'Figure';
      const relId = assetId ? assetRelIds.get(assetId) : undefined;
      if (!relId) {
        return renderParagraphXml([{ type: 'text', text: `[Image: ${alt}]` }]);
      }
      return `<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="3600000" cy="2400000"/><wp:docPr id="1" name="${escapeXml(alt)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="${escapeXml(alt)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${escapeXml(relId)}"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    }
    default:
      return '';
  }
}

export function buildDocxArchive(params: {
  doc: ManuscriptDocument;
  documentTitle: string;
  manifest: ProjectManifest;
  assets: EpubAssetFile[];
}): Buffer {
  const { doc, documentTitle, manifest, assets } = params;
  const entries: ZipInputEntry[] = [];
  const assetRelIds = new Map<string, string>();
  const relsLines: string[] = [
    '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
  ];

  assets.forEach((asset, idx) => {
    const relId = `rIdImg${idx + 1}`;
    const ext = asset.fileName.includes('.') ? asset.fileName.split('.').pop()! : 'png';
    const mediaPath = `media/asset-${idx + 1}.${ext}`;
    assetRelIds.set(asset.assetId, relId);
    relsLines.push(
      `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${mediaPath}"/>`,
    );
    entries.push({ name: `word/${mediaPath}`, data: asset.data });
  });

  const bodyXml = [
    renderParagraphXml([{ type: 'text', text: manifest.title || documentTitle }], 'Title'),
    ...(manifest.author
      ? [renderParagraphXml([{ type: 'text', text: manifest.author }], 'Subtitle')]
      : []),
    ...doc.content.map((node) => renderDocxBlockXml(node, assetRelIds)),
    '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>',
  ].join('');

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>${bodyXml}</w:body>
</w:document>`;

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
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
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

export function renderCompositionPagesToHtml(params: {
  pages: readonly CompositionPage[];
  manifest: ProjectManifest;
  assetDataUrls: Map<string, string>;
}): string {
  const { pages, manifest, assetDataUrls } = params;
  const firstPage = pages[0];
  const widthMm = firstPage?.widthMm ?? 152.4;
  const heightMm = firstPage?.heightMm ?? 228.6;

  const pageDivs = pages
    .map((page) => {
      const framesHtml = page.frames
        .filter((f) => f.visible)
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((frame) => {
          const baseStyle = [
            'position:absolute',
            `left:${frame.xMm}mm`,
            `top:${frame.yMm}mm`,
            `width:${frame.widthMm}mm`,
            `height:${frame.heightMm}mm`,
            `z-index:${frame.zIndex}`,
            'box-sizing:border-box',
            'overflow:hidden',
            ...(frame.fillColor ? [`background:${escapeHtml(frame.fillColor)}`] : []),
            ...(frame.strokeColor && frame.frameType === 'shape'
              ? [`border:0.3mm solid ${escapeHtml(frame.strokeColor)}`]
              : []),
          ].join(';');

          if (frame.frameType === 'image') {
            const url = frame.assetId ? assetDataUrls.get(frame.assetId) : undefined;
            return `<div style="${baseStyle}">${
              url
                ? `<img src="${url}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" />`
                : ''
            }</div>`;
          }

          if (frame.frameType === 'shape') {
            return `<div style="${baseStyle}"></div>`;
          }

          const textStyle = `${baseStyle};font-size:${frame.fontSizePt}pt;line-height:1.38;column-count:${frame.columns};column-gap:4mm;white-space:pre-wrap;`;
          return `<div style="${textStyle}">${escapeHtml(frame.textContent ?? '')}</div>`;
        })
        .join('\n');

      return `<section class="comp-print-page" style="position:relative;width:${page.widthMm}mm;height:${page.heightMm}mm;margin:0 auto;background:#ffffff;color:#111827;overflow:hidden;page-break-after:always;">${framesHtml}</section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="${escapeHtml(manifest.language)}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(manifest.title)} — Composed Edition</title>
  <style>
    @page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }
    html, body { margin: 0; padding: 0; background: #ffffff; font-family: Georgia, serif; }
    .comp-print-page:last-child { page-break-after: auto; }
  </style>
</head>
<body>
${pageDivs}
</body>
</html>`;
}
