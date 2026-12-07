import { z } from 'zod';
import {
  CompatibilityModeSchema,
  DocumentStatusSchema,
  DocumentTypeSchema,
  type ErrorPayloadSchema,
  IPC_SCHEMA_VERSION,
  PROJECT_FORMAT_NAME,
  ProjectTypeSchema,
  SectionKindSchema,
  StarterStructureSchema,
} from './constants.js';
import {
  EditionProfileConfigSchema,
  EditionTargetSchema,
  ManuscriptDocumentSchema,
  RevisionSourceSchema,
  type ArchiveExportResult,
  type AssetAuditReport,
  type AssetRecord,
  type BackupResult,
  type DocumentContentResult,
  type EditionProfile,
  type ExportJobRecord,
  type ImportJobRecord,
  type PagePreviewResult,
  type PickFileResult,
  type PickSavePathResult,
  type PreflightReport,
  type RevisionCompareResult,
  type RevisionSummary,
  type SearchHit,
} from './manuscript-schemas.js';
import {
  type BibliographyResult,
  type CitationPreflightReport,
  type CodexEntry,
  CodexDeletePayloadSchema,
  CodexListPayloadSchema,
  CodexUpsertPayloadSchema,
  type DuplicateSourceGroup,
  type EditorialGate,
  ResearchCreateAnnotationPayloadSchema,
  ResearchCreateSourcePayloadSchema,
  ResearchDeleteAnnotationPayloadSchema,
  ResearchDeleteSourcePayloadSchema,
  ResearchGenerateBibliographyPayloadSchema,
  ResearchImportTextPayloadSchema,
  type ResearchImportTextResult,
  ResearchListAnnotationsPayloadSchema,
  ResearchProjectPayloadSchema,
  ResearchUpdateSourcePayloadSchema,
  type ResearchAnnotation,
  type ResearchSource,
  ReviewAddCommentPayloadSchema,
  ReviewCreateSuggestionPayloadSchema,
  ReviewCreateThreadPayloadSchema,
  ReviewListForDocumentPayloadSchema,
  ReviewListGatesPayloadSchema,
  ReviewResolveSuggestionPayloadSchema,
  ReviewSetGateStagePayloadSchema,
  ReviewSetThreadStatusPayloadSchema,
  type ReviewSuggestion,
  type ReviewThread,
} from './research-review-schemas.js';
import {
  CompositionApplyMasterPayloadSchema,
  CompositionCreatePagePayloadSchema,
  CompositionDeleteMasterPayloadSchema,
  CompositionDeletePagePayloadSchema,
  CompositionExportPdfPayloadSchema,
  CompositionListMastersPayloadSchema,
  CompositionListPagesPayloadSchema,
  type CompositionMasterPage,
  type CompositionPage,
  CompositionPreflightPayloadSchema,
  type CompositionPreflightReport,
  CompositionSaveFramesPayloadSchema,
  CompositionSaveMasterPayloadSchema,
  CompositionUpdatePagePayloadSchema,
} from './composition-schemas.js';
import {
  type ExtensionExecutionResult,
  type ExtensionInspectionResult,
  ExtensionsExecutePayloadSchema,
  ExtensionsInspectPayloadSchema,
  ExtensionsInstallLocalPayloadSchema,
  ExtensionsSetEnabledPayloadSchema,
  ExtensionsUninstallPayloadSchema,
  type InstalledExtensionRecord,
  Preview3DSaveMockupPayloadSchema,
  Preview3DSaveVideoPayloadSchema,
  type SyncConfig,
  SyncConfigurePayloadSchema,
  type SyncConflictRecord,
  SyncExportAuditLogPayloadSchema,
  SyncProjectPayloadSchema,
  SyncResolveConflictPayloadSchema,
  type SyncRunResult,
} from './extensions-sync-schemas.js';
import {
  AiCancelJobPayloadSchema,
  AiCaptureUrlPayloadSchema,
  AiDeleteApiKeyPayloadSchema,
  AiEmbedResearchPayloadSchema,
  AiOcrImagePayloadSchema,
  type AiProviderId,
  AiRerankResearchPayloadSchema,
  AiSetApiKeyPayloadSchema,
  type AiStatusResult,
  AiSuggestRewritePayloadSchema,
  AiTranscribeAudioPayloadSchema,
  AiUpdateConfigPayloadSchema,
} from './ai-schemas.js';

const SemVerStringSchema = z
  .string()
  .regex(
    /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/,
    'Must be a valid SemVer string',
  );

const SafeRelativePathSchema = z
  .string()
  .min(1)
  .max(512)
  .refine((val) => !val.includes('\0'), 'Path must not contain null bytes');

/**
 * Unified Project Manifest schema combining Spec §5.2 and §37.3 compatibility fields.
 * Uses `.passthrough()` to allow compatible minor additions (§5.2).
 */
export const ProjectManifestSchema = z
  .object({
    format: z.literal(PROJECT_FORMAT_NAME),
    formatVersion: SemVerStringSchema,
    minimumReaderVersion: SemVerStringSchema.default('0.1.0'),
    createdByVersion: SemVerStringSchema.default('0.1.0'),
    lastSavedByVersion: SemVerStringSchema.default('0.1.0'),
    schemaVersion: z.number().int().positive(),
    projectId: z.string().min(1).max(128),
    title: z.string().min(1).max(200),
    subtitle: z.string().max(300).optional(),
    author: z.string().max(200).optional(),
    language: z.string().min(2).max(32).default('en'),
    description: z.string().max(2000).optional(),
    projectType: ProjectTypeSchema,
    intendedOutput: z.string().max(120).optional(),
    coverAssetId: z.string().min(1).max(128).nullable().optional(),
    wordGoal: z.number().int().min(0).max(2000000).optional(),
    archived: z.boolean().default(false),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    application: z.object({
      name: z.string().min(1).max(120),
      version: SemVerStringSchema,
    }),
    database: z.object({
      path: SafeRelativePathSchema,
      schemaVersion: z.number().int().positive(),
    }),
    assetStore: z.object({
      path: SafeRelativePathSchema,
      algorithm: z.literal('sha256'),
    }),
    features: z.array(z.string().min(1).max(64)).default([]),
  })
  .passthrough();

export type ProjectManifest = z.infer<typeof ProjectManifestSchema>;

export const WorkspaceLayoutSchema = z.object({
  leftPanelOpen: z.boolean().default(true),
  leftPanelWidth: z.number().int().min(180).max(520).default(260),
  rightPanelOpen: z.boolean().default(true),
  rightPanelWidth: z.number().int().min(220).max(520).default(290),
  focusMode: z.boolean().default(false),
  activeNavSection: z
    .enum([
      'documents',
      'overview',
      'package',
      'assets',
      'search',
      'import',
      'publish',
      'composition',
      'preview3d',
      'research',
      'review',
      'extensions',
      'sync',
    ])
    .default('documents'),
  openTabIds: z.array(z.string().min(1).max(128)).max(32).default([]),
  activeTabId: z.string().min(1).max(128).nullable().default(null),
});
export type WorkspaceLayout = z.infer<typeof WorkspaceLayoutSchema>;

export const ThemePreferenceSchema = z.enum(['light', 'dark', 'system']);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;

export const WorkspacePreferencesSchema = z.object({
  setupComplete: z.boolean().default(false),
  tourCompleted: z.boolean().default(false),
  defaultWorkspacePath: z.string().min(1).max(1024),
  theme: ThemePreferenceSchema.default('dark'),
  highContrast: z.boolean().default(false),
  reducedMotion: z.boolean().default(false),
  actorId: z.string().min(1).max(128),
});
export type WorkspacePreferences = z.infer<typeof WorkspacePreferencesSchema>;

export const RecentProjectEntrySchema = z.object({
  projectId: z.string().min(1),
  title: z.string().min(1),
  projectType: ProjectTypeSchema,
  packagePath: z.string().min(1),
  archived: z.boolean(),
  documentCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  lastOpenedAt: z.string().datetime(),
  existsOnDisk: z.boolean(),
  subtitle: z.string().optional(),
  author: z.string().optional(),
  coverDataUrl: z.string().optional(),
});
export type RecentProjectEntry = z.infer<typeof RecentProjectEntrySchema>;

export const EnvironmentCheckSchema = z.object({
  checkedAt: z.string().datetime(),
  appVersion: z.string(),
  platform: z.string(),
  arch: z.string(),
  nodeVersion: z.string(),
  sqliteVersion: z.string(),
  workspacePath: z.string(),
  storageWritable: z.boolean(),
  availableDiskBytes: z.number().nonnegative().nullable(),
  offlineReady: z.boolean(),
  warnings: z.array(z.string()),
});
export type EnvironmentCheck = z.infer<typeof EnvironmentCheckSchema>;

export const SectionSummarySchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1),
  parentId: z.string().nullable(),
  position: z.number().int().nonnegative(),
  title: z.string().min(1).max(200),
  kind: SectionKindSchema,
  synopsis: z.string().max(1000).default(''),
});
export type SectionSummary = z.infer<typeof SectionSummarySchema>;

export const DocumentSummarySchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string().min(1).max(200),
  documentType: DocumentTypeSchema,
  status: DocumentStatusSchema.default('draft'),
  synopsis: z.string().max(1000).default(''),
  excerpt: z.string().max(300).default(''),
  wordCount: z.number().int().nonnegative().default(0),
  sortOrder: z.number().int().nonnegative().default(0),
  language: z.string().min(2).max(32),
  wordGoal: z.number().int().min(0).max(500000).default(1500),
  schemaVersion: z.number().int().positive(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  sections: z.array(SectionSummarySchema),
});
export type DocumentSummary = z.infer<typeof DocumentSummarySchema>;

export const PackageIntegrityReportSchema = z.object({
  checkedAt: z.string().datetime(),
  valid: z.boolean(),
  compatibilityMode: CompatibilityModeSchema,
  manifestValid: z.boolean(),
  databaseIntegrityOk: z.boolean(),
  requiredDirectoriesPresent: z.boolean(),
  missingDirectories: z.array(z.string()),
  warnings: z.array(z.string()),
});
export type PackageIntegrityReport = z.infer<typeof PackageIntegrityReportSchema>;

export const OpenedProjectSchema = z.object({
  manifest: ProjectManifestSchema,
  packagePath: z.string().min(1),
  compatibilityMode: CompatibilityModeSchema,
  readOnly: z.boolean(),
  documents: z.array(DocumentSummarySchema),
  integrity: PackageIntegrityReportSchema,
});
export type OpenedProject = z.infer<typeof OpenedProjectSchema>;

export const DiagnosticsSummarySchema = z.object({
  generatedAt: z.string().datetime(),
  appVersion: z.string(),
  platform: z.string(),
  arch: z.string(),
  logDirectory: z.string(),
  recentEvents: z.array(
    z.object({
      timestamp: z.string(),
      level: z.enum(['info', 'warn', 'error']),
      event: z.string(),
      correlationId: z.string().optional(),
    }),
  ),
});
export type DiagnosticsSummary = z.infer<typeof DiagnosticsSummarySchema>;

// ============================================================================
// IPC Command Request & Response Envelopes (Spec §36.1)
// ============================================================================

export const CommandRequestEnvelopeSchema = z.object({
  requestId: z.string().min(1).max(128),
  command: z.string().min(1).max(128),
  schemaVersion: z.literal(IPC_SCHEMA_VERSION),
  payload: z.unknown(),
  projectId: z.string().min(1).max(128).optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
});
export type CommandRequestEnvelope = z.infer<typeof CommandRequestEnvelopeSchema>;

export interface CommandRequest<C extends CommandName = CommandName> {
  requestId: string;
  command: C;
  schemaVersion: typeof IPC_SCHEMA_VERSION;
  payload: CommandPayloadMap[C];
  projectId?: string;
  expectedRevision?: number;
}

export interface CommandSuccess<T = unknown> {
  requestId: string;
  ok: true;
  result: T;
  revision?: number;
  correlationId: string;
}

export interface CommandFailure {
  requestId: string;
  ok: false;
  error: z.infer<typeof ErrorPayloadSchema>;
  correlationId: string;
}

export type CommandResponse<T = unknown> = CommandSuccess<T> | CommandFailure;

export const DomainEventSchema = z.object({
  eventId: z.string().min(1),
  type: z.enum([
    'ProjectCreated',
    'ProjectOpened',
    'ProjectClosed',
    'ProjectRenamed',
    'ProjectDuplicated',
    'ProjectArchived',
    'DocumentCreated',
    'DocumentUpdated',
    'DocumentDeleted',
    'DocumentContentSaved',
    'RevisionCreated',
    'RevisionRestored',
    'AssetImported',
    'AssetDeleted',
    'BackupCreated',
    'ArchiveExported',
    'ProjectImported',
    'EditionProfileSaved',
    'ExportCompleted',
    'WorkspaceLayoutSaved',
    'ResearchUpdated',
    'ReviewUpdated',
    'CompositionUpdated',
    'ExtensionUpdated',
    'SyncUpdated',
    'MenuAction',
  ]),
  aggregateId: z.string().min(1),
  aggregateRevision: z.number().int().nonnegative(),
  timestamp: z.string().datetime(),
  schemaVersion: z.literal(IPC_SCHEMA_VERSION),
  correlationId: z.string().min(1),
  payload: z.record(z.unknown()),
});
export type DomainEvent = z.infer<typeof DomainEventSchema>;

// ============================================================================
// Allowlisted IPC Command Payloads (M1 / Stage 1)
// ============================================================================

export const EmptyPayloadSchema = z.object({}).strict();

export const WorkspaceCompleteSetupPayloadSchema = z
  .object({
    defaultWorkspacePath: z.string().min(1).max(1024),
    tourCompleted: z.boolean().default(false),
  })
  .strict();

export const WorkspaceUpdatePreferencesPayloadSchema = z
  .object({
    defaultWorkspacePath: z.string().min(1).max(1024).optional(),
    theme: ThemePreferenceSchema.optional(),
    highContrast: z.boolean().optional(),
    reducedMotion: z.boolean().optional(),
    tourCompleted: z.boolean().optional(),
  })
  .strict();

export const WorkspaceSaveLayoutPayloadSchema = WorkspaceLayoutSchema.partial().strict();

export const WorkspaceRemoveRecentPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const WorkspacePickDirectoryPayloadSchema = z
  .object({
    title: z.string().min(1).max(120).optional(),
    defaultPath: z.string().min(1).max(1024).optional(),
  })
  .strict();

export const ProjectCreatePayloadSchema = z
  .object({
    title: z.string().trim().min(1, 'Project title is required').max(200),
    subtitle: z.string().trim().max(300).optional(),
    author: z.string().trim().max(200).optional(),
    language: z.string().trim().min(2).max(32).default('en'),
    description: z.string().trim().max(2000).optional(),
    projectType: ProjectTypeSchema.default('book'),
    intendedOutput: z.string().trim().max(120).optional(),
    starterStructure: StarterStructureSchema.default('book-starter'),
    parentDirectory: z.string().min(1).max(1024).optional(),
    idempotencyKey: z.string().min(1).max(128).optional(),
  })
  .strict();

export const ProjectOpenPayloadSchema = z
  .object({
    projectPath: z.string().min(1).max(1024).optional(),
    projectId: z.string().min(1).max(128).optional(),
  })
  .strict()
  .refine((val) => Boolean(val.projectPath || val.projectId), {
    message: 'Either projectPath or projectId must be provided',
  });

export const ProjectClosePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const ProjectRenamePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    title: z.string().trim().min(1, 'Project title is required').max(200),
  })
  .strict();

export const ProjectUpdateMetadataPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    title: z.string().trim().min(1).max(200).optional(),
    subtitle: z.string().trim().max(300).optional(),
    author: z.string().trim().max(200).optional(),
    language: z.string().trim().min(2).max(32).optional(),
    description: z.string().trim().max(2000).optional(),
    intendedOutput: z.string().trim().max(120).optional(),
    coverAssetId: z.string().min(1).max(128).nullable().optional(),
    wordGoal: z.number().int().min(0).max(2000000).optional(),
  })
  .strict();

export const ProjectDuplicatePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    newTitle: z.string().trim().min(1).max(200).optional(),
    destinationParentDirectory: z.string().min(1).max(1024).optional(),
  })
  .strict();

export const ProjectArchivePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    archived: z.boolean(),
  })
  .strict();

export const ProjectInspectPayloadSchema = z
  .object({
    projectPath: z.string().min(1).max(1024),
  })
  .strict();

export const DocumentCreatePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    title: z.string().trim().min(1, 'Document title is required').max(200),
    documentType: DocumentTypeSchema.default('manuscript'),
    language: z.string().trim().min(2).max(32).default('en'),
  })
  .strict();

export const DocumentListPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const DocumentRenamePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    title: z.string().trim().min(1, 'Document title is required').max(200).optional(),
    documentType: DocumentTypeSchema.optional(),
    status: DocumentStatusSchema.optional(),
    synopsis: z.string().max(1000).optional(),
    sortOrder: z.number().int().min(0).max(10000).optional(),
    language: z.string().trim().min(2).max(32).optional(),
    wordGoal: z.number().int().min(0).max(500000).optional(),
  })
  .strict();

export const DocumentReorderPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    orderedDocumentIds: z.array(z.string().min(1).max(128)).min(1).max(500),
  })
  .strict();

export const WritingDailyEntrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  wordsWritten: z.number().int().nonnegative(),
});
export type WritingDailyEntry = z.infer<typeof WritingDailyEntrySchema>;

export const WritingRitualsStateSchema = z.object({
  dailyGoalWords: z.number().int().min(50).max(50000).default(500),
  sprintDurationMinutes: z.number().int().min(1).max(180).default(25),
  sprintEndsAt: z.string().datetime().nullable().default(null),
  sprintRemainingSeconds: z.number().int().nonnegative().nullable().default(null),
  history: z.array(WritingDailyEntrySchema).max(90).default([]),
});
export type WritingRitualsState = z.infer<typeof WritingRitualsStateSchema>;

export const WorkspaceUpdateWritingRitualsPayloadSchema = z
  .object({
    dailyGoalWords: z.number().int().min(50).max(50000).optional(),
    sprintDurationMinutes: z.number().int().min(1).max(180).optional(),
    sprintEndsAt: z.string().datetime().nullable().optional(),
    sprintRemainingSeconds: z.number().int().nonnegative().nullable().optional(),
    addWordsDelta: z.number().int().min(0).max(100000).optional(),
  })
  .strict();

export const DocumentDeletePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
  })
  .strict();

export const SectionCreatePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    title: z.string().trim().min(1, 'Section title is required').max(200),
    kind: SectionKindSchema.default('chapter'),
  })
  .strict();

export const SectionUpdatePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    sectionId: z.string().min(1).max(128),
    title: z.string().trim().min(1).max(200).optional(),
    kind: SectionKindSchema.optional(),
    synopsis: z.string().max(1000).optional(),
    moveDirection: z.enum(['up', 'down']).optional(),
    targetPosition: z.number().int().min(0).optional(),
  })
  .strict();

export const SectionDeletePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    sectionId: z.string().min(1).max(128),
  })
  .strict();

export const WorkspacePickFilePayloadSchema = z
  .object({
    title: z.string().min(1).max(120).optional(),
    defaultPath: z.string().min(1).max(1024).optional(),
    filters: z
      .array(
        z.object({
          name: z.string().min(1).max(80),
          extensions: z.array(z.string().min(1).max(20)).min(1),
        }),
      )
      .optional(),
  })
  .strict();

export const WorkspacePickSavePathPayloadSchema = z
  .object({
    title: z.string().min(1).max(120).optional(),
    defaultPath: z.string().min(1).max(1024).optional(),
    filters: z
      .array(
        z.object({
          name: z.string().min(1).max(80),
          extensions: z.array(z.string().min(1).max(20)).min(1),
        }),
      )
      .optional(),
  })
  .strict();

export const DocumentGetContentPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
  })
  .strict();

export const DocumentSaveContentPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    document: ManuscriptDocumentSchema,
    createRevision: z.boolean().optional(),
    revisionSource: RevisionSourceSchema.optional(),
  })
  .strict();

export const DocumentSearchPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    query: z.string().trim().min(1).max(500),
    limit: z.number().int().min(1).max(100).default(30),
  })
  .strict();

export const RevisionListPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
  })
  .strict();

export const RevisionCreatePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    source: RevisionSourceSchema.default('manual'),
  })
  .strict();

export const RevisionRestorePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    revisionId: z.string().min(1).max(128),
  })
  .strict();

export const AssetListPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const AssetImportPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    sourcePath: z.string().min(1).max(2048),
  })
  .strict();

export const AssetReadDataUrlPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    assetId: z.string().min(1).max(128),
  })
  .strict();

export const AssetAuditPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const AssetDeletePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    assetId: z.string().min(1).max(128),
    force: z.boolean().optional(),
  })
  .strict();

export const BackupCreatePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    destinationPath: z.string().min(1).max(2048).optional(),
  })
  .strict();

export const BackupExportArchivePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    destinationPath: z.string().min(1).max(2048).optional(),
  })
  .strict();

export const BackupRestoreArchivePayloadSchema = z
  .object({
    archivePath: z.string().min(1).max(2048),
    destinationParentDirectory: z.string().min(1).max(2048).optional(),
    newTitle: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const ImportFilePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    sourcePath: z.string().min(1).max(2048),
    title: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const ImportListJobsPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const EditionListPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const EditionCreatePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(120),
    target: EditionTargetSchema.default('both'),
    config: EditionProfileConfigSchema.partial().default({}),
  })
  .strict();

export const EditionUpdatePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    profileId: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(120).optional(),
    target: EditionTargetSchema.optional(),
    config: EditionProfileConfigSchema.partial().optional(),
  })
  .strict();

export const EditionDeletePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    profileId: z.string().min(1).max(128),
  })
  .strict();

export const PublishPreflightPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    editionProfileId: z.string().min(1).max(128),
    compileAllDocuments: z.boolean().optional(),
  })
  .strict();

export const PublishPreviewPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    editionProfileId: z.string().min(1).max(128),
    compileAllDocuments: z.boolean().optional(),
  })
  .strict();

export const PublishExportPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    editionProfileId: z.string().min(1).max(128),
    outputPath: z.string().min(1).max(2048).optional(),
    compileAllDocuments: z.boolean().optional(),
  })
  .strict();

export const PublishListJobsPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const COMMAND_PAYLOAD_SCHEMAS = {
  'workspace.getState': EmptyPayloadSchema,
  'workspace.completeSetup': WorkspaceCompleteSetupPayloadSchema,
  'workspace.resetSetup': EmptyPayloadSchema,
  'workspace.updatePreferences': WorkspaceUpdatePreferencesPayloadSchema,
  'workspace.saveLayout': WorkspaceSaveLayoutPayloadSchema,
  'workspace.resetLayout': EmptyPayloadSchema,
  'workspace.listRecents': EmptyPayloadSchema,
  'workspace.removeRecent': WorkspaceRemoveRecentPayloadSchema,
  'workspace.pickDirectory': WorkspacePickDirectoryPayloadSchema,
  'workspace.pickFile': WorkspacePickFilePayloadSchema,
  'workspace.pickSavePath': WorkspacePickSavePathPayloadSchema,
  'workspace.runEnvironmentCheck': EmptyPayloadSchema,
  'workspace.getWritingRituals': EmptyPayloadSchema,
  'workspace.updateWritingRituals': WorkspaceUpdateWritingRitualsPayloadSchema,
  'project.create': ProjectCreatePayloadSchema,
  'project.createDemo': EmptyPayloadSchema,
  'project.open': ProjectOpenPayloadSchema,
  'project.close': ProjectClosePayloadSchema,
  'project.rename': ProjectRenamePayloadSchema,
  'project.updateMetadata': ProjectUpdateMetadataPayloadSchema,
  'project.duplicate': ProjectDuplicatePayloadSchema,
  'project.archive': ProjectArchivePayloadSchema,
  'project.inspect': ProjectInspectPayloadSchema,
  'document.create': DocumentCreatePayloadSchema,
  'document.list': DocumentListPayloadSchema,
  'document.rename': DocumentRenamePayloadSchema,
  'document.reorder': DocumentReorderPayloadSchema,
  'document.delete': DocumentDeletePayloadSchema,
  'document.createSection': SectionCreatePayloadSchema,
  'document.updateSection': SectionUpdatePayloadSchema,
  'document.deleteSection': SectionDeletePayloadSchema,
  'document.getContent': DocumentGetContentPayloadSchema,
  'document.saveContent': DocumentSaveContentPayloadSchema,
  'document.search': DocumentSearchPayloadSchema,
  'revision.list': RevisionListPayloadSchema,
  'revision.create': RevisionCreatePayloadSchema,
  'revision.restore': RevisionRestorePayloadSchema,
  'revision.compare': RevisionRestorePayloadSchema,
  'asset.list': AssetListPayloadSchema,
  'asset.import': AssetImportPayloadSchema,
  'asset.readDataUrl': AssetReadDataUrlPayloadSchema,
  'asset.audit': AssetAuditPayloadSchema,
  'asset.delete': AssetDeletePayloadSchema,
  'backup.create': BackupCreatePayloadSchema,
  'backup.exportArchive': BackupExportArchivePayloadSchema,
  'backup.restoreArchive': BackupRestoreArchivePayloadSchema,
  'import.markdown': ImportFilePayloadSchema,
  'import.docx': ImportFilePayloadSchema,
  'import.listJobs': ImportListJobsPayloadSchema,
  'edition.list': EditionListPayloadSchema,
  'edition.create': EditionCreatePayloadSchema,
  'edition.update': EditionUpdatePayloadSchema,
  'edition.delete': EditionDeletePayloadSchema,
  'publish.preflight': PublishPreflightPayloadSchema,
  'publish.preview': PublishPreviewPayloadSchema,
  'publish.exportPdf': PublishExportPayloadSchema,
  'publish.exportEpub': PublishExportPayloadSchema,
  'publish.exportHtml': PublishExportPayloadSchema,
  'publish.exportMarkdown': PublishExportPayloadSchema,
  'publish.exportDocx': PublishExportPayloadSchema,
  'publish.listJobs': PublishListJobsPayloadSchema,
  'composition.listPages': CompositionListPagesPayloadSchema,
  'composition.createPage': CompositionCreatePagePayloadSchema,
  'composition.updatePage': CompositionUpdatePagePayloadSchema,
  'composition.deletePage': CompositionDeletePagePayloadSchema,
  'composition.saveFrames': CompositionSaveFramesPayloadSchema,
  'composition.preflight': CompositionPreflightPayloadSchema,
  'composition.exportPdf': CompositionExportPdfPayloadSchema,
  'composition.listMasters': CompositionListMastersPayloadSchema,
  'composition.saveMaster': CompositionSaveMasterPayloadSchema,
  'composition.applyMaster': CompositionApplyMasterPayloadSchema,
  'composition.deleteMaster': CompositionDeleteMasterPayloadSchema,
  'research.listSources': ResearchProjectPayloadSchema,
  'research.createSource': ResearchCreateSourcePayloadSchema,
  'research.updateSource': ResearchUpdateSourcePayloadSchema,
  'research.deleteSource': ResearchDeleteSourcePayloadSchema,
  'research.listAnnotations': ResearchListAnnotationsPayloadSchema,
  'research.createAnnotation': ResearchCreateAnnotationPayloadSchema,
  'research.deleteAnnotation': ResearchDeleteAnnotationPayloadSchema,
  'research.detectDuplicates': ResearchProjectPayloadSchema,
  'research.generateBibliography': ResearchGenerateBibliographyPayloadSchema,
  'research.preflight': ResearchProjectPayloadSchema,
  'research.importText': ResearchImportTextPayloadSchema,
  'codex.list': CodexListPayloadSchema,
  'codex.upsert': CodexUpsertPayloadSchema,
  'codex.delete': CodexDeletePayloadSchema,
  'review.listThreads': ReviewListForDocumentPayloadSchema,
  'review.createThread': ReviewCreateThreadPayloadSchema,
  'review.addComment': ReviewAddCommentPayloadSchema,
  'review.setThreadStatus': ReviewSetThreadStatusPayloadSchema,
  'review.listSuggestions': ReviewListForDocumentPayloadSchema,
  'review.createSuggestion': ReviewCreateSuggestionPayloadSchema,
  'review.resolveSuggestion': ReviewResolveSuggestionPayloadSchema,
  'review.listGates': ReviewListGatesPayloadSchema,
  'review.setGateStage': ReviewSetGateStagePayloadSchema,
  'extensions.list': EmptyPayloadSchema,
  'extensions.inspectPackage': ExtensionsInspectPayloadSchema,
  'extensions.installLocal': ExtensionsInstallLocalPayloadSchema,
  'extensions.setEnabled': ExtensionsSetEnabledPayloadSchema,
  'extensions.uninstall': ExtensionsUninstallPayloadSchema,
  'extensions.execute': ExtensionsExecutePayloadSchema,
  'sync.getStatus': SyncProjectPayloadSchema,
  'sync.configure': SyncConfigurePayloadSchema,
  'sync.runNow': SyncProjectPayloadSchema,
  'sync.listConflicts': SyncProjectPayloadSchema,
  'sync.resolveConflict': SyncResolveConflictPayloadSchema,
  'sync.exportAuditLog': SyncExportAuditLogPayloadSchema,
  'preview3d.saveMockup': Preview3DSaveMockupPayloadSchema,
  'preview3d.saveVideo': Preview3DSaveVideoPayloadSchema,
  'ai.getStatus': EmptyPayloadSchema,
  'ai.updateConfig': AiUpdateConfigPayloadSchema,
  'ai.setApiKey': AiSetApiKeyPayloadSchema,
  'ai.deleteApiKey': AiDeleteApiKeyPayloadSchema,
  'ai.suggestRewrite': AiSuggestRewritePayloadSchema,
  'ai.transcribeAudio': AiTranscribeAudioPayloadSchema,
  'ai.captureUrl': AiCaptureUrlPayloadSchema,
  'ai.ocrImage': AiOcrImagePayloadSchema,
  'ai.rerankResearch': AiRerankResearchPayloadSchema,
  'ai.embedResearch': AiEmbedResearchPayloadSchema,
  'ai.cancelJob': AiCancelJobPayloadSchema,
  'diagnostics.getSummary': EmptyPayloadSchema,
} as const;

export type CommandName = keyof typeof COMMAND_PAYLOAD_SCHEMAS;

export const ALLOWLISTED_COMMANDS = Object.keys(COMMAND_PAYLOAD_SCHEMAS) as CommandName[];

export type CommandPayloadMap = {
  [K in CommandName]: z.infer<(typeof COMMAND_PAYLOAD_SCHEMAS)[K]>;
};

export interface WorkspaceStateResult {
  preferences: WorkspacePreferences;
  layout: WorkspaceLayout;
  recents: RecentProjectEntry[];
  environmentCheck: EnvironmentCheck;
}

export interface PickDirectoryResult {
  cancelled: boolean;
  path: string | null;
}

export interface CommandResultMap {
  'workspace.getState': WorkspaceStateResult;
  'workspace.completeSetup': WorkspacePreferences;
  'workspace.resetSetup': WorkspacePreferences;
  'workspace.updatePreferences': WorkspacePreferences;
  'workspace.saveLayout': WorkspaceLayout;
  'workspace.resetLayout': WorkspaceLayout;
  'workspace.listRecents': RecentProjectEntry[];
  'workspace.removeRecent': { removed: boolean };
  'workspace.pickDirectory': PickDirectoryResult;
  'workspace.pickFile': PickFileResult;
  'workspace.pickSavePath': PickSavePathResult;
  'workspace.runEnvironmentCheck': EnvironmentCheck;
  'workspace.getWritingRituals': WritingRitualsState;
  'workspace.updateWritingRituals': WritingRitualsState;
  'project.create': OpenedProject;
  'project.createDemo': OpenedProject;
  'project.open': OpenedProject;
  'project.close': { closed: boolean };
  'project.rename': OpenedProject;
  'project.updateMetadata': OpenedProject;
  'project.duplicate': RecentProjectEntry;
  'project.archive': RecentProjectEntry;
  'project.inspect': {
    manifest: ProjectManifest;
    packagePath: string;
    integrity: PackageIntegrityReport;
  };
  'document.create': DocumentSummary;
  'document.list': DocumentSummary[];
  'document.rename': DocumentSummary;
  'document.reorder': DocumentSummary[];
  'document.delete': { deleted: boolean };
  'document.createSection': SectionSummary;
  'document.updateSection': SectionSummary[];
  'document.deleteSection': { deleted: boolean };
  'document.getContent': DocumentContentResult;
  'document.saveContent': DocumentContentResult;
  'document.search': SearchHit[];
  'revision.list': RevisionSummary[];
  'revision.create': RevisionSummary;
  'revision.restore': DocumentContentResult;
  'revision.compare': RevisionCompareResult;
  'asset.list': AssetRecord[];
  'asset.import': AssetRecord;
  'asset.readDataUrl': { dataUrl: string; mimeType: string };
  'asset.audit': AssetAuditReport;
  'asset.delete': { deleted: boolean };
  'backup.create': BackupResult;
  'backup.exportArchive': ArchiveExportResult;
  'backup.restoreArchive': OpenedProject;
  'import.markdown': { job: ImportJobRecord; document: DocumentSummary };
  'import.docx': { job: ImportJobRecord; document: DocumentSummary };
  'import.listJobs': ImportJobRecord[];
  'edition.list': EditionProfile[];
  'edition.create': EditionProfile;
  'edition.update': EditionProfile;
  'edition.delete': { deleted: boolean };
  'publish.preflight': PreflightReport;
  'publish.preview': PagePreviewResult;
  'publish.exportPdf': ExportJobRecord;
  'publish.exportEpub': ExportJobRecord;
  'publish.exportHtml': ExportJobRecord;
  'publish.exportMarkdown': ExportJobRecord;
  'publish.exportDocx': ExportJobRecord;
  'publish.listJobs': ExportJobRecord[];
  'composition.listPages': CompositionPage[];
  'composition.createPage': CompositionPage;
  'composition.updatePage': CompositionPage;
  'composition.deletePage': { deleted: boolean };
  'composition.saveFrames': CompositionPage;
  'composition.preflight': CompositionPreflightReport;
  'composition.exportPdf': ExportJobRecord;
  'composition.listMasters': CompositionMasterPage[];
  'composition.saveMaster': CompositionMasterPage;
  'composition.applyMaster': CompositionPage;
  'composition.deleteMaster': { deleted: boolean };
  'research.listSources': ResearchSource[];
  'research.createSource': ResearchSource;
  'research.updateSource': ResearchSource;
  'research.deleteSource': { deleted: boolean };
  'research.listAnnotations': ResearchAnnotation[];
  'research.createAnnotation': ResearchAnnotation;
  'research.deleteAnnotation': { deleted: boolean };
  'research.detectDuplicates': DuplicateSourceGroup[];
  'research.generateBibliography': BibliographyResult;
  'research.preflight': CitationPreflightReport;
  'research.importText': ResearchImportTextResult;
  'codex.list': CodexEntry[];
  'codex.upsert': CodexEntry;
  'codex.delete': { deleted: boolean };
  'review.listThreads': ReviewThread[];
  'review.createThread': ReviewThread;
  'review.addComment': ReviewThread;
  'review.setThreadStatus': ReviewThread;
  'review.listSuggestions': ReviewSuggestion[];
  'review.createSuggestion': ReviewSuggestion;
  'review.resolveSuggestion': {
    suggestion: ReviewSuggestion;
    updatedDocument?: DocumentContentResult;
  };
  'review.listGates': EditorialGate[];
  'review.setGateStage': EditorialGate;
  'extensions.list': InstalledExtensionRecord[];
  'extensions.inspectPackage': ExtensionInspectionResult;
  'extensions.installLocal': InstalledExtensionRecord;
  'extensions.setEnabled': InstalledExtensionRecord;
  'extensions.uninstall': { uninstalled: boolean };
  'extensions.execute': ExtensionExecutionResult;
  'sync.getStatus': SyncConfig;
  'sync.configure': SyncConfig;
  'sync.runNow': SyncRunResult;
  'sync.listConflicts': SyncConflictRecord[];
  'sync.resolveConflict': {
    conflict: SyncConflictRecord;
    updatedDocument?: DocumentContentResult;
  };
  'sync.exportAuditLog': { auditPath: string; conflictCount: number };
  'preview3d.saveMockup': { outputPath: string; byteSize: number };
  'preview3d.saveVideo': { outputPath: string; byteSize: number };
  'ai.getStatus': AiStatusResult;
  'ai.updateConfig': AiStatusResult;
  'ai.setApiKey': AiStatusResult;
  'ai.deleteApiKey': AiStatusResult;
  'ai.suggestRewrite': { suggestion: ReviewSuggestion; model: string; provider: AiProviderId };
  'ai.transcribeAudio': { text: string; model: string };
  'ai.captureUrl': { asset: AssetRecord; source?: ResearchSource; markdownPreview: string };
  'ai.ocrImage': { markdown: string; model: string };
  'ai.rerankResearch': { results: Array<{ sourceId: string; title: string; score: number }> };
  'ai.embedResearch': {
    model: string;
    results: Array<{ sourceId: string; title: string; score: number }>;
  };
  'ai.cancelJob': { cancelled: boolean };
  'diagnostics.getSummary': DiagnosticsSummary;
}

export interface StudioBridgeApi {
  invoke<C extends CommandName>(
    request: CommandRequest<C>,
  ): Promise<CommandResponse<CommandResultMap[C]>>;
  onEvent(listener: (event: DomainEvent) => void): () => void;
  getRuntimeInfo(): {
    platform: string;
    appVersion: string;
  };
  getPathForFile?: (file: unknown) => string | null;
}
