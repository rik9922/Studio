import { z } from 'zod';
import {
  CompatibilityModeSchema,
  DocumentTypeSchema,
  type ErrorPayloadSchema,
  IPC_SCHEMA_VERSION,
  PROJECT_FORMAT_NAME,
  ProjectTypeSchema,
  SectionKindSchema,
  StarterStructureSchema,
} from './constants.js';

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
  activeNavSection: z.enum(['documents', 'overview', 'package']).default('documents'),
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
  theme: ThemePreferenceSchema.default('light'),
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
});
export type SectionSummary = z.infer<typeof SectionSummarySchema>;

export const DocumentSummarySchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string().min(1).max(200),
  documentType: DocumentTypeSchema,
  language: z.string().min(2).max(32),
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
    'WorkspaceLayoutSaved',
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
    title: z.string().trim().min(1, 'Document title is required').max(200),
    language: z.string().trim().min(2).max(32).optional(),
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
  'workspace.runEnvironmentCheck': EmptyPayloadSchema,
  'project.create': ProjectCreatePayloadSchema,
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
  'document.delete': DocumentDeletePayloadSchema,
  'document.createSection': SectionCreatePayloadSchema,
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
  'workspace.runEnvironmentCheck': EnvironmentCheck;
  'project.create': OpenedProject;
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
  'document.delete': { deleted: boolean };
  'document.createSection': SectionSummary;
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
}
