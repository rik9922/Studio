import type {
  BibliographyResult,
  CitationPreflightReport,
  CitationStyle,
  DuplicateSourceGroup,
  ManuscriptDocument,
  ManuscriptNode,
  ResearchAnnotation,
  ResearchImportFormat,
  ResearchSource,
  ResearchSourceType,
} from '@ucs/contracts';

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUrlKey(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, '');
}

/**
 * Detects duplicate ResearchSource groups by identifier (DOI/ISBN), URL, or normalized title (UCS-RES-005).
 */
export function detectDuplicateSources(sources: ResearchSource[]): DuplicateSourceGroup[] {
  const groups: DuplicateSourceGroup[] = [];
  const seenPairs = new Set<string>();

  const collect = (
    reason: 'identifier' | 'url' | 'title',
    keyFn: (src: ResearchSource) => string | null,
  ) => {
    const buckets = new Map<string, ResearchSource[]>();
    for (const src of sources) {
      const key = keyFn(src);
      if (!key) continue;
      const list = buckets.get(key) ?? [];
      list.push(src);
      buckets.set(key, list);
    }
    for (const [matchKey, list] of buckets.entries()) {
      if (list.length < 2) continue;
      const sig = list
        .map((s) => s.id)
        .sort()
        .join(',');
      if (seenPairs.has(sig)) continue;
      seenPairs.add(sig);
      groups.push({
        reason,
        matchKey,
        sourceIds: list.map((s) => s.id),
        titles: list.map((s) => s.title),
      });
    }
  };

  collect('identifier', (s) =>
    s.identifier && s.identifier.trim().length > 0 ? s.identifier.trim().toLowerCase() : null,
  );
  collect('url', (s) => (s.url && s.url.trim().length > 0 ? normalizeUrlKey(s.url) : null));
  collect('title', (s) => {
    const k = normalizeTitleKey(s.title);
    return k.length > 0 ? k : null;
  });

  return groups;
}

function formatAuthors(authors: string[]): string {
  if (authors.length === 0) return '';
  if (authors.length === 1) return authors[0]!;
  if (authors.length === 2) return `${authors[0]!} & ${authors[1]!}`;
  return `${authors.slice(0, -1).join(', ')}, & ${authors[authors.length - 1]!}`;
}

/**
 * Deterministic citation formatter across APA, Chicago, MLA, and BibTeX.
 * Never fabricates missing metadata fields (Spec §23.5, §29.1).
 */
export function formatCitation(source: ResearchSource, style: CitationStyle): string {
  const authors = formatAuthors(source.authors);
  const year = source.publicationDate?.trim() || null;
  const publisher = source.publisher?.trim() || null;
  const url = source.url?.trim() || null;
  const identifier = source.identifier?.trim() || null;

  if (style === 'bibtex') {
    const rawKey = (source.authors[0] ?? source.title)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 14);
    const key = `${rawKey || 'source'}${year ? year.replace(/[^0-9]/g, '').slice(0, 4) : ''}`;
    const entryType =
      source.sourceType === 'article' ? 'article' : source.sourceType === 'web' ? 'misc' : 'book';
    const fields: string[] = [`  title = {${source.title}}`];
    if (source.authors.length > 0) fields.push(`  author = {${source.authors.join(' and ')}}`);
    if (year) fields.push(`  year = {${year}}`);
    if (publisher) fields.push(`  publisher = {${publisher}}`);
    if (identifier) fields.push(`  note = {${identifier}}`);
    if (url) fields.push(`  url = {${url}}`);
    return `@${entryType}{${key},\n${fields.join(',\n')}\n}`;
  }

  if (style === 'chicago') {
    const parts: string[] = [];
    if (authors) parts.push(`${authors}.`);
    parts.push(`${source.title}.`);
    if (publisher && year) parts.push(`${publisher}, ${year}.`);
    else if (publisher) parts.push(`${publisher}.`);
    else if (year) parts.push(`${year}.`);
    if (identifier) parts.push(`${identifier}.`);
    if (url) parts.push(url);
    return parts.join(' ').trim();
  }

  if (style === 'mla') {
    const parts: string[] = [];
    if (authors) parts.push(`${authors}.`);
    parts.push(`"${source.title}."`);
    if (publisher) parts.push(`${publisher},`);
    if (year) parts.push(`${year}.`);
    if (url) parts.push(url);
    else if (identifier) parts.push(`${identifier}.`);
    return parts.join(' ').trim();
  }

  // Default: APA
  const parts: string[] = [];
  if (authors) parts.push(`${authors}.`);
  if (year) parts.push(`(${year}).`);
  parts.push(`${source.title}.`);
  if (publisher) parts.push(`${publisher}.`);
  if (identifier) parts.push(identifier);
  if (url) parts.push(url);
  return parts.join(' ').trim();
}

export function generateBibliography(
  sources: ResearchSource[],
  style: CitationStyle,
): BibliographyResult {
  const sorted = [...sources].sort((a, b) => {
    const keyA = (a.authors[0] ?? a.title).toLowerCase();
    const keyB = (b.authors[0] ?? b.title).toLowerCase();
    return keyA.localeCompare(keyB);
  });

  const entries = sorted.map((source) => ({
    sourceId: source.id,
    citation: formatCitation(source, style),
  }));

  return {
    style,
    entries,
    formattedText: entries.map((e) => e.citation).join(style === 'bibtex' ? '\n\n' : '\n'),
  };
}

/**
 * Checks research library for missing bibliographic metadata, uncited sources, and broken asset links (§23.5).
 */
export function buildCitationPreflight(
  sources: ResearchSource[],
  annotations: ResearchAnnotation[],
  validAssetIds: Set<string>,
): CitationPreflightReport {
  const citedSourceIds = new Set<string>();
  for (const ann of annotations) {
    if (ann.documentId) {
      citedSourceIds.add(ann.sourceId);
    }
  }

  const uncitedSourceIds: string[] = [];
  const missingMetadataFindings: Array<{
    sourceId: string;
    title: string;
    missingFields: string[];
  }> = [];
  const brokenAssetLinkIds: string[] = [];

  for (const source of sources) {
    if (!citedSourceIds.has(source.id)) {
      uncitedSourceIds.push(source.id);
    }
    const missingFields: string[] = [];
    if (source.authors.length === 0) missingFields.push('authors');
    if (!source.publicationDate || source.publicationDate.trim().length === 0) {
      missingFields.push('publicationDate');
    }
    if (
      (source.sourceType === 'book' || source.sourceType === 'article') &&
      (!source.publisher || source.publisher.trim().length === 0)
    ) {
      missingFields.push('publisher');
    }
    if (missingFields.length > 0) {
      missingMetadataFindings.push({
        sourceId: source.id,
        title: source.title,
        missingFields,
      });
    }
    if (source.assetId && !validAssetIds.has(source.assetId)) {
      brokenAssetLinkIds.push(source.id);
    }
  }

  return {
    totalSources: sources.length,
    citedSources: citedSourceIds.size,
    uncitedSourceIds,
    missingMetadataFindings,
    brokenAssetLinkIds,
  };
}

/**
 * Applies an editorial suggestion to the first matching text occurrence in a ManuscriptDocument.
 * Handles matches within a single text run or across adjacent text runs in a parent block without
 * mutating the original document object.
 */
export function applySuggestionToDocument(
  doc: ManuscriptDocument,
  originalText: string,
  proposedText: string,
): { updatedDoc: ManuscriptDocument; applied: boolean } {
  if (!originalText) {
    return { updatedDoc: doc, applied: false };
  }

  let applied = false;

  const transformInlineChildren = (children: ManuscriptNode[]): ManuscriptNode[] => {
    if (applied) return children;

    // 1. Check direct single text run match first to preserve marks cleanly
    const directUpdated = children.map((child) => {
      if (applied || child.type !== 'text' || typeof child.text !== 'string') {
        return child;
      }
      const idx = child.text.indexOf(originalText);
      if (idx === -1) return child;
      applied = true;
      const nextText =
        child.text.slice(0, idx) + proposedText + child.text.slice(idx + originalText.length);
      return { ...child, text: nextText };
    });
    if (applied) return directUpdated;

    // 2. Check concatenated text nodes across a container (when formatting splits a phrase)
    const segments: Array<{ start: number; end: number; idx: number }> = [];
    let combined = '';
    for (let i = 0; i < children.length; i++) {
      const child = children[i]!;
      if (child.type === 'text' && typeof child.text === 'string') {
        const start = combined.length;
        combined += child.text;
        segments.push({ start, end: combined.length, idx: i });
      }
    }
    const matchStart = combined.indexOf(originalText);
    if (matchStart !== -1) {
      const matchEnd = matchStart + originalText.length;
      const nextChildren = [...children];
      let replaced = false;
      for (const seg of segments) {
        if (seg.end <= matchStart || seg.start >= matchEnd) continue;
        const node = nextChildren[seg.idx]!;
        const text = node.text ?? '';
        const localStart = Math.max(0, matchStart - seg.start);
        const localEnd = Math.min(text.length, matchEnd - seg.start);
        if (!replaced) {
          replaced = true;
          const updatedText = text.slice(0, localStart) + proposedText + text.slice(localEnd);
          nextChildren[seg.idx] = { ...node, text: updatedText };
        } else {
          const updatedText = text.slice(0, localStart) + text.slice(localEnd);
          nextChildren[seg.idx] = { ...node, text: updatedText };
        }
      }
      applied = true;
      return nextChildren.filter((n) => n.type !== 'text' || (n.text?.length ?? 0) > 0);
    }

    return children;
  };

  const walkNode = (node: ManuscriptNode): ManuscriptNode => {
    if (applied || !node.content) return node;
    const nextContent = transformInlineChildren(node.content);
    if (applied) {
      return { ...node, content: nextContent };
    }
    const walkedChildren = node.content.map((child) => walkNode(child));
    return applied ? { ...node, content: walkedChildren } : node;
  };

  const nextRootContent = doc.content.map((node) => walkNode(node));
  if (!applied) {
    return { updatedDoc: doc, applied: false };
  }

  return {
    updatedDoc: {
      ...doc,
      content: nextRootContent,
    },
    applied: true,
  };
}

export interface ParsedResearchSourceDraft {
  sourceType: ResearchSourceType;
  title: string;
  authors: string[];
  publisher: string | null;
  publicationDate: string | null;
  url: string | null;
  identifier: string | null;
  provenance: string;
}

function cleanBibValue(raw: string): string {
  return raw.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}

function parseBibtexEntries(rawText: string): ParsedResearchSourceDraft[] {
  const results: ParsedResearchSourceDraft[] = [];
  const entryRegex = /@([a-zA-Z]+)\s*\{\s*([^,\s]+)\s*,/g;
  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(rawText)) !== null) {
    const entryKind = (match[1] ?? '').toLowerCase();
    const citeKey = match[2] ?? '';
    // Walk balanced braces starting at the '{' of this entry
    const openBraceIdx = rawText.indexOf('{', match.index);
    if (openBraceIdx === -1) continue;
    let depth = 0;
    let endIdx = rawText.length;
    for (let i = openBraceIdx; i < rawText.length; i += 1) {
      if (rawText[i] === '{') depth += 1;
      else if (rawText[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    const body = rawText.slice(match.index + match[0].length, endIdx);
    const fields = new Map<string, string>();

    let cursor = 0;
    while (cursor < body.length) {
      while (cursor < body.length && /[\s,]/.test(body[cursor]!)) cursor += 1;
      if (cursor >= body.length) break;
      const eqIdx = body.indexOf('=', cursor);
      if (eqIdx === -1) break;
      const key = body.slice(cursor, eqIdx).trim().toLowerCase();
      cursor = eqIdx + 1;
      while (cursor < body.length && /\s/.test(body[cursor]!)) cursor += 1;
      if (cursor >= body.length) break;
      let val = '';
      if (body[cursor] === '{') {
        let d = 0;
        const start = cursor + 1;
        for (; cursor < body.length; cursor += 1) {
          if (body[cursor] === '{') d += 1;
          else if (body[cursor] === '}') {
            d -= 1;
            if (d === 0) {
              val = body.slice(start, cursor);
              cursor += 1;
              break;
            }
          }
        }
      } else if (body[cursor] === '"') {
        cursor += 1;
        const start = cursor;
        while (cursor < body.length && body[cursor] !== '"') cursor += 1;
        val = body.slice(start, cursor);
        cursor += 1;
      } else {
        const start = cursor;
        while (cursor < body.length && body[cursor] !== ',') cursor += 1;
        val = body.slice(start, cursor);
      }
      if (key) fields.set(key, cleanBibValue(val));
    }

    const title = fields.get('title') || citeKey;
    if (!title) continue;
    const rawAuthor = fields.get('author') || fields.get('editor') || '';
    const authors = rawAuthor
      ? rawAuthor
          .split(/\s+and\s+/i)
          .map((a) => cleanBibValue(a))
          .filter(Boolean)
      : [];
    const sourceType: ResearchSourceType =
      entryKind === 'book' || entryKind === 'inbook'
        ? 'book'
        : entryKind === 'article' || entryKind === 'inproceedings'
          ? 'article'
          : entryKind === 'online'
            ? 'web'
            : 'archive';
    const doi = fields.get('doi') || null;
    const isbn = fields.get('isbn') || null;
    const url = fields.get('url') || (doi ? `https://doi.org/${doi}` : null);
    results.push({
      sourceType,
      title,
      authors,
      publisher:
        fields.get('publisher') || fields.get('journal') || fields.get('booktitle') || null,
      publicationDate: fields.get('year') || fields.get('date') || null,
      url,
      identifier: doi || isbn || (citeKey ? `bib:${citeKey}` : null),
      provenance: 'bibtex-import',
    });
  }
  return results;
}

function parseRisEntries(rawText: string): ParsedResearchSourceDraft[] {
  const blocks = rawText.split(/\r?\nER\s+-\s*/);
  const results: ParsedResearchSourceDraft[] = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let ty = '';
    let title = '';
    const authors: string[] = [];
    let publisher: string | null = null;
    let publicationDate: string | null = null;
    let doi: string | null = null;
    let sn: string | null = null;
    let url: string | null = null;

    for (const line of lines) {
      const m = /^([A-Z0-9]{2})\s{1,3}-\s*(.*)$/.exec(line.trim());
      if (!m) continue;
      const tag = m[1]!;
      const val = m[2]!.trim();
      if (!val) continue;
      if (tag === 'TY') ty = val.toUpperCase();
      else if (tag === 'TI' || tag === 'T1') title = title || val;
      else if (tag === 'AU' || tag === 'A1') authors.push(val);
      else if (tag === 'PB' || tag === 'JO' || tag === 'JF' || tag === 'T2') {
        publisher = publisher || val;
      } else if (tag === 'PY' || tag === 'DA' || tag === 'Y1') {
        publicationDate = publicationDate || val.slice(0, 10);
      } else if (tag === 'DO') doi = doi || val;
      else if (tag === 'SN') sn = sn || val;
      else if (tag === 'UR') url = url || val;
    }

    if (!title) continue;
    const sourceType: ResearchSourceType =
      ty === 'BOOK'
        ? 'book'
        : ty === 'JOUR' || ty === 'CONF'
          ? 'article'
          : ty === 'ELEC'
            ? 'web'
            : 'archive';
    results.push({
      sourceType,
      title,
      authors,
      publisher,
      publicationDate,
      url: url || (doi ? `https://doi.org/${doi}` : null),
      identifier: doi || sn,
      provenance: 'ris-import',
    });
  }
  return results;
}

function parseDoiEntries(rawText: string): ParsedResearchSourceDraft[] {
  const regex = /(?:https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)/gi;
  const seen = new Set<string>();
  const results: ParsedResearchSourceDraft[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawText)) !== null) {
    const doi = match[1]!.replace(/[.,;)\]]+$/, '');
    if (seen.has(doi.toLowerCase())) continue;
    seen.add(doi.toLowerCase());
    results.push({
      sourceType: 'article',
      title: `DOI Reference (${doi})`,
      authors: [],
      publisher: null,
      publicationDate: null,
      url: `https://doi.org/${doi}`,
      identifier: doi,
      provenance: 'doi-import',
    });
  }
  return results;
}

/**
 * Offline parser for BibTeX (.bib), RIS (.ris), and DOI identifiers into structured ResearchSource drafts.
 */
export function parseResearchImportText(
  format: ResearchImportFormat,
  rawText: string,
): ParsedResearchSourceDraft[] {
  if (format === 'bibtex') return parseBibtexEntries(rawText);
  if (format === 'ris') return parseRisEntries(rawText);
  return parseDoiEntries(rawText);
}
