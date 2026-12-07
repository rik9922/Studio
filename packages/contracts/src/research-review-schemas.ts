import { z } from 'zod';

// ============================================================================
// Research Studio Contracts (M8 / UCS-RES-001..005, §23.5, §29.1)
// ============================================================================

export const ResearchSourceTypeSchema = z.enum([
  'book',
  'article',
  'web',
  'pdf',
  'interview',
  'archive',
  'other',
]);
export type ResearchSourceType = z.infer<typeof ResearchSourceTypeSchema>;

export const ResearchSourceSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  sourceType: ResearchSourceTypeSchema,
  title: z.string().min(1).max(300),
  authors: z.array(z.string().min(1).max(200)).max(24),
  publisher: z.string().max(240).nullable(),
  publicationDate: z.string().max(64).nullable(),
  url: z.string().max(2048).nullable(),
  assetId: z.string().max(128).nullable(),
  identifier: z.string().max(200).nullable(),
  language: z.string().min(2).max(32).default('en'),
  licenseNote: z.string().max(500).nullable(),
  provenance: z.string().max(500).nullable(),
  accessedAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ResearchSource = z.infer<typeof ResearchSourceSchema>;

export const ResearchAnnotationKindSchema = z.enum(['quote', 'paraphrase', 'note']);
export type ResearchAnnotationKind = z.infer<typeof ResearchAnnotationKindSchema>;

export const ResearchAnnotationSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  documentId: z.string().max(128).nullable(),
  nodeId: z.string().max(128).nullable(),
  kind: ResearchAnnotationKindSchema,
  locator: z.string().max(200).nullable(),
  quoteText: z.string().max(8000).nullable(),
  noteText: z.string().min(1).max(8000),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ResearchAnnotation = z.infer<typeof ResearchAnnotationSchema>;

export const CitationStyleSchema = z.enum(['apa', 'chicago', 'mla', 'bibtex']);
export type CitationStyle = z.infer<typeof CitationStyleSchema>;

export const DuplicateSourceGroupSchema = z.object({
  reason: z.enum(['identifier', 'url', 'title']),
  matchKey: z.string(),
  sourceIds: z.array(z.string()),
  titles: z.array(z.string()),
});
export type DuplicateSourceGroup = z.infer<typeof DuplicateSourceGroupSchema>;

export const BibliographyResultSchema = z.object({
  style: CitationStyleSchema,
  entries: z.array(
    z.object({
      sourceId: z.string(),
      citation: z.string(),
    }),
  ),
  formattedText: z.string(),
});
export type BibliographyResult = z.infer<typeof BibliographyResultSchema>;

export const CitationPreflightReportSchema = z.object({
  totalSources: z.number().int().nonnegative(),
  citedSources: z.number().int().nonnegative(),
  uncitedSourceIds: z.array(z.string()),
  missingMetadataFindings: z.array(
    z.object({
      sourceId: z.string(),
      title: z.string(),
      missingFields: z.array(z.string()),
    }),
  ),
  brokenAssetLinkIds: z.array(z.string()),
});
export type CitationPreflightReport = z.infer<typeof CitationPreflightReportSchema>;

// ============================================================================
// Review & Editorial Gate Contracts (M8 / UCS-DOC-011, UCS-COL-005, §29.2–29.4)
// ============================================================================

export const ReviewCommentSchema = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  authorName: z.string().min(1).max(120),
  body: z.string().min(1).max(8000),
  createdAt: z.string().datetime(),
});
export type ReviewComment = z.infer<typeof ReviewCommentSchema>;

export const ReviewThreadSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  documentId: z.string().min(1),
  anchorNodeId: z.string().max(128).nullable(),
  anchorQuote: z.string().max(1000).nullable(),
  anchorStatus: z.enum(['active', 'stale']),
  status: z.enum(['open', 'resolved']),
  authorName: z.string().min(1).max(120),
  comments: z.array(ReviewCommentSchema),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ReviewThread = z.infer<typeof ReviewThreadSchema>;

export const ReviewSuggestionStatusSchema = z.enum(['open', 'accepted', 'rejected', 'withdrawn']);
export type ReviewSuggestionStatus = z.infer<typeof ReviewSuggestionStatusSchema>;

export const ReviewSuggestionSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  documentId: z.string().min(1),
  targetNodeId: z.string().max(128).nullable(),
  originalText: z.string().min(1).max(4000),
  proposedText: z.string().max(4000),
  status: ReviewSuggestionStatusSchema,
  authorName: z.string().min(1).max(120),
  createdAt: z.string().datetime(),
  resolvedAt: z.string().datetime().nullable(),
});
export type ReviewSuggestion = z.infer<typeof ReviewSuggestionSchema>;

export const EditorialGateStageSchema = z.enum([
  'draft',
  'copy_edit',
  'design',
  'proof',
  'approved',
  'released',
]);
export type EditorialGateStage = z.infer<typeof EditorialGateStageSchema>;

export const EditorialGateSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  editionProfileId: z.string().max(128).nullable(),
  stage: EditorialGateStageSchema,
  approvedBy: z.string().max(120).nullable(),
  notes: z.string().max(2000).nullable(),
  updatedAt: z.string().datetime(),
});
export type EditorialGate = z.infer<typeof EditorialGateSchema>;

// ============================================================================
// IPC Payload Schemas (Research & Review)
// ============================================================================

export const ResearchProjectPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const ResearchCreateSourcePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    sourceType: ResearchSourceTypeSchema.default('book'),
    title: z.string().trim().min(1).max(300),
    authors: z.array(z.string().trim().min(1).max(200)).max(24).default([]),
    publisher: z.string().trim().max(240).nullable().optional(),
    publicationDate: z.string().trim().max(64).nullable().optional(),
    url: z.string().trim().max(2048).nullable().optional(),
    assetId: z.string().trim().max(128).nullable().optional(),
    identifier: z.string().trim().max(200).nullable().optional(),
    language: z.string().trim().min(2).max(32).default('en'),
    licenseNote: z.string().trim().max(500).nullable().optional(),
    provenance: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const ResearchUpdateSourcePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    sourceId: z.string().min(1).max(128),
    sourceType: ResearchSourceTypeSchema.optional(),
    title: z.string().trim().min(1).max(300).optional(),
    authors: z.array(z.string().trim().min(1).max(200)).max(24).optional(),
    publisher: z.string().trim().max(240).nullable().optional(),
    publicationDate: z.string().trim().max(64).nullable().optional(),
    url: z.string().trim().max(2048).nullable().optional(),
    assetId: z.string().trim().max(128).nullable().optional(),
    identifier: z.string().trim().max(200).nullable().optional(),
    language: z.string().trim().min(2).max(32).optional(),
    licenseNote: z.string().trim().max(500).nullable().optional(),
    provenance: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const ResearchDeleteSourcePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    sourceId: z.string().min(1).max(128),
  })
  .strict();

export const ResearchListAnnotationsPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    sourceId: z.string().min(1).max(128).optional(),
    documentId: z.string().min(1).max(128).optional(),
  })
  .strict();

export const ResearchCreateAnnotationPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    sourceId: z.string().min(1).max(128),
    documentId: z.string().trim().max(128).nullable().optional(),
    nodeId: z.string().trim().max(128).nullable().optional(),
    kind: ResearchAnnotationKindSchema.default('note'),
    locator: z.string().trim().max(200).nullable().optional(),
    quoteText: z.string().trim().max(8000).nullable().optional(),
    noteText: z.string().trim().min(1).max(8000),
  })
  .strict();

export const ResearchDeleteAnnotationPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    annotationId: z.string().min(1).max(128),
  })
  .strict();

export const ResearchGenerateBibliographyPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    style: CitationStyleSchema.default('apa'),
  })
  .strict();

export const ReviewListForDocumentPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128).optional(),
  })
  .strict();

export const ReviewCreateThreadPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    anchorNodeId: z.string().trim().max(128).nullable().optional(),
    anchorQuote: z.string().trim().max(1000).nullable().optional(),
    authorName: z.string().trim().min(1).max(120).default('Author'),
    body: z.string().trim().min(1).max(8000),
  })
  .strict();

export const ReviewAddCommentPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    threadId: z.string().min(1).max(128),
    authorName: z.string().trim().min(1).max(120).default('Author'),
    body: z.string().trim().min(1).max(8000),
  })
  .strict();

export const ReviewSetThreadStatusPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    threadId: z.string().min(1).max(128),
    status: z.enum(['open', 'resolved']),
  })
  .strict();

export const ReviewCreateSuggestionPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    targetNodeId: z.string().trim().max(128).nullable().optional(),
    originalText: z.string().min(1).max(4000),
    proposedText: z.string().max(4000),
    authorName: z.string().trim().min(1).max(120).default('Editor'),
  })
  .strict();

export const ReviewResolveSuggestionPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    suggestionId: z.string().min(1).max(128),
    action: z.enum(['accept', 'reject', 'withdraw']),
  })
  .strict();

export const ReviewListGatesPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const ReviewSetGateStagePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    editionProfileId: z.string().trim().max(128).nullable().optional(),
    stage: EditorialGateStageSchema,
    approvedBy: z.string().trim().max(120).nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

// ============================================================================
// Stage P2: BibTeX/RIS/DOI Import + Project Codex Contracts
// ============================================================================

export const ResearchImportFormatSchema = z.enum(['bibtex', 'ris', 'doi']);
export type ResearchImportFormat = z.infer<typeof ResearchImportFormatSchema>;

export const ResearchImportTextPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    format: ResearchImportFormatSchema,
    rawText: z.string().trim().min(1).max(200_000),
  })
  .strict();

export const ResearchImportTextResultSchema = z.object({
  importedCount: z.number().int().nonnegative(),
  skippedDuplicates: z.number().int().nonnegative(),
  sources: z.array(ResearchSourceSchema),
});
export type ResearchImportTextResult = z.infer<typeof ResearchImportTextResultSchema>;

export const CodexEntryKindSchema = z.enum(['character', 'location', 'term']);
export type CodexEntryKind = z.infer<typeof CodexEntryKindSchema>;

export const CodexEntrySchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  kind: CodexEntryKindSchema,
  name: z.string().min(1).max(160),
  aliases: z.array(z.string().min(1).max(120)).max(24),
  summary: z.string().max(1000),
  notes: z.string().max(8000),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CodexEntry = z.infer<typeof CodexEntrySchema>;

export const CodexListPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    kind: CodexEntryKindSchema.optional(),
  })
  .strict();

export const CodexUpsertPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    id: z.string().min(1).max(128).optional(),
    kind: CodexEntryKindSchema,
    name: z.string().trim().min(1).max(160),
    aliases: z.array(z.string().trim().min(1).max(120)).max(24).default([]),
    summary: z.string().trim().max(1000).default(''),
    notes: z.string().trim().max(8000).default(''),
  })
  .strict();

export const CodexDeletePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    entryId: z.string().min(1).max(128),
  })
  .strict();
