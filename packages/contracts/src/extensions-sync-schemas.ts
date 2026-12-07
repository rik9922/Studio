import { z } from 'zod';

// ============================================================================
// M10: Extension Manager & Versioned Plugin API Contracts (ADR-011 / §31)
// ============================================================================

export const ExtensionPermissionSchema = z.enum([
  'read-manuscript',
  'write-annotations',
  'export-format',
  'ui-panel',
  'network-sync',
]);
export type ExtensionPermission = z.infer<typeof ExtensionPermissionSchema>;

export const ExtensionRiskLevelSchema = z.enum(['low', 'medium', 'high']);
export type ExtensionRiskLevel = z.infer<typeof ExtensionRiskLevelSchema>;

export const ExtensionManifestSchema = z.object({
  id: z
    .string()
    .min(2)
    .max(100)
    .regex(
      /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/,
      'Extension ID must use lowercase alphanumeric/dot/dash',
    ),
  name: z.string().trim().min(1).max(120),
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'Must be valid SemVer'),
  apiVersion: z.string().min(1).max(16),
  description: z.string().trim().min(1).max(500),
  author: z.string().trim().min(1).max(120),
  entryPoint: z.string().trim().min(1).max(200),
  permissions: z.array(ExtensionPermissionSchema).max(16).default([]),
  capabilities: z.array(z.string().trim().min(1).max(64)).max(16).default([]),
});
export type ExtensionManifest = z.infer<typeof ExtensionManifestSchema>;

export const InstalledExtensionRecordSchema = z.object({
  id: z.string().min(1),
  manifest: ExtensionManifestSchema,
  sourcePath: z.string().min(1),
  entrySha256: z.string().min(1),
  approvedPermissions: z.array(ExtensionPermissionSchema),
  enabled: z.boolean(),
  installedAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type InstalledExtensionRecord = z.infer<typeof InstalledExtensionRecordSchema>;

export const ExtensionInspectionResultSchema = z.object({
  valid: z.boolean(),
  sourcePath: z.string().min(1),
  manifest: ExtensionManifestSchema.nullable(),
  entrySha256: z.string().nullable(),
  riskLevel: ExtensionRiskLevelSchema,
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});
export type ExtensionInspectionResult = z.infer<typeof ExtensionInspectionResultSchema>;

// ============================================================================
// M11: Optional Local-First Sync & Collaboration Contracts (ADR-010 / §29)
// ============================================================================

export const SyncModeSchema = z.enum(['offline-only', 'local-folder-sync', 'remote-endpoint']);
export type SyncMode = z.infer<typeof SyncModeSchema>;

export const SyncConfigSchema = z.object({
  projectId: z.string().min(1),
  mode: SyncModeSchema.default('offline-only'),
  targetLocation: z.string().max(1024).nullable(),
  autoSyncOnSave: z.boolean().default(false),
  lastSyncedAt: z.string().datetime().nullable(),
  updatedAt: z.string().datetime(),
});
export type SyncConfig = z.infer<typeof SyncConfigSchema>;

export const SyncConflictStatusSchema = z.enum([
  'open',
  'resolved-local',
  'resolved-remote',
  'resolved-merged',
]);
export type SyncConflictStatus = z.infer<typeof SyncConflictStatusSchema>;

export const SyncConflictRecordSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  documentId: z.string().min(1),
  documentTitle: z.string().min(1),
  localPlainText: z.string(),
  remotePlainText: z.string(),
  localUpdatedAt: z.string().datetime(),
  remoteUpdatedAt: z.string().datetime(),
  remoteActor: z.string().min(1).max(120),
  status: SyncConflictStatusSchema,
  createdAt: z.string().datetime(),
  resolvedAt: z.string().datetime().nullable(),
});
export type SyncConflictRecord = z.infer<typeof SyncConflictRecordSchema>;

export const SyncRunResultSchema = z.object({
  mode: SyncModeSchema,
  syncedAt: z.string().datetime().nullable(),
  pushedDocuments: z.number().int().nonnegative(),
  pulledDocuments: z.number().int().nonnegative(),
  conflictsDetected: z.number().int().nonnegative(),
  offlineSkipped: z.boolean(),
  message: z.string(),
});
export type SyncRunResult = z.infer<typeof SyncRunResultSchema>;

// ============================================================================
// IPC Payload Schemas (Extensions & Sync)
// ============================================================================

export const ExtensionsInspectPayloadSchema = z
  .object({
    packagePath: z.string().trim().min(1).max(1024),
  })
  .strict();

export const ExtensionsInstallLocalPayloadSchema = z
  .object({
    packagePath: z.string().trim().min(1).max(1024),
    approvedPermissions: z.array(ExtensionPermissionSchema).max(16),
  })
  .strict();

export const ExtensionsSetEnabledPayloadSchema = z
  .object({
    extensionId: z.string().min(1).max(128),
    enabled: z.boolean(),
  })
  .strict();

export const ExtensionsUninstallPayloadSchema = z
  .object({
    extensionId: z.string().min(1).max(128),
  })
  .strict();

export const ExtensionsExecutePayloadSchema = z
  .object({
    extensionId: z.string().min(1).max(128),
    projectId: z.string().min(1).max(128).optional(),
  })
  .strict();

export const ExtensionExecutionResultSchema = z.object({
  ok: z.boolean(),
  output: z.string(),
  logs: z.array(z.string()),
  durationMs: z.number().nonnegative(),
  grantedPermissions: z.array(ExtensionPermissionSchema),
});
export type ExtensionExecutionResult = z.infer<typeof ExtensionExecutionResultSchema>;

export const SyncProjectPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const SyncConfigurePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    mode: SyncModeSchema,
    targetLocation: z.string().trim().max(1024).nullable().optional(),
    autoSyncOnSave: z.boolean().optional(),
  })
  .strict();

export const SyncResolveConflictPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    conflictId: z.string().min(1).max(128),
    resolution: z.enum(['keep-local', 'use-remote', 'manual-merge']),
    mergedText: z.string().max(500000).optional(),
  })
  .strict();

export const SyncExportAuditLogPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    outputPath: z.string().trim().min(1).max(1024).optional(),
  })
  .strict();

export const Preview3DSaveMockupPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    pngDataUrl: z.string().min(32).max(12_000_000),
    outputPath: z.string().trim().min(1).max(1024).optional(),
  })
  .strict();

export const Preview3DSaveVideoPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    videoDataUrl: z.string().min(24).max(32_000_000),
    outputPath: z.string().trim().min(1).max(1024).optional(),
  })
  .strict();
