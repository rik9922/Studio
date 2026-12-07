import path from 'node:path';
import {
  StudioError,
  type ConversionConstructWarning,
  type ManuscriptDocument,
  type ManuscriptMark,
  type ManuscriptNode,
} from '@ucs/contracts';
import { sanitizeLinkHref } from '@ucs/domain';
import { readZipBuffer } from './zip.js';

export interface ParsedImportResult {
  document: ManuscriptDocument;
  inferredTitle: string;
  convertedCounts: {
    headings: number;
    paragraphs: number;
    lists: number;
    tables: number;
    images: number;
    codeBlocks: number;
    blockquotes: number;
  };
  unsupportedConstructs: ConversionConstructWarning[];
  warnings: string[];
  /** Embedded media extracted from DOCX (`word/media/*`) for SHA-256 asset import */
  embeddedMedia?: Array<{
    relId: string;
    fileName: string;
    data: Buffer;
  }>;
}

// ============================================================================
// Inline Markdown Parser
// ============================================================================

function parseInlineMarkdown(raw: string, unsupported: Map<string, number>): ManuscriptNode[] {
  const nodes: ManuscriptNode[] = [];
  let cursor = 0;

  // Detect footnote references [^1]
  const fnMatches = raw.match(/\[\^[^\]]+\]/g);
  if (fnMatches) {
    unsupported.set(
      'footnote_reference',
      (unsupported.get('footnote_reference') ?? 0) + fnMatches.length,
    );
  }

  const pushText = (text: string, marks?: ManuscriptMark[]) => {
    if (!text) return;
    nodes.push({
      type: 'text',
      text,
      ...(marks && marks.length > 0 ? { marks } : {}),
    });
  };

  // Tokenize bold (**...**), italic (*...* or word-bounded _..._), inline code (`...`), strikethrough (~~...~~), links ([label](url))
  const tokenRegex =
    /(\*\*([^*]+)\*\*|(?<!\w)__([^_]+)__(?!\w)|`([^`]+)`|~~([^~]+)~~|\*([^*]+)\*|(?<!\w)_([^_]+)_(?!\w)|\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\))/g;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(raw)) !== null) {
    if (match.index > cursor) {
      pushText(raw.slice(cursor, match.index));
    }

    if (match[2] !== undefined || match[3] !== undefined) {
      pushText(match[2] ?? match[3]!, [{ type: 'strong' }]);
    } else if (match[4] !== undefined) {
      pushText(match[4], [{ type: 'code' }]);
    } else if (match[5] !== undefined) {
      pushText(match[5], [{ type: 'strike' }]);
    } else if (match[6] !== undefined || match[7] !== undefined) {
      pushText(match[6] ?? match[7]!, [{ type: 'em' }]);
    } else if (match[8] !== undefined && match[9] !== undefined) {
      const safeHref = sanitizeLinkHref(match[9]);
      if (safeHref) {
        pushText(match[8], [
          {
            type: 'link',
            href: safeHref,
            ...(match[10] ? { title: match[10] } : {}),
          },
        ]);
      } else {
        pushText(match[8]);
      }
    }

    cursor = match.index + match[0].length;
  }

  if (cursor < raw.length) {
    pushText(raw.slice(cursor));
  }

  return nodes;
}

// ============================================================================
// Markdown Importer (UCS-IO-001, UCS-IO-006)
// ============================================================================

export function parseMarkdownToManuscript(
  markdownText: string,
  fallbackTitle: string,
): ParsedImportResult {
  const lines = markdownText.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n');
  const content: ManuscriptNode[] = [];
  const counts = {
    headings: 0,
    paragraphs: 0,
    lists: 0,
    tables: 0,
    images: 0,
    codeBlocks: 0,
    blockquotes: 0,
  };
  const unsupported = new Map<string, number>();
  const warnings: string[] = [];
  let inferredTitle = fallbackTitle;
  let foundFirstHeading = false;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (trimmed === '') {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      const fence = trimmed.slice(0, 3);
      const language = trimmed.slice(3).trim();
      i += 1;
      const codeLines: string[] = [];
      while (i < lines.length && !lines[i]!.trim().startsWith(fence)) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      counts.codeBlocks += 1;
      content.push({
        type: 'codeBlock',
        ...(language ? { attrs: { language } } : {}),
        content: [{ type: 'text', text: codeLines.join('\n') }],
      });
      continue;
    }

    // Raw HTML block detection (report as unsupported construct, preserve as text)
    if (/^<[a-zA-Z][^>]*>/.test(trimmed) && !/^<https?:\/\//.test(trimmed)) {
      unsupported.set('raw_html_block', (unsupported.get('raw_html_block') ?? 0) + 1);
      counts.paragraphs += 1;
      content.push({
        type: 'paragraph',
        content: [{ type: 'text', text: trimmed }],
      });
      i += 1;
      continue;
    }

    // Footnote definition [^id]: ...
    if (/^\[\^[^\]]+\]:/.test(trimmed)) {
      unsupported.set('footnote_definition', (unsupported.get('footnote_definition') ?? 0) + 1);
      counts.paragraphs += 1;
      content.push({
        type: 'paragraph',
        content: [{ type: 'text', text: trimmed }],
      });
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|___+|\*\*\*+)$/.test(trimmed)) {
      content.push({ type: 'horizontalRule' });
      i += 1;
      continue;
    }

    // ATX Heading
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const text = headingMatch[2]!.trim();
      if (!foundFirstHeading && level === 1) {
        inferredTitle = text;
        foundFirstHeading = true;
      }
      counts.headings += 1;
      content.push({
        type: 'heading',
        attrs: { level },
        content: parseInlineMarkdown(text, unsupported),
      });
      i += 1;
      continue;
    }

    // Standalone image: ![alt](src "title")
    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/);
    if (imgMatch) {
      counts.images += 1;
      const alt = imgMatch[1] ?? '';
      const src = imgMatch[2] ?? '';
      const caption = imgMatch[3] ?? '';
      warnings.push(
        `External image reference "${src}" preserved as image node; import the file into Project Assets to embed offline.`,
      );
      content.push({
        type: 'image',
        attrs: { src, alt, ...(caption ? { caption } : {}) },
      });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('>')) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ''));
        i += 1;
      }
      counts.blockquotes += 1;
      content.push({
        type: 'blockquote',
        content: [
          {
            type: 'paragraph',
            content: parseInlineMarkdown(quoteLines.join(' '), unsupported),
          },
        ],
      });
      continue;
    }

    // GFM Pipe Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(lines[i + 1]!)
    ) {
      const parseCells = (rowLine: string): string[] =>
        rowLine
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headerCells = parseCells(lines[i]!);
      i += 2; // skip header + separator
      const rows: ManuscriptNode[] = [
        {
          type: 'tableRow',
          content: headerCells.map((cell) => ({
            type: 'tableHeader',
            content: [{ type: 'paragraph', content: parseInlineMarkdown(cell, unsupported) }],
          })),
        },
      ];

      while (i < lines.length && lines[i]!.trim().includes('|') && lines[i]!.trim() !== '') {
        const bodyCells = parseCells(lines[i]!);
        rows.push({
          type: 'tableRow',
          content: bodyCells.map((cell) => ({
            type: 'tableCell',
            content: [{ type: 'paragraph', content: parseInlineMarkdown(cell, unsupported) }],
          })),
        });
        i += 1;
      }

      counts.tables += 1;
      content.push({ type: 'table', content: rows });
      continue;
    }

    // Bullet list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: ManuscriptNode[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i]!)) {
        const itemText = lines[i]!.trim().replace(/^[-*+]\s+/, '');
        items.push({
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: parseInlineMarkdown(itemText, unsupported),
            },
          ],
        });
        i += 1;
      }
      counts.lists += 1;
      content.push({ type: 'bulletList', content: items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: ManuscriptNode[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!)) {
        const itemText = lines[i]!.trim().replace(/^\d+\.\s+/, '');
        items.push({
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: parseInlineMarkdown(itemText, unsupported),
            },
          ],
        });
        i += 1;
      }
      counts.lists += 1;
      content.push({ type: 'orderedList', content: items });
      continue;
    }

    // Paragraph (collect consecutive non-special lines)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (
      i < lines.length &&
      lines[i]!.trim() !== '' &&
      !/^(#{1,6}\s+|```|~~~|>|[-*+]\s+|\d+\.\s+|---+|___+|\*\*\*+)/.test(lines[i]!.trim())
    ) {
      paraLines.push(lines[i]!.trim());
      i += 1;
    }
    counts.paragraphs += 1;
    content.push({
      type: 'paragraph',
      content: parseInlineMarkdown(paraLines.join(' '), unsupported),
    });
  }

  if (content.length === 0) {
    content.push({ type: 'paragraph', content: [] });
  }

  const unsupportedConstructs: ConversionConstructWarning[] = Array.from(unsupported.entries()).map(
    ([construct, count]) => ({
      construct,
      count,
      severity: 'warning',
      message: `Markdown construct "${construct}" (${count}) is preserved as plain text in v0.1.`,
    }),
  );

  return {
    document: { schemaVersion: 1, type: 'doc', content },
    inferredTitle,
    convertedCounts: counts,
    unsupportedConstructs,
    warnings,
  };
}

// ============================================================================
// DOCX (OOXML) Importer (UCS-IO-002, UCS-IO-006)
// ============================================================================

function decodeXmlEntities(str: string): string {
  return str.replace(
    /&(?:#(\d+)|#x([0-9a-fA-F]+)|(lt|gt|quot|apos|amp));/g,
    (full, dec?: string, hex?: string, named?: string) => {
      if (dec !== undefined) {
        const cp = Number(dec);
        return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
      }
      if (hex !== undefined) {
        const cp = parseInt(hex, 16);
        return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
      }
      switch (named) {
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        case 'amp':
          return '&';
        default:
          return full;
      }
    },
  );
}

function parseDocxParagraphInline(
  pXml: string,
  rels: Map<string, string>,
  unsupported: Map<string, number>,
): { inlineNodes: ManuscriptNode[]; imageRelIds: string[] } {
  const inlineNodes: ManuscriptNode[] = [];
  const imageRelIds: string[] = [];

  // Detect unsupported inline constructs
  if (/<w:footnoteReference\b/.test(pXml)) {
    unsupported.set('docx_footnote', (unsupported.get('docx_footnote') ?? 0) + 1);
  }
  if (/<w:endnoteReference\b/.test(pXml)) {
    unsupported.set('docx_endnote', (unsupported.get('docx_endnote') ?? 0) + 1);
  }
  if (/<w:commentRangeStart\b/.test(pXml)) {
    unsupported.set('docx_comment', (unsupported.get('docx_comment') ?? 0) + 1);
  }
  if (/<w:ins\b|<w:del\b/.test(pXml)) {
    unsupported.set('docx_tracked_changes', (unsupported.get('docx_tracked_changes') ?? 0) + 1);
  }
  if (/<m:oMath\b/.test(pXml)) {
    unsupported.set('docx_equation', (unsupported.get('docx_equation') ?? 0) + 1);
  }

  // Extract embedded image blip r:embed IDs
  const blipRegex = /<a:blip\b[^>]*\br:embed="([^"]+)"/g;
  let blipMatch: RegExpExecArray | null;
  while ((blipMatch = blipRegex.exec(pXml)) !== null) {
    imageRelIds.push(blipMatch[1]!);
  }

  // Extract hyperlinks and runs in document order
  const tokenRegex =
    /<w:hyperlink\b([^>]*)>([\s\S]*?)<\/w:hyperlink>|<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g;

  const parseRun = (runInner: string, extraMarks?: ManuscriptMark[]) => {
    const rPr = runInner.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/)?.[1] ?? '';
    const marks: ManuscriptMark[] = [...(extraMarks ?? [])];
    if (/<w:b(?:\s*\/>|\s+w:val="(?:true|1)")/.test(rPr)) marks.push({ type: 'strong' });
    if (/<w:i(?:\s*\/>|\s+w:val="(?:true|1)")/.test(rPr)) marks.push({ type: 'em' });
    if (/<w:u\b(?![^>]*w:val="none")/.test(rPr)) marks.push({ type: 'underline' });
    if (/<w:strike(?:\s*\/>|\s+w:val="(?:true|1)")/.test(rPr)) marks.push({ type: 'strike' });

    const textRegex = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:br\b[^>]*\/>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = textRegex.exec(runInner)) !== null) {
      if (tMatch[0].startsWith('<w:br')) {
        inlineNodes.push({ type: 'hardBreak' });
      } else if (tMatch[1] !== undefined) {
        const text = decodeXmlEntities(tMatch[1]);
        if (text.length > 0) {
          inlineNodes.push({
            type: 'text',
            text,
            ...(marks.length > 0 ? { marks } : {}),
          });
        }
      }
    }
  };

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(pXml)) !== null) {
    if (match[2] !== undefined) {
      const attrs = match[1] ?? '';
      const relId = attrs.match(/\br:id="([^"]+)"/)?.[1];
      const rawHref = relId ? rels.get(relId) : undefined;
      const safeHref = rawHref ? sanitizeLinkHref(rawHref) : null;
      const linkMarks: ManuscriptMark[] = safeHref ? [{ type: 'link', href: safeHref }] : [];
      const innerRunRegex = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g;
      let innerRun: RegExpExecArray | null;
      while ((innerRun = innerRunRegex.exec(match[2])) !== null) {
        parseRun(innerRun[1]!, linkMarks);
      }
    } else if (match[3] !== undefined) {
      parseRun(match[3]);
    }
  }

  return { inlineNodes, imageRelIds };
}

export function parseDocxToManuscript(
  docxBuffer: Buffer,
  fallbackTitle: string,
): ParsedImportResult {
  const entries = readZipBuffer(docxBuffer);
  const entryMap = new Map(entries.map((e) => [e.name, e.data]));

  const docXmlBuf = entryMap.get('word/document.xml');
  if (!docXmlBuf) {
    throw new StudioError(
      'IMPORT_UNSUPPORTED',
      'The selected .docx file is missing word/document.xml and cannot be imported.',
    );
  }
  const docXml = docXmlBuf.toString('utf8');

  // Parse relationships (word/_rels/document.xml.rels) for hyperlinks & embedded images
  // Handles XML attributes in any order (Id before Target or Target before Id)
  const rels = new Map<string, string>();
  const relsBuf = entryMap.get('word/_rels/document.xml.rels');
  if (relsBuf) {
    const relsXml = relsBuf.toString('utf8');
    const relTagRegex = /<Relationship\b([^>]*)\/?>/g;
    let rMatch: RegExpExecArray | null;
    while ((rMatch = relTagRegex.exec(relsXml)) !== null) {
      const attrs = rMatch[1] ?? '';
      const id = attrs.match(/\bId="([^"]+)"/)?.[1];
      const target = attrs.match(/\bTarget="([^"]+)"/)?.[1];
      if (id && target) {
        rels.set(id, decodeXmlEntities(target));
      }
    }
  }

  const bodyMatch = docXml.match(/<w:body>([\s\S]*?)<\/w:body>/);
  const bodyXml = bodyMatch ? bodyMatch[1]! : docXml;

  const content: ManuscriptNode[] = [];
  const counts = {
    headings: 0,
    paragraphs: 0,
    lists: 0,
    tables: 0,
    images: 0,
    codeBlocks: 0,
    blockquotes: 0,
  };
  const unsupported = new Map<string, number>();
  const warnings: string[] = [];
  const embeddedMedia: Array<{ relId: string; fileName: string; data: Buffer }> = [];
  let inferredTitle = fallbackTitle;
  let foundFirstHeading = false;

  // Match top-level paragraphs and tables inside w:body
  const blockRegex = /<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pendingListItems: ManuscriptNode[] = [];

  const flushList = () => {
    if (pendingListItems.length > 0) {
      counts.lists += 1;
      content.push({ type: 'bulletList', content: pendingListItems });
      pendingListItems = [];
    }
  };

  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = blockRegex.exec(bodyXml)) !== null) {
    if (blockMatch[1] !== undefined) {
      // Table
      flushList();
      const tblXml = blockMatch[1];
      const rows: ManuscriptNode[] = [];
      const rowRegex = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
      let rowIndex = 0;
      let trMatch: RegExpExecArray | null;
      while ((trMatch = rowRegex.exec(tblXml)) !== null) {
        const cells: ManuscriptNode[] = [];
        const cellRegex = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
        let tcMatch: RegExpExecArray | null;
        while ((tcMatch = cellRegex.exec(trMatch[1]!)) !== null) {
          const cellXml = tcMatch[1]!;
          const cellParagraphs: ManuscriptNode[] = [];
          const cellPRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
          let cpMatch: RegExpExecArray | null;
          while ((cpMatch = cellPRegex.exec(cellXml)) !== null) {
            const { inlineNodes } = parseDocxParagraphInline(cpMatch[1]!, rels, unsupported);
            cellParagraphs.push({ type: 'paragraph', content: inlineNodes });
          }
          if (cellParagraphs.length === 0) {
            const { inlineNodes } = parseDocxParagraphInline(cellXml, rels, unsupported);
            cellParagraphs.push({ type: 'paragraph', content: inlineNodes });
          }
          cells.push({
            type: rowIndex === 0 ? 'tableHeader' : 'tableCell',
            content: cellParagraphs,
          });
        }
        if (cells.length > 0) {
          rows.push({ type: 'tableRow', content: cells });
          rowIndex += 1;
        }
      }
      if (rows.length > 0) {
        counts.tables += 1;
        content.push({ type: 'table', content: rows });
      }
      continue;
    }

    // Paragraph
    const pXml = blockMatch[2]!;
    const pStyle = pXml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/)?.[1] ?? '';
    const isListItem = /<w:numPr>/.test(pXml);
    const { inlineNodes, imageRelIds } = parseDocxParagraphInline(pXml, rels, unsupported);

    // Handle embedded images
    for (const relId of imageRelIds) {
      const target = rels.get(relId);
      if (target) {
        const cleaned = target.replace(/^\/+/, '');
        const mediaPath = cleaned.startsWith('word/')
          ? path.posix.normalize(cleaned)
          : path.posix.normalize(path.posix.join('word', cleaned));
        const mediaData = entryMap.get(mediaPath);
        if (mediaData) {
          const fileName = mediaPath.split('/').pop() ?? `${relId}.bin`;
          embeddedMedia.push({ relId, fileName, data: mediaData });
          counts.images += 1;
          flushList();
          content.push({
            type: 'image',
            attrs: { relId, alt: fileName },
          });
        }
      }
    }

    if (inlineNodes.length === 0) {
      if (imageRelIds.length === 0 && /<w:pBdr\b/.test(pXml)) {
        flushList();
        content.push({ type: 'horizontalRule' });
      }
      continue;
    }

    if (isListItem) {
      pendingListItems.push({
        type: 'listItem',
        content: [{ type: 'paragraph', content: inlineNodes }],
      });
      continue;
    }

    flushList();

    const headingStyleMatch = pStyle.match(/^Heading([1-6])$/i);
    if (headingStyleMatch || pStyle === 'Title') {
      const level = headingStyleMatch ? Number(headingStyleMatch[1]) : 1;
      const headingText = inlineNodes
        .map((n) => n.text ?? '')
        .join('')
        .trim();
      if (!foundFirstHeading && level === 1 && headingText) {
        inferredTitle = headingText;
        foundFirstHeading = true;
      }
      counts.headings += 1;
      content.push({
        type: 'heading',
        attrs: { level },
        content: inlineNodes,
      });
    } else if (/quote/i.test(pStyle)) {
      counts.blockquotes += 1;
      content.push({
        type: 'blockquote',
        content: [{ type: 'paragraph', content: inlineNodes }],
      });
    } else {
      counts.paragraphs += 1;
      content.push({
        type: 'paragraph',
        content: inlineNodes,
      });
    }
  }

  flushList();

  if (content.length === 0) {
    content.push({ type: 'paragraph', content: [] });
  }

  const unsupportedConstructs: ConversionConstructWarning[] = Array.from(unsupported.entries()).map(
    ([construct, count]) => ({
      construct,
      count,
      severity: 'warning',
      message: `DOCX construct "${construct}" (${count}) is not fully represented in v0.1; original .docx preserved in Project Assets.`,
    }),
  );

  return {
    document: { schemaVersion: 1, type: 'doc', content },
    inferredTitle,
    convertedCounts: counts,
    unsupportedConstructs,
    warnings,
    embeddedMedia,
  };
}
