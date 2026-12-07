import { z } from 'zod';

// ============================================================================
// Canonical ManuscriptDocument Schema (M2 / UCS-DOC-001..008)
// ============================================================================

export const ManuscriptMarkSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('strong') }),
  z.object({ type: z.literal('em') }),
  z.object({ type: z.literal('code') }),
  z.object({ type: z.literal('underline') }),
  z.object({ type: z.literal('strike') }),
  z.object({
    type: z.literal('link'),
    href: z.string().min(1).max(2048),
    title: z.string().max(500).optional(),
  }),
  z.object({
    type: z.literal('commentAnchor'),
    threadId: z.string().min(1).max(128),
  }),
  z.object({
    type: z.literal('suggestionInsert'),
    suggestionId: z.string().min(1).max(128),
    authorName: z.string().max(120).optional(),
  }),
  z.object({
    type: z.literal('suggestionDelete'),
    suggestionId: z.string().min(1).max(128),
    authorName: z.string().max(120).optional(),
  }),
  z.object({
    type: z.literal('citation'),
    sourceId: z.string().min(1).max(128),
    label: z.string().max(300).optional(),
  }),
]);
export type ManuscriptMark = z.infer<typeof ManuscriptMarkSchema>;

export interface ManuscriptNode {
  type:
    | 'doc'
    | 'heading'
    | 'paragraph'
    | 'blockquote'
    | 'bulletList'
    | 'orderedList'
    | 'listItem'
    | 'codeBlock'
    | 'horizontalRule'
    | 'image'
    | 'table'
    | 'tableRow'
    | 'tableHeader'
    | 'tableCell'
    | 'text'
    | 'hardBreak';
  attrs?: Record<string, unknown>;
  marks?: ManuscriptMark[];
  text?: string;
  content?: ManuscriptNode[];
}

export const ManuscriptNodeSchema: z.ZodType<ManuscriptNode> = z.lazy(() =>
  z.object({
    type: z.enum([
      'doc',
      'heading',
      'paragraph',
      'blockquote',
      'bulletList',
      'orderedList',
      'listItem',
      'codeBlock',
      'horizontalRule',
      'image',
      'table',
      'tableRow',
      'tableHeader',
      'tableCell',
      'text',
      'hardBreak',
    ]),
    attrs: z.record(z.unknown()).optional(),
    marks: z.array(ManuscriptMarkSchema).optional(),
    text: z.string().optional(),
    content: z.array(ManuscriptNodeSchema).optional(),
  }),
);

export const ManuscriptDocumentSchema = z.object({
  schemaVersion: z.number().int().positive().default(1),
  type: z.literal('doc'),
  content: z.array(ManuscriptNodeSchema),
});
export type ManuscriptDocument = z.infer<typeof ManuscriptDocumentSchema>;

export const DocumentOutlineItemSchema = z.object({
  id: z.string().min(1),
  level: z.number().int().min(1).max(6),
  text: z.string(),
  blockIndex: z.number().int().nonnegative(),
});
export type DocumentOutlineItem = z.infer<typeof DocumentOutlineItemSchema>;

export const DocumentStatsSchema = z.object({
  wordCount: z.number().int().nonnegative(),
  characterCount: z.number().int().nonnegative(),
  paragraphCount: z.number().int().nonnegative(),
  headingCount: z.number().int().nonnegative(),
  readingTimeMinutes: z.number().int().nonnegative(),
});
export type DocumentStats = z.infer<typeof DocumentStatsSchema>;

export const DocumentContentResultSchema = z.object({
  documentId: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string(),
  revisionNumber: z.number().int().nonnegative(),
  updatedAt: z.string().datetime(),
  document: ManuscriptDocumentSchema,
  outline: z.array(DocumentOutlineItemSchema),
  stats: DocumentStatsSchema,
});
export type DocumentContentResult = z.infer<typeof DocumentContentResultSchema>;

// ============================================================================
// Full-Text Search (M3 / UCS-DOC-006)
// ============================================================================

export const SearchHitSchema = z.object({
  documentId: z.string().min(1),
  documentTitle: z.string(),
  nodeId: z.string().min(1),
  snippet: z.string(),
  rank: z.number(),
});
export type SearchHit = z.infer<typeof SearchHitSchema>;

// ============================================================================
// Revisions & Snapshots (M2-M4)
// ============================================================================

export const RevisionSourceSchema = z.enum([
  'manual',
  'autosave',
  'pre-import',
  'pre-export',
  'pre-restore',
  'suggestion',
]);
export type RevisionSource = z.infer<typeof RevisionSourceSchema>;

export const RevisionSummarySchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1),
  parentRevisionId: z.string().nullable(),
  revisionNumber: z.number().int().positive(),
  snapshotPath: z.string().min(1),
  snapshotSha256: z.string().min(1),
  source: RevisionSourceSchema,
  createdAt: z.string().datetime(),
});
export type RevisionSummary = z.infer<typeof RevisionSummarySchema>;

export const TextDiffLineSchema = z.object({
  kind: z.enum(['same', 'added', 'removed']),
  text: z.string(),
});
export type TextDiffLine = z.infer<typeof TextDiffLineSchema>;

export const RevisionCompareResultSchema = z.object({
  revisionId: z.string().min(1),
  revisionNumber: z.number().int().positive(),
  beforeWords: z.number().int().nonnegative(),
  afterWords: z.number().int().nonnegative(),
  lines: z.array(TextDiffLineSchema),
});
export type RevisionCompareResult = z.infer<typeof RevisionCompareResultSchema>;

// ============================================================================
// Assets & Integrity Audit (M4 / UCS-ASSET-001..005)
// ============================================================================

export const AssetRecordSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  sha256: z.string().min(1),
  relativePath: z.string().min(1),
  originalName: z.string().min(1),
  mimeType: z.string().min(1),
  byteSize: z.number().int().nonnegative(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  createdAt: z.string().datetime(),
  referenceCount: z.number().int().nonnegative().default(0),
});
export type AssetRecord = z.infer<typeof AssetRecordSchema>;

export const AssetAuditIssueSchema = z.object({
  severity: z.enum(['error', 'warning']),
  code: z.enum(['ASSET_MISSING', 'ASSET_HASH_MISMATCH', 'ORPHAN_REFERENCE']),
  message: z.string(),
  assetId: z.string().optional(),
  documentId: z.string().optional(),
});
export type AssetAuditIssue = z.infer<typeof AssetAuditIssueSchema>;

export const AssetAuditReportSchema = z.object({
  checkedAt: z.string().datetime(),
  ok: z.boolean(),
  totalAssets: z.number().int().nonnegative(),
  totalReferences: z.number().int().nonnegative(),
  issues: z.array(AssetAuditIssueSchema),
});
export type AssetAuditReport = z.infer<typeof AssetAuditReportSchema>;

// ============================================================================
// Backup & Portable Archive (M4 / UCS-PROJ-004..005)
// ============================================================================

export const BackupResultSchema = z.object({
  backupPath: z.string().min(1),
  createdAt: z.string().datetime(),
  byteSize: z.number().int().nonnegative(),
  integrityOk: z.boolean(),
});
export type BackupResult = z.infer<typeof BackupResultSchema>;

export const ArchiveExportResultSchema = z.object({
  archivePath: z.string().min(1),
  createdAt: z.string().datetime(),
  byteSize: z.number().int().nonnegative(),
  fileCount: z.number().int().nonnegative(),
  manifestSha256: z.string().min(1),
});
export type ArchiveExportResult = z.infer<typeof ArchiveExportResultSchema>;

// ============================================================================
// Non-Destructive Importers (M5 / UCS-IO-001, UCS-IO-002, UCS-IO-006)
// ============================================================================

export const ConversionConstructWarningSchema = z.object({
  construct: z.string(),
  count: z.number().int().positive(),
  severity: z.enum(['info', 'warning']),
  message: z.string(),
});
export type ConversionConstructWarning = z.infer<typeof ConversionConstructWarningSchema>;

export const ImportConversionReportSchema = z.object({
  sourceFormat: z.enum(['markdown', 'docx']),
  sourceName: z.string(),
  sourceAssetId: z.string().min(1),
  sourceSha256: z.string().min(1),
  createdDocumentId: z.string().min(1),
  convertedCounts: z.object({
    headings: z.number().int().nonnegative(),
    paragraphs: z.number().int().nonnegative(),
    lists: z.number().int().nonnegative(),
    tables: z.number().int().nonnegative(),
    images: z.number().int().nonnegative(),
    codeBlocks: z.number().int().nonnegative(),
    blockquotes: z.number().int().nonnegative(),
  }),
  unsupportedConstructs: z.array(ConversionConstructWarningSchema),
  warnings: z.array(z.string()),
});
export type ImportConversionReport = z.infer<typeof ImportConversionReportSchema>;

export const ImportJobRecordSchema = z.object({
  id: z.string().min(1),
  sourceName: z.string(),
  sourceSha256: z.string().nullable(),
  status: z.enum(['completed', 'partial', 'failed']),
  report: ImportConversionReportSchema.nullable(),
  createdAt: z.string().datetime(),
  completedAt: z.string().datetime().nullable(),
});
export type ImportJobRecord = z.infer<typeof ImportJobRecordSchema>;

// ============================================================================
// Edition Profiles, Preflight, Preview & Publishing (M6-M7 / UCS-IO-003..006)
// ============================================================================

export const TrimSizePresetSchema = z.enum([
  '6x9-trade',
  '5.5x8.5-digest',
  '8.5x11-letter',
  'a5',
  'a4',
]);
export type TrimSizePreset = z.infer<typeof TrimSizePresetSchema>;

export const EditionTargetSchema = z.enum(['print-pdf', 'ebook-epub', 'both']);
export type EditionTarget = z.infer<typeof EditionTargetSchema>;

export const BookStyleThemeSchema = z.enum(['classic', 'modern', 'editorial']);
export type BookStyleTheme = z.infer<typeof BookStyleThemeSchema>;

export const SceneBreakOrnamentSchema = z.enum(['asterism', 'fleuron', 'rule', 'dots']);
export type SceneBreakOrnament = z.infer<typeof SceneBreakOrnamentSchema>;

export const EditionProfileConfigSchema = z.object({
  trimSize: TrimSizePresetSchema.default('6x9-trade'),
  marginTopMm: z.number().min(8).max(50).default(20),
  marginBottomMm: z.number().min(8).max(50).default(20),
  marginInsideMm: z.number().min(8).max(50).default(22),
  marginOutsideMm: z.number().min(8).max(50).default(18),
  fontFamily: z.enum(['serif', 'sans', 'mono']).default('serif'),
  fontSizePt: z.number().min(8).max(18).default(11),
  lineHeight: z.number().min(1.1).max(2.2).default(1.5),
  includeTitlePage: z.boolean().default(true),
  includeToc: z.boolean().default(true),
  runningHeader: z.boolean().default(true),
  pageNumbers: z.boolean().default(true),
  bookStyle: BookStyleThemeSchema.default('classic'),
  dropCaps: z.boolean().default(true),
  sceneBreakOrnament: SceneBreakOrnamentSchema.default('asterism'),
  coverAssetId: z.string().min(1).max(128).nullable().optional(),
});
export type EditionProfileConfig = z.infer<typeof EditionProfileConfigSchema>;

export const EditionProfileSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  name: z.string().min(1).max(120),
  target: EditionTargetSchema,
  config: EditionProfileConfigSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type EditionProfile = z.infer<typeof EditionProfileSchema>;

export const PreflightIssueSchema = z.object({
  severity: z.enum(['error', 'warning']),
  code: z.string(),
  message: z.string(),
});
export type PreflightIssue = z.infer<typeof PreflightIssueSchema>;

export const PreflightReportSchema = z.object({
  checkedAt: z.string().datetime(),
  ok: z.boolean(),
  documentId: z.string().min(1),
  editionProfileId: z.string().min(1),
  wordCount: z.number().int().nonnegative(),
  estimatedPages: z.number().int().positive(),
  issues: z.array(PreflightIssueSchema),
});
export type PreflightReport = z.infer<typeof PreflightReportSchema>;

export const PagePreviewResultSchema = z.object({
  documentId: z.string().min(1),
  editionProfileId: z.string().min(1),
  html: z.string(),
  compiledDocument: ManuscriptDocumentSchema.optional(),
  compiledOutline: z.array(DocumentOutlineItemSchema).optional(),
  estimatedPages: z.number().int().positive(),
  wordCount: z.number().int().nonnegative(),
  generatedAt: z.string().datetime(),
});
export type PagePreviewResult = z.infer<typeof PagePreviewResultSchema>;

export const ExportValidationReportSchema = z.object({
  valid: z.boolean(),
  validator: z.string(),
  byteSize: z.number().int().nonnegative(),
  checks: z.array(
    z.object({
      name: z.string(),
      passed: z.boolean(),
      detail: z.string(),
    }),
  ),
  warnings: z.array(z.string()),
});
export type ExportValidationReport = z.infer<typeof ExportValidationReportSchema>;

export const ExportJobRecordSchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1),
  editionProfileId: z.string().nullable(),
  snapshotRevisionId: z.string().nullable(),
  targetFormat: z.enum(['pdf', 'epub', 'html', 'markdown', 'docx']),
  status: z.enum(['completed', 'failed']),
  outputPath: z.string().nullable(),
  report: ExportValidationReportSchema.nullable(),
  createdAt: z.string().datetime(),
  completedAt: z.string().datetime().nullable(),
});
export type ExportJobRecord = z.infer<typeof ExportJobRecordSchema>;

export interface PickFileResult {
  cancelled: boolean;
  path: string | null;
}

export interface PickSavePathResult {
  cancelled: boolean;
  path: string | null;
}
