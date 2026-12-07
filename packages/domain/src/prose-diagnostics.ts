import type { CodexEntry, ManuscriptDocument } from '@ucs/contracts';
import { extractPlainText } from './manuscript.js';

export interface RepeatedWordFinding {
  word: string;
  count: number;
  kind: 'adjacent' | 'echo';
}

export interface DiagnosticHit {
  match: string;
  excerpt: string;
}

export interface ProseDiagnosticsReport {
  wordCount: number;
  sentenceCount: number;
  avgSentenceWords: number;
  minSentenceWords: number;
  maxSentenceWords: number;
  sentenceLengthStdDev: number;
  readabilityGrade: number;
  pacingBuckets: {
    short: number;
    medium: number;
    long: number;
  };
  sentenceLengths: number[];
  repeatedWords: RepeatedWordFinding[];
  passiveVoiceHits: DiagnosticHit[];
  filterWordHits: DiagnosticHit[];
}

export interface CodexMentionSummary {
  entryId: string;
  mentionCount: number;
  snippets: string[];
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'that',
  'with',
  'this',
  'from',
  'have',
  'were',
  'was',
  'are',
  'been',
  'being',
  'they',
  'them',
  'their',
  'there',
  'here',
  'into',
  'over',
  'under',
  'upon',
  'about',
  'could',
  'would',
  'should',
  'when',
  'where',
  'which',
  'while',
  'what',
  'your',
  'more',
  'some',
  'such',
  'than',
  'then',
  'them',
  'only',
  'very',
]);

const PASSIVE_REGEX =
  /\b(?:am|is|are|was|were|be|been|being)\s+(?:not\s+|never\s+|often\s+|already\s+)?([a-z]+ed|built|drawn|written|known|seen|made|given|taken|told|found|shown|kept|felt|left|held|brought|thought|sent|lost|spent|caught|taught|sold|bought|chosen|spoken|broken|driven|eaten|fallen|forgotten|frozen|hidden|ridden|risen|shaken|stolen|sworn|torn|worn|woven|struck|lit|shut|set|cut|put|hung)\b/gi;

const FILTER_WORDS_REGEX =
  /\b(just|really|very|actually|suddenly|literally|somehow|seem|seemed|seems|felt|saw|heard|noticed|wondered|thought|realized|quite|rather|began to|started to)\b/gi;

function countSyllablesApprox(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

function makeExcerpt(text: string, index: number, matchLen: number): string {
  const start = Math.max(0, index - 28);
  const end = Math.min(text.length, index + matchLen + 28);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`;
}

export function analyzeProseDiagnostics(doc: ManuscriptDocument): ProseDiagnosticsReport {
  const plain = extractPlainText(doc).trim();
  if (!plain) {
    return {
      wordCount: 0,
      sentenceCount: 0,
      avgSentenceWords: 0,
      minSentenceWords: 0,
      maxSentenceWords: 0,
      sentenceLengthStdDev: 0,
      readabilityGrade: 0,
      pacingBuckets: { short: 0, medium: 0, long: 0 },
      sentenceLengths: [],
      repeatedWords: [],
      passiveVoiceHits: [],
      filterWordHits: [],
    };
  }

  const words = plain.match(/[A-Za-z0-9'’-]+/g) ?? [];
  const wordCount = words.length;

  const rawSentences = plain
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const sentenceLengths = rawSentences
    .map((s) => (s.match(/[A-Za-z0-9'’-]+/g) ?? []).length)
    .filter((n) => n > 0);

  const sentenceCount = Math.max(1, sentenceLengths.length);
  const totalSentenceWords = sentenceLengths.reduce((acc, n) => acc + n, 0);
  const avgSentenceWords =
    sentenceLengths.length > 0 ? Math.round((totalSentenceWords / sentenceCount) * 10) / 10 : 0;
  const minSentenceWords = sentenceLengths.length > 0 ? Math.min(...sentenceLengths) : 0;
  const maxSentenceWords = sentenceLengths.length > 0 ? Math.max(...sentenceLengths) : 0;

  const variance =
    sentenceLengths.length > 1
      ? sentenceLengths.reduce((sum, n) => sum + (n - avgSentenceWords) ** 2, 0) /
        sentenceLengths.length
      : 0;
  const sentenceLengthStdDev = Math.round(Math.sqrt(variance) * 10) / 10;

  const pacingBuckets = { short: 0, medium: 0, long: 0 };
  for (const len of sentenceLengths) {
    if (len <= 9) pacingBuckets.short += 1;
    else if (len <= 22) pacingBuckets.medium += 1;
    else pacingBuckets.long += 1;
  }

  const totalSyllables = words.reduce((sum, w) => sum + countSyllablesApprox(w), 0);
  const rawGrade =
    wordCount > 0
      ? 0.39 * (wordCount / sentenceCount) + 11.8 * (totalSyllables / wordCount) - 15.59
      : 0;
  const readabilityGrade = Math.max(0, Math.round(rawGrade * 10) / 10);

  // Repeated words: adjacent duplicates ("the the") + close proximity echo (<= 4 words) + top frequent echoes
  const repeatedMap = new Map<string, RepeatedWordFinding>();
  const lowerWords = words.map((w) => w.toLowerCase().replace(/^['’]+|['’]+$/g, ''));
  for (let i = 0; i < lowerWords.length; i += 1) {
    const w = lowerWords[i] ?? '';
    if (w.length < 2) continue;
    if (i > 0 && lowerWords[i - 1] === w) {
      const key = `adj:${w}`;
      const existing = repeatedMap.get(key);
      repeatedMap.set(key, {
        word: w,
        count: (existing?.count ?? 0) + 1,
        kind: 'adjacent',
      });
    } else if (w.length >= 4 && !STOP_WORDS.has(w)) {
      for (let back = 1; back <= 4 && i - back >= 0; back += 1) {
        if (lowerWords[i - back] === w) {
          const key = `echo:${w}`;
          const existing = repeatedMap.get(key);
          repeatedMap.set(key, {
            word: w,
            count: (existing?.count ?? 0) + 1,
            kind: 'echo',
          });
          break;
        }
      }
    }
  }

  const repeatedWords = Array.from(repeatedMap.values())
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'adjacent' ? -1 : 1;
      return b.count - a.count;
    })
    .slice(0, 14);

  const passiveVoiceHits: DiagnosticHit[] = [];
  PASSIVE_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PASSIVE_REGEX.exec(plain)) !== null && passiveVoiceHits.length < 25) {
    passiveVoiceHits.push({
      match: match[0],
      excerpt: makeExcerpt(plain, match.index, match[0].length),
    });
  }

  const filterWordHits: DiagnosticHit[] = [];
  FILTER_WORDS_REGEX.lastIndex = 0;
  while ((match = FILTER_WORDS_REGEX.exec(plain)) !== null && filterWordHits.length < 30) {
    filterWordHits.push({
      match: match[0],
      excerpt: makeExcerpt(plain, match.index, match[0].length),
    });
  }

  return {
    wordCount,
    sentenceCount,
    avgSentenceWords,
    minSentenceWords,
    maxSentenceWords,
    sentenceLengthStdDev,
    readabilityGrade,
    pacingBuckets,
    sentenceLengths: sentenceLengths.slice(0, 48),
    repeatedWords,
    passiveVoiceHits,
    filterWordHits,
  };
}

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function detectCodexMentions(
  doc: ManuscriptDocument,
  entries: readonly CodexEntry[],
): CodexMentionSummary[] {
  const plain = extractPlainText(doc);
  if (!plain.trim() || entries.length === 0) {
    return entries.map((e) => ({ entryId: e.id, mentionCount: 0, snippets: [] }));
  }

  return entries.map((entry) => {
    const terms = [entry.name, ...entry.aliases].map((t) => t.trim()).filter((t) => t.length > 0);
    if (terms.length === 0) {
      return { entryId: entry.id, mentionCount: 0, snippets: [] };
    }

    const pattern = new RegExp(`\\b(${terms.map(escapeRegex).join('|')})\\b`, 'gi');
    let mentionCount = 0;
    const snippets: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(plain)) !== null) {
      mentionCount += 1;
      if (snippets.length < 3) {
        snippets.push(makeExcerpt(plain, m.index, m[0].length));
      }
    }

    return { entryId: entry.id, mentionCount, snippets };
  });
}
