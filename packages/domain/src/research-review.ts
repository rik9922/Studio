import type {
  BibliographyResult,
  CitationPreflightReport,
  CitationStyle,
  DuplicateSourceGroup,
  ManuscriptDocument,
  ManuscriptNode,
  ResearchAnnotation,
  ResearchSource,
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
