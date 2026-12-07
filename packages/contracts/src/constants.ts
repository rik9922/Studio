import { z } from 'zod';

export const APP_NAME = 'Universal Creative Studio';
export const APP_VERSION = '0.1.0';
export const IPC_SCHEMA_VERSION = 1;
export const PROJECT_FORMAT_NAME = 'universal-creative-project' as const;
export const PROJECT_FORMAT_VERSION = '1.0.0' as const;
export const PROJECT_DB_SCHEMA_VERSION = 3;
export const IPC_CHANNEL_COMMAND = 'ucs:command' as const;
export const IPC_CHANNEL_EVENT = 'ucs:event' as const;

export const ERROR_CODES = [
  'PROJECT_NOT_FOUND',
  'PROJECT_LOCKED',
  'SCHEMA_UNSUPPORTED',
  'DOCUMENT_NOT_FOUND',
  'REVISION_CONFLICT',
  'ASSET_MISSING',
  'ASSET_HASH_MISMATCH',
  'IMPORT_UNSUPPORTED',
  'IMPORT_PARTIAL',
  'EXPORT_VALIDATION_FAILED',
  'STORAGE_FULL',
  'PERMISSION_DENIED',
  'OPERATION_CANCELLED',
  'VALIDATION_ERROR',
  'INTERNAL_ERROR',
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ErrorPayloadSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string().min(1).max(1000),
  retryable: z.boolean(),
  details: z.record(z.unknown()).optional(),
});
export type ErrorPayload = z.infer<typeof ErrorPayloadSchema>;

export class StudioError extends Error {
  public readonly code: ErrorCode;
  public readonly retryable: boolean;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    options?: { retryable?: boolean; details?: Record<string, unknown>; cause?: unknown },
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = 'StudioError';
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.details = options?.details;
  }

  toPayload(): ErrorPayload {
    return {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

/**
 * Exact save-state vocabulary mandated by Spec §23.3.
 */
export const SAVE_STATES = [
  'Saved',
  'Saving',
  'Offline changes pending',
  'Save failed',
  'Read-only',
] as const;

export const SaveStateSchema = z.enum(SAVE_STATES);
export type SaveState = z.infer<typeof SaveStateSchema>;

/**
 * Capability maturity labels mandated by Spec §22.5.
 */
export const MATURITY_LEVELS = ['M0', 'M1', 'M2', 'M3', 'M4', 'M5'] as const;
export type MaturityLevel = (typeof MATURITY_LEVELS)[number];

export const MATURITY_LABELS: Record<MaturityLevel, string> = {
  M0: 'M0 — Not designed',
  M1: 'M1 — Designed',
  M2: 'M2 — Prototype',
  M3: 'M3 — Functional',
  M4: 'M4 — Production-ready',
  M5: 'M5 — Maintained',
};

export const PROJECT_TYPES = [
  'book',
  'article',
  'research',
  'magazine',
  'comic',
  'general',
] as const;
export const ProjectTypeSchema = z.enum(PROJECT_TYPES);
export type ProjectType = z.infer<typeof ProjectTypeSchema>;

export const STARTER_STRUCTURES = ['book-starter', 'blank'] as const;
export const StarterStructureSchema = z.enum(STARTER_STRUCTURES);
export type StarterStructure = z.infer<typeof StarterStructureSchema>;

export const DOCUMENT_TYPES = [
  'manuscript',
  'chapter',
  'notes',
  'frontmatter',
  'backmatter',
] as const;
export const DocumentTypeSchema = z.enum(DOCUMENT_TYPES);
export type DocumentType = z.infer<typeof DocumentTypeSchema>;

export const DOCUMENT_STATUSES = ['draft', 'revise', 'final'] as const;
export const DocumentStatusSchema = z.enum(DOCUMENT_STATUSES);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const SECTION_KINDS = ['part', 'chapter', 'section', 'frontmatter', 'backmatter'] as const;
export const SectionKindSchema = z.enum(SECTION_KINDS);
export type SectionKind = z.infer<typeof SectionKindSchema>;

export const COMPATIBILITY_MODES = ['read-write', 'read-only', 'unsupported'] as const;
export const CompatibilityModeSchema = z.enum(COMPATIBILITY_MODES);
export type CompatibilityMode = z.infer<typeof CompatibilityModeSchema>;
