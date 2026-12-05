import path from 'node:path';
import {
  APP_VERSION,
  IPC_SCHEMA_VERSION,
  StudioError,
  type CommandPayloadMap,
  type DocumentSummary,
  type DomainEvent,
  type OpenedProject,
  type PackageIntegrityReport,
  type ProjectManifest,
  type RecentProjectEntry,
  type SectionSummary,
  type WorkspaceLayout,
  type WorkspacePreferences,
  type WorkspaceStateResult,
} from '@ucs/contracts';
import {
  createInitialManifest,
  evaluateManifestCompatibility,
  generateUuidV7,
  type DirectoryPickerPort,
  type EnvironmentProbePort,
  type LoggerPort,
  type ProjectDatabaseFactory,
  type ProjectDatabaseHandle,
  type ProjectPackageStore,
  type WorkspaceRepository,
} from '@ucs/domain';

interface ActiveProjectSession {
  projectId: string;
  packagePath: string;
  manifest: ProjectManifest;
  db: ProjectDatabaseHandle;
  readOnly: boolean;
  lockedByUs: boolean;
  revision: number;
}

export type DomainEventEmitter = (event: DomainEvent) => void;

export interface StudioApplicationDeps {
  workspaceRepo: WorkspaceRepository;
  packageStore: ProjectPackageStore;
  dbFactory: ProjectDatabaseFactory;
  logger: LoggerPort;
  directoryPicker: DirectoryPickerPort;
  environmentProbe: EnvironmentProbePort;
  emitEvent?: DomainEventEmitter;
}

export class StudioApplicationService {
  private readonly workspaceRepo: WorkspaceRepository;
  private readonly packageStore: ProjectPackageStore;
  private readonly dbFactory: ProjectDatabaseFactory;
  private readonly logger: LoggerPort;
  private readonly directoryPicker: DirectoryPickerPort;
  private readonly environmentProbe: EnvironmentProbePort;
  private readonly emitEventFn?: DomainEventEmitter;
  private readonly activeProjects = new Map<string, ActiveProjectSession>();
  private readonly inFlightCreates = new Map<string, Promise<OpenedProject>>();

  constructor(deps: StudioApplicationDeps) {
    this.workspaceRepo = deps.workspaceRepo;
    this.packageStore = deps.packageStore;
    this.dbFactory = deps.dbFactory;
    this.logger = deps.logger;
    this.directoryPicker = deps.directoryPicker;
    this.environmentProbe = deps.environmentProbe;
    this.emitEventFn = deps.emitEvent;
  }

  private emit(
    type: DomainEvent['type'],
    aggregateId: string,
    aggregateRevision: number,
    correlationId: string,
    payload: Record<string, unknown>,
  ): void {
    const event: DomainEvent = {
      eventId: generateUuidV7(),
      type,
      aggregateId,
      aggregateRevision,
      timestamp: new Date().toISOString(),
      schemaVersion: IPC_SCHEMA_VERSION,
      correlationId,
      payload,
    };
    this.emitEventFn?.(event);
  }

  private getActiveSession(projectId: string): ActiveProjectSession {
    const session = this.activeProjects.get(projectId);
    if (!session) {
      throw new StudioError('PROJECT_NOT_FOUND', `Project "${projectId}" is not currently open.`);
    }
    return session;
  }

  private assertSessionWritable(session: ActiveProjectSession): void {
    if (session.readOnly) {
      throw new StudioError(
        'PERMISSION_DENIED',
        'This project is open in read-only mode to protect newer format features. Modifications are disabled.',
      );
    }
  }

  // ============================================================================
  // Workspace Operations
  // ============================================================================

  async getWorkspaceState(): Promise<WorkspaceStateResult> {
    const preferences = this.workspaceRepo.getPreferences();
    const layout = this.workspaceRepo.getLayout();
    const recents = this.workspaceRepo.listRecents();
    const environmentCheck = await this.environmentProbe.check(preferences.defaultWorkspacePath);
    return {
      preferences,
      layout,
      recents,
      environmentCheck,
    };
  }

  async completeSetup(
    input: CommandPayloadMap['workspace.completeSetup'],
  ): Promise<WorkspacePreferences> {
    const env = await this.environmentProbe.check(input.defaultWorkspacePath);
    if (!env.storageWritable) {
      throw new StudioError(
        'PERMISSION_DENIED',
        `Workspace location "${input.defaultWorkspacePath}" is not writable. Please select another local folder.`,
      );
    }
    return this.workspaceRepo.savePreferences({
      setupComplete: true,
      tourCompleted: input.tourCompleted,
      defaultWorkspacePath: path.resolve(input.defaultWorkspacePath),
    });
  }

  resetSetup(): WorkspacePreferences {
    return this.workspaceRepo.savePreferences({
      setupComplete: false,
      tourCompleted: false,
    });
  }

  async updatePreferences(
    input: CommandPayloadMap['workspace.updatePreferences'],
  ): Promise<WorkspacePreferences> {
    if (input.defaultWorkspacePath) {
      const env = await this.environmentProbe.check(input.defaultWorkspacePath);
      if (!env.storageWritable) {
        throw new StudioError(
          'PERMISSION_DENIED',
          `Workspace location "${input.defaultWorkspacePath}" is not writable.`,
        );
      }
    }
    return this.workspaceRepo.savePreferences({
      ...(input.defaultWorkspacePath
        ? { defaultWorkspacePath: path.resolve(input.defaultWorkspacePath) }
        : {}),
      ...(input.theme ? { theme: input.theme } : {}),
      ...(typeof input.highContrast === 'boolean' ? { highContrast: input.highContrast } : {}),
      ...(typeof input.reducedMotion === 'boolean' ? { reducedMotion: input.reducedMotion } : {}),
      ...(typeof input.tourCompleted === 'boolean' ? { tourCompleted: input.tourCompleted } : {}),
    });
  }

  saveLayout(
    patch: CommandPayloadMap['workspace.saveLayout'],
    correlationId: string,
  ): WorkspaceLayout {
    const current = this.workspaceRepo.getLayout();
    const next = this.workspaceRepo.saveLayout({
      ...current,
      ...patch,
    });
    this.emit('WorkspaceLayoutSaved', 'workspace', 1, correlationId, {
      leftPanelOpen: next.leftPanelOpen,
      rightPanelOpen: next.rightPanelOpen,
      focusMode: next.focusMode,
    });
    return next;
  }

  resetLayout(correlationId: string): WorkspaceLayout {
    const next = this.workspaceRepo.resetLayout();
    this.emit('WorkspaceLayoutSaved', 'workspace', 1, correlationId, { reset: true });
    return next;
  }

  listRecents(): RecentProjectEntry[] {
    return this.workspaceRepo.listRecents();
  }

  removeRecent(projectId: string): { removed: boolean } {
    return { removed: this.workspaceRepo.removeRecent(projectId) };
  }

  async pickDirectory(input: CommandPayloadMap['workspace.pickDirectory']) {
    const prefs = this.workspaceRepo.getPreferences();
    return this.directoryPicker.pickDirectory({
      title: input.title,
      defaultPath: input.defaultPath ?? prefs.defaultWorkspacePath,
    });
  }

  async runEnvironmentCheck() {
    const prefs = this.workspaceRepo.getPreferences();
    return this.environmentProbe.check(prefs.defaultWorkspacePath);
  }

  // ============================================================================
  // Project Operations (§23.2, §36.2, §37.3)
  // ============================================================================

  async createProject(
    input: CommandPayloadMap['project.create'],
    correlationId: string,
  ): Promise<OpenedProject> {
    // §36.3 Idempotency support (both persisted and concurrent in-flight deduplication)
    const idempotencyKey = input.idempotencyKey;
    if (idempotencyKey) {
      const inFlight = this.inFlightCreates.get(idempotencyKey);
      if (inFlight) {
        return inFlight;
      }
      const existingProjectId = this.workspaceRepo.getIdempotencyResult(idempotencyKey);
      if (existingProjectId) {
        return this.openProject({ projectId: existingProjectId }, correlationId);
      }
    }

    const createPromise = this.executeCreateProject(input, correlationId);
    if (idempotencyKey) {
      this.inFlightCreates.set(idempotencyKey, createPromise);
      try {
        return await createPromise;
      } finally {
        this.inFlightCreates.delete(idempotencyKey);
      }
    }
    return createPromise;
  }

  private async executeCreateProject(
    input: CommandPayloadMap['project.create'],
    correlationId: string,
  ): Promise<OpenedProject> {
    const prefs = this.workspaceRepo.getPreferences();
    const parentDir = path.resolve(input.parentDirectory ?? prefs.defaultWorkspacePath);
    const nowIso = new Date().toISOString();
    const projectId = generateUuidV7();

    const manifest = createInitialManifest({
      projectId,
      title: input.title,
      subtitle: input.subtitle,
      author: input.author,
      language: input.language,
      description: input.description,
      projectType: input.projectType,
      intendedOutput: input.intendedOutput,
      nowIso,
      appVersion: APP_VERSION,
    });

    // Atomic package creation: fails cleanly without adding to Recents (§23.2)
    const { packagePath } = await this.packageStore.createAtomicPackage({
      parentDirectory: parentDir,
      manifest,
      starterStructure: input.starterStructure,
    });

    if (input.idempotencyKey) {
      this.workspaceRepo.saveIdempotencyResult(input.idempotencyKey, projectId);
    }

    this.logger.info('project.created', {
      correlationId,
      projectId,
      projectType: manifest.projectType,
    });

    this.emit('ProjectCreated', projectId, 1, correlationId, {
      projectId,
      projectType: manifest.projectType,
    });

    // Open newly created project and populate Recents ONLY now that creation succeeded
    return this.openProject({ projectPath: packagePath }, correlationId);
  }

  async openProject(
    input: CommandPayloadMap['project.open'],
    correlationId: string,
  ): Promise<OpenedProject> {
    let resolvedPath = input.projectPath ? path.resolve(input.projectPath) : null;
    if (!resolvedPath && input.projectId) {
      const existingSession = this.activeProjects.get(input.projectId);
      if (existingSession) {
        const inspection = await this.packageStore.inspectPackage(existingSession.packagePath);
        return {
          manifest: existingSession.manifest,
          packagePath: existingSession.packagePath,
          compatibilityMode: inspection.integrity.compatibilityMode,
          readOnly: existingSession.readOnly,
          documents: existingSession.db.listDocuments(),
          integrity: inspection.integrity,
        };
      }

      const recent = this.workspaceRepo.getRecentById(input.projectId);
      if (!recent) {
        throw new StudioError(
          'PROJECT_NOT_FOUND',
          `Project "${input.projectId}" was not found in recent projects.`,
        );
      }
      resolvedPath = path.resolve(recent.packagePath);
    }

    if (!resolvedPath || !this.packageStore.packageExists(resolvedPath)) {
      throw new StudioError(
        'PROJECT_NOT_FOUND',
        `Project package was not found at "${resolvedPath ?? ''}". It may have been moved or deleted.`,
      );
    }

    const inspection = await this.packageStore.inspectPackage(resolvedPath);
    const compatibility = evaluateManifestCompatibility(inspection.manifest, APP_VERSION);

    if (compatibility.mode === 'unsupported') {
      throw new StudioError(
        'SCHEMA_UNSUPPORTED',
        compatibility.reason ??
          'This project format version cannot be safely opened by this version of Universal Creative Studio.',
      );
    }

    // Never open a missing or corrupted SQLite database read-write (§27.4) — prevents silent recreation/overwriting
    if (!inspection.integrity.databaseIntegrityOk) {
      const detail =
        inspection.integrity.warnings.length > 0
          ? inspection.integrity.warnings.join(' ')
          : 'The project SQLite database failed integrity verification.';
      throw new StudioError(
        'SCHEMA_UNSUPPORTED',
        `Cannot safely open project package because its database is missing or corrupted. ${detail}`,
        { details: { warnings: inspection.integrity.warnings } },
      );
    }

    const projectId = inspection.manifest.projectId;
    const alreadyOpen = this.activeProjects.get(projectId);
    if (alreadyOpen && path.resolve(alreadyOpen.packagePath) === resolvedPath) {
      return {
        manifest: alreadyOpen.manifest,
        packagePath: alreadyOpen.packagePath,
        compatibilityMode: compatibility.mode,
        readOnly: alreadyOpen.readOnly,
        documents: alreadyOpen.db.listDocuments(),
        integrity: inspection.integrity,
      };
    }

    // Close any stale session for same projectId if relocated
    if (alreadyOpen) {
      await this.closeProject(projectId, correlationId);
    }

    const prefs = this.workspaceRepo.getPreferences();
    const readOnly = compatibility.mode === 'read-only';
    let lockedByUs = false;

    if (!readOnly) {
      await this.packageStore.acquireLock(resolvedPath, prefs.actorId);
      lockedByUs = true;
    }

    let db: ProjectDatabaseHandle | null = null;
    try {
      const dbPath = this.packageStore.resolveDatabasePath(resolvedPath, inspection.manifest);
      db = this.dbFactory.openProjectDatabase(dbPath, { readOnly });
      const documents = db.listDocuments();
      const nowIso = new Date().toISOString();

      this.activeProjects.set(projectId, {
        projectId,
        packagePath: resolvedPath,
        manifest: inspection.manifest,
        db,
        readOnly,
        lockedByUs,
        revision: 1,
      });

      this.workspaceRepo.upsertRecent({
        projectId,
        title: inspection.manifest.title,
        projectType: inspection.manifest.projectType,
        packagePath: resolvedPath,
        archived: inspection.manifest.archived,
        documentCount: documents.length,
        createdAt: inspection.manifest.createdAt,
        updatedAt: inspection.manifest.updatedAt,
        lastOpenedAt: nowIso,
      });

      this.logger.info('project.opened', {
        correlationId,
        projectId,
        readOnly,
        compatibilityMode: compatibility.mode,
      });

      this.emit('ProjectOpened', projectId, 1, correlationId, {
        projectId,
        readOnly,
      });

      return {
        manifest: inspection.manifest,
        packagePath: resolvedPath,
        compatibilityMode: compatibility.mode,
        readOnly,
        documents,
        integrity: inspection.integrity,
      };
    } catch (err) {
      db?.close();
      if (lockedByUs) {
        await this.packageStore.releaseLock(resolvedPath, prefs.actorId);
      }
      throw err;
    }
  }

  async closeProject(projectId: string, correlationId: string): Promise<{ closed: boolean }> {
    const session = this.activeProjects.get(projectId);
    if (!session) {
      return { closed: false };
    }
    const prefs = this.workspaceRepo.getPreferences();
    try {
      session.db.close();
    } finally {
      if (session.lockedByUs) {
        await this.packageStore.releaseLock(session.packagePath, prefs.actorId);
      }
      this.activeProjects.delete(projectId);
    }

    this.logger.info('project.closed', { correlationId, projectId });
    this.emit('ProjectClosed', projectId, session.revision, correlationId, { projectId });
    return { closed: true };
  }

  async closeAllProjects(): Promise<void> {
    const ids = Array.from(this.activeProjects.keys());
    const correlationId = generateUuidV7();
    for (const id of ids) {
      await this.closeProject(id, correlationId);
    }
  }

  async renameProject(
    input: CommandPayloadMap['project.rename'],
    correlationId: string,
  ): Promise<OpenedProject> {
    return this.updateProjectMetadata(
      {
        projectId: input.projectId,
        title: input.title,
      },
      correlationId,
    );
  }

  async updateProjectMetadata(
    input: CommandPayloadMap['project.updateMetadata'],
    correlationId: string,
  ): Promise<OpenedProject> {
    const wasOpen = this.activeProjects.has(input.projectId);
    if (!wasOpen) {
      await this.openProject({ projectId: input.projectId }, correlationId);
    }

    try {
      const session = this.getActiveSession(input.projectId);
      this.assertSessionWritable(session);

      const nowIso = new Date().toISOString();
      const updatedManifest: ProjectManifest = {
        ...session.manifest,
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.subtitle !== undefined ? { subtitle: input.subtitle.trim() || undefined } : {}),
        ...(input.author !== undefined ? { author: input.author.trim() || undefined } : {}),
        ...(input.language !== undefined ? { language: input.language.trim() } : {}),
        ...(input.description !== undefined
          ? { description: input.description.trim() || undefined }
          : {}),
        ...(input.intendedOutput !== undefined
          ? { intendedOutput: input.intendedOutput.trim() || undefined }
          : {}),
        updatedAt: nowIso,
        lastSavedByVersion: APP_VERSION,
        application: {
          ...session.manifest.application,
          version: APP_VERSION,
        },
      };

      const prevTitle = session.manifest.title;
      const prevUpdatedAt = session.manifest.updatedAt;
      session.db.setProjectMeta('title', updatedManifest.title);
      session.db.setProjectMeta('updated_at', nowIso);
      try {
        await this.packageStore.writeManifestAtomic(session.packagePath, updatedManifest);
      } catch (err) {
        try {
          session.db.setProjectMeta('title', prevTitle);
          session.db.setProjectMeta('updated_at', prevUpdatedAt);
        } catch {
          // best-effort rollback
        }
        throw err;
      }

      session.manifest = updatedManifest;
      session.revision += 1;
      const documents = session.db.listDocuments();

      this.workspaceRepo.upsertRecent({
        projectId: session.projectId,
        title: updatedManifest.title,
        projectType: updatedManifest.projectType,
        packagePath: session.packagePath,
        archived: updatedManifest.archived,
        documentCount: documents.length,
        createdAt: updatedManifest.createdAt,
        updatedAt: updatedManifest.updatedAt,
        lastOpenedAt: nowIso,
      });

      const inspection = await this.packageStore.inspectPackage(session.packagePath);
      this.emit('ProjectRenamed', session.projectId, session.revision, correlationId, {
        projectId: session.projectId,
      });

      return {
        manifest: updatedManifest,
        packagePath: session.packagePath,
        compatibilityMode: inspection.integrity.compatibilityMode,
        readOnly: session.readOnly,
        documents,
        integrity: inspection.integrity,
      };
    } finally {
      if (!wasOpen) {
        await this.closeProject(input.projectId, correlationId);
      }
    }
  }

  async duplicateProject(
    input: CommandPayloadMap['project.duplicate'],
    correlationId: string,
  ): Promise<RecentProjectEntry> {
    const active = this.activeProjects.get(input.projectId);
    const recent = this.workspaceRepo.getRecentById(input.projectId);
    const sourcePath = active?.packagePath ?? recent?.packagePath;

    if (!sourcePath || !this.packageStore.packageExists(sourcePath)) {
      throw new StudioError(
        'PROJECT_NOT_FOUND',
        `Source project "${input.projectId}" could not be found on disk.`,
      );
    }

    const sourceManifest = active?.manifest ?? (await this.packageStore.readManifest(sourcePath));
    const prefs = this.workspaceRepo.getPreferences();
    const destParent = path.resolve(
      input.destinationParentDirectory ?? path.dirname(sourcePath) ?? prefs.defaultWorkspacePath,
    );
    const nowIso = new Date().toISOString();
    const newProjectId = generateUuidV7();
    const newTitle = input.newTitle?.trim() || `${sourceManifest.title} (Copy)`;

    const newManifest: ProjectManifest = {
      ...sourceManifest,
      projectId: newProjectId,
      title: newTitle,
      archived: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdByVersion: APP_VERSION,
      lastSavedByVersion: APP_VERSION,
      application: {
        ...sourceManifest.application,
        version: APP_VERSION,
      },
    };

    const { packagePath } = await this.packageStore.duplicatePackage({
      sourcePackagePath: sourcePath,
      destinationParentDirectory: destParent,
      newManifest,
      liveDbHandle: active?.db ?? null,
    });

    // Count documents in duplicated package
    const dbPath = this.packageStore.resolveDatabasePath(packagePath, newManifest);
    const roDb = this.dbFactory.openProjectDatabase(dbPath, { readOnly: true });
    let docCount: number;
    try {
      docCount = roDb.listDocuments().length;
    } finally {
      roDb.close();
    }

    const entry: RecentProjectEntry = {
      projectId: newProjectId,
      title: newManifest.title,
      projectType: newManifest.projectType,
      packagePath,
      archived: false,
      documentCount: docCount,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastOpenedAt: nowIso,
      existsOnDisk: true,
    };

    this.workspaceRepo.upsertRecent(entry);
    this.logger.info('project.duplicated', {
      correlationId,
      sourceProjectId: input.projectId,
      newProjectId,
    });
    this.emit('ProjectDuplicated', newProjectId, 1, correlationId, {
      sourceProjectId: input.projectId,
      newProjectId,
    });

    return entry;
  }

  async archiveProject(
    input: CommandPayloadMap['project.archive'],
    correlationId: string,
  ): Promise<RecentProjectEntry> {
    const active = this.activeProjects.get(input.projectId);
    const recent = this.workspaceRepo.getRecentById(input.projectId);
    const packagePath = active?.packagePath ?? recent?.packagePath;

    if (!packagePath || !this.packageStore.packageExists(packagePath)) {
      throw new StudioError(
        'PROJECT_NOT_FOUND',
        `Project "${input.projectId}" could not be found on disk.`,
      );
    }

    if (active?.readOnly) {
      throw new StudioError(
        'PERMISSION_DENIED',
        'Read-only projects cannot be archived or modified.',
      );
    }

    const prefs = this.workspaceRepo.getPreferences();
    let acquiredTemporaryLock = false;
    if (!active) {
      await this.packageStore.acquireLock(packagePath, prefs.actorId);
      acquiredTemporaryLock = true;
    }

    try {
      const currentManifest =
        active?.manifest ?? (await this.packageStore.readManifest(packagePath));
      const compatibility = evaluateManifestCompatibility(currentManifest, APP_VERSION);
      if (compatibility.mode !== 'read-write') {
        throw new StudioError(
          'PERMISSION_DENIED',
          'Project compatibility mode does not allow modifying its manifest.',
        );
      }

      const nowIso = new Date().toISOString();
      const updatedManifest: ProjectManifest = {
        ...currentManifest,
        archived: input.archived,
        updatedAt: nowIso,
        lastSavedByVersion: APP_VERSION,
      };

      await this.packageStore.writeManifestAtomic(packagePath, updatedManifest);
      if (active) {
        active.manifest = updatedManifest;
        active.revision += 1;
      }

      const documentCount = active
        ? active.db.listDocuments().length
        : (recent?.documentCount ?? 0);

      const entry: RecentProjectEntry = {
        projectId: updatedManifest.projectId,
        title: updatedManifest.title,
        projectType: updatedManifest.projectType,
        packagePath,
        archived: input.archived,
        documentCount,
        createdAt: updatedManifest.createdAt,
        updatedAt: updatedManifest.updatedAt,
        lastOpenedAt: recent?.lastOpenedAt ?? nowIso,
        existsOnDisk: true,
      };

      this.workspaceRepo.upsertRecent(entry);
      this.logger.info('project.archived', {
        correlationId,
        projectId: input.projectId,
        archived: input.archived,
      });
      this.emit('ProjectArchived', input.projectId, active?.revision ?? 1, correlationId, {
        projectId: input.projectId,
        archived: input.archived,
      });

      return entry;
    } finally {
      if (acquiredTemporaryLock) {
        await this.packageStore.releaseLock(packagePath, prefs.actorId);
      }
    }
  }

  async inspectProject(projectPath: string): Promise<{
    manifest: ProjectManifest;
    packagePath: string;
    integrity: PackageIntegrityReport;
  }> {
    return this.packageStore.inspectPackage(projectPath);
  }

  // ============================================================================
  // Document Organization Operations (UCS-PROJ-003, UCS-SHELL-003)
  // ============================================================================

  listDocuments(projectId: string): DocumentSummary[] {
    const session = this.getActiveSession(projectId);
    return session.db.listDocuments();
  }

  async createDocument(
    input: CommandPayloadMap['document.create'],
    correlationId: string,
  ): Promise<DocumentSummary> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);

    const nowIso = new Date().toISOString();
    const doc = session.db.createDocument({
      id: generateUuidV7(),
      projectId: session.projectId,
      title: input.title,
      documentType: input.documentType,
      language: input.language,
      nowIso,
    });

    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('DocumentCreated', doc.id, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: doc.id,
    });

    return doc;
  }

  async renameDocument(
    input: CommandPayloadMap['document.rename'],
    correlationId: string,
  ): Promise<DocumentSummary> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);

    const nowIso = new Date().toISOString();
    const doc = session.db.updateDocument({
      documentId: input.documentId,
      title: input.title,
      language: input.language,
      nowIso,
    });

    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('DocumentUpdated', doc.id, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: doc.id,
    });

    return doc;
  }

  async deleteDocument(
    input: CommandPayloadMap['document.delete'],
    correlationId: string,
  ): Promise<{ deleted: boolean }> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);

    const deleted = session.db.deleteDocument(input.documentId);
    if (!deleted) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${input.documentId}" was not found.`);
    }

    const nowIso = new Date().toISOString();
    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('DocumentDeleted', input.documentId, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: input.documentId,
    });

    return { deleted: true };
  }

  async createSection(
    input: CommandPayloadMap['document.createSection'],
    correlationId: string,
  ): Promise<SectionSummary> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);

    const section = session.db.createSection({
      id: generateUuidV7(),
      documentId: input.documentId,
      title: input.title,
      kind: input.kind,
    });

    const nowIso = new Date().toISOString();
    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('DocumentUpdated', input.documentId, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: input.documentId,
      sectionId: section.id,
    });

    return section;
  }

  private async touchProjectAfterDocumentChange(
    session: ActiveProjectSession,
    nowIso: string,
  ): Promise<void> {
    session.revision += 1;
    session.manifest = {
      ...session.manifest,
      updatedAt: nowIso,
      lastSavedByVersion: APP_VERSION,
    };
    session.db.setProjectMeta('updated_at', nowIso);
    await this.packageStore.writeManifestAtomic(session.packagePath, session.manifest);
    const docs = session.db.listDocuments();
    this.workspaceRepo.upsertRecent({
      projectId: session.projectId,
      title: session.manifest.title,
      projectType: session.manifest.projectType,
      packagePath: session.packagePath,
      archived: session.manifest.archived,
      documentCount: docs.length,
      createdAt: session.manifest.createdAt,
      updatedAt: nowIso,
      lastOpenedAt: nowIso,
    });
  }

  getDiagnosticsSummary() {
    return this.logger.getDiagnosticsSummary();
  }
}
