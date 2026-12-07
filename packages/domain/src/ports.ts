import type {
  AiConnectorConfig,
  AiProviderId,
  AssetRecord,
  CodexEntry,
  CodexEntryKind,
  CompositionFrameFontFamily,
  CompositionFrameImageFit,
  CompositionFrameTextAlign,
  CompositionFrameType,
  CompositionMasterPage,
  CompositionPage,
  DiagnosticsSummary,
  DocumentStatus,
  DocumentSummary,
  DocumentType,
  EditionProfile,
  EditionProfileConfig,
  EditionTarget,
  EditorialGate,
  EditorialGateStage,
  EnvironmentCheck,
  ExportJobRecord,
  ExportValidationReport,
  ExtensionManifest,
  ExtensionPermission,
  ImportConversionReport,
  ImportJobRecord,
  InstalledExtensionRecord,
  ManuscriptDocument,
  PackageIntegrityReport,
  PickDirectoryResult,
  PickFileResult,
  PickSavePathResult,
  ProjectManifest,
  RecentProjectEntry,
  ResearchAnnotation,
  ResearchAnnotationKind,
  ResearchSource,
  ResearchSourceType,
  ReviewSuggestion,
  ReviewSuggestionStatus,
  ReviewThread,
  RevisionSource,
  RevisionSummary,
  SearchHit,
  SectionKind,
  SectionSummary,
  StarterStructure,
  SyncConfig,
  SyncConflictRecord,
  SyncConflictStatus,
  SyncMode,
  WorkspaceLayout,
  WorkspacePreferences,
  WritingRitualsState,
} from '@ucs/contracts';

export interface WorkspaceRepository {
  getPreferences(): WorkspacePreferences;
  savePreferences(patch: Partial<WorkspacePreferences>): WorkspacePreferences;
  getLayout(): WorkspaceLayout;
  saveLayout(layout: WorkspaceLayout): WorkspaceLayout;
  resetLayout(): WorkspaceLayout;
  getWritingRituals(): WritingRitualsState;
  saveWritingRituals(state: WritingRitualsState): WritingRitualsState;
  getAiConnectorConfig(): AiConnectorConfig;
  saveAiConnectorConfig(config: AiConnectorConfig): AiConnectorConfig;
  listRecents(): RecentProjectEntry[];
  getRecentById(projectId: string): RecentProjectEntry | null;
  upsertRecent(entry: Omit<RecentProjectEntry, 'existsOnDisk'>): void;
  removeRecent(projectId: string): boolean;
  getIdempotencyResult(key: string): string | null;
  saveIdempotencyResult(key: string, projectId: string): void;

  // M10: Extensions Registry
  listExtensions(): InstalledExtensionRecord[];
  getExtension(extensionId: string): InstalledExtensionRecord | null;
  upsertExtension(input: {
    id: string;
    manifest: ExtensionManifest;
    sourcePath: string;
    entrySha256: string;
    approvedPermissions: ExtensionPermission[];
    enabled: boolean;
    nowIso: string;
  }): InstalledExtensionRecord;
  setExtensionEnabled(
    extensionId: string,
    enabled: boolean,
    nowIso: string,
  ): InstalledExtensionRecord;
  deleteExtension(extensionId: string): boolean;

  // M11: Optional Sync Config & Conflicts
  getSyncConfig(projectId: string): SyncConfig | null;
  saveSyncConfig(input: {
    projectId: string;
    mode: SyncMode;
    targetLocation: string | null;
    autoSyncOnSave: boolean;
    lastSyncedAt: string | null;
    nowIso: string;
  }): SyncConfig;
  listSyncConflicts(projectId: string): SyncConflictRecord[];
  getSyncConflict(conflictId: string): SyncConflictRecord | null;
  createSyncConflict(input: {
    id: string;
    projectId: string;
    documentId: string;
    documentTitle: string;
    localPlainText: string;
    remotePlainText: string;
    localUpdatedAt: string;
    remoteUpdatedAt: string;
    remoteActor: string;
    nowIso: string;
  }): SyncConflictRecord;
  resolveSyncConflictRecord(input: {
    conflictId: string;
    status: SyncConflictStatus;
    resolvedAt: string;
  }): SyncConflictRecord;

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
    title?: string;
    documentType?: DocumentType;
    status?: DocumentStatus;
    synopsis?: string;
    sortOrder?: number;
    language?: string;
    wordGoal?: number;
    nowIso: string;
  }): DocumentSummary;
  reorderDocuments(orderedDocumentIds: string[], nowIso: string): DocumentSummary[];
  deleteDocument(documentId: string): boolean;
  createSection(input: {
    id: string;
    documentId: string;
    parentId?: string | null;
    title: string;
    kind: SectionKind;
  }): SectionSummary;
  updateSection(input: {
    documentId: string;
    sectionId: string;
    title?: string;
    kind?: SectionKind;
    synopsis?: string;
    moveDirection?: 'up' | 'down';
    targetPosition?: number;
    nowIso: string;
  }): SectionSummary[];
  deleteSection(documentId: string, sectionId: string, nowIso: string): boolean;

  // M2-M3: Canonical ManuscriptDocument content, FTS5 search & revisions
  getDocumentContent(documentId: string): {
    document: ManuscriptDocument;
    revisionNumber: number;
    updatedAt: string;
  } | null;
  saveDocumentContent(input: {
    documentId: string;
    title: string;
    document: ManuscriptDocument;
    plainText: string;
    wordCount?: number;
    excerpt?: string;
    assetIds: string[];
    nowIso: string;
  }): { updatedAt: string };
  searchDocuments(query: string, limit: number): SearchHit[];
  listRevisions(documentId: string): RevisionSummary[];
  getRevision(revisionId: string): RevisionSummary | null;
  createRevision(input: {
    id: string;
    documentId: string;
    snapshotPath: string;
    snapshotSha256: string;
    source: RevisionSource;
    nowIso: string;
  }): RevisionSummary;

  // M4: Assets & asset references
  listAssets(): AssetRecord[];
  getAsset(assetId: string): AssetRecord | null;
  getAssetBySha256(sha256: string): AssetRecord | null;
  insertAsset(input: {
    id: string;
    projectId: string;
    sha256: string;
    relativePath: string;
    originalName: string;
    mimeType: string;
    byteSize: number;
    width: number | null;
    height: number | null;
    nowIso: string;
  }): AssetRecord;
  deleteAsset(assetId: string): boolean;
  listAssetReferences(): Array<{
    id: string;
    assetId: string;
    ownerType: string;
    ownerId: string;
    role: string;
  }>;

  // M5: Import jobs
  insertImportJob(input: {
    id: string;
    sourceName: string;
    sourceSha256: string | null;
    status: 'completed' | 'partial' | 'failed';
    report: ImportConversionReport | null;
    createdAt: string;
    completedAt: string | null;
  }): ImportJobRecord;
  listImportJobs(): ImportJobRecord[];

  // M6-M7: Edition profiles & export jobs
  listEditionProfiles(): EditionProfile[];
  getEditionProfile(profileId: string): EditionProfile | null;
  createEditionProfile(input: {
    id: string;
    projectId: string;
    name: string;
    target: EditionTarget;
    config: EditionProfileConfig;
    nowIso: string;
  }): EditionProfile;
  updateEditionProfile(input: {
    profileId: string;
    name?: string;
    target?: EditionTarget;
    config?: EditionProfileConfig;
    nowIso: string;
  }): EditionProfile;
  deleteEditionProfile(profileId: string): boolean;
  insertExportJob(input: {
    id: string;
    documentId: string;
    editionProfileId: string | null;
    snapshotRevisionId: string | null;
    targetFormat: 'pdf' | 'epub' | 'html' | 'markdown' | 'docx';
    status: 'completed' | 'failed';
    outputPath: string | null;
    report: ExportValidationReport | null;
    createdAt: string;
    completedAt: string | null;
  }): ExportJobRecord;
  listExportJobs(): ExportJobRecord[];

  // M8: Research sources, annotations, review threads/suggestions & editorial gates
  listResearchSources(): ResearchSource[];
  getResearchSource(sourceId: string): ResearchSource | null;
  createResearchSource(input: {
    id: string;
    projectId: string;
    sourceType: ResearchSourceType;
    title: string;
    authors: string[];
    publisher: string | null;
    publicationDate: string | null;
    url: string | null;
    assetId: string | null;
    identifier: string | null;
    language: string;
    licenseNote: string | null;
    provenance: string | null;
    nowIso: string;
  }): ResearchSource;
  updateResearchSource(input: {
    sourceId: string;
    sourceType?: ResearchSourceType;
    title?: string;
    authors?: string[];
    publisher?: string | null;
    publicationDate?: string | null;
    url?: string | null;
    assetId?: string | null;
    identifier?: string | null;
    language?: string;
    licenseNote?: string | null;
    provenance?: string | null;
    nowIso: string;
  }): ResearchSource;
  deleteResearchSource(sourceId: string): boolean;
  listResearchAnnotations(filter?: {
    sourceId?: string;
    documentId?: string;
  }): ResearchAnnotation[];
  createResearchAnnotation(input: {
    id: string;
    sourceId: string;
    documentId: string | null;
    nodeId: string | null;
    kind: ResearchAnnotationKind;
    locator: string | null;
    quoteText: string | null;
    noteText: string;
    nowIso: string;
  }): ResearchAnnotation;
  deleteResearchAnnotation(annotationId: string): boolean;

  listReviewThreads(documentId?: string): ReviewThread[];
  getReviewThread(threadId: string): ReviewThread | null;
  createReviewThread(input: {
    id: string;
    commentId: string;
    projectId: string;
    documentId: string;
    anchorNodeId: string | null;
    anchorQuote: string | null;
    authorName: string;
    body: string;
    nowIso: string;
  }): ReviewThread;
  addReviewComment(input: {
    id: string;
    threadId: string;
    authorName: string;
    body: string;
    nowIso: string;
  }): ReviewThread;
  setReviewThreadStatus(input: {
    threadId: string;
    status: 'open' | 'resolved';
    nowIso: string;
  }): ReviewThread;
  listReviewSuggestions(documentId?: string): ReviewSuggestion[];
  getReviewSuggestion(suggestionId: string): ReviewSuggestion | null;
  createReviewSuggestion(input: {
    id: string;
    projectId: string;
    documentId: string;
    targetNodeId: string | null;
    originalText: string;
    proposedText: string;
    authorName: string;
    nowIso: string;
  }): ReviewSuggestion;
  updateReviewSuggestionStatus(input: {
    suggestionId: string;
    status: ReviewSuggestionStatus;
    resolvedAt: string | null;
  }): ReviewSuggestion;
  listEditorialGates(): EditorialGate[];
  setEditorialGateStage(input: {
    id: string;
    projectId: string;
    editionProfileId: string | null;
    stage: EditorialGateStage;
    approvedBy: string | null;
    notes: string | null;
    nowIso: string;
  }): EditorialGate;

  // M6: Composition pages & layout frames
  listCompositionPages(): CompositionPage[];
  getCompositionPage(pageId: string): CompositionPage | null;
  createCompositionPage(input: {
    id: string;
    projectId: string;
    editionProfileId: string | null;
    pageNumber: number;
    masterName: string;
    widthMm: number;
    heightMm: number;
    marginTopMm: number;
    marginBottomMm: number;
    marginInsideMm: number;
    marginOutsideMm: number;
    bleedMm: number;
    nowIso: string;
  }): CompositionPage;
  updateCompositionPage(input: {
    pageId: string;
    masterName?: string;
    pageNumber?: number;
    widthMm?: number;
    heightMm?: number;
    marginTopMm?: number;
    marginBottomMm?: number;
    marginInsideMm?: number;
    marginOutsideMm?: number;
    bleedMm?: number;
    nowIso: string;
  }): CompositionPage;
  deleteCompositionPage(pageId: string): boolean;
  replaceCompositionPageFrames(input: {
    pageId: string;
    frames: Array<{
      id: string;
      frameType: CompositionFrameType;
      xMm: number;
      yMm: number;
      widthMm: number;
      heightMm: number;
      zIndex: number;
      locked: boolean;
      visible: boolean;
      columns: number;
      textContent: string | null;
      assetId: string | null;
      fillColor: string | null;
      strokeColor: string | null;
      fontSizePt: number;
      fontFamily: CompositionFrameFontFamily;
      textAlign: CompositionFrameTextAlign;
      opacity: number;
      rotationDeg: number;
      imageFit: CompositionFrameImageFit;
      linkedNextFrameId: string | null;
    }>;
    nowIso: string;
  }): CompositionPage;
  listCustomCompositionMasters(): CompositionMasterPage[];
  saveCustomCompositionMaster(master: CompositionMasterPage): CompositionMasterPage;
  deleteCustomCompositionMaster(masterId: string): boolean;

  // Stage P2: Project Codex
  listCodexEntries(kind?: CodexEntryKind): CodexEntry[];
  upsertCodexEntry(input: {
    id: string;
    projectId: string;
    kind: CodexEntryKind;
    name: string;
    aliases: string[];
    summary: string;
    notes: string;
    nowIso: string;
  }): CodexEntry;
  deleteCodexEntry(entryId: string): boolean;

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
  pickFile?(options: {
    title?: string;
    defaultPath?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<PickFileResult>;
  pickSavePath?(options: {
    title?: string;
    defaultPath?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<PickSavePathResult>;
}

export interface PdfRendererPort {
  renderHtmlToPdf(options: {
    html: string;
    outputPath: string;
    pageWidthInches: number;
    pageHeightInches: number;
    marginTopMm?: number;
    marginBottomMm?: number;
    marginInsideMm?: number;
    marginOutsideMm?: number;
  }): Promise<{ byteSize: number; validator: string }>;
}

export interface SvgRasterizerPort {
  rasterizeSvgToPng(
    svgData: Buffer,
    width?: number | null,
    height?: number | null,
  ): Promise<{ data: Buffer; width: number; height: number } | null>;
}

export interface EnvironmentProbePort {
  check(workspacePath: string): Promise<EnvironmentCheck>;
}

export interface SecretVaultPort {
  isAvailable(): boolean;
  hasSecret(provider: AiProviderId): boolean;
  getSecret(provider: AiProviderId): string | null;
  setSecret(provider: AiProviderId, value: string): void;
  deleteSecret(provider: AiProviderId): boolean;
}

export interface AiProviderPort {
  suggestRewrite(params: {
    provider: AiProviderId;
    config: AiConnectorConfig;
    apiKey: string | null;
    originalText: string;
    instruction: string;
    signal?: AbortSignal;
  }): Promise<{ proposedText: string; model: string }>;
  transcribeAudio(params: {
    config: AiConnectorConfig;
    apiKey: string | null;
    audioBuffer: Buffer;
    fileName: string;
    mimeType: string;
    signal?: AbortSignal;
  }): Promise<{ text: string; model: string }>;
  captureUrl(params: {
    url: string;
    apiKey: string | null;
    signal?: AbortSignal;
  }): Promise<{ title: string; markdown: string }>;
  ocrImage(params: {
    config: AiConnectorConfig;
    apiKey: string | null;
    imageBuffer: Buffer;
    mimeType: string;
    signal?: AbortSignal;
  }): Promise<{ markdown: string; model: string }>;
  rerankDocuments(params: {
    config: AiConnectorConfig;
    apiKey: string | null;
    query: string;
    documents: string[];
    signal?: AbortSignal;
  }): Promise<Array<{ index: number; relevanceScore: number }>>;
  embedTexts(params: {
    config: AiConnectorConfig;
    apiKey: string | null;
    inputs: string[];
    signal?: AbortSignal;
  }): Promise<{ embeddings: number[][]; model: string }>;
}
