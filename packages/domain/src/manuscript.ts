import type {
  DocumentOutlineItem,
  DocumentStats,
  EditionProfileConfig,
  ManuscriptDocument,
  ManuscriptNode,
  SectionSummary,
} from '@ucs/contracts';

export function createStarterManuscriptDocument(
  title: string,
  sections?: SectionSummary[],
): ManuscriptDocument {
  const blocks: ManuscriptNode[] = [
    {
      type: 'heading',
      attrs: { level: 1 },
      content: [{ type: 'text', text: title || 'Untitled Manuscript' }],
    },
  ];

  if (sections && sections.length > 0) {
    for (const sec of sections) {
      blocks.push({
        type: 'heading',
        attrs: { level: 2, sectionId: sec.id },
        content: [{ type: 'text', text: sec.title }],
      });
      blocks.push({
        type: 'paragraph',
        content: [],
      });
    }
  } else {
    blocks.push({
      type: 'paragraph',
      content: [],
    });
  }

  return {
    schemaVersion: 1,
    type: 'doc',
    content: blocks,
  };
}

export function extractNodeText(node: ManuscriptNode): string {
  if (node.type === 'text') {
    return node.text ?? '';
  }
  if (node.type === 'hardBreak') {
    return '\n';
  }
  if (!node.content || node.content.length === 0) {
    return '';
  }
  const sep =
    node.type === 'doc' ||
    node.type === 'blockquote' ||
    node.type === 'bulletList' ||
    node.type === 'orderedList' ||
    node.type === 'listItem' ||
    node.type === 'table' ||
    node.type === 'tableRow' ||
    node.type === 'tableHeader' ||
    node.type === 'tableCell'
      ? '\n'
      : '';
  return node.content.map(extractNodeText).join(sep);
}

export function extractPlainText(doc: ManuscriptDocument): string {
  return doc.content
    .map(extractNodeText)
    .filter((s) => s.trim().length > 0)
    .join('\n\n');
}

export function computeManuscriptStats(doc: ManuscriptDocument): DocumentStats {
  const plain = extractPlainText(doc);
  const trimmed = plain.trim();
  const words = trimmed.length === 0 ? 0 : trimmed.split(/\s+/).filter(Boolean).length;
  const chars = trimmed.length;

  let paragraphCount = 0;
  let headingCount = 0;

  const walk = (nodes: ManuscriptNode[] | undefined) => {
    if (!nodes) return;
    for (const node of nodes) {
      if (node.type === 'paragraph') paragraphCount += 1;
      if (node.type === 'heading') headingCount += 1;
      if (node.content) walk(node.content);
    }
  };
  walk(doc.content);

  const readingTimeMinutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 225));

  return {
    wordCount: words,
    characterCount: chars,
    paragraphCount,
    headingCount,
    readingTimeMinutes,
  };
}

export function extractOutline(doc: ManuscriptDocument): DocumentOutlineItem[] {
  const items: DocumentOutlineItem[] = [];
  doc.content.forEach((node, idx) => {
    if (node.type === 'heading') {
      const rawLevel = Number(node.attrs?.['level'] ?? 1);
      const level = Math.min(6, Math.max(1, Number.isFinite(rawLevel) ? rawLevel : 1));
      const text = extractNodeText(node).trim() || `Untitled Heading ${idx + 1}`;
      items.push({
        id: `heading-${idx}`,
        level,
        text,
        blockIndex: idx,
      });
    }
  });
  return items;
}

export function extractAssetReferences(doc: ManuscriptDocument): string[] {
  const ids = new Set<string>();
  const walk = (nodes: ManuscriptNode[] | undefined) => {
    if (!nodes) return;
    for (const node of nodes) {
      if (node.type === 'image') {
        const assetId = node.attrs?.['assetId'];
        if (typeof assetId === 'string' && assetId.trim().length > 0) {
          ids.add(assetId.trim());
        }
      }
      if (node.content) walk(node.content);
    }
  };
  walk(doc.content);
  return Array.from(ids);
}

export function estimatePageCount(
  wordCount: number,
  config?: Partial<EditionProfileConfig>,
): number {
  const wordsPerPage =
    config?.trimSize === '8.5x11-letter' || config?.trimSize === 'a4'
      ? 420
      : config?.trimSize === '5.5x8.5-digest' || config?.trimSize === 'a5'
        ? 250
        : 300;
  const frontmatter = (config?.includeTitlePage ? 1 : 0) + (config?.includeToc ? 1 : 0);
  return Math.max(1, frontmatter + Math.max(1, Math.ceil(wordCount / wordsPerPage)));
}

export function escapeXml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Allows only safe link URL schemes (http, https, mailto, and in-document fragment #).
 * Rejects javascript:, data:, vbscript:, file:, etc.
 */
export function sanitizeLinkHref(rawHref: string): string | null {
  const trimmed = rawHref.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('#')) return trimmed;
  // Strip control characters and whitespace when inspecting the scheme
  let normalized = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code > 0x20) {
      normalized += trimmed[i]!.toLowerCase();
    }
  }
  if (
    normalized.startsWith('https://') ||
    normalized.startsWith('http://') ||
    normalized.startsWith('mailto:')
  ) {
    return trimmed;
  }
  return null;
}

export interface TextDiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

/**
 * Pure line-by-line LCS diff for Revision Comparison (§23.3 / UCS-DOC-012).
 */
export function computeTextDiffLines(beforeText: string, afterText: string): TextDiffLine[] {
  const a = beforeText.split(/\r?\n/);
  const b = afterText.split(/\r?\n/);
  const m = a.length;
  const n = b.length;

  // Guard against quadratic blowup on huge inputs
  if (m * n > 200_000) {
    return [
      ...a.map((text) => ({ kind: 'removed' as const, text })),
      ...b.map((text) => ({ kind: 'added' as const, text })),
    ];
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i]![j] =
        a[i] === b[j]
          ? (dp[i + 1]![j + 1] ?? 0) + 1
          : Math.max(dp[i + 1]![j] ?? 0, dp[i]![j + 1] ?? 0);
    }
  }

  const lines: TextDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ kind: 'same', text: a[i]! });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]![j] ?? 0) >= (dp[i]![j + 1] ?? 0)) {
      lines.push({ kind: 'removed', text: a[i]! });
      i += 1;
    } else {
      lines.push({ kind: 'added', text: b[j]! });
      j += 1;
    }
  }
  while (i < m) {
    lines.push({ kind: 'removed', text: a[i]! });
    i += 1;
  }
  while (j < n) {
    lines.push({ kind: 'added', text: b[j]! });
    j += 1;
  }
  return lines;
}

export const DEFAULT_EDITION_CONFIG: EditionProfileConfig = {
  trimSize: '6x9-trade',
  marginTopMm: 20,
  marginBottomMm: 20,
  marginInsideMm: 22,
  marginOutsideMm: 18,
  fontFamily: 'serif',
  fontSizePt: 11,
  lineHeight: 1.5,
  includeTitlePage: true,
  includeToc: true,
  runningHeader: true,
  pageNumbers: true,
  bookStyle: 'classic',
  dropCaps: true,
  sceneBreakOrnament: 'asterism',
};

export interface WritingStreakSummary {
  todayWords: number;
  streakDays: number;
  last7Days: Array<{ date: string; wordsWritten: number; metGoal: boolean }>;
}

export function computeWritingStreak(
  history: ReadonlyArray<{ date: string; wordsWritten: number }>,
  dailyGoalWords: number,
  todayDateStr: string = new Date().toISOString().slice(0, 10),
): WritingStreakSummary {
  const byDate = new Map<string, number>();
  for (const item of history) {
    byDate.set(item.date, (byDate.get(item.date) ?? 0) + item.wordsWritten);
  }

  const todayMs = Date.parse(`${todayDateStr}T00:00:00Z`);
  const dayMs = 86_400_000;
  const formatDay = (offsetDays: number) =>
    new Date(todayMs - offsetDays * dayMs).toISOString().slice(0, 10);

  const last7Days: Array<{ date: string; wordsWritten: number; metGoal: boolean }> = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = formatDay(i);
    const w = byDate.get(d) ?? 0;
    last7Days.push({ date: d, wordsWritten: w, metGoal: w >= dailyGoalWords });
  }

  const todayWords = byDate.get(todayDateStr) ?? 0;
  let streakDays = 0;
  // Count consecutive active writing days (> 0 words) ending today (or yesterday if today hasn't started yet)
  let offset = todayWords > 0 ? 0 : 1;
  while (offset < 90) {
    const d = formatDay(offset);
    if ((byDate.get(d) ?? 0) > 0) {
      streakDays += 1;
      offset += 1;
    } else {
      break;
    }
  }

  return { todayWords, streakDays, last7Days };
}

/**
 * Removes unaccepted Suggesting Mode insertions and restores unaccepted deletions as plain prose,
 * also stripping comment anchor highlights so exports/previews reflect only committed manuscript text.
 */
export function stripUnacceptedSuggestions(doc: ManuscriptDocument): ManuscriptDocument {
  const cleanNodes = (nodes: ManuscriptNode[]): ManuscriptNode[] => {
    const out: ManuscriptNode[] = [];
    for (const node of nodes) {
      if (node.type === 'text') {
        const marks = node.marks ?? [];
        if (marks.some((m) => m.type === 'suggestionInsert')) {
          continue;
        }
        const remainingMarks = marks.filter(
          (m) => m.type !== 'suggestionDelete' && m.type !== 'commentAnchor',
        );
        out.push({
          ...node,
          ...(remainingMarks.length > 0 ? { marks: remainingMarks } : {}),
        });
        if (remainingMarks.length === 0 && 'marks' in out[out.length - 1]!) {
          delete out[out.length - 1]!.marks;
        }
      } else if (node.content) {
        out.push({
          ...node,
          content: cleanNodes(node.content),
        });
      } else {
        out.push(node);
      }
    }
    return out;
  };

  return {
    ...doc,
    content: cleanNodes(doc.content),
  };
}

/**
 * Commits or discards inline Suggesting Mode marks (`suggestionInsert` / `suggestionDelete`)
 * matching `suggestionId` inside a canonical ManuscriptDocument.
 */
export function resolveInlineSuggestionMarksInDoc(
  doc: ManuscriptDocument,
  suggestionId: string,
  action: 'accept' | 'reject' | 'withdraw',
): { updatedDoc: ManuscriptDocument; matched: boolean } {
  let matched = false;
  const walk = (nodes: ManuscriptNode[]): ManuscriptNode[] => {
    const out: ManuscriptNode[] = [];
    for (const node of nodes) {
      if (node.type === 'text') {
        const marks = node.marks ?? [];
        const hasInsert = marks.some(
          (m) => m.type === 'suggestionInsert' && m.suggestionId === suggestionId,
        );
        const hasDelete = marks.some(
          (m) => m.type === 'suggestionDelete' && m.suggestionId === suggestionId,
        );
        if (hasInsert || hasDelete) {
          matched = true;
          if (action === 'accept') {
            if (hasDelete) continue;
          } else if (hasInsert) {
            continue;
          }
          const filteredMarks = marks.filter(
            (m) =>
              !(
                (m.type === 'suggestionInsert' || m.type === 'suggestionDelete') &&
                m.suggestionId === suggestionId
              ),
          );
          const nextNode: ManuscriptNode = {
            type: 'text',
            text: node.text ?? '',
          };
          if (filteredMarks.length > 0) {
            nextNode.marks = filteredMarks;
          }
          out.push(nextNode);
        } else {
          out.push(node);
        }
      } else if (node.content) {
        out.push({ ...node, content: walk(node.content) });
      } else {
        out.push(node);
      }
    }
    return out;
  };

  const nextContent = walk(doc.content);
  return {
    updatedDoc: matched ? { ...doc, content: nextContent } : doc,
    matched,
  };
}

export interface InlineTrackedSuggestion {
  suggestionId: string;
  authorName: string;
  deletedText: string;
  insertedText: string;
}

/**
 * Extracts inline ProseMirror Suggesting Mode tracked changes grouped by `suggestionId`.
 */
export function extractInlineSuggestions(doc: ManuscriptDocument): InlineTrackedSuggestion[] {
  const byId = new Map<string, InlineTrackedSuggestion>();
  const ensure = (id: string, authorName?: string): InlineTrackedSuggestion => {
    let entry = byId.get(id);
    if (!entry) {
      entry = {
        suggestionId: id,
        authorName: authorName?.trim() || 'Author',
        deletedText: '',
        insertedText: '',
      };
      byId.set(id, entry);
    }
    return entry;
  };

  const walk = (nodes: ManuscriptNode[] | undefined) => {
    if (!nodes) return;
    for (const node of nodes) {
      if (node.type === 'text' && node.text) {
        for (const mark of node.marks ?? []) {
          if (mark.type === 'suggestionDelete') {
            ensure(mark.suggestionId, mark.authorName).deletedText += node.text;
          } else if (mark.type === 'suggestionInsert') {
            ensure(mark.suggestionId, mark.authorName).insertedText += node.text;
          }
        }
      }
      if (node.content) walk(node.content);
    }
  };
  walk(doc.content);
  return Array.from(byId.values());
}
