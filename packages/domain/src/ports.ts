import type {
  DiagnosticsSummary,
  DocumentSummary,
  DocumentType,
  EnvironmentCheck,
  PackageIntegrityReport,
  PickDirectoryResult,
  ProjectManifest,
  RecentProjectEntry,
  SectionKind,
  SectionSummary,
  StarterStructure,
  WorkspaceLayout,
  WorkspacePreferences,
} from '@ucs/contracts';

export interface WorkspaceRepository {
  getPreferences(): WorkspacePreferences;
  savePreferences(patch: Partial<WorkspacePreferences>): WorkspacePreferences;
  getLayout(): WorkspaceLayout;
  saveLayout(layout: WorkspaceLayout): WorkspaceLayout;
  resetLayout(): WorkspaceLayout;
  listRecents(): RecentProjectEntry[];
  getRecentById(projectId: string): RecentProjectEntry | null;
  upsertRecent(entry: Omit<RecentProjectEntry, 'existsOnDisk'>): void;
  removeRecent(projectId: string): boolean;
  getIdempotencyResult(key: string): string | null;
  saveIdempotencyResult(key: string, projectId: string): void;
  close(): void;
}

export interface ProjectDatabaseHandle {
  readonly projectId: string;
  readonly dbPath: string;
  readonly readOnly: boolean;
  getProjectMeta(): Record<string, string>;
  setProjectMeta(key: string, value: string): void;
  listDocuments(): DocumentSummary[];
  getDocument(documentId: string): DocumentSummary | null;
  createDocument(input: {
    id: string;
    projectId: string;
    title: string;
    documentType: DocumentType;
    language: string;
    nowIso: string;
  }): DocumentSummary;
  updateDocument(input: {
    documentId: string;
    title: string;
    language?: string;
    nowIso: string;
  }): DocumentSummary;
  deleteDocument(documentId: string): boolean;
  createSection(input: {
    id: string;
    documentId: string;
    parentId?: string | null;
    title: string;
    kind: SectionKind;
  }): SectionSummary;
  checkIntegrity(): { ok: boolean; details: string[] };
  rebindProjectIdentity(newProjectId: string, newTitle: string, nowIso: string): void;
  backupTo(destinationPath: string): Promise<void>;
  close(): void;
}

export interface ProjectDatabaseFactory {
  initializeProjectDatabase(
    dbPath: string,
    manifest: ProjectManifest,
    starterStructure: StarterStructure,
  ): void;
  openProjectDatabase(dbPath: string, options?: { readOnly?: boolean }): ProjectDatabaseHandle;
}

export interface ProjectPackageStore {
  createAtomicPackage(params: {
    parentDirectory: string;
    manifest: ProjectManifest;
    starterStructure: StarterStructure;
  }): Promise<{ packagePath: string; integrity: PackageIntegrityReport }>;
  readManifest(packagePath: string): Promise<ProjectManifest>;
  writeManifestAtomic(packagePath: string, manifest: ProjectManifest): Promise<void>;
  inspectPackage(packagePath: string): Promise<{
    manifest: ProjectManifest;
    packagePath: string;
    integrity: PackageIntegrityReport;
  }>;
  duplicatePackage(params: {
    sourcePackagePath: string;
    destinationParentDirectory: string;
    newManifest: ProjectManifest;
    liveDbHandle?: ProjectDatabaseHandle | null;
  }): Promise<{ packagePath: string; integrity: PackageIntegrityReport }>;
  acquireLock(packagePath: string, actorId: string): Promise<void>;
  releaseLock(packagePath: string, actorId: string): Promise<void>;
  packageExists(packagePath: string): boolean;
  resolveDatabasePath(packagePath: string, manifest: ProjectManifest): string;
}

export interface LoggerPort {
  info(event: string, meta?: Record<string, unknown>): void;
  warn(event: string, meta?: Record<string, unknown>): void;
  error(event: string, meta?: Record<string, unknown>): void;
  getDiagnosticsSummary(): DiagnosticsSummary;
}

export interface DirectoryPickerPort {
  pickDirectory(options: { title?: string; defaultPath?: string }): Promise<PickDirectoryResult>;
}

export interface EnvironmentProbePort {
  check(workspacePath: string): Promise<EnvironmentCheck>;
}
