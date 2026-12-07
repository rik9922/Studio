import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as Y from 'yjs';
import {
  APP_VERSION,
  AiConnectorConfigSchema,
  EditionProfileConfigSchema,
  IPC_SCHEMA_VERSION,
  ManuscriptDocumentSchema,
  StudioError,
  type AiConnectorConfig,
  type AiProviderId,
  type AiStatusResult,
  type ArchiveExportResult,
  type AssetAuditIssue,
  type AssetAuditReport,
  type AssetRecord,
  type BackupResult,
  type BibliographyResult,
  type CitationPreflightReport,
  type CodexEntry,
  type CommandPayloadMap,
  type CompositionMasterPage,
  type CompositionPage,
  type CompositionPreflightReport,
  type DocumentContentResult,
  type DocumentSummary,
  type DomainEvent,
  type DuplicateSourceGroup,
  type EditionProfile,
  type EditorialGate,
  type ExportJobRecord,
  type ExportValidationReport,
  type ExtensionExecutionResult,
  type ExtensionInspectionResult,
  type ImportConversionReport,
  type ImportJobRecord,
  type InstalledExtensionRecord,
  type ManuscriptDocument,
  type ManuscriptNode,
  type OpenedProject,
  type PackageIntegrityReport,
  type PagePreviewResult,
  type PickFileResult,
  type PickSavePathResult,
  type PreflightIssue,
  type PreflightReport,
  type ProjectManifest,
  type RecentProjectEntry,
  type ResearchAnnotation,
  type ResearchImportTextResult,
  type ResearchSource,
  type ReviewSuggestion,
  type ReviewThread,
  type RevisionCompareResult,
  type RevisionSource,
  type RevisionSummary,
  type SearchHit,
  type SectionSummary,
  type SyncConfig,
  type SyncConflictRecord,
  type SyncRunResult,
  type WorkspaceLayout,
  type WorkspacePreferences,
  type WorkspaceStateResult,
  type WritingRitualsState,
} from '@ucs/contracts';
import {
  BUILTIN_COMPOSITION_MASTERS,
  DEFAULT_EDITION_CONFIG,
  applySuggestionToDocument,
  buildCitationPreflight,
  computeManuscriptStats,
  computeTextDiffLines,
  createInitialManifest,
  detectDuplicateSources,
  estimatePageCount,
  evaluateCompositionPreflight,
  evaluateManifestCompatibility,
  extractAssetReferences,
  extractOutline,
  extractPlainText,
  generateBibliography,
  generateUuidV7,
  parseResearchImportText,
  resolveInlineSuggestionMarksInDoc,
  sanitizeLinkHref,
  stripUnacceptedSuggestions,
  validateExtensionManifest,
  type AiProviderPort,
  type DirectoryPickerPort,
  type EnvironmentProbePort,
  type LoggerPort,
  type PdfRendererPort,
  type ProjectDatabaseFactory,
  type ProjectDatabaseHandle,
  type ProjectPackageStore,
  type SecretVaultPort,
  type SvgRasterizerPort,
  type WorkspaceRepository,
} from '@ucs/domain';
import {
  TRIM_DIMENSIONS,
  buildDocxArchive,
  buildEpub3Archive,
  compileDocumentsIntoBook,
  exportPortableProjectArchive,
  inspectFileMetadata,
  inspectPdfStructure,
  parseDocxToManuscript,
  parseMarkdownToManuscript,
  renderCompositionPagesToHtml,
  renderManuscriptToMarkdown,
  renderManuscriptToPagedHtml,
  renderManuscriptToStandaloneHtml,
  restorePortableProjectArchive,
  sanitizeFolderName,
  validateDocxArchive,
  validateEpub3Archive,
  validateHtmlExport,
  validateMarkdownExport,
  type EpubAssetFile,
} from '@ucs/project-format';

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
  pdfRenderer?: PdfRendererPort;
  svgRasterizer?: SvgRasterizerPort;
  secretVault?: SecretVaultPort;
  aiProvider?: AiProviderPort;
  emitEvent?: DomainEventEmitter;
}

export class StudioApplicationService {
  private readonly workspaceRepo: WorkspaceRepository;
  private readonly packageStore: ProjectPackageStore;
  private readonly dbFactory: ProjectDatabaseFactory;
  private readonly logger: LoggerPort;
  private readonly directoryPicker: DirectoryPickerPort;
  private readonly environmentProbe: EnvironmentProbePort;
  private readonly pdfRenderer?: PdfRendererPort;
  private readonly svgRasterizer?: SvgRasterizerPort;
  private readonly secretVault?: SecretVaultPort;
  private readonly aiProvider?: AiProviderPort;
  private readonly emitEventFn?: DomainEventEmitter;
  private readonly activeProjects = new Map<string, ActiveProjectSession>();
  private readonly inFlightCreates = new Map<string, Promise<OpenedProject>>();
  private readonly activeAiAbortControllers = new Map<string, AbortController>();

  constructor(deps: StudioApplicationDeps) {
    this.workspaceRepo = deps.workspaceRepo;
    this.packageStore = deps.packageStore;
    this.dbFactory = deps.dbFactory;
    this.logger = deps.logger;
    this.directoryPicker = deps.directoryPicker;
    this.environmentProbe = deps.environmentProbe;
    this.pdfRenderer = deps.pdfRenderer;
    this.svgRasterizer = deps.svgRasterizer;
    this.secretVault = deps.secretVault;
    this.aiProvider = deps.aiProvider;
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

  getWritingRituals(): WritingRitualsState {
    return this.workspaceRepo.getWritingRituals();
  }

  updateWritingRituals(
    input: CommandPayloadMap['workspace.updateWritingRituals'],
  ): WritingRitualsState {
    const current = this.workspaceRepo.getWritingRituals();
    const today = new Date().toISOString().slice(0, 10);
    let history = [...current.history];
    if (typeof input.addWordsDelta === 'number' && input.addWordsDelta > 0) {
      const idx = history.findIndex((h) => h.date === today);
      if (idx >= 0) {
        history[idx] = {
          date: today,
          wordsWritten: history[idx]!.wordsWritten + input.addWordsDelta,
        };
      } else {
        history.push({ date: today, wordsWritten: input.addWordsDelta });
      }
      history = history.slice(-90);
    }
    return this.workspaceRepo.saveWritingRituals({
      dailyGoalWords: input.dailyGoalWords ?? current.dailyGoalWords,
      sprintDurationMinutes: input.sprintDurationMinutes ?? current.sprintDurationMinutes,
      sprintEndsAt: input.sprintEndsAt !== undefined ? input.sprintEndsAt : current.sprintEndsAt,
      sprintRemainingSeconds:
        input.sprintRemainingSeconds !== undefined
          ? input.sprintRemainingSeconds
          : current.sprintRemainingSeconds,
      history,
    });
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

  async pickFile(input: CommandPayloadMap['workspace.pickFile']): Promise<PickFileResult> {
    if (!this.directoryPicker.pickFile) {
      return { cancelled: true, path: null };
    }
    const prefs = this.workspaceRepo.getPreferences();
    return this.directoryPicker.pickFile({
      title: input.title,
      defaultPath: input.defaultPath ?? prefs.defaultWorkspacePath,
      filters: input.filters,
    });
  }

  async pickSavePath(
    input: CommandPayloadMap['workspace.pickSavePath'],
  ): Promise<PickSavePathResult> {
    if (!this.directoryPicker.pickSavePath) {
      return { cancelled: true, path: null };
    }
    const prefs = this.workspaceRepo.getPreferences();
    return this.directoryPicker.pickSavePath({
      title: input.title,
      defaultPath: input.defaultPath ?? prefs.defaultWorkspacePath,
      filters: input.filters,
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

  async createDemoProject(correlationId: string): Promise<OpenedProject> {
    const opened = await this.createProject(
      {
        title: "The Cartographer's Atlas",
        subtitle: 'Notes on Typography, Paper & Distant Shores',
        author: 'Elena Vance',
        language: 'en',
        description:
          'An illustrated showcase edition demonstrating multi-chapter manuscripts, research citations, page composition spreads, cover artwork, and 3D presentation.',
        projectType: 'book',
        intendedOutput: 'Print PDF & EPUB 3',
        starterStructure: 'book-starter',
      },
      correlationId,
    );

    const projectId = opened.manifest.projectId;
    const session = this.getActiveSession(projectId);
    const nowIso = new Date().toISOString();

    // 1. Store rich custom SVG cover artwork + map plate asset
    const coverSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#172536"/>
      <stop offset="55%" stop-color="#1f364d"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f6d365"/>
      <stop offset="100%" stop-color="#c2822a"/>
    </linearGradient>
  </defs>
  <rect width="600" height="900" fill="url(#bg)"/>
  <rect x="28" y="28" width="544" height="844" fill="none" stroke="url(#gold)" stroke-width="2.5" stroke-opacity="0.7"/>
  <rect x="40" y="40" width="520" height="820" fill="none" stroke="url(#gold)" stroke-width="1" stroke-opacity="0.35"/>
  <circle cx="300" cy="495" r="148" fill="none" stroke="url(#gold)" stroke-width="1.5" stroke-opacity="0.6"/>
  <circle cx="300" cy="495" r="118" fill="none" stroke="url(#gold)" stroke-width="1" stroke-dasharray="4 6" stroke-opacity="0.5"/>
  <polygon points="300,335 322,473 460,495 322,517 300,655 278,517 140,495 278,473" fill="url(#gold)" fill-opacity="0.22" stroke="url(#gold)" stroke-width="1.5"/>
  <line x1="120" y1="495" x2="480" y2="495" stroke="url(#gold)" stroke-width="0.9" stroke-opacity="0.45"/>
  <line x1="300" y1="315" x2="300" y2="675" stroke="url(#gold)" stroke-width="0.9" stroke-opacity="0.45"/>
  <text x="300" y="135" text-anchor="middle" fill="#e2c275" font-family="Georgia, serif" font-size="16" letter-spacing="5">AN ILLUSTRATED EDITION</text>
  <text x="300" y="206" text-anchor="middle" fill="#f8fafc" font-family="Georgia, serif" font-size="28" font-weight="bold" letter-spacing="1">THE CARTOGRAPHER'S</text>
  <text x="300" y="262" text-anchor="middle" fill="#f8fafc" font-family="Georgia, serif" font-size="48" font-weight="bold" letter-spacing="4">ATLAS</text>
  <text x="300" y="308" text-anchor="middle" fill="#cbd5e1" font-family="Georgia, serif" font-style="italic" font-size="18">Notes on Typography, Paper &amp; Distant Shores</text>
  <text x="300" y="790" text-anchor="middle" fill="#f6d365" font-family="Georgia, serif" font-size="22" letter-spacing="3">ELENA VANCE</text>
  <text x="300" y="828" text-anchor="middle" fill="#94a3b8" font-family="Georgia, serif" font-size="13" letter-spacing="2">MERIDIAN PRESS · ARCHIVAL SERIES</text>
</svg>`;

    const plateSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="440" viewBox="0 0 720 440">
  <rect width="720" height="440" fill="#f5efe6"/>
  <rect x="18" y="18" width="684" height="404" fill="none" stroke="#8b7355" stroke-width="2"/>
  <path d="M 80 310 Q 180 190 290 250 T 500 180 T 640 230" fill="none" stroke="#2c4a6b" stroke-width="3"/>
  <path d="M 80 330 Q 210 250 340 290 T 640 270" fill="none" stroke="#8b7355" stroke-width="1.5" stroke-dasharray="5 5"/>
  <circle cx="290" cy="250" r="7" fill="#c2822a"/>
  <circle cx="500" cy="180" r="7" fill="#c2822a"/>
  <text x="360" y="74" text-anchor="middle" fill="#292524" font-family="Georgia, serif" font-size="22" font-weight="bold">PLATE I — NORTHERN MERIDIAN SURVEY</text>
  <text x="360" y="388" text-anchor="middle" fill="#57534e" font-family="Georgia, serif" font-style="italic" font-size="15">Engraved after field notebooks kept aboard the Meridian, 1894</text>
</svg>`;

    const coverAsset = await this.storeAssetBuffer(
      session,
      'cartographer-cover.svg',
      Buffer.from(coverSvg, 'utf8'),
      correlationId,
    );
    const plateAsset = await this.storeAssetBuffer(
      session,
      'northern-meridian-plate.svg',
      Buffer.from(plateSvg, 'utf8'),
      correlationId,
    );

    // 2. Attach cover artwork to manifest and default Edition Profile
    await this.updateProjectMetadata({ projectId, coverAssetId: coverAsset.id }, correlationId);
    const profiles = this.listEditionProfiles(projectId);
    if (profiles[0]) {
      await this.updateEditionProfile(
        {
          projectId,
          profileId: profiles[0].id,
          name: '6×9 Hardcover Trade',
          config: {
            trimSize: '6x9-trade',
            bookStyle: 'classic',
            dropCaps: true,
            sceneBreakOrnament: 'asterism',
            coverAssetId: coverAsset.id,
          },
        },
        correlationId,
      );
    }

    // 3. Populate Chapter 1 & create Chapter 2 with rich prose, headings, quotes, scene breaks, and plate image
    const starterDoc = opened.documents[0];
    if (starterDoc) {
      await this.renameDocument(
        {
          projectId,
          documentId: starterDoc.id,
          title: 'Chapter I — The Brass Compass',
          wordGoal: 1200,
        },
        correlationId,
      );
      if (starterDoc.sections[0]) {
        await this.updateSection(
          {
            projectId,
            documentId: starterDoc.id,
            sectionId: starterDoc.sections[0].id,
            title: 'Scene 1: Chartroom at Dawn',
            synopsis: 'Elena inspects the archival brass compass and charts the winter meridian.',
          },
          correlationId,
        );
      }
      await this.createSection(
        {
          projectId,
          documentId: starterDoc.id,
          title: 'Scene 2: The Paper Mill',
          kind: 'section',
        },
        correlationId,
      );

      await this.saveDocumentContent(
        {
          projectId,
          documentId: starterDoc.id,
          createRevision: true,
          revisionSource: 'manual',
          document: {
            schemaVersion: 1,
            type: 'doc',
            content: [
              {
                type: 'heading',
                attrs: { level: 1 },
                content: [{ type: 'text', text: 'Chapter I — The Brass Compass' }],
              },
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'Every enduring atlas begins not with ink or copperplate, but with a stubborn silence between latitudes. On the oak drafting table beside the north window, the brass dividers cast long amber shadows across rag-cotton sheets milled specifically to survive salt air and winter damp.',
                  },
                ],
              },
              {
                type: 'blockquote',
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      {
                        type: 'text',
                        text: '“To measure a coastline honestly is to confess how much of the sea remains unmapped.”',
                      },
                    ],
                  },
                ],
              },
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'By nine o’clock the harbor fog had lifted enough to reveal the red stone lighthouse on Outer Shoal. Elena compared the 1894 survey bearings against her own pocket sextant readings, marking three subtle corrections in carmine ink.',
                  },
                ],
              },
              { type: 'horizontalRule' },
              {
                type: 'heading',
                attrs: { level: 2 },
                content: [{ type: 'text', text: 'The Northern Survey Plate' }],
              },
              {
                type: 'image',
                attrs: {
                  assetId: plateAsset.id,
                  alt: 'Northern Meridian Survey Plate',
                  caption: 'Plate I — Northern Meridian Survey (1894 archival plate)',
                },
              },
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'Each soundings line was spaced with the same care a master compositor gives to lead type: generous margins to let the eye rest, crisp hairlines for depth contours, and Roman capitals reserved solely for capes that had earned their names through winter crossings.',
                  },
                ],
              },
            ],
          },
        },
        correlationId,
      );
    }

    const ch2 = await this.createDocument(
      {
        projectId,
        title: 'Chapter II — Lead, Rag & Presswork',
        documentType: 'chapter',
        language: 'en',
      },
      correlationId,
    );
    await this.createSection(
      { projectId, documentId: ch2.id, title: 'Binding & Signature Folding', kind: 'chapter' },
      correlationId,
    );
    await this.saveDocumentContent(
      {
        projectId,
        documentId: ch2.id,
        createRevision: true,
        revisionSource: 'manual',
        document: {
          schemaVersion: 1,
          type: 'doc',
          content: [
            {
              type: 'heading',
              attrs: { level: 1 },
              content: [{ type: 'text', text: 'Chapter II — Lead, Rag & Presswork' }],
            },
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'When the manuscript arrived at the bindery in late October, the pressman tested three weights of cream laid paper before settling on ninety-gram cotton stock. A book meant to travel in a coat pocket must open flat without cracking its sewn spine.',
                },
              ],
            },
            { type: 'horizontalRule' },
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Final proofs were inspected by candlelight and daylight alike—checking drop caps, running headers, and folio balance across every facing spread.',
                },
              ],
            },
          ],
        },
      },
      correlationId,
    );

    // 4. Add Research Sources & Annotations
    const src1 = this.createResearchSource(
      {
        projectId,
        sourceType: 'book',
        title: 'The Elements of Typographic Style',
        authors: ['Robert Bringhurst'],
        publisher: 'Hartley & Marks',
        publicationDate: '2012',
        identifier: 'ISBN 978-0881792126',
        language: 'en',
      },
      correlationId,
    );
    this.createResearchAnnotation(
      {
        projectId,
        sourceId: src1.id,
        documentId: starterDoc?.id ?? null,
        kind: 'quote',
        locator: 'p. 144',
        quoteText:
          'Page proportions rooted in harmonic intervals give the hand and eye quiet room.',
        noteText: 'Used for 6x9 trade paperback margin proportions and running header placement.',
      },
      correlationId,
    );
    this.createResearchSource(
      {
        projectId,
        sourceType: 'archive',
        title: 'Meridian Hydrographic Survey Logbook',
        authors: ['H. Lindqvist'],
        publisher: 'North Sea Admiralty Archive',
        publicationDate: '1894',
        identifier: 'ARC-1894-NS04',
        assetId: plateAsset.id,
        language: 'en',
      },
      correlationId,
    );

    // 5. Create Composition Studio Spread Pages
    const p1 = this.createCompositionPage(
      {
        projectId,
        masterName: 'title',
        widthMm: 152.4,
        heightMm: 228.6,
        marginTopMm: 20,
        marginBottomMm: 20,
        marginInsideMm: 22,
        marginOutsideMm: 18,
        bleedMm: 3,
      },
      correlationId,
    );
    this.saveCompositionFrames(
      {
        projectId,
        pageId: p1.id,
        frames: [
          {
            frameType: 'image',
            xMm: 22,
            yMm: 24,
            widthMm: 108,
            heightMm: 66,
            zIndex: 0,
            locked: false,
            visible: true,
            columns: 1,
            assetId: plateAsset.id,
            fillColor: '#F5EFE6',
            strokeColor: '#8B7355',
            fontSizePt: 11,
            fontFamily: 'serif',
            textAlign: 'left',
            opacity: 1,
            rotationDeg: 0,
            imageFit: 'contain',
          },
          {
            frameType: 'text',
            xMm: 22,
            yMm: 100,
            widthMm: 108,
            heightMm: 32,
            zIndex: 1,
            locked: false,
            visible: true,
            columns: 1,
            textContent: "THE CARTOGRAPHER'S ATLAS\nNotes on Typography, Paper & Distant Shores",
            fillColor: null,
            strokeColor: null,
            fontSizePt: 18,
            fontFamily: 'serif',
            textAlign: 'center',
            opacity: 1,
            rotationDeg: 0,
            imageFit: 'cover',
          },
          {
            frameType: 'text',
            xMm: 22,
            yMm: 140,
            widthMm: 108,
            heightMm: 64,
            zIndex: 2,
            locked: false,
            visible: true,
            columns: 2,
            textContent:
              'Every enduring atlas begins with quiet margins, honest coastlines, and paper milled to survive salt air. In these pages we trace the craft of bookmaking from lead type to stitched signatures.',
            fillColor: null,
            strokeColor: null,
            fontSizePt: 10.5,
            fontFamily: 'serif',
            textAlign: 'justify',
            opacity: 1,
            rotationDeg: 0,
            imageFit: 'cover',
          },
        ],
      },
      correlationId,
    );

    const p2 = this.createCompositionPage(
      {
        projectId,
        masterName: 'full-bleed',
        widthMm: 152.4,
        heightMm: 228.6,
        marginTopMm: 20,
        marginBottomMm: 20,
        marginInsideMm: 22,
        marginOutsideMm: 18,
        bleedMm: 3,
      },
      correlationId,
    );
    this.saveCompositionFrames(
      {
        projectId,
        pageId: p2.id,
        frames: [
          {
            frameType: 'image',
            xMm: -3,
            yMm: -3,
            widthMm: 158.4,
            heightMm: 234.6,
            zIndex: 0,
            locked: false,
            visible: true,
            columns: 1,
            assetId: coverAsset.id,
            fillColor: '#172536',
            strokeColor: null,
            fontSizePt: 11,
            fontFamily: 'serif',
            textAlign: 'left',
            opacity: 1,
            rotationDeg: 0,
            imageFit: 'cover',
          },
        ],
      },
      correlationId,
    );

    this.logger.info('project.demo_created', { correlationId, projectId, nowIso });
    return this.openProject({ projectId }, correlationId);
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
        ...(input.coverAssetId !== undefined ? { coverAssetId: input.coverAssetId } : {}),
        ...(input.wordGoal !== undefined ? { wordGoal: input.wordGoal } : {}),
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
      documentType: input.documentType,
      status: input.status,
      synopsis: input.synopsis,
      sortOrder: input.sortOrder,
      language: input.language,
      wordGoal: input.wordGoal,
      nowIso,
    });

    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('DocumentUpdated', doc.id, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: doc.id,
    });

    return doc;
  }

  async reorderDocuments(
    input: CommandPayloadMap['document.reorder'],
    correlationId: string,
  ): Promise<DocumentSummary[]> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const nowIso = new Date().toISOString();
    const docs = session.db.reorderDocuments(input.orderedDocumentIds, nowIso);
    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('DocumentUpdated', input.projectId, session.revision, correlationId, {
      projectId: session.projectId,
      reordered: true,
    });
    return docs;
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

  async updateSection(
    input: CommandPayloadMap['document.updateSection'],
    correlationId: string,
  ): Promise<SectionSummary[]> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const nowIso = new Date().toISOString();
    const sections = session.db.updateSection({
      documentId: input.documentId,
      sectionId: input.sectionId,
      title: input.title,
      kind: input.kind,
      synopsis: input.synopsis,
      moveDirection: input.moveDirection,
      targetPosition: input.targetPosition,
      nowIso,
    });
    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('DocumentUpdated', input.documentId, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: input.documentId,
    });
    return sections;
  }

  async deleteSection(
    input: CommandPayloadMap['document.deleteSection'],
    correlationId: string,
  ): Promise<{ deleted: boolean }> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const nowIso = new Date().toISOString();
    const deleted = session.db.deleteSection(input.documentId, input.sectionId, nowIso);
    if (deleted) {
      await this.touchProjectAfterDocumentChange(session, nowIso);
      this.emit('DocumentUpdated', input.documentId, session.revision, correlationId, {
        projectId: session.projectId,
        documentId: input.documentId,
      });
    }
    return { deleted };
  }

  // ============================================================================
  // M2-M3: Canonical ManuscriptDocument Content, Search & Revisions
  // ============================================================================

  getDocumentContent(input: CommandPayloadMap['document.getContent']): DocumentContentResult {
    const session = this.getActiveSession(input.projectId);
    const docMeta = session.db.getDocument(input.documentId);
    if (!docMeta) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${input.documentId}" was not found.`);
    }
    const content = session.db.getDocumentContent(input.documentId);
    if (!content) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${input.documentId}" was not found.`);
    }
    return {
      documentId: docMeta.id,
      projectId: session.projectId,
      title: docMeta.title,
      revisionNumber: content.revisionNumber,
      updatedAt: content.updatedAt,
      document: content.document,
      outline: extractOutline(content.document),
      stats: computeManuscriptStats(content.document),
    };
  }

  async saveDocumentContent(
    input: CommandPayloadMap['document.saveContent'],
    correlationId: string,
  ): Promise<DocumentContentResult> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const docMeta = session.db.getDocument(input.documentId);
    if (!docMeta) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${input.documentId}" was not found.`);
    }

    const nowIso = new Date().toISOString();
    const plainText = extractPlainText(input.document);
    const stats = computeManuscriptStats(input.document);
    const excerpt = plainText.replace(/\s+/g, ' ').trim().slice(0, 140);
    const assetIds = extractAssetReferences(input.document);

    session.db.saveDocumentContent({
      documentId: input.documentId,
      title: docMeta.title,
      document: input.document,
      plainText,
      wordCount: stats.wordCount,
      excerpt,
      assetIds,
      nowIso,
    });

    if (input.createRevision) {
      this.writeRevisionSnapshot(
        session,
        input.documentId,
        input.document,
        input.revisionSource ?? 'manual',
        nowIso,
      );
    }

    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('DocumentContentSaved', input.documentId, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: input.documentId,
    });

    return this.getDocumentContent({
      projectId: input.projectId,
      documentId: input.documentId,
    });
  }

  searchDocuments(input: CommandPayloadMap['document.search']): SearchHit[] {
    const session = this.getActiveSession(input.projectId);
    return session.db.searchDocuments(input.query, input.limit);
  }

  listRevisions(input: CommandPayloadMap['revision.list']): RevisionSummary[] {
    const session = this.getActiveSession(input.projectId);
    return session.db.listRevisions(input.documentId);
  }

  async createRevision(
    input: CommandPayloadMap['revision.create'],
    correlationId: string,
  ): Promise<RevisionSummary> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const current = this.getDocumentContent({
      projectId: input.projectId,
      documentId: input.documentId,
    });
    const nowIso = new Date().toISOString();
    const rev = this.writeRevisionSnapshot(
      session,
      input.documentId,
      current.document,
      input.source,
      nowIso,
    );
    this.emit('RevisionCreated', rev.id, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: input.documentId,
      revisionNumber: rev.revisionNumber,
    });
    return rev;
  }

  private loadVerifiedRevisionSnapshot(
    session: ActiveProjectSession,
    documentId: string,
    revisionId: string,
  ): { rev: RevisionSummary; document: ManuscriptDocument } {
    const rev = session.db.getRevision(revisionId);
    if (!rev || rev.documentId !== documentId) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Revision "${revisionId}" was not found.`);
    }
    const absSnapshotPath = path.resolve(session.packagePath, rev.snapshotPath);
    if (!fs.existsSync(absSnapshotPath)) {
      throw new StudioError(
        'ASSET_MISSING',
        `Revision snapshot file "${rev.snapshotPath}" is missing on disk.`,
      );
    }
    const rawBytes = fs.readFileSync(absSnapshotPath);
    const actualSha = crypto.createHash('sha256').update(rawBytes).digest('hex');
    if (actualSha !== rev.snapshotSha256) {
      throw new StudioError(
        'ASSET_HASH_MISMATCH',
        `Revision #${rev.revisionNumber} failed SHA-256 integrity verification.`,
      );
    }
    const parsedDoc = ManuscriptDocumentSchema.safeParse(JSON.parse(rawBytes.toString('utf8')));
    if (!parsedDoc.success) {
      throw new StudioError(
        'SCHEMA_UNSUPPORTED',
        `Revision #${rev.revisionNumber} snapshot JSON is not a valid ManuscriptDocument.`,
      );
    }
    return { rev, document: parsedDoc.data };
  }

  compareRevision(input: CommandPayloadMap['revision.compare']): RevisionCompareResult {
    const session = this.getActiveSession(input.projectId);
    const { rev, document: snapshotDoc } = this.loadVerifiedRevisionSnapshot(
      session,
      input.documentId,
      input.revisionId,
    );
    const current = this.getDocumentContent({
      projectId: input.projectId,
      documentId: input.documentId,
    });
    const beforeText = extractPlainText(snapshotDoc);
    const afterText = extractPlainText(current.document);
    return {
      revisionId: rev.id,
      revisionNumber: rev.revisionNumber,
      beforeWords: computeManuscriptStats(snapshotDoc).wordCount,
      afterWords: current.stats.wordCount,
      lines: computeTextDiffLines(beforeText, afterText),
    };
  }

  async restoreRevision(
    input: CommandPayloadMap['revision.restore'],
    correlationId: string,
  ): Promise<DocumentContentResult> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);

    const { rev, document: snapshotDoc } = this.loadVerifiedRevisionSnapshot(
      session,
      input.documentId,
      input.revisionId,
    );

    // Create a safety pre-restore snapshot of current state first
    const current = this.getDocumentContent({
      projectId: input.projectId,
      documentId: input.documentId,
    });
    const nowIso = new Date().toISOString();
    this.writeRevisionSnapshot(session, input.documentId, current.document, 'pre-restore', nowIso);

    const restored = await this.saveDocumentContent(
      {
        projectId: input.projectId,
        documentId: input.documentId,
        document: snapshotDoc,
      },
      correlationId,
    );

    this.emit('RevisionRestored', input.documentId, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: input.documentId,
      restoredRevisionId: rev.id,
    });

    return restored;
  }

  private writeRevisionSnapshot(
    session: ActiveProjectSession,
    documentId: string,
    document: ManuscriptDocument,
    source: RevisionSource,
    nowIso: string,
  ): RevisionSummary {
    const revId = generateUuidV7();
    const revisionsDir = path.join(session.packagePath, 'revisions');
    fs.mkdirSync(revisionsDir, { recursive: true });
    const relativePath = `revisions/${documentId}-${revId}.json`;
    const absPath = path.join(session.packagePath, relativePath);
    const bytes = Buffer.from(`${JSON.stringify(document, null, 2)}\n`, 'utf8');
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const tmp = `${absPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, absPath);

    return session.db.createRevision({
      id: revId,
      documentId,
      snapshotPath: relativePath,
      snapshotSha256: sha256,
      source,
      nowIso,
    });
  }

  // ============================================================================
  // M4: SHA-256 Asset Store & Integrity Audit (UCS-ASSET-001..005)
  // ============================================================================

  listAssets(projectId: string): AssetRecord[] {
    const session = this.getActiveSession(projectId);
    return session.db.listAssets();
  }

  async importAsset(
    input: CommandPayloadMap['asset.import'],
    correlationId: string,
  ): Promise<AssetRecord> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);

    const resolvedSource = path.resolve(input.sourcePath);
    if (!fs.existsSync(resolvedSource) || !fs.statSync(resolvedSource).isFile()) {
      throw new StudioError('ASSET_MISSING', `File not found at "${resolvedSource}".`);
    }

    const bytes = fs.readFileSync(resolvedSource);
    const originalName = path.basename(resolvedSource);
    const asset = await this.storeAssetBuffer(session, originalName, bytes, correlationId);
    return asset;
  }

  private async storeAssetBuffer(
    session: ActiveProjectSession,
    originalName: string,
    bytes: Buffer,
    correlationId: string,
  ): Promise<AssetRecord> {
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const existing = session.db.getAssetBySha256(sha256);
    if (existing) {
      // Ensure immutable original exists on disk
      const existingAbs = path.join(session.packagePath, existing.relativePath);
      if (!fs.existsSync(existingAbs)) {
        fs.mkdirSync(path.dirname(existingAbs), { recursive: true });
        fs.writeFileSync(existingAbs, bytes);
      }
      return existing;
    }

    const ext =
      path
        .extname(originalName)
        .toLowerCase()
        .replace(/[^.a-z0-9]/g, '') || '.bin';
    const relativePath = `assets/originals/${sha256}${ext}`;
    const absPath = path.join(session.packagePath, relativePath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });

    // Immutable write: never overwrite an existing content-addressed original
    if (!fs.existsSync(absPath)) {
      const tmp = `${absPath}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, absPath);
    }

    const meta = inspectFileMetadata(originalName, bytes);
    const nowIso = new Date().toISOString();
    const asset = session.db.insertAsset({
      id: generateUuidV7(),
      projectId: session.projectId,
      sha256,
      relativePath,
      originalName,
      mimeType: meta.mimeType,
      byteSize: bytes.length,
      width: meta.width,
      height: meta.height,
      nowIso,
    });

    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('AssetImported', asset.id, session.revision, correlationId, {
      projectId: session.projectId,
      assetId: asset.id,
      mimeType: asset.mimeType,
    });

    return asset;
  }

  readAssetDataUrl(input: CommandPayloadMap['asset.readDataUrl']): {
    dataUrl: string;
    mimeType: string;
  } {
    const session = this.getActiveSession(input.projectId);
    const asset = session.db.getAsset(input.assetId);
    if (!asset) {
      throw new StudioError('ASSET_MISSING', `Asset "${input.assetId}" was not found.`);
    }
    const absPath = path.resolve(session.packagePath, asset.relativePath);
    if (!fs.existsSync(absPath)) {
      throw new StudioError(
        'ASSET_MISSING',
        `Asset file "${asset.relativePath}" is missing on disk.`,
      );
    }
    const bytes = fs.readFileSync(absPath);
    const base64 = bytes.toString('base64');
    return {
      dataUrl: `data:${asset.mimeType};base64,${base64}`,
      mimeType: asset.mimeType,
    };
  }

  auditAssets(projectId: string): AssetAuditReport {
    const session = this.getActiveSession(projectId);
    const assets = session.db.listAssets();
    const assetById = new Map(assets.map((a) => [a.id, a]));
    const issues: AssetAuditIssue[] = [];

    // 1. Verify every DB asset exists on disk and matches its SHA-256 hash
    for (const asset of assets) {
      const absPath = path.resolve(session.packagePath, asset.relativePath);
      if (!fs.existsSync(absPath)) {
        issues.push({
          severity: 'error',
          code: 'ASSET_MISSING',
          assetId: asset.id,
          message: `Asset "${asset.originalName}" is missing from ${asset.relativePath}.`,
        });
        continue;
      }
      const bytes = fs.readFileSync(absPath);
      const actualSha = crypto.createHash('sha256').update(bytes).digest('hex');
      if (actualSha !== asset.sha256) {
        issues.push({
          severity: 'error',
          code: 'ASSET_HASH_MISMATCH',
          assetId: asset.id,
          message: `Asset "${asset.originalName}" failed SHA-256 check (file modified or corrupted).`,
        });
      }
    }

    // 2. Scan all documents for broken image assetId references
    const docs = session.db.listDocuments();
    let totalRefs = 0;
    for (const doc of docs) {
      const content = session.db.getDocumentContent(doc.id);
      if (!content) continue;
      const refs = extractAssetReferences(content.document);
      totalRefs += refs.length;
      for (const refId of refs) {
        if (!assetById.has(refId)) {
          issues.push({
            severity: 'error',
            code: 'ORPHAN_REFERENCE',
            assetId: refId,
            documentId: doc.id,
            message: `Document "${doc.title}" references missing asset ID "${refId}".`,
          });
        }
      }
    }

    return {
      checkedAt: new Date().toISOString(),
      ok: issues.length === 0,
      totalAssets: assets.length,
      totalReferences: totalRefs,
      issues,
    };
  }

  async deleteAsset(
    input: CommandPayloadMap['asset.delete'],
    correlationId: string,
  ): Promise<{ deleted: boolean }> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const asset = session.db.getAsset(input.assetId);
    if (!asset) {
      throw new StudioError('ASSET_MISSING', `Asset "${input.assetId}" was not found.`);
    }
    if (asset.referenceCount > 0 && !input.force) {
      throw new StudioError(
        'VALIDATION_ERROR',
        `Asset "${asset.originalName}" is referenced in ${asset.referenceCount} document(s). Remove references or pass force=true to delete.`,
      );
    }
    const usedAsCover =
      session.manifest.coverAssetId === input.assetId ||
      session.db.listEditionProfiles().some((p) => p.config.coverAssetId === input.assetId);
    if (usedAsCover && !input.force) {
      throw new StudioError(
        'VALIDATION_ERROR',
        `Asset "${asset.originalName}" is assigned as Book Cover artwork. Unassign it before deleting.`,
      );
    }

    const deleted = session.db.deleteAsset(input.assetId);
    const nowIso = new Date().toISOString();
    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('AssetDeleted', input.assetId, session.revision, correlationId, {
      projectId: session.projectId,
      assetId: input.assetId,
    });
    return { deleted };
  }

  // ============================================================================
  // M4: Backup & Portable Project Archive (UCS-PROJ-004, UCS-PROJ-005)
  // ============================================================================

  private assertOutputAllowedForSession(
    session: ActiveProjectSession,
    outputPath: string | undefined,
    actionLabel: string,
  ): void {
    if (!session.readOnly) return;
    if (!outputPath) {
      throw new StudioError(
        'PERMISSION_DENIED',
        `Cannot write ${actionLabel} inside a read-only project package. Provide an explicit external destination path.`,
      );
    }
    const resolvedOut = path.resolve(outputPath);
    const resolvedPkg = path.resolve(session.packagePath);
    if (resolvedOut === resolvedPkg || resolvedOut.startsWith(`${resolvedPkg}${path.sep}`)) {
      throw new StudioError(
        'PERMISSION_DENIED',
        `Cannot write ${actionLabel} inside a read-only project package.`,
      );
    }
  }

  async createBackup(
    input: CommandPayloadMap['backup.create'],
    correlationId: string,
  ): Promise<BackupResult> {
    const session = this.getActiveSession(input.projectId);
    this.assertOutputAllowedForSession(session, input.destinationPath, 'backup');
    const nowIso = new Date().toISOString();
    const stamp = nowIso.replace(/[:.]/g, '-');
    const backupPath = input.destinationPath
      ? path.resolve(input.destinationPath)
      : path.join(session.packagePath, 'backups', `project-backup-${stamp}.sqlite`);

    await session.db.backupTo(backupPath);
    const checkDb = this.dbFactory.openProjectDatabase(backupPath, { readOnly: true });
    let integrityOk: boolean;
    try {
      integrityOk = checkDb.checkIntegrity().ok;
    } finally {
      checkDb.close();
    }

    const stat = fs.statSync(backupPath);
    this.emit('BackupCreated', session.projectId, session.revision, correlationId, {
      projectId: session.projectId,
      integrityOk,
    });

    return {
      backupPath,
      createdAt: nowIso,
      byteSize: stat.size,
      integrityOk,
    };
  }

  async exportArchive(
    input: CommandPayloadMap['backup.exportArchive'],
    correlationId: string,
  ): Promise<ArchiveExportResult> {
    const session = this.getActiveSession(input.projectId);
    this.assertOutputAllowedForSession(session, input.destinationPath, 'portable archive');
    const slug = sanitizeFolderName(session.manifest.title);
    const stamp = new Date().toISOString().slice(0, 10);
    const destPath = input.destinationPath
      ? path.resolve(input.destinationPath)
      : path.join(session.packagePath, 'backups', `${slug}-${stamp}.ucs-archive.zip`);

    const result = await exportPortableProjectArchive({
      packagePath: session.packagePath,
      manifest: session.manifest,
      destinationZipPath: destPath,
      liveDbHandle: session.db,
    });

    this.emit('ArchiveExported', session.projectId, session.revision, correlationId, {
      projectId: session.projectId,
      fileCount: result.fileCount,
    });
    return result;
  }

  async restoreArchive(
    input: CommandPayloadMap['backup.restoreArchive'],
    correlationId: string,
  ): Promise<OpenedProject> {
    const prefs = this.workspaceRepo.getPreferences();
    const destParent = path.resolve(input.destinationParentDirectory ?? prefs.defaultWorkspacePath);
    const restored = await restorePortableProjectArchive({
      archivePath: path.resolve(input.archivePath),
      destinationParentDirectory: destParent,
      dbFactory: this.dbFactory,
      appVersion: APP_VERSION,
      newTitle: input.newTitle,
    });

    return this.openProject({ projectPath: restored.packagePath }, correlationId);
  }

  // ============================================================================
  // M5: Non-Destructive Markdown & DOCX Importers (UCS-IO-001, UCS-IO-002, UCS-IO-006)
  // ============================================================================

  async importMarkdown(
    input: CommandPayloadMap['import.markdown'],
    correlationId: string,
  ): Promise<{ job: ImportJobRecord; document: DocumentSummary }> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);

    const resolvedSource = path.resolve(input.sourcePath);
    if (!fs.existsSync(resolvedSource) || !fs.statSync(resolvedSource).isFile()) {
      throw new StudioError('ASSET_MISSING', `Markdown file not found at "${resolvedSource}".`);
    }

    const rawBytes = fs.readFileSync(resolvedSource);
    const sourceName = path.basename(resolvedSource);
    const fallbackTitle =
      input.title?.trim() ||
      path.basename(sourceName, path.extname(sourceName)) ||
      'Imported Markdown';

    // Non-destructive: preserve original source file in immutable SHA-256 asset store
    const sourceAsset = await this.storeAssetBuffer(session, sourceName, rawBytes, correlationId);
    const parsed = parseMarkdownToManuscript(rawBytes.toString('utf8'), fallbackTitle);

    const docTitle = input.title?.trim() || parsed.inferredTitle;
    const nowIso = new Date().toISOString();
    const doc = session.db.createDocument({
      id: generateUuidV7(),
      projectId: session.projectId,
      title: docTitle,
      documentType: 'manuscript',
      language: session.manifest.language || 'en',
      nowIso,
    });

    const plainText = extractPlainText(parsed.document);
    const assetIds = extractAssetReferences(parsed.document);
    session.db.saveDocumentContent({
      documentId: doc.id,
      title: doc.title,
      document: parsed.document,
      plainText,
      assetIds,
      nowIso,
    });
    this.writeRevisionSnapshot(session, doc.id, parsed.document, 'pre-import', nowIso);

    const report: ImportConversionReport = {
      sourceFormat: 'markdown',
      sourceName,
      sourceAssetId: sourceAsset.id,
      sourceSha256: sourceAsset.sha256,
      createdDocumentId: doc.id,
      convertedCounts: parsed.convertedCounts,
      unsupportedConstructs: parsed.unsupportedConstructs,
      warnings: parsed.warnings,
    };

    const status =
      parsed.unsupportedConstructs.length > 0 || parsed.warnings.length > 0
        ? 'partial'
        : 'completed';
    const job = session.db.insertImportJob({
      id: generateUuidV7(),
      sourceName,
      sourceSha256: sourceAsset.sha256,
      status,
      report,
      createdAt: nowIso,
      completedAt: new Date().toISOString(),
    });

    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('ProjectImported', doc.id, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: doc.id,
      sourceFormat: 'markdown',
    });

    return { job, document: session.db.getDocument(doc.id)! };
  }

  async importDocx(
    input: CommandPayloadMap['import.docx'],
    correlationId: string,
  ): Promise<{ job: ImportJobRecord; document: DocumentSummary }> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);

    const resolvedSource = path.resolve(input.sourcePath);
    if (!fs.existsSync(resolvedSource) || !fs.statSync(resolvedSource).isFile()) {
      throw new StudioError('ASSET_MISSING', `DOCX file not found at "${resolvedSource}".`);
    }

    const rawBytes = fs.readFileSync(resolvedSource);
    const sourceName = path.basename(resolvedSource);
    const fallbackTitle =
      input.title?.trim() || path.basename(sourceName, path.extname(sourceName)) || 'Imported DOCX';

    // Validate & parse DOCX BEFORE storing in Project Assets so invalid files never pollute the store
    const parsed = parseDocxToManuscript(rawBytes, fallbackTitle);

    // Non-destructive: preserve original .docx in immutable SHA-256 asset store
    const sourceAsset = await this.storeAssetBuffer(session, sourceName, rawBytes, correlationId);

    // Import embedded DOCX media into project SHA-256 asset store and bind assetId onto image nodes
    const relToAssetId = new Map<string, string>();
    for (const media of parsed.embeddedMedia ?? []) {
      const importedMedia = await this.storeAssetBuffer(
        session,
        media.fileName,
        media.data,
        correlationId,
      );
      relToAssetId.set(media.relId, importedMedia.id);
    }

    const bindMedia = (nodes: ManuscriptNode[]): ManuscriptNode[] =>
      nodes.map((node) => {
        if (node.type === 'image' && typeof node.attrs?.['relId'] === 'string') {
          const assetId = relToAssetId.get(node.attrs['relId']);
          if (assetId) {
            return {
              ...node,
              attrs: {
                assetId,
                alt: node.attrs['alt'] ?? '',
              },
            };
          }
        }
        if (node.content) {
          return { ...node, content: bindMedia(node.content) };
        }
        return node;
      });

    const boundDocument: ManuscriptDocument = {
      ...parsed.document,
      content: bindMedia(parsed.document.content),
    };

    const docTitle = input.title?.trim() || parsed.inferredTitle;
    const nowIso = new Date().toISOString();
    const doc = session.db.createDocument({
      id: generateUuidV7(),
      projectId: session.projectId,
      title: docTitle,
      documentType: 'manuscript',
      language: session.manifest.language || 'en',
      nowIso,
    });

    const plainText = extractPlainText(boundDocument);
    const assetIds = extractAssetReferences(boundDocument);
    session.db.saveDocumentContent({
      documentId: doc.id,
      title: doc.title,
      document: boundDocument,
      plainText,
      assetIds,
      nowIso,
    });
    this.writeRevisionSnapshot(session, doc.id, boundDocument, 'pre-import', nowIso);

    const report: ImportConversionReport = {
      sourceFormat: 'docx',
      sourceName,
      sourceAssetId: sourceAsset.id,
      sourceSha256: sourceAsset.sha256,
      createdDocumentId: doc.id,
      convertedCounts: parsed.convertedCounts,
      unsupportedConstructs: parsed.unsupportedConstructs,
      warnings: parsed.warnings,
    };

    const status =
      parsed.unsupportedConstructs.length > 0 || parsed.warnings.length > 0
        ? 'partial'
        : 'completed';
    const job = session.db.insertImportJob({
      id: generateUuidV7(),
      sourceName,
      sourceSha256: sourceAsset.sha256,
      status,
      report,
      createdAt: nowIso,
      completedAt: new Date().toISOString(),
    });

    await this.touchProjectAfterDocumentChange(session, nowIso);
    this.emit('ProjectImported', doc.id, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: doc.id,
      sourceFormat: 'docx',
    });

    return { job, document: session.db.getDocument(doc.id)! };
  }

  listImportJobs(projectId: string): ImportJobRecord[] {
    const session = this.getActiveSession(projectId);
    return session.db.listImportJobs();
  }

  // ============================================================================
  // M6-M7: Edition Profiles, Preflight, Preview & Validated Publishing
  // ============================================================================

  listEditionProfiles(projectId: string): EditionProfile[] {
    const session = this.getActiveSession(projectId);
    return session.db.listEditionProfiles();
  }

  async createEditionProfile(
    input: CommandPayloadMap['edition.create'],
    correlationId: string,
  ): Promise<EditionProfile> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const nowIso = new Date().toISOString();
    const config = EditionProfileConfigSchema.parse({
      ...DEFAULT_EDITION_CONFIG,
      ...input.config,
    });
    const profile = session.db.createEditionProfile({
      id: generateUuidV7(),
      projectId: session.projectId,
      name: input.name,
      target: input.target,
      config,
      nowIso,
    });
    this.emit('EditionProfileSaved', profile.id, session.revision, correlationId, {
      projectId: session.projectId,
      profileId: profile.id,
    });
    return profile;
  }

  async updateEditionProfile(
    input: CommandPayloadMap['edition.update'],
    correlationId: string,
  ): Promise<EditionProfile> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const existing = session.db.getEditionProfile(input.profileId);
    if (!existing) {
      throw new StudioError(
        'DOCUMENT_NOT_FOUND',
        `Edition profile "${input.profileId}" not found.`,
      );
    }
    const nowIso = new Date().toISOString();
    const mergedConfig = input.config
      ? EditionProfileConfigSchema.parse({ ...existing.config, ...input.config })
      : existing.config;
    const updated = session.db.updateEditionProfile({
      profileId: input.profileId,
      name: input.name,
      target: input.target,
      config: mergedConfig,
      nowIso,
    });
    this.emit('EditionProfileSaved', updated.id, session.revision, correlationId, {
      projectId: session.projectId,
      profileId: updated.id,
    });
    return updated;
  }

  deleteEditionProfile(input: CommandPayloadMap['edition.delete']): { deleted: boolean } {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    return { deleted: session.db.deleteEditionProfile(input.profileId) };
  }

  private resolvePublishContent(
    session: ActiveProjectSession,
    documentId: string,
    compileAllDocuments?: boolean,
  ): DocumentContentResult {
    if (!compileAllDocuments) {
      const single = this.getDocumentContent({
        projectId: session.projectId,
        documentId,
      });
      const cleaned = stripUnacceptedSuggestions(single.document);
      return {
        ...single,
        document: cleaned,
        stats: computeManuscriptStats(cleaned),
        outline: extractOutline(cleaned),
      };
    }
    // Exclude Material Notes (`notes`) from compiled manuscript exports & word totals
    const compilableDocs = session.db.listDocuments().filter((d) => d.documentType !== 'notes');
    const docs = compilableDocs.length > 0 ? compilableDocs : session.db.listDocuments();
    if (docs.length === 0) {
      const fallback = this.getDocumentContent({
        projectId: session.projectId,
        documentId,
      });
      const cleaned = stripUnacceptedSuggestions(fallback.document);
      return {
        ...fallback,
        document: cleaned,
        stats: computeManuscriptStats(cleaned),
        outline: extractOutline(cleaned),
      };
    }
    const entries = docs.map((d) => {
      const c = this.getDocumentContent({ projectId: session.projectId, documentId: d.id });
      return { title: c.title, doc: stripUnacceptedSuggestions(c.document) };
    });
    const compiled = compileDocumentsIntoBook(entries);
    const primary = this.getDocumentContent({ projectId: session.projectId, documentId });
    return {
      ...primary,
      title: session.manifest.title,
      document: compiled,
      stats: computeManuscriptStats(compiled),
      outline: extractOutline(compiled),
    };
  }

  runPreflight(input: CommandPayloadMap['publish.preflight']): PreflightReport {
    const session = this.getActiveSession(input.projectId);
    const content = this.resolvePublishContent(
      session,
      input.documentId,
      input.compileAllDocuments,
    );
    const profile = session.db.getEditionProfile(input.editionProfileId);
    if (!profile) {
      throw new StudioError(
        'DOCUMENT_NOT_FOUND',
        `Edition profile "${input.editionProfileId}" not found.`,
      );
    }

    const issues: PreflightIssue[] = [];
    if (!session.manifest.title.trim()) {
      issues.push({
        severity: 'error',
        code: 'MISSING_TITLE',
        message: 'Project title is empty.',
      });
    }
    if (!session.manifest.author?.trim()) {
      issues.push({
        severity: 'warning',
        code: 'MISSING_AUTHOR',
        message: 'Project author metadata is empty; EPUB/PDF title page will use "Unknown Author".',
      });
    }
    if (content.stats.wordCount === 0) {
      issues.push({
        severity: 'error',
        code: 'EMPTY_DOCUMENT',
        message: 'Selected document has 0 words.',
      });
    }
    if (content.outline.length === 0) {
      issues.push({
        severity: 'warning',
        code: 'NO_HEADINGS',
        message: 'Document has no headings; Table of Contents will contain a single entry.',
      });
    }

    // Check referenced assets (plus optional cover asset) exist and match SHA-256
    const assetIds = extractAssetReferences(content.document);
    const coverAssetId = profile.config.coverAssetId ?? session.manifest.coverAssetId ?? null;
    if (coverAssetId && !assetIds.includes(coverAssetId)) {
      assetIds.push(coverAssetId);
    }
    for (const assetId of assetIds) {
      const asset = session.db.getAsset(assetId);
      if (!asset) {
        issues.push({
          severity: 'error',
          code: 'ASSET_MISSING',
          message: `Referenced image asset "${assetId}" does not exist in Project Assets.`,
        });
        continue;
      }
      const absPath = path.resolve(session.packagePath, asset.relativePath);
      if (!fs.existsSync(absPath)) {
        issues.push({
          severity: 'error',
          code: 'ASSET_MISSING',
          message: `Asset file "${asset.originalName}" is missing at ${asset.relativePath}.`,
        });
        continue;
      }
      const bytes = fs.readFileSync(absPath);
      const actualSha = crypto.createHash('sha256').update(bytes).digest('hex');
      if (actualSha !== asset.sha256) {
        issues.push({
          severity: 'error',
          code: 'ASSET_HASH_MISMATCH',
          message: `Asset file "${asset.originalName}" failed SHA-256 integrity check and may be corrupted.`,
        });
      }
    }

    const hasErrors = issues.some((i) => i.severity === 'error');
    return {
      checkedAt: new Date().toISOString(),
      ok: !hasErrors,
      documentId: input.documentId,
      editionProfileId: input.editionProfileId,
      wordCount: content.stats.wordCount,
      estimatedPages: estimatePageCount(content.stats.wordCount, profile.config),
      issues,
    };
  }

  generatePagePreview(input: CommandPayloadMap['publish.preview']): PagePreviewResult {
    const session = this.getActiveSession(input.projectId);
    const content = this.resolvePublishContent(
      session,
      input.documentId,
      input.compileAllDocuments,
    );
    const profile = session.db.getEditionProfile(input.editionProfileId);
    if (!profile) {
      throw new StudioError(
        'DOCUMENT_NOT_FOUND',
        `Edition profile "${input.editionProfileId}" not found.`,
      );
    }

    const coverAssetId = profile.config.coverAssetId ?? session.manifest.coverAssetId ?? null;
    const assetDataUrls = this.collectAssetDataUrls(session, content.document, coverAssetId);
    const html = renderManuscriptToPagedHtml({
      doc: content.document,
      documentTitle: content.title,
      manifest: session.manifest,
      profile,
      assetDataUrls,
      previewMode: true,
    });

    return {
      documentId: input.documentId,
      editionProfileId: input.editionProfileId,
      html,
      compiledDocument: content.document,
      compiledOutline: content.outline,
      estimatedPages: estimatePageCount(content.stats.wordCount, profile.config),
      wordCount: content.stats.wordCount,
      generatedAt: new Date().toISOString(),
    };
  }

  async exportPdf(
    input: CommandPayloadMap['publish.exportPdf'],
    correlationId: string,
  ): Promise<ExportJobRecord> {
    const session = this.getActiveSession(input.projectId);
    this.assertOutputAllowedForSession(session, input.outputPath, 'PDF export');
    const content = this.resolvePublishContent(
      session,
      input.documentId,
      input.compileAllDocuments,
    );
    const profile = session.db.getEditionProfile(input.editionProfileId);
    if (!profile) {
      throw new StudioError(
        'DOCUMENT_NOT_FOUND',
        `Edition profile "${input.editionProfileId}" not found.`,
      );
    }

    const preflight = this.runPreflight({
      projectId: input.projectId,
      documentId: input.documentId,
      editionProfileId: input.editionProfileId,
      compileAllDocuments: input.compileAllDocuments,
    });
    if (!preflight.ok) {
      throw new StudioError(
        'EXPORT_VALIDATION_FAILED',
        `Preflight validation failed: ${preflight.issues
          .filter((i) => i.severity === 'error')
          .map((i) => i.message)
          .join('; ')}`,
      );
    }

    const nowIso = new Date().toISOString();
    // Freeze immutable pre-export revision snapshot (§10 / M7)
    const snapshot = session.readOnly
      ? null
      : this.writeRevisionSnapshot(
          session,
          input.documentId,
          content.document,
          'pre-export',
          nowIso,
        );

    const coverAssetId = profile.config.coverAssetId ?? session.manifest.coverAssetId ?? null;
    const assetDataUrls = this.collectAssetDataUrls(session, content.document, coverAssetId);
    const html = renderManuscriptToPagedHtml({
      doc: content.document,
      documentTitle: content.title,
      manifest: session.manifest,
      profile,
      assetDataUrls,
      previewMode: false,
    });

    const slug = sanitizeFolderName(`${session.manifest.title}-${profile.name}`);
    const stamp = nowIso.replace(/[:.]/g, '-');
    const outputPath = input.outputPath
      ? path.resolve(input.outputPath)
      : path.join(session.packagePath, 'exports', `${slug}-${stamp}.pdf`);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    if (!this.pdfRenderer) {
      throw new StudioError(
        'INTERNAL_ERROR',
        'PDF renderer is not configured in this runtime environment.',
      );
    }

    const trim = TRIM_DIMENSIONS[profile.config.trimSize];
    const renderRes = await this.pdfRenderer.renderHtmlToPdf({
      html,
      outputPath,
      pageWidthInches: trim.widthInches,
      pageHeightInches: trim.heightInches,
      marginTopMm: profile.config.marginTopMm,
      marginBottomMm: profile.config.marginBottomMm,
      marginInsideMm: profile.config.marginInsideMm,
      marginOutsideMm: profile.config.marginOutsideMm,
    });

    const pdfBytes = fs.readFileSync(outputPath);
    const pdfInfo = inspectPdfStructure(pdfBytes);
    const headerOk = pdfInfo.headerOk;
    const pagesOk = pdfInfo.pageCount === null || pdfInfo.pageCount >= 1;
    const report: ExportValidationReport = {
      valid: headerOk && pdfInfo.eofOk && pdfBytes.length > 0 && pagesOk,
      validator: renderRes.validator,
      byteSize: pdfBytes.length,
      checks: [
        {
          name: 'PDF header signature (%PDF-)',
          passed: headerOk,
          detail: headerOk ? 'Valid PDF binary header' : 'Output file is missing %PDF- header',
        },
        {
          name: 'PDF trailer & EOF marker',
          passed: pdfInfo.eofOk,
          detail: pdfInfo.eofOk ? 'Valid %%EOF trailer present' : 'Missing %%EOF trailer marker',
        },
        {
          name: 'Non-empty output size',
          passed: pdfBytes.length > 0,
          detail: `${pdfBytes.length} bytes written to ${path.basename(outputPath)}`,
        },
        ...(pdfInfo.pageCount !== null
          ? [
              {
                name: 'Rendered PDF page count',
                passed: pdfInfo.pageCount >= 1,
                detail: `${pdfInfo.pageCount} page(s) verified in PDF page tree`,
              },
            ]
          : []),
      ],
      warnings: preflight.issues.filter((i) => i.severity === 'warning').map((i) => i.message),
    };

    const job = session.readOnly
      ? {
          id: generateUuidV7(),
          documentId: input.documentId,
          editionProfileId: profile.id,
          snapshotRevisionId: null,
          targetFormat: 'pdf' as const,
          status: report.valid ? ('completed' as const) : ('failed' as const),
          outputPath,
          report,
          createdAt: nowIso,
          completedAt: new Date().toISOString(),
        }
      : session.db.insertExportJob({
          id: generateUuidV7(),
          documentId: input.documentId,
          editionProfileId: profile.id,
          snapshotRevisionId: snapshot?.id ?? null,
          targetFormat: 'pdf',
          status: report.valid ? 'completed' : 'failed',
          outputPath,
          report,
          createdAt: nowIso,
          completedAt: new Date().toISOString(),
        });

    this.emit('ExportCompleted', job.id, session.revision, correlationId, {
      projectId: session.projectId,
      targetFormat: 'pdf',
      valid: report.valid,
    });

    return job;
  }

  async exportEpub(
    input: CommandPayloadMap['publish.exportEpub'],
    correlationId: string,
  ): Promise<ExportJobRecord> {
    const session = this.getActiveSession(input.projectId);
    this.assertOutputAllowedForSession(session, input.outputPath, 'EPUB export');
    const content = this.resolvePublishContent(
      session,
      input.documentId,
      input.compileAllDocuments,
    );
    const profile = session.db.getEditionProfile(input.editionProfileId);
    if (!profile) {
      throw new StudioError(
        'DOCUMENT_NOT_FOUND',
        `Edition profile "${input.editionProfileId}" not found.`,
      );
    }

    const preflight = this.runPreflight({
      projectId: input.projectId,
      documentId: input.documentId,
      editionProfileId: input.editionProfileId,
      compileAllDocuments: input.compileAllDocuments,
    });
    if (!preflight.ok) {
      throw new StudioError(
        'EXPORT_VALIDATION_FAILED',
        `Preflight validation failed: ${preflight.issues
          .filter((i) => i.severity === 'error')
          .map((i) => i.message)
          .join('; ')}`,
      );
    }

    const nowIso = new Date().toISOString();
    const snapshot = session.readOnly
      ? null
      : this.writeRevisionSnapshot(
          session,
          input.documentId,
          content.document,
          'pre-export',
          nowIso,
        );

    const coverAssetId = profile.config.coverAssetId ?? session.manifest.coverAssetId ?? null;
    const epubAssets = this.collectEpubAssets(session, content.document, coverAssetId);

    const epubBuffer = buildEpub3Archive({
      doc: content.document,
      documentTitle: content.title,
      manifest: session.manifest,
      profile,
      assets: epubAssets,
      modifiedIso: nowIso,
    });

    const report = validateEpub3Archive(epubBuffer);
    report.warnings.push(
      ...preflight.issues.filter((i) => i.severity === 'warning').map((i) => i.message),
    );

    const slug = sanitizeFolderName(`${session.manifest.title}-${profile.name}`);
    const stamp = nowIso.replace(/[:.]/g, '-');
    const outputPath = input.outputPath
      ? path.resolve(input.outputPath)
      : path.join(session.packagePath, 'exports', `${slug}-${stamp}.epub`);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    const tmp = `${outputPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, epubBuffer);
    fs.renameSync(tmp, outputPath);

    const job = session.readOnly
      ? {
          id: generateUuidV7(),
          documentId: input.documentId,
          editionProfileId: profile.id,
          snapshotRevisionId: null,
          targetFormat: 'epub' as const,
          status: report.valid ? ('completed' as const) : ('failed' as const),
          outputPath,
          report,
          createdAt: nowIso,
          completedAt: new Date().toISOString(),
        }
      : session.db.insertExportJob({
          id: generateUuidV7(),
          documentId: input.documentId,
          editionProfileId: profile.id,
          snapshotRevisionId: snapshot?.id ?? null,
          targetFormat: 'epub',
          status: report.valid ? 'completed' : 'failed',
          outputPath,
          report,
          createdAt: nowIso,
          completedAt: new Date().toISOString(),
        });

    this.emit('ExportCompleted', job.id, session.revision, correlationId, {
      projectId: session.projectId,
      targetFormat: 'epub',
      valid: report.valid,
    });

    return job;
  }

  private collectEpubAssets(
    session: ActiveProjectSession,
    doc: ManuscriptDocument,
    extraAssetId?: string | null,
  ): EpubAssetFile[] {
    const assets: EpubAssetFile[] = [];
    const ids = new Set<string>(extractAssetReferences(doc));
    if (extraAssetId) {
      ids.add(extraAssetId);
    }
    for (const assetId of ids) {
      const asset = session.db.getAsset(assetId);
      if (!asset) continue;
      const absPath = path.resolve(session.packagePath, asset.relativePath);
      if (!fs.existsSync(absPath)) continue;
      assets.push({
        assetId: asset.id,
        fileName: asset.originalName,
        mimeType: asset.mimeType,
        data: fs.readFileSync(absPath),
        width: asset.width,
        height: asset.height,
      });
    }
    return assets;
  }

  private async exportDocumentWithBuilder(params: {
    input: CommandPayloadMap['publish.exportEpub'];
    targetFormat: 'html' | 'markdown' | 'docx';
    extension: string;
    label: string;
    correlationId: string;
    build: (ctx: {
      session: ActiveProjectSession;
      content: DocumentContentResult;
      profile: EditionProfile;
      preflight: PreflightReport;
      nowIso: string;
    }) =>
      | { payload: Buffer; report: ExportValidationReport }
      | Promise<{ payload: Buffer; report: ExportValidationReport }>;
  }): Promise<ExportJobRecord> {
    const { input, targetFormat, extension, label, correlationId, build } = params;
    const session = this.getActiveSession(input.projectId);
    this.assertOutputAllowedForSession(session, input.outputPath, `${label} export`);
    const content = this.resolvePublishContent(
      session,
      input.documentId,
      input.compileAllDocuments,
    );
    const profile = session.db.getEditionProfile(input.editionProfileId);
    if (!profile) {
      throw new StudioError(
        'DOCUMENT_NOT_FOUND',
        `Edition profile "${input.editionProfileId}" not found.`,
      );
    }

    const preflight = this.runPreflight({
      projectId: input.projectId,
      documentId: input.documentId,
      editionProfileId: input.editionProfileId,
      compileAllDocuments: input.compileAllDocuments,
    });
    if (!preflight.ok) {
      throw new StudioError(
        'EXPORT_VALIDATION_FAILED',
        `Preflight validation failed: ${preflight.issues
          .filter((i) => i.severity === 'error')
          .map((i) => i.message)
          .join('; ')}`,
      );
    }

    const nowIso = new Date().toISOString();
    const snapshot = session.readOnly
      ? null
      : this.writeRevisionSnapshot(
          session,
          input.documentId,
          content.document,
          'pre-export',
          nowIso,
        );

    const { payload, report } = await build({ session, content, profile, preflight, nowIso });
    report.warnings.push(
      ...preflight.issues.filter((i) => i.severity === 'warning').map((i) => i.message),
    );

    const slug = sanitizeFolderName(`${session.manifest.title}-${profile.name}`);
    const stamp = nowIso.replace(/[:.]/g, '-');
    const outputPath = input.outputPath
      ? path.resolve(input.outputPath)
      : path.join(session.packagePath, 'exports', `${slug}-${stamp}.${extension}`);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    const tmp = `${outputPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, payload);
    fs.renameSync(tmp, outputPath);

    const job = session.readOnly
      ? {
          id: generateUuidV7(),
          documentId: input.documentId,
          editionProfileId: profile.id,
          snapshotRevisionId: null,
          targetFormat,
          status: report.valid ? ('completed' as const) : ('failed' as const),
          outputPath,
          report,
          createdAt: nowIso,
          completedAt: new Date().toISOString(),
        }
      : session.db.insertExportJob({
          id: generateUuidV7(),
          documentId: input.documentId,
          editionProfileId: profile.id,
          snapshotRevisionId: snapshot?.id ?? null,
          targetFormat,
          status: report.valid ? 'completed' : 'failed',
          outputPath,
          report,
          createdAt: nowIso,
          completedAt: new Date().toISOString(),
        });

    this.emit('ExportCompleted', job.id, session.revision, correlationId, {
      projectId: session.projectId,
      targetFormat,
      valid: report.valid,
    });
    return job;
  }

  async exportHtml(
    input: CommandPayloadMap['publish.exportHtml'],
    correlationId: string,
  ): Promise<ExportJobRecord> {
    return this.exportDocumentWithBuilder({
      input,
      targetFormat: 'html',
      extension: 'html',
      label: 'HTML',
      correlationId,
      build: ({ session, content, profile }) => {
        const coverAssetId = profile.config.coverAssetId ?? session.manifest.coverAssetId ?? null;
        const html = renderManuscriptToStandaloneHtml({
          doc: content.document,
          documentTitle: content.title,
          manifest: session.manifest,
          profile,
          assetDataUrls: this.collectAssetDataUrls(session, content.document, coverAssetId),
        });
        return {
          payload: Buffer.from(html, 'utf8'),
          report: validateHtmlExport(html),
        };
      },
    });
  }

  async exportMarkdown(
    input: CommandPayloadMap['publish.exportMarkdown'],
    correlationId: string,
  ): Promise<ExportJobRecord> {
    return this.exportDocumentWithBuilder({
      input,
      targetFormat: 'markdown',
      extension: 'md',
      label: 'Markdown',
      correlationId,
      build: ({ session, content, profile }) => {
        const md = renderManuscriptToMarkdown({
          doc: content.document,
          documentTitle: content.title,
          manifest: session.manifest,
          profile,
        });
        return {
          payload: Buffer.from(md, 'utf8'),
          report: validateMarkdownExport(md),
        };
      },
    });
  }

  async exportDocx(
    input: CommandPayloadMap['publish.exportDocx'],
    correlationId: string,
  ): Promise<ExportJobRecord> {
    return this.exportDocumentWithBuilder({
      input,
      targetFormat: 'docx',
      extension: 'docx',
      label: 'DOCX',
      correlationId,
      build: async ({ session, content, profile }) => {
        const assets = this.collectEpubAssets(session, content.document);
        if (this.svgRasterizer) {
          for (const asset of assets) {
            if (asset.mimeType === 'image/svg+xml') {
              try {
                const raster = await this.svgRasterizer.rasterizeSvgToPng(
                  asset.data,
                  asset.width,
                  asset.height,
                );
                if (raster) {
                  asset.pngFallbackData = raster.data;
                  asset.pngFallbackWidth = raster.width;
                  asset.pngFallbackHeight = raster.height;
                }
              } catch {
                // Keep original SVG if rasterization fails
              }
            }
          }
        }
        const docxBuffer = buildDocxArchive({
          doc: content.document,
          documentTitle: content.title,
          manifest: session.manifest,
          assets,
          profile,
        });
        return {
          payload: docxBuffer,
          report: validateDocxArchive(docxBuffer),
        };
      },
    });
  }

  listExportJobs(projectId: string): ExportJobRecord[] {
    const session = this.getActiveSession(projectId);
    return session.db.listExportJobs();
  }

  private collectAssetDataUrls(
    session: ActiveProjectSession,
    doc: ManuscriptDocument,
    extraAssetId?: string | null,
  ): Map<string, string> {
    const map = new Map<string, string>();
    const ids = new Set<string>(extractAssetReferences(doc));
    if (extraAssetId) {
      ids.add(extraAssetId);
    }
    for (const assetId of ids) {
      const asset = session.db.getAsset(assetId);
      if (!asset) continue;
      const absPath = path.resolve(session.packagePath, asset.relativePath);
      if (!fs.existsSync(absPath)) continue;
      const bytes = fs.readFileSync(absPath);
      map.set(assetId, `data:${asset.mimeType};base64,${bytes.toString('base64')}`);
    }
    return map;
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

  // ============================================================================
  // M8: Research Studio, Citations, Review Threads, Suggestions & Editorial Gates
  // ============================================================================

  private normalizeOptionalUrl(url: string | null | undefined): string | null | undefined {
    if (url === undefined) return undefined;
    if (url === null) return null;
    const trimmed = url.trim();
    if (!trimmed) return null;
    const safe = sanitizeLinkHref(trimmed);
    if (!safe) {
      throw new StudioError(
        'VALIDATION_ERROR',
        'Source URL must use http://, https://, mailto:, or a # fragment.',
      );
    }
    return safe;
  }

  private hydrateThreadAnchorStatuses(
    session: ActiveProjectSession,
    threads: ReviewThread[],
  ): ReviewThread[] {
    const plainTextByDoc = new Map<string, string | null>();
    return threads.map((thread) => {
      if (!thread.anchorQuote) {
        return { ...thread, anchorStatus: 'active' };
      }
      if (!plainTextByDoc.has(thread.documentId)) {
        const docContent = session.db.getDocumentContent(thread.documentId);
        plainTextByDoc.set(
          thread.documentId,
          docContent ? extractPlainText(docContent.document) : null,
        );
      }
      const plainText = plainTextByDoc.get(thread.documentId) ?? null;
      const anchorStatus =
        plainText !== null && plainText.includes(thread.anchorQuote) ? 'active' : 'stale';
      return { ...thread, anchorStatus };
    });
  }

  listResearchSources(projectId: string): ResearchSource[] {
    const session = this.getActiveSession(projectId);
    return session.db.listResearchSources();
  }

  createResearchSource(
    input: CommandPayloadMap['research.createSource'],
    correlationId: string,
  ): ResearchSource {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const safeUrl = this.normalizeOptionalUrl(input.url) ?? null;
    const assetId = input.assetId?.trim() || null;
    if (assetId && !session.db.getAsset(assetId)) {
      throw new StudioError('ASSET_MISSING', `Referenced asset "${assetId}" was not found.`);
    }
    const created = session.db.createResearchSource({
      id: generateUuidV7(),
      projectId: session.projectId,
      sourceType: input.sourceType,
      title: input.title.trim(),
      authors: input.authors.map((a) => a.trim()).filter(Boolean),
      publisher: input.publisher?.trim() || null,
      publicationDate: input.publicationDate?.trim() || null,
      url: safeUrl,
      assetId,
      identifier: input.identifier?.trim() || null,
      language: input.language.trim() || 'en',
      licenseNote: input.licenseNote?.trim() || null,
      provenance: input.provenance?.trim() || null,
      nowIso: new Date().toISOString(),
    });
    this.emit('ResearchUpdated', created.id, session.revision, correlationId, {
      projectId: session.projectId,
      action: 'source.created',
    });
    return created;
  }

  updateResearchSource(
    input: CommandPayloadMap['research.updateSource'],
    correlationId: string,
  ): ResearchSource {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    if (!session.db.getResearchSource(input.sourceId)) {
      throw new StudioError(
        'VALIDATION_ERROR',
        `Research source "${input.sourceId}" was not found.`,
      );
    }
    const safeUrl =
      input.url !== undefined ? (this.normalizeOptionalUrl(input.url) ?? null) : undefined;
    const normalizedAssetId =
      input.assetId !== undefined ? input.assetId?.trim() || null : undefined;
    if (normalizedAssetId && !session.db.getAsset(normalizedAssetId)) {
      throw new StudioError(
        'ASSET_MISSING',
        `Referenced asset "${normalizedAssetId}" was not found.`,
      );
    }
    const updated = session.db.updateResearchSource({
      sourceId: input.sourceId,
      sourceType: input.sourceType,
      title: input.title?.trim(),
      authors: input.authors?.map((a) => a.trim()).filter(Boolean),
      publisher: input.publisher !== undefined ? input.publisher?.trim() || null : undefined,
      publicationDate:
        input.publicationDate !== undefined ? input.publicationDate?.trim() || null : undefined,
      url: safeUrl,
      assetId: normalizedAssetId,
      identifier: input.identifier !== undefined ? input.identifier?.trim() || null : undefined,
      language: input.language?.trim(),
      licenseNote: input.licenseNote !== undefined ? input.licenseNote?.trim() || null : undefined,
      provenance: input.provenance !== undefined ? input.provenance?.trim() || null : undefined,
      nowIso: new Date().toISOString(),
    });
    this.emit('ResearchUpdated', updated.id, session.revision, correlationId, {
      projectId: session.projectId,
      action: 'source.updated',
    });
    return updated;
  }

  deleteResearchSource(
    input: CommandPayloadMap['research.deleteSource'],
    correlationId: string,
  ): { deleted: boolean } {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const deleted = session.db.deleteResearchSource(input.sourceId);
    if (deleted) {
      this.emit('ResearchUpdated', input.sourceId, session.revision, correlationId, {
        projectId: session.projectId,
        action: 'source.deleted',
      });
    }
    return { deleted };
  }

  listResearchAnnotations(
    input: CommandPayloadMap['research.listAnnotations'],
  ): ResearchAnnotation[] {
    const session = this.getActiveSession(input.projectId);
    return session.db.listResearchAnnotations({
      sourceId: input.sourceId,
      documentId: input.documentId,
    });
  }

  createResearchAnnotation(
    input: CommandPayloadMap['research.createAnnotation'],
    correlationId: string,
  ): ResearchAnnotation {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    if (!session.db.getResearchSource(input.sourceId)) {
      throw new StudioError(
        'VALIDATION_ERROR',
        `Research source "${input.sourceId}" was not found.`,
      );
    }
    const documentId = input.documentId?.trim() || null;
    if (documentId && !session.db.getDocument(documentId)) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${documentId}" was not found.`);
    }
    const created = session.db.createResearchAnnotation({
      id: generateUuidV7(),
      sourceId: input.sourceId,
      documentId,
      nodeId: input.nodeId?.trim() || null,
      kind: input.kind,
      locator: input.locator?.trim() || null,
      quoteText: input.quoteText?.trim() || null,
      noteText: input.noteText.trim(),
      nowIso: new Date().toISOString(),
    });
    this.emit('ResearchUpdated', created.id, session.revision, correlationId, {
      projectId: session.projectId,
      action: 'annotation.created',
    });
    return created;
  }

  deleteResearchAnnotation(
    input: CommandPayloadMap['research.deleteAnnotation'],
    correlationId: string,
  ): { deleted: boolean } {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const deleted = session.db.deleteResearchAnnotation(input.annotationId);
    if (deleted) {
      this.emit('ResearchUpdated', input.annotationId, session.revision, correlationId, {
        projectId: session.projectId,
        action: 'annotation.deleted',
      });
    }
    return { deleted };
  }

  detectDuplicateResearchSources(projectId: string): DuplicateSourceGroup[] {
    const session = this.getActiveSession(projectId);
    return detectDuplicateSources(session.db.listResearchSources());
  }

  generateResearchBibliography(
    input: CommandPayloadMap['research.generateBibliography'],
  ): BibliographyResult {
    const session = this.getActiveSession(input.projectId);
    return generateBibliography(session.db.listResearchSources(), input.style);
  }

  runCitationPreflight(projectId: string): CitationPreflightReport {
    const session = this.getActiveSession(projectId);
    const sources = session.db.listResearchSources();
    const annotations = session.db.listResearchAnnotations();
    const validAssetIds = new Set(session.db.listAssets().map((asset) => asset.id));
    return buildCitationPreflight(sources, annotations, validAssetIds);
  }

  importResearchText(
    input: CommandPayloadMap['research.importText'],
    correlationId: string,
  ): ResearchImportTextResult {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const drafts = parseResearchImportText(input.format, input.rawText);
    const existing = session.db.listResearchSources();
    const seenIds = new Set(
      existing.map((s) => s.identifier?.trim().toLowerCase()).filter(Boolean) as string[],
    );
    const seenUrls = new Set(
      existing.map((s) => s.url?.trim().toLowerCase()).filter(Boolean) as string[],
    );
    const seenTitles = new Set(existing.map((s) => s.title.trim().toLowerCase()));

    const createdSources: ResearchSource[] = [];
    let skippedDuplicates = 0;
    const nowIso = new Date().toISOString();

    for (const draft of drafts) {
      const normId = draft.identifier?.trim().toLowerCase();
      const normUrl = draft.url?.trim().toLowerCase();
      const normTitle = draft.title.trim().toLowerCase();
      if (
        (normId && seenIds.has(normId)) ||
        (normUrl && seenUrls.has(normUrl)) ||
        seenTitles.has(normTitle)
      ) {
        skippedDuplicates += 1;
        continue;
      }

      const created = session.db.createResearchSource({
        id: generateUuidV7(),
        projectId: session.projectId,
        sourceType: draft.sourceType,
        title: draft.title.slice(0, 300),
        authors: draft.authors.slice(0, 24),
        publisher: draft.publisher?.slice(0, 240) ?? null,
        publicationDate: draft.publicationDate?.slice(0, 64) ?? null,
        url: draft.url && sanitizeLinkHref(draft.url) ? draft.url : null,
        assetId: null,
        identifier: draft.identifier?.slice(0, 200) ?? null,
        language: session.manifest.language || 'en',
        licenseNote: null,
        provenance: draft.provenance,
        nowIso,
      });
      createdSources.push(created);
      if (normId) seenIds.add(normId);
      if (normUrl) seenUrls.add(normUrl);
      seenTitles.add(normTitle);
      this.emit('ResearchUpdated', created.id, session.revision, correlationId, {
        projectId: session.projectId,
        action: 'source.imported',
      });
    }

    return {
      importedCount: createdSources.length,
      skippedDuplicates,
      sources: createdSources,
    };
  }

  listCodexEntries(input: CommandPayloadMap['codex.list']): CodexEntry[] {
    const session = this.getActiveSession(input.projectId);
    return session.db.listCodexEntries(input.kind);
  }

  upsertCodexEntry(input: CommandPayloadMap['codex.upsert'], correlationId: string): CodexEntry {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const id = input.id?.trim() || generateUuidV7();
    const entry = session.db.upsertCodexEntry({
      id,
      projectId: session.projectId,
      kind: input.kind,
      name: input.name,
      aliases: input.aliases,
      summary: input.summary,
      notes: input.notes,
      nowIso: new Date().toISOString(),
    });
    this.emit('DocumentUpdated', entry.id, session.revision, correlationId, {
      projectId: session.projectId,
      action: 'codex.upserted',
    });
    return entry;
  }

  deleteCodexEntry(
    input: CommandPayloadMap['codex.delete'],
    correlationId: string,
  ): { deleted: boolean } {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const deleted = session.db.deleteCodexEntry(input.entryId);
    if (deleted) {
      this.emit('DocumentUpdated', input.entryId, session.revision, correlationId, {
        projectId: session.projectId,
        action: 'codex.deleted',
      });
    }
    return { deleted };
  }

  listReviewThreads(input: CommandPayloadMap['review.listThreads']): ReviewThread[] {
    const session = this.getActiveSession(input.projectId);
    const threads = session.db.listReviewThreads(input.documentId);
    return this.hydrateThreadAnchorStatuses(session, threads);
  }

  createReviewThread(
    input: CommandPayloadMap['review.createThread'],
    correlationId: string,
  ): ReviewThread {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    if (!session.db.getDocument(input.documentId)) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${input.documentId}" was not found.`);
    }
    const created = session.db.createReviewThread({
      id: generateUuidV7(),
      commentId: generateUuidV7(),
      projectId: session.projectId,
      documentId: input.documentId,
      anchorNodeId: input.anchorNodeId?.trim() || null,
      anchorQuote: input.anchorQuote?.trim() || null,
      authorName: input.authorName.trim(),
      body: input.body.trim(),
      nowIso: new Date().toISOString(),
    });
    const hydrated = this.hydrateThreadAnchorStatuses(session, [created])[0]!;
    this.emit('ReviewUpdated', hydrated.id, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: input.documentId,
      action: 'thread.created',
    });
    return hydrated;
  }

  addReviewComment(
    input: CommandPayloadMap['review.addComment'],
    correlationId: string,
  ): ReviewThread {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    if (!session.db.getReviewThread(input.threadId)) {
      throw new StudioError('VALIDATION_ERROR', `Review thread "${input.threadId}" was not found.`);
    }
    const updated = session.db.addReviewComment({
      id: generateUuidV7(),
      threadId: input.threadId,
      authorName: input.authorName.trim(),
      body: input.body.trim(),
      nowIso: new Date().toISOString(),
    });
    const hydrated = this.hydrateThreadAnchorStatuses(session, [updated])[0]!;
    this.emit('ReviewUpdated', hydrated.id, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: hydrated.documentId,
      action: 'comment.added',
    });
    return hydrated;
  }

  setReviewThreadStatus(
    input: CommandPayloadMap['review.setThreadStatus'],
    correlationId: string,
  ): ReviewThread {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    if (!session.db.getReviewThread(input.threadId)) {
      throw new StudioError('VALIDATION_ERROR', `Review thread "${input.threadId}" was not found.`);
    }
    const updated = session.db.setReviewThreadStatus({
      threadId: input.threadId,
      status: input.status,
      nowIso: new Date().toISOString(),
    });
    const hydrated = this.hydrateThreadAnchorStatuses(session, [updated])[0]!;
    this.emit('ReviewUpdated', hydrated.id, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: hydrated.documentId,
      action: `thread.${input.status}`,
    });
    return hydrated;
  }

  listReviewSuggestions(input: CommandPayloadMap['review.listSuggestions']): ReviewSuggestion[] {
    const session = this.getActiveSession(input.projectId);
    return session.db.listReviewSuggestions(input.documentId);
  }

  createReviewSuggestion(
    input: CommandPayloadMap['review.createSuggestion'],
    correlationId: string,
  ): ReviewSuggestion {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    if (!session.db.getDocument(input.documentId)) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Document "${input.documentId}" was not found.`);
    }
    const created = session.db.createReviewSuggestion({
      id: generateUuidV7(),
      projectId: session.projectId,
      documentId: input.documentId,
      targetNodeId: input.targetNodeId?.trim() || null,
      originalText: input.originalText,
      proposedText: input.proposedText,
      authorName: input.authorName.trim(),
      nowIso: new Date().toISOString(),
    });
    this.emit('ReviewUpdated', created.id, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: input.documentId,
      action: 'suggestion.created',
    });
    return created;
  }

  async resolveReviewSuggestion(
    input: CommandPayloadMap['review.resolveSuggestion'],
    correlationId: string,
  ): Promise<{ suggestion: ReviewSuggestion; updatedDocument?: DocumentContentResult }> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const existing = session.db.getReviewSuggestion(input.suggestionId);
    if (!existing) {
      throw new StudioError(
        'VALIDATION_ERROR',
        `Review suggestion "${input.suggestionId}" was not found.`,
      );
    }
    if (existing.status !== 'open') {
      throw new StudioError(
        'VALIDATION_ERROR',
        `Review suggestion "${existing.id}" is already ${existing.status}.`,
      );
    }

    const nowIso = new Date().toISOString();
    const currentDoc = this.getDocumentContent({
      projectId: session.projectId,
      documentId: existing.documentId,
    });
    const inlineResolution = resolveInlineSuggestionMarksInDoc(
      currentDoc.document,
      existing.id,
      input.action,
    );

    if (input.action === 'accept') {
      let nextDocToSave = inlineResolution.updatedDoc;
      if (!inlineResolution.matched) {
        const { updatedDoc, applied } = applySuggestionToDocument(
          currentDoc.document,
          existing.originalText,
          existing.proposedText,
        );
        if (!applied) {
          throw new StudioError(
            'REVISION_CONFLICT',
            'The suggested original text no longer appears in the current manuscript. Reject or update the suggestion.',
          );
        }
        nextDocToSave = updatedDoc;
      }
      const updatedDocument = await this.saveDocumentContent(
        {
          projectId: session.projectId,
          documentId: existing.documentId,
          document: nextDocToSave,
          createRevision: true,
          revisionSource: 'suggestion',
        },
        correlationId,
      );
      const suggestion = session.db.updateReviewSuggestionStatus({
        suggestionId: existing.id,
        status: 'accepted',
        resolvedAt: nowIso,
      });
      this.emit('ReviewUpdated', suggestion.id, session.revision, correlationId, {
        projectId: session.projectId,
        documentId: existing.documentId,
        action: 'suggestion.accepted',
      });
      return { suggestion, updatedDocument };
    }

    let updatedDocument: DocumentContentResult | undefined;
    if (inlineResolution.matched) {
      updatedDocument = await this.saveDocumentContent(
        {
          projectId: session.projectId,
          documentId: existing.documentId,
          document: inlineResolution.updatedDoc,
          createRevision: false,
        },
        correlationId,
      );
    }

    const status = input.action === 'reject' ? 'rejected' : 'withdrawn';
    const suggestion = session.db.updateReviewSuggestionStatus({
      suggestionId: existing.id,
      status,
      resolvedAt: nowIso,
    });
    this.emit('ReviewUpdated', suggestion.id, session.revision, correlationId, {
      projectId: session.projectId,
      documentId: existing.documentId,
      action: `suggestion.${status}`,
    });
    return { suggestion, ...(updatedDocument ? { updatedDocument } : {}) };
  }

  listEditorialGates(projectId: string): EditorialGate[] {
    const session = this.getActiveSession(projectId);
    return session.db.listEditorialGates();
  }

  setEditorialGateStage(
    input: CommandPayloadMap['review.setGateStage'],
    correlationId: string,
  ): EditorialGate {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const editionProfileId = input.editionProfileId?.trim() || null;
    if (editionProfileId && !session.db.getEditionProfile(editionProfileId)) {
      throw new StudioError(
        'VALIDATION_ERROR',
        `Edition profile "${editionProfileId}" was not found.`,
      );
    }
    const gate = session.db.setEditorialGateStage({
      id: generateUuidV7(),
      projectId: session.projectId,
      editionProfileId,
      stage: input.stage,
      approvedBy: input.approvedBy?.trim() || null,
      notes: input.notes?.trim() || null,
      nowIso: new Date().toISOString(),
    });
    this.emit('ReviewUpdated', gate.id, session.revision, correlationId, {
      projectId: session.projectId,
      stage: gate.stage,
      action: 'gate.updated',
    });
    return gate;
  }

  // ============================================================================
  // M6: Composition Studio Pages & Layout Frames
  // ============================================================================

  listCompositionPages(projectId: string): CompositionPage[] {
    const session = this.getActiveSession(projectId);
    return session.db.listCompositionPages();
  }

  createCompositionPage(
    input: CommandPayloadMap['composition.createPage'],
    correlationId: string,
  ): CompositionPage {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const editionProfileId = input.editionProfileId?.trim() || null;
    if (editionProfileId && !session.db.getEditionProfile(editionProfileId)) {
      throw new StudioError(
        'VALIDATION_ERROR',
        `Edition profile "${editionProfileId}" was not found.`,
      );
    }
    const existing = session.db.listCompositionPages();
    const maxPageNumber = existing.reduce((max, p) => Math.max(max, p.pageNumber), 0);
    const created = session.db.createCompositionPage({
      id: generateUuidV7(),
      projectId: session.projectId,
      editionProfileId,
      pageNumber: maxPageNumber + 1,
      masterName: input.masterName.trim() || 'standard',
      widthMm: input.widthMm,
      heightMm: input.heightMm,
      marginTopMm: input.marginTopMm,
      marginBottomMm: input.marginBottomMm,
      marginInsideMm: input.marginInsideMm,
      marginOutsideMm: input.marginOutsideMm,
      bleedMm: input.bleedMm,
      nowIso: new Date().toISOString(),
    });
    this.emit('CompositionUpdated', created.id, session.revision, correlationId, {
      projectId: session.projectId,
      action: 'page.created',
    });
    return created;
  }

  updateCompositionPage(
    input: CommandPayloadMap['composition.updatePage'],
    correlationId: string,
  ): CompositionPage {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const updated = session.db.updateCompositionPage({
      pageId: input.pageId,
      masterName: input.masterName?.trim(),
      pageNumber: input.pageNumber,
      widthMm: input.widthMm,
      heightMm: input.heightMm,
      marginTopMm: input.marginTopMm,
      marginBottomMm: input.marginBottomMm,
      marginInsideMm: input.marginInsideMm,
      marginOutsideMm: input.marginOutsideMm,
      bleedMm: input.bleedMm,
      nowIso: new Date().toISOString(),
    });
    this.emit('CompositionUpdated', updated.id, session.revision, correlationId, {
      projectId: session.projectId,
      action: 'page.updated',
    });
    return updated;
  }

  deleteCompositionPage(
    input: CommandPayloadMap['composition.deletePage'],
    correlationId: string,
  ): { deleted: boolean } {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const deleted = session.db.deleteCompositionPage(input.pageId);
    if (deleted) {
      this.emit('CompositionUpdated', input.pageId, session.revision, correlationId, {
        projectId: session.projectId,
        action: 'page.deleted',
      });
    }
    return { deleted };
  }

  saveCompositionFrames(
    input: CommandPayloadMap['composition.saveFrames'],
    correlationId: string,
  ): CompositionPage {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const normalizedFrames = input.frames.map((frame, index) => ({
      id: frame.id?.trim() || generateUuidV7(),
      frameType: frame.frameType,
      xMm: frame.xMm,
      yMm: frame.yMm,
      widthMm: frame.widthMm,
      heightMm: frame.heightMm,
      zIndex: frame.zIndex ?? index,
      locked: frame.locked,
      visible: frame.visible,
      columns: frame.columns,
      textContent: frame.textContent ?? null,
      assetId: frame.assetId?.trim() || null,
      fillColor: frame.fillColor?.trim() || null,
      strokeColor: frame.strokeColor?.trim() || null,
      fontSizePt: frame.fontSizePt,
      fontFamily: frame.fontFamily ?? ('serif' as const),
      textAlign: frame.textAlign ?? ('left' as const),
      opacity: typeof frame.opacity === 'number' ? frame.opacity : 1,
      rotationDeg: typeof frame.rotationDeg === 'number' ? frame.rotationDeg : 0,
      imageFit: frame.imageFit ?? ('cover' as const),
      linkedNextFrameId: frame.linkedNextFrameId?.trim() || null,
    }));
    const updated = session.db.replaceCompositionPageFrames({
      pageId: input.pageId,
      frames: normalizedFrames,
      nowIso: new Date().toISOString(),
    });
    this.emit('CompositionUpdated', updated.id, session.revision, correlationId, {
      projectId: session.projectId,
      action: 'frames.saved',
    });
    return updated;
  }

  listCompositionMasters(projectId: string): CompositionMasterPage[] {
    const session = this.getActiveSession(projectId);
    return [...BUILTIN_COMPOSITION_MASTERS, ...session.db.listCustomCompositionMasters()];
  }

  saveCompositionMaster(
    input: CommandPayloadMap['composition.saveMaster'],
    correlationId: string,
  ): CompositionMasterPage {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const sourcePage = session.db.getCompositionPage(input.sourcePageId);
    if (!sourcePage) {
      throw new StudioError(
        'DOCUMENT_NOT_FOUND',
        `Composition page "${input.sourcePageId}" not found.`,
      );
    }
    const master: CompositionMasterPage = {
      id: `custom:${generateUuidV7()}`,
      name: input.name.trim(),
      description: input.description?.trim() || `Saved from Page ${sourcePage.pageNumber}`,
      builtIn: false,
      widthMm: sourcePage.widthMm,
      heightMm: sourcePage.heightMm,
      marginTopMm: sourcePage.marginTopMm,
      marginBottomMm: sourcePage.marginBottomMm,
      marginInsideMm: sourcePage.marginInsideMm,
      marginOutsideMm: sourcePage.marginOutsideMm,
      bleedMm: sourcePage.bleedMm,
      frames: sourcePage.frames.map((f) => ({
        frameType: f.frameType,
        xMm: f.xMm,
        yMm: f.yMm,
        widthMm: f.widthMm,
        heightMm: f.heightMm,
        zIndex: f.zIndex,
        columns: f.columns,
        textContent: f.textContent,
        assetId: f.assetId,
        fillColor: f.fillColor,
        strokeColor: f.strokeColor,
        fontSizePt: f.fontSizePt,
        fontFamily: f.fontFamily,
        textAlign: f.textAlign,
        opacity: f.opacity,
        rotationDeg: f.rotationDeg,
        imageFit: f.imageFit,
        linkedNextFrameId: f.linkedNextFrameId ?? null,
      })),
    };
    const saved = session.db.saveCustomCompositionMaster(master);
    this.emit('CompositionUpdated', saved.id, session.revision, correlationId, {
      projectId: session.projectId,
      action: 'master.saved',
    });
    return saved;
  }

  applyCompositionMaster(
    input: CommandPayloadMap['composition.applyMaster'],
    correlationId: string,
  ): CompositionPage {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const page = session.db.getCompositionPage(input.pageId);
    if (!page) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Composition page "${input.pageId}" not found.`);
    }
    const allMasters = this.listCompositionMasters(input.projectId);
    const master = allMasters.find((m) => m.id === input.masterId || m.name === input.masterId);
    if (!master) {
      throw new StudioError('DOCUMENT_NOT_FOUND', `Master page "${input.masterId}" not found.`);
    }
    const nowIso = new Date().toISOString();
    session.db.updateCompositionPage({
      pageId: page.id,
      masterName: master.name,
      ...(input.applyDimensions
        ? {
            widthMm: master.widthMm,
            heightMm: master.heightMm,
            marginTopMm: master.marginTopMm,
            marginBottomMm: master.marginBottomMm,
            marginInsideMm: master.marginInsideMm,
            marginOutsideMm: master.marginOutsideMm,
            bleedMm: master.bleedMm,
          }
        : {}),
      nowIso,
    });

    const fallbackAssetId =
      session.db.listAssets().find((a) => a.mimeType.startsWith('image/'))?.id ?? null;
    const updated = session.db.replaceCompositionPageFrames({
      pageId: page.id,
      frames: master.frames.map((f, idx) => ({
        id: generateUuidV7(),
        frameType: f.frameType,
        xMm: f.xMm,
        yMm: f.yMm,
        widthMm: f.widthMm,
        heightMm: f.heightMm,
        zIndex: idx,
        locked: false,
        visible: true,
        columns: f.columns,
        textContent: f.textContent ?? null,
        assetId: f.frameType === 'image' ? (f.assetId ?? fallbackAssetId) : null,
        fillColor: f.fillColor ?? null,
        strokeColor: f.strokeColor ?? null,
        fontSizePt: f.fontSizePt,
        fontFamily: f.fontFamily,
        textAlign: f.textAlign,
        opacity: f.opacity,
        rotationDeg: f.rotationDeg,
        imageFit: f.imageFit,
        linkedNextFrameId: f.linkedNextFrameId ?? null,
      })),
      nowIso,
    });
    this.emit('CompositionUpdated', updated.id, session.revision, correlationId, {
      projectId: session.projectId,
      action: 'master.applied',
    });
    return updated;
  }

  deleteCompositionMaster(
    input: CommandPayloadMap['composition.deleteMaster'],
    correlationId: string,
  ): { deleted: boolean } {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const deleted = session.db.deleteCustomCompositionMaster(input.masterId);
    if (deleted) {
      this.emit('CompositionUpdated', input.masterId, session.revision, correlationId, {
        projectId: session.projectId,
        action: 'master.deleted',
      });
    }
    return { deleted };
  }

  runCompositionPreflight(projectId: string): CompositionPreflightReport {
    const session = this.getActiveSession(projectId);
    const pages = session.db.listCompositionPages();
    const validAssetIds = new Set(session.db.listAssets().map((a) => a.id));
    return evaluateCompositionPreflight(pages, validAssetIds);
  }

  async exportCompositionPdf(
    input: CommandPayloadMap['composition.exportPdf'],
    correlationId: string,
  ): Promise<ExportJobRecord> {
    const session = this.getActiveSession(input.projectId);
    this.assertOutputAllowedForSession(session, input.outputPath, 'Composition PDF export');
    const pages = session.db.listCompositionPages();
    if (pages.length === 0) {
      throw new StudioError(
        'EXPORT_VALIDATION_FAILED',
        'Create at least one Composition page before exporting composed PDF.',
      );
    }

    if (!this.pdfRenderer) {
      throw new StudioError(
        'INTERNAL_ERROR',
        'PDF renderer is not configured in this runtime environment.',
      );
    }

    const assetDataUrls = new Map<string, string>();
    for (const page of pages) {
      for (const frame of page.frames) {
        if (!frame.assetId || assetDataUrls.has(frame.assetId)) continue;
        const asset = session.db.getAsset(frame.assetId);
        if (!asset) continue;
        const absPath = path.resolve(session.packagePath, asset.relativePath);
        if (!fs.existsSync(absPath)) continue;
        assetDataUrls.set(
          asset.id,
          `data:${asset.mimeType};base64,${fs.readFileSync(absPath).toString('base64')}`,
        );
      }
    }

    const html = renderCompositionPagesToHtml({
      pages,
      manifest: session.manifest,
      assetDataUrls,
    });

    const firstPage = pages[0]!;
    const nowIso = new Date().toISOString();
    const slug = sanitizeFolderName(`${session.manifest.title}-composed`);
    const stamp = nowIso.replace(/[:.]/g, '-');
    const outputPath = input.outputPath
      ? path.resolve(input.outputPath)
      : path.join(session.packagePath, 'exports', `${slug}-${stamp}.pdf`);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    const renderRes = await this.pdfRenderer.renderHtmlToPdf({
      html,
      outputPath,
      pageWidthInches: Number((firstPage.widthMm / 25.4).toFixed(3)),
      pageHeightInches: Number((firstPage.heightMm / 25.4).toFixed(3)),
    });

    const pdfBytes = fs.readFileSync(outputPath);
    const pdfInfo = inspectPdfStructure(pdfBytes);
    const headerOk = pdfInfo.headerOk;
    const pageCountMatches = pdfInfo.pageCount === null || pdfInfo.pageCount === pages.length;
    const report: ExportValidationReport = {
      valid: headerOk && pdfInfo.eofOk && pdfBytes.length > 0 && pageCountMatches,
      validator: renderRes.validator,
      byteSize: pdfBytes.length,
      checks: [
        {
          name: 'PDF header signature (%PDF-)',
          passed: headerOk,
          detail: headerOk ? 'Valid %PDF header verified' : 'Missing %PDF header',
        },
        {
          name: 'PDF trailer & EOF marker',
          passed: pdfInfo.eofOk,
          detail: pdfInfo.eofOk ? 'Valid %%EOF trailer present' : 'Missing %%EOF trailer marker',
        },
        {
          name: 'Composed page spread count',
          passed: pages.length > 0 && pageCountMatches,
          detail:
            pdfInfo.pageCount !== null
              ? `${pdfInfo.pageCount} rendered PDF page(s) (expected ${pages.length})`
              : `${pages.length} composed page(s) rendered`,
        },
      ],
      warnings: [],
    };

    const docs = session.db.listDocuments();
    const docRefId = docs[0]?.id ?? null;
    const job: ExportJobRecord =
      session.readOnly || !docRefId
        ? {
            id: generateUuidV7(),
            documentId: docRefId ?? firstPage.id,
            editionProfileId: null,
            snapshotRevisionId: null,
            targetFormat: 'pdf',
            status: report.valid ? 'completed' : 'failed',
            outputPath,
            report,
            createdAt: nowIso,
            completedAt: new Date().toISOString(),
          }
        : session.db.insertExportJob({
            id: generateUuidV7(),
            documentId: docRefId,
            editionProfileId: null,
            snapshotRevisionId: null,
            targetFormat: 'pdf',
            status: report.valid ? 'completed' : 'failed',
            outputPath,
            report,
            createdAt: nowIso,
            completedAt: new Date().toISOString(),
          });

    this.emit('ExportCompleted', job.id, session.revision, correlationId, {
      projectId: session.projectId,
      targetFormat: 'pdf',
      composedPages: pages.length,
      valid: report.valid,
    });
    return job;
  }

  // ============================================================================
  // M10: Extension Manager & Local Plugin Package Registry
  // ============================================================================

  listExtensions(): InstalledExtensionRecord[] {
    return this.workspaceRepo.listExtensions();
  }

  inspectExtensionPackage(
    input: CommandPayloadMap['extensions.inspectPackage'],
  ): ExtensionInspectionResult {
    const pkgDir = path.resolve(input.packagePath);
    const manifestPath = path.join(pkgDir, 'manifest.json');
    if (!fs.existsSync(pkgDir) || !fs.existsSync(manifestPath)) {
      return {
        valid: false,
        sourcePath: pkgDir,
        manifest: null,
        entrySha256: null,
        riskLevel: 'high',
        errors: [`No extension manifest.json found at "${manifestPath}".`],
        warnings: [],
      };
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      return {
        valid: false,
        sourcePath: pkgDir,
        manifest: null,
        entrySha256: null,
        riskLevel: 'high',
        errors: ['manifest.json is not valid UTF-8 JSON.'],
        warnings: [],
      };
    }

    const validation = validateExtensionManifest(rawJson);
    const errors = [...validation.errors];
    let entrySha256: string | null = null;

    if (validation.manifest && validation.errors.length === 0) {
      const entryAbs = path.resolve(pkgDir, validation.manifest.entryPoint);
      const rel = path.relative(pkgDir, entryAbs);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        errors.push('Extension entryPoint resolves outside package directory.');
      } else if (!fs.existsSync(entryAbs) || !fs.statSync(entryAbs).isFile()) {
        errors.push(`Extension entryPoint "${validation.manifest.entryPoint}" was not found.`);
      } else {
        entrySha256 = crypto.createHash('sha256').update(fs.readFileSync(entryAbs)).digest('hex');
      }
    }

    return {
      valid: validation.valid && errors.length === 0,
      sourcePath: pkgDir,
      manifest: validation.manifest,
      entrySha256,
      riskLevel: validation.riskLevel,
      errors,
      warnings: validation.warnings,
    };
  }

  installLocalExtension(
    input: CommandPayloadMap['extensions.installLocal'],
    correlationId: string,
  ): InstalledExtensionRecord {
    const inspection = this.inspectExtensionPackage({ packagePath: input.packagePath });
    if (!inspection.valid || !inspection.manifest || !inspection.entrySha256) {
      throw new StudioError(
        'VALIDATION_ERROR',
        inspection.errors.join('; ') || 'Invalid extension package.',
      );
    }

    const approvedSet = new Set(input.approvedPermissions);
    const missingApprovals = inspection.manifest.permissions.filter((p) => !approvedSet.has(p));
    if (missingApprovals.length > 0) {
      throw new StudioError(
        'PERMISSION_DENIED',
        `Extension requires explicit user approval for permissions: ${missingApprovals.join(', ')}.`,
      );
    }

    const record = this.workspaceRepo.upsertExtension({
      id: inspection.manifest.id,
      manifest: inspection.manifest,
      sourcePath: inspection.sourcePath,
      entrySha256: inspection.entrySha256,
      approvedPermissions: inspection.manifest.permissions,
      enabled: true,
      nowIso: new Date().toISOString(),
    });
    this.emit('ExtensionUpdated', record.id, 1, correlationId, {
      extensionId: record.id,
      action: 'installed',
    });
    return record;
  }

  setExtensionEnabled(
    input: CommandPayloadMap['extensions.setEnabled'],
    correlationId: string,
  ): InstalledExtensionRecord {
    const updated = this.workspaceRepo.setExtensionEnabled(
      input.extensionId,
      input.enabled,
      new Date().toISOString(),
    );
    this.emit('ExtensionUpdated', updated.id, 1, correlationId, {
      extensionId: updated.id,
      enabled: updated.enabled,
    });
    return updated;
  }

  uninstallExtension(
    input: CommandPayloadMap['extensions.uninstall'],
    correlationId: string,
  ): { uninstalled: boolean } {
    const uninstalled = this.workspaceRepo.deleteExtension(input.extensionId);
    if (uninstalled) {
      this.emit('ExtensionUpdated', input.extensionId, 1, correlationId, {
        extensionId: input.extensionId,
        action: 'uninstalled',
      });
    }
    return { uninstalled };
  }

  executeExtension(
    input: CommandPayloadMap['extensions.execute'],
    correlationId: string,
  ): ExtensionExecutionResult {
    const record = this.workspaceRepo.getExtension(input.extensionId);
    if (!record) {
      throw new StudioError(
        'DOCUMENT_NOT_FOUND',
        `Extension "${input.extensionId}" is not installed.`,
      );
    }
    if (!record.enabled) {
      throw new StudioError(
        'PERMISSION_DENIED',
        `Extension "${record.manifest.name}" is disabled. Enable it before execution.`,
      );
    }

    const entryAbs = path.resolve(record.sourcePath, record.manifest.entryPoint);
    const rel = path.relative(record.sourcePath, entryAbs);
    if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(entryAbs)) {
      throw new StudioError(
        'ASSET_MISSING',
        `Extension entryPoint "${record.manifest.entryPoint}" is missing.`,
      );
    }

    const rawBytes = fs.readFileSync(entryAbs);
    const actualSha = crypto.createHash('sha256').update(rawBytes).digest('hex');
    if (actualSha !== record.entrySha256) {
      throw new StudioError(
        'ASSET_HASH_MISMATCH',
        `Extension "${record.manifest.name}" failed SHA-256 verification (file modified since install).`,
      );
    }

    const logs: string[] = [];
    const activeProjectSummary =
      record.approvedPermissions.includes('read-manuscript') && input.projectId
        ? (() => {
            const session = this.getActiveSession(input.projectId);
            const docs = session.db.listDocuments();
            return Object.freeze({
              projectTitle: session.manifest.title,
              documentCount: docs.length,
              documents: Object.freeze(
                docs.map((d) => Object.freeze({ id: d.id, title: d.title })),
              ),
            });
          })()
        : null;

    const studioApi = Object.freeze({
      apiVersion: '1.0',
      pluginId: record.id,
      log(msg: unknown) {
        if (logs.length < 50) logs.push(String(msg).slice(0, 500));
      },
      ...(activeProjectSummary
        ? {
            getManuscriptSummary: () => activeProjectSummary,
          }
        : {}),
    });

    const moduleObj: { exports: Record<string, unknown> } = { exports: {} };
    const sandbox = vm.createContext(
      Object.freeze({
        module: moduleObj,
        exports: moduleObj.exports,
        studio: studioApi,
      }),
    );

    const cleanedSource = rawBytes
      .toString('utf8')
      .replace(/^\s*export\s+default\s+/gm, 'module.exports.default = ')
      .replace(/^\s*export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)/gm, '$1 $2 = module.exports.$2')
      .replace(/^\s*export\s+function\s+([A-Za-z_$][\w$]*)/gm, 'module.exports.$1 = function $1');

    const started = performance.now();
    try {
      const wrapped = `(function(module, exports, studio){\n${cleanedSource}\nif (typeof activate === 'function' && !module.exports.activate) module.exports.activate = activate;\nif (typeof module.exports.activate === 'function') return module.exports.activate(studio);\nif (typeof module.exports.default === 'function') return module.exports.default(studio);\nreturn 'Loaded extension successfully';\n})(module, exports, studio);`;
      const rawOutput = vm.runInContext(wrapped, sandbox, { timeout: 500 });
      const durationMs = Math.round((performance.now() - started) * 100) / 100;
      const output =
        rawOutput === undefined ? (logs[logs.length - 1] ?? 'Executed cleanly') : String(rawOutput);
      this.emit('ExtensionUpdated', record.id, 1, correlationId, {
        extensionId: record.id,
        action: 'executed',
        ok: true,
      });
      return {
        ok: true,
        output,
        logs,
        durationMs,
        grantedPermissions: record.approvedPermissions,
      };
    } catch (err) {
      const durationMs = Math.round((performance.now() - started) * 100) / 100;
      return {
        ok: false,
        output: err instanceof Error ? err.message : String(err),
        logs,
        durationMs,
        grantedPermissions: record.approvedPermissions,
      };
    }
  }

  // ============================================================================
  // M11: Optional Local-First Sync & Collaboration Conflict Resolution
  // ============================================================================

  private writeSyncPeerSnapshot(params: {
    targetRoot: string;
    projectId: string;
    documentId: string;
    title: string;
    updatedAt: string;
    actorId: string;
    plainText: string;
    document: ManuscriptDocument;
  }): void {
    const ydoc = new Y.Doc();
    ydoc.getText('content').insert(0, params.plainText);
    const yjsUpdateBase64 = Buffer.from(Y.encodeStateAsUpdate(ydoc)).toString('base64');
    ydoc.destroy();

    const peerPath = path.join(
      path.resolve(params.targetRoot),
      params.projectId,
      `${params.documentId}.sync.json`,
    );
    fs.mkdirSync(path.dirname(peerPath), { recursive: true });
    const tmp = `${peerPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(
      tmp,
      JSON.stringify(
        {
          projectId: params.projectId,
          documentId: params.documentId,
          title: params.title,
          updatedAt: params.updatedAt,
          actorId: params.actorId,
          plainText: params.plainText,
          yjsUpdateBase64,
          document: params.document,
        },
        null,
        2,
      ),
    );
    fs.renameSync(tmp, peerPath);
  }

  getSyncStatus(projectId: string): SyncConfig {
    this.getActiveSession(projectId);
    return (
      this.workspaceRepo.getSyncConfig(projectId) ?? {
        projectId,
        mode: 'offline-only',
        targetLocation: null,
        autoSyncOnSave: false,
        lastSyncedAt: null,
        updatedAt: new Date().toISOString(),
      }
    );
  }

  configureSync(input: CommandPayloadMap['sync.configure'], correlationId: string): SyncConfig {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const existing = this.workspaceRepo.getSyncConfig(input.projectId);
    let targetLocation = input.targetLocation?.trim() || null;

    if (input.mode === 'local-folder-sync') {
      if (!targetLocation) {
        throw new StudioError(
          'VALIDATION_ERROR',
          'A local shared folder path is required for local-folder-sync mode.',
        );
      }
      targetLocation = path.resolve(targetLocation);
    } else if (input.mode === 'remote-endpoint') {
      const safe = targetLocation ? sanitizeLinkHref(targetLocation) : null;
      if (!safe || (!safe.startsWith('https://') && !safe.startsWith('http://'))) {
        throw new StudioError(
          'VALIDATION_ERROR',
          'Remote sync endpoint must use http:// or https://.',
        );
      }
      targetLocation = safe;
    } else {
      targetLocation = null;
    }

    const saved = this.workspaceRepo.saveSyncConfig({
      projectId: input.projectId,
      mode: input.mode,
      targetLocation,
      autoSyncOnSave: input.autoSyncOnSave ?? existing?.autoSyncOnSave ?? false,
      lastSyncedAt: existing?.lastSyncedAt ?? null,
      nowIso: new Date().toISOString(),
    });
    this.emit('SyncUpdated', input.projectId, session.revision, correlationId, {
      projectId: input.projectId,
      mode: saved.mode,
    });
    return saved;
  }

  async runSyncNow(projectId: string, correlationId: string): Promise<SyncRunResult> {
    const session = this.getActiveSession(projectId);
    const config = this.getSyncStatus(projectId);

    if (config.mode === 'offline-only') {
      return {
        mode: 'offline-only',
        syncedAt: config.lastSyncedAt,
        pushedDocuments: 0,
        pulledDocuments: 0,
        conflictsDetected: 0,
        offlineSkipped: true,
        message: 'Project is in Offline-Only mode; all documents remain local.',
      };
    }

    if (config.mode === 'remote-endpoint') {
      return {
        mode: 'remote-endpoint',
        syncedAt: config.lastSyncedAt,
        pushedDocuments: 0,
        pulledDocuments: 0,
        conflictsDetected: 0,
        offlineSkipped: true,
        message:
          'Remote sync deferred: desktop remains non-blocking offline-first until connected.',
      };
    }

    this.assertSessionWritable(session);
    if (!config.targetLocation) {
      throw new StudioError('VALIDATION_ERROR', 'Sync target folder is not configured.');
    }

    const syncProjectDir = path.join(path.resolve(config.targetLocation), session.projectId);
    fs.mkdirSync(syncProjectDir, { recursive: true });
    const nowIso = new Date().toISOString();
    const prefs = this.workspaceRepo.getPreferences();
    const docs = session.db.listDocuments();

    let pushedDocuments = 0;
    let pulledDocuments = 0;
    let conflictsDetected = 0;

    for (const docSummary of docs) {
      const localContent = this.getDocumentContent({ projectId, documentId: docSummary.id });
      const localPlain = extractPlainText(localContent.document);
      const peerPath = path.join(syncProjectDir, `${docSummary.id}.sync.json`);

      if (!fs.existsSync(peerPath)) {
        this.writeSyncPeerSnapshot({
          targetRoot: config.targetLocation,
          projectId,
          documentId: docSummary.id,
          title: docSummary.title,
          updatedAt: localContent.updatedAt,
          actorId: prefs.actorId,
          plainText: localPlain,
          document: localContent.document,
        });
        pushedDocuments += 1;
        continue;
      }

      const peerRaw = JSON.parse(fs.readFileSync(peerPath, 'utf8')) as {
        updatedAt: string;
        actorId?: string;
        plainText: string;
        yjsUpdateBase64?: string;
        document: ManuscriptDocument;
      };

      // Verify Yjs binary CRDT convergence when peer carries a binary Y.Doc state
      if (peerRaw.yjsUpdateBase64) {
        const yPeer = new Y.Doc();
        Y.applyUpdate(yPeer, Buffer.from(peerRaw.yjsUpdateBase64, 'base64'));
        const peerTextFromYjs = yPeer.getText('content').toString();
        yPeer.destroy();
        if (peerTextFromYjs === localPlain) {
          continue;
        }
      }

      if (peerRaw.plainText === localPlain) {
        continue;
      }

      const lastSynced = config.lastSyncedAt ?? '';
      const peerChanged = peerRaw.updatedAt > lastSynced;
      const localChanged = localContent.updatedAt > lastSynced;

      if (peerChanged && localChanged && peerRaw.actorId !== prefs.actorId) {
        this.workspaceRepo.createSyncConflict({
          id: generateUuidV7(),
          projectId,
          documentId: docSummary.id,
          documentTitle: docSummary.title,
          localPlainText: localPlain,
          remotePlainText: peerRaw.plainText,
          localUpdatedAt: localContent.updatedAt,
          remoteUpdatedAt: peerRaw.updatedAt,
          remoteActor: peerRaw.actorId ?? 'peer-collaborator',
          nowIso,
        });
        conflictsDetected += 1;
      } else if (peerChanged && (!localChanged || peerRaw.updatedAt > localContent.updatedAt)) {
        const parsed = ManuscriptDocumentSchema.parse(peerRaw.document);
        await this.saveDocumentContent(
          {
            projectId,
            documentId: docSummary.id,
            document: parsed,
            createRevision: true,
            revisionSource: 'pre-restore',
          },
          correlationId,
        );
        pulledDocuments += 1;
      } else {
        this.writeSyncPeerSnapshot({
          targetRoot: config.targetLocation,
          projectId,
          documentId: docSummary.id,
          title: docSummary.title,
          updatedAt: localContent.updatedAt,
          actorId: prefs.actorId,
          plainText: localPlain,
          document: localContent.document,
        });
        pushedDocuments += 1;
      }
    }

    this.workspaceRepo.saveSyncConfig({
      projectId,
      mode: config.mode,
      targetLocation: config.targetLocation,
      autoSyncOnSave: config.autoSyncOnSave,
      lastSyncedAt: nowIso,
      nowIso,
    });
    this.emit('SyncUpdated', projectId, session.revision, correlationId, {
      projectId,
      pushedDocuments,
      pulledDocuments,
      conflictsDetected,
    });

    return {
      mode: 'local-folder-sync',
      syncedAt: nowIso,
      pushedDocuments,
      pulledDocuments,
      conflictsDetected,
      offlineSkipped: false,
      message: `Sync complete: ${pushedDocuments} pushed, ${pulledDocuments} pulled, ${conflictsDetected} conflict(s).`,
    };
  }

  listSyncConflicts(projectId: string): SyncConflictRecord[] {
    this.getActiveSession(projectId);
    return this.workspaceRepo.listSyncConflicts(projectId);
  }

  async resolveSyncConflict(
    input: CommandPayloadMap['sync.resolveConflict'],
    correlationId: string,
  ): Promise<{ conflict: SyncConflictRecord; updatedDocument?: DocumentContentResult }> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const conflict = this.workspaceRepo.getSyncConflict(input.conflictId);
    if (!conflict || conflict.projectId !== input.projectId) {
      throw new StudioError('VALIDATION_ERROR', `Sync conflict "${input.conflictId}" not found.`);
    }
    if (conflict.status !== 'open') {
      throw new StudioError(
        'VALIDATION_ERROR',
        `Sync conflict "${conflict.id}" is already resolved (${conflict.status}).`,
      );
    }

    const nowIso = new Date().toISOString();
    let updatedDocument: DocumentContentResult | undefined;

    if (input.resolution === 'use-remote' || input.resolution === 'manual-merge') {
      const targetText =
        input.resolution === 'use-remote'
          ? conflict.remotePlainText
          : (input.mergedText ?? conflict.localPlainText);
      const lines = targetText.split(/\r?\n/);
      const mergedDoc: ManuscriptDocument = {
        schemaVersion: 1,
        type: 'doc',
        content: lines
          .filter((l, idx) => l.length > 0 || idx === 0)
          .map((line) => ({
            type: 'paragraph' as const,
            content: line ? [{ type: 'text' as const, text: line }] : [],
          })),
      };
      updatedDocument = await this.saveDocumentContent(
        {
          projectId: input.projectId,
          documentId: conflict.documentId,
          document: mergedDoc,
          createRevision: true,
          revisionSource: 'pre-restore',
        },
        correlationId,
      );
    }

    const status =
      input.resolution === 'keep-local'
        ? 'resolved-local'
        : input.resolution === 'use-remote'
          ? 'resolved-remote'
          : 'resolved-merged';
    const resolved = this.workspaceRepo.resolveSyncConflictRecord({
      conflictId: conflict.id,
      status,
      resolvedAt: nowIso,
    });

    const cfg = this.workspaceRepo.getSyncConfig(input.projectId);
    if (cfg?.mode === 'local-folder-sync' && cfg.targetLocation) {
      const current = this.getDocumentContent({
        projectId: input.projectId,
        documentId: conflict.documentId,
      });
      this.writeSyncPeerSnapshot({
        targetRoot: cfg.targetLocation,
        projectId: input.projectId,
        documentId: conflict.documentId,
        title: current.title,
        updatedAt: nowIso,
        actorId: this.workspaceRepo.getPreferences().actorId,
        plainText: extractPlainText(current.document),
        document: current.document,
      });
    }

    this.emit('SyncUpdated', conflict.id, session.revision, correlationId, {
      projectId: input.projectId,
      action: status,
    });
    return { conflict: resolved, updatedDocument };
  }

  exportSyncAuditLog(
    input: CommandPayloadMap['sync.exportAuditLog'],
    correlationId: string,
  ): { auditPath: string; conflictCount: number } {
    const session = this.getActiveSession(input.projectId);
    const config = this.getSyncStatus(input.projectId);
    const conflicts = this.workspaceRepo.listSyncConflicts(input.projectId);
    const nowIso = new Date().toISOString();
    const stamp = nowIso.replace(/[:.]/g, '-');
    const auditPath = input.outputPath
      ? path.resolve(input.outputPath)
      : path.join(session.packagePath, 'exports', `sync-audit-${stamp}.json`);
    fs.mkdirSync(path.dirname(auditPath), { recursive: true });
    const tmp = `${auditPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(
      tmp,
      JSON.stringify(
        {
          exportedAt: nowIso,
          projectId: session.projectId,
          projectTitle: session.manifest.title,
          config,
          conflicts,
        },
        null,
        2,
      ),
    );
    fs.renameSync(tmp, auditPath);
    this.emit('SyncUpdated', session.projectId, session.revision, correlationId, {
      projectId: session.projectId,
      action: 'audit.exported',
    });
    return { auditPath, conflictCount: conflicts.length };
  }

  savePreview3DMockup(
    input: CommandPayloadMap['preview3d.saveMockup'],
    correlationId: string,
  ): { outputPath: string; byteSize: number } {
    const session = this.getActiveSession(input.projectId);
    this.assertOutputAllowedForSession(session, input.outputPath, '3D PNG mockup export');
    const prefix = 'data:image/png;base64,';
    if (!input.pngDataUrl.startsWith(prefix)) {
      throw new StudioError('VALIDATION_ERROR', 'Mockup payload must be a base64 PNG data URL.');
    }
    const pngBuffer = Buffer.from(input.pngDataUrl.slice(prefix.length), 'base64');
    if (
      pngBuffer.length < 24 ||
      pngBuffer[0] !== 0x89 ||
      pngBuffer[1] !== 0x50 ||
      pngBuffer[2] !== 0x4e ||
      pngBuffer[3] !== 0x47
    ) {
      throw new StudioError('VALIDATION_ERROR', 'Decoded mockup payload is not a valid PNG.');
    }
    const nowIso = new Date().toISOString();
    const slug = sanitizeFolderName(session.manifest.title);
    const stamp = nowIso.replace(/[:.]/g, '-');
    const outputPath = input.outputPath
      ? path.resolve(input.outputPath)
      : path.join(session.packagePath, 'exports', `${slug}-3d-mockup-${stamp}.png`);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    const tmp = `${outputPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, pngBuffer);
    fs.renameSync(tmp, outputPath);
    this.emit('ExportCompleted', session.projectId, session.revision, correlationId, {
      projectId: session.projectId,
      targetFormat: 'png-3d-mockup',
      valid: true,
    });
    return { outputPath, byteSize: pngBuffer.length };
  }

  savePreview3DVideo(
    input: CommandPayloadMap['preview3d.saveVideo'],
    correlationId: string,
  ): { outputPath: string; byteSize: number } {
    const session = this.getActiveSession(input.projectId);
    this.assertOutputAllowedForSession(session, input.outputPath, '3D WebM animation export');
    const match = /^data:video\/webm(?:;[^,]*)?;base64,(.+)$/i.exec(input.videoDataUrl);
    if (!match?.[1]) {
      throw new StudioError(
        'VALIDATION_ERROR',
        'Animation payload must be a base64 WebM data URL.',
      );
    }
    const videoBuffer = Buffer.from(match[1], 'base64');
    if (videoBuffer.length < 16) {
      throw new StudioError('VALIDATION_ERROR', 'Decoded WebM animation payload is empty.');
    }
    const nowIso = new Date().toISOString();
    const slug = sanitizeFolderName(session.manifest.title);
    const stamp = nowIso.replace(/[:.]/g, '-');
    const outputPath = input.outputPath
      ? path.resolve(input.outputPath)
      : path.join(session.packagePath, 'exports', `${slug}-3d-turntable-${stamp}.webm`);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    const tmp = `${outputPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, videoBuffer);
    fs.renameSync(tmp, outputPath);
    this.emit('ExportCompleted', session.projectId, session.revision, correlationId, {
      projectId: session.projectId,
      targetFormat: 'webm-3d-turntable',
      valid: true,
    });
    return { outputPath, byteSize: videoBuffer.length };
  }

  // ============================================================================
  // Stage P3: Security-Hardened Optional BYOK AI & Research Connectors (Spec §32)
  // ============================================================================

  getAiStatus(): AiStatusResult {
    const config = this.workspaceRepo.getAiConnectorConfig();
    const vaultAvailable = this.secretVault?.isAvailable() ?? false;
    return {
      config,
      vaultAvailable,
      configuredKeys: {
        ollama: this.secretVault?.hasSecret('ollama') ?? false,
        groq: this.secretVault?.hasSecret('groq') ?? false,
        openrouter: this.secretVault?.hasSecret('openrouter') ?? false,
        jina: this.secretVault?.hasSecret('jina') ?? false,
      },
    };
  }

  updateAiConfig(
    input: CommandPayloadMap['ai.updateConfig'],
    correlationId: string,
  ): AiStatusResult {
    const current = this.workspaceRepo.getAiConnectorConfig();
    const nextConfig: AiConnectorConfig = AiConnectorConfigSchema.parse({
      ...current,
      ...input,
    });
    const parsedOllama = new URL(nextConfig.ollamaBaseUrl);
    if (parsedOllama.protocol !== 'http:' && parsedOllama.protocol !== 'https:') {
      throw new StudioError('VALIDATION_ERROR', 'Ollama Base URL must use http:// or https://.');
    }
    this.workspaceRepo.saveAiConnectorConfig(nextConfig);
    this.logger.info('ai.config_updated', {
      correlationId,
      enabled: nextConfig.enabled,
      activeProvider: nextConfig.activeProvider,
    });
    return this.getAiStatus();
  }

  setAiApiKey(input: CommandPayloadMap['ai.setApiKey'], correlationId: string): AiStatusResult {
    if (!this.secretVault || !this.secretVault.isAvailable()) {
      throw new StudioError(
        'PERMISSION_DENIED',
        'OS keychain / safeStorage encryption is unavailable; plaintext API key storage is forbidden.',
      );
    }
    this.secretVault.setSecret(input.provider, input.apiKey);
    this.logger.info('ai.key_configured', {
      correlationId,
      provider: input.provider,
    });
    return this.getAiStatus();
  }

  deleteAiApiKey(
    input: CommandPayloadMap['ai.deleteApiKey'],
    correlationId: string,
  ): AiStatusResult {
    this.secretVault?.deleteSecret(input.provider);
    this.logger.info('ai.key_deleted', {
      correlationId,
      provider: input.provider,
    });
    return this.getAiStatus();
  }

  private assertAiConnectorReady(): { config: AiConnectorConfig; aiProvider: AiProviderPort } {
    const config = this.workspaceRepo.getAiConnectorConfig();
    if (!config.enabled) {
      throw new StudioError(
        'PERMISSION_DENIED',
        'Optional AI & Research Connectors are disabled by default. Enable them explicitly in Preferences.',
      );
    }
    if (!this.aiProvider) {
      throw new StudioError(
        'INTERNAL_ERROR',
        'AI connector adapter is not configured in this runtime.',
      );
    }
    return { config, aiProvider: this.aiProvider };
  }

  private requireProviderKeyIfCloud(provider: AiProviderId): string | null {
    if (provider === 'ollama') {
      return this.secretVault?.getSecret('ollama') ?? null;
    }
    const key = this.secretVault?.getSecret(provider) ?? null;
    if (!key) {
      throw new StudioError(
        'PERMISSION_DENIED',
        `No encrypted API key configured for "${provider}". Add your key in Preferences → AI Connectors.`,
      );
    }
    return key;
  }

  private registerAiAbort(requestId?: string): {
    signal: AbortSignal;
    cleanup: () => void;
  } {
    const controller = new AbortController();
    const id = requestId?.trim() || generateUuidV7();
    this.activeAiAbortControllers.set(id, controller);
    return {
      signal: controller.signal,
      cleanup: () => {
        this.activeAiAbortControllers.delete(id);
      },
    };
  }

  cancelAiJob(input: CommandPayloadMap['ai.cancelJob']): { cancelled: boolean } {
    const ctrl = this.activeAiAbortControllers.get(input.requestId);
    if (!ctrl) return { cancelled: false };
    ctrl.abort();
    this.activeAiAbortControllers.delete(input.requestId);
    return { cancelled: true };
  }

  async suggestAiRewrite(
    input: CommandPayloadMap['ai.suggestRewrite'],
    correlationId: string,
  ): Promise<{ suggestion: ReviewSuggestion; model: string; provider: AiProviderId }> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const { config, aiProvider } = this.assertAiConnectorReady();
    const provider = input.provider ?? config.activeProvider;
    if (provider === 'jina') {
      throw new StudioError(
        'VALIDATION_ERROR',
        'Jina AI is a Research/OCR/Embeddings/Rerank connector. Select Ollama, Groq, or OpenRouter for passage rewrites.',
      );
    }
    const apiKey = this.requireProviderKeyIfCloud(provider);
    const effectiveProvider: AiProviderId = provider;

    const { signal, cleanup } = this.registerAiAbort(input.requestId);
    try {
      const result = await aiProvider.suggestRewrite({
        provider: effectiveProvider,
        config,
        apiKey,
        originalText: input.originalText,
        instruction: input.instruction,
        signal,
      });
      // Non-destructive: always create a ReviewSuggestion diff, never overwrite prose directly!
      const suggestion = this.createReviewSuggestion(
        {
          projectId: input.projectId,
          documentId: input.documentId,
          originalText: input.originalText,
          proposedText: result.proposedText,
          authorName: `AI Copilot (${effectiveProvider}:${result.model})`,
        },
        correlationId,
      );
      return { suggestion, model: result.model, provider: effectiveProvider };
    } finally {
      cleanup();
    }
  }

  async transcribeAiAudio(
    input: CommandPayloadMap['ai.transcribeAudio'],
  ): Promise<{ text: string; model: string }> {
    this.getActiveSession(input.projectId);
    const { config, aiProvider } = this.assertAiConnectorReady();
    const apiKey = this.requireProviderKeyIfCloud('groq');
    const cleanB64 = input.audioBase64.replace(/^data:[^;]+;base64,/, '');
    const audioBuffer = Buffer.from(cleanB64, 'base64');
    if (audioBuffer.length < 8) {
      throw new StudioError('VALIDATION_ERROR', 'Audio payload is empty or malformed.');
    }
    const { signal, cleanup } = this.registerAiAbort(input.requestId);
    try {
      return await aiProvider.transcribeAudio({
        config,
        apiKey,
        audioBuffer,
        fileName: input.fileName,
        mimeType: input.mimeType,
        signal,
      });
    } finally {
      cleanup();
    }
  }

  async captureAiUrl(
    input: CommandPayloadMap['ai.captureUrl'],
    correlationId: string,
  ): Promise<{ asset: AssetRecord; source?: ResearchSource; markdownPreview: string }> {
    const session = this.getActiveSession(input.projectId);
    this.assertSessionWritable(session);
    const { aiProvider } = this.assertAiConnectorReady();
    const safeUrl = sanitizeLinkHref(input.url);
    if (!safeUrl || (!safeUrl.startsWith('https://') && !safeUrl.startsWith('http://'))) {
      throw new StudioError('VALIDATION_ERROR', 'Only http:// and https:// URLs can be captured.');
    }
    const apiKey = this.secretVault?.getSecret('jina') ?? null;
    const { signal, cleanup } = this.registerAiAbort(input.requestId);
    try {
      const captured = await aiProvider.captureUrl({
        url: safeUrl,
        apiKey,
        signal,
      });
      const slug = sanitizeFolderName(captured.title || 'captured-web-source');
      const asset = await this.storeAssetBuffer(
        session,
        `${slug}.md`,
        Buffer.from(captured.markdown, 'utf8'),
        correlationId,
      );
      let source: ResearchSource | undefined;
      if (input.createResearchSource) {
        source = this.createResearchSource(
          {
            projectId: input.projectId,
            sourceType: 'web',
            title: captured.title || safeUrl,
            authors: [],
            url: safeUrl,
            assetId: asset.id,
            language: session.manifest.language || 'en',
            provenance: 'jina-reader-capture',
          },
          correlationId,
        );
      }
      return {
        asset,
        ...(source ? { source } : {}),
        markdownPreview: captured.markdown.slice(0, 600),
      };
    } finally {
      cleanup();
    }
  }

  async ocrAiImage(
    input: CommandPayloadMap['ai.ocrImage'],
  ): Promise<{ markdown: string; model: string }> {
    const session = this.getActiveSession(input.projectId);
    const { config, aiProvider } = this.assertAiConnectorReady();
    const apiKey = this.requireProviderKeyIfCloud('jina');
    const asset = session.db.getAsset(input.assetId);
    if (!asset || !asset.mimeType.startsWith('image/')) {
      throw new StudioError('ASSET_MISSING', 'Selected image asset was not found.');
    }
    const absPath = path.resolve(session.packagePath, asset.relativePath);
    if (!fs.existsSync(absPath)) {
      throw new StudioError('ASSET_MISSING', `Asset file missing on disk: ${asset.originalName}`);
    }
    const imageBuffer = fs.readFileSync(absPath);
    const { signal, cleanup } = this.registerAiAbort(input.requestId);
    try {
      return await aiProvider.ocrImage({
        config,
        apiKey,
        imageBuffer,
        mimeType: asset.mimeType,
        signal,
      });
    } finally {
      cleanup();
    }
  }

  async rerankAiResearch(
    input: CommandPayloadMap['ai.rerankResearch'],
  ): Promise<{ results: Array<{ sourceId: string; title: string; score: number }> }> {
    const session = this.getActiveSession(input.projectId);
    const { config, aiProvider } = this.assertAiConnectorReady();
    const apiKey = this.requireProviderKeyIfCloud('jina');
    const sources = session.db.listResearchSources();
    if (sources.length === 0) {
      return { results: [] };
    }
    const docs = sources.map(
      (s) =>
        `${s.title}${s.authors.length ? ` by ${s.authors.join(', ')}` : ''}${s.publisher ? ` (${s.publisher})` : ''}`,
    );
    const { signal, cleanup } = this.registerAiAbort(input.requestId);
    try {
      const ranked = await aiProvider.rerankDocuments({
        config,
        apiKey,
        query: input.query,
        documents: docs,
        signal,
      });
      return {
        results: ranked
          .filter((r) => r.index >= 0 && r.index < sources.length)
          .sort((a, b) => b.relevanceScore - a.relevanceScore)
          .map((r) => ({
            sourceId: sources[r.index]!.id,
            title: sources[r.index]!.title,
            score: Math.round(r.relevanceScore * 1000) / 1000,
          })),
      };
    } finally {
      cleanup();
    }
  }

  async embedAiResearch(input: CommandPayloadMap['ai.embedResearch']): Promise<{
    model: string;
    results: Array<{ sourceId: string; title: string; score: number }>;
  }> {
    const session = this.getActiveSession(input.projectId);
    const { config, aiProvider } = this.assertAiConnectorReady();
    const apiKey = this.requireProviderKeyIfCloud('jina');
    const sources = session.db.listResearchSources();
    if (sources.length === 0) {
      return { model: config.jinaEmbeddingsModel, results: [] };
    }
    const docs = sources.map(
      (s) =>
        `${s.title}${s.authors.length ? ` by ${s.authors.join(', ')}` : ''}${s.publisher ? ` (${s.publisher})` : ''}`,
    );
    const { signal, cleanup } = this.registerAiAbort(input.requestId);
    try {
      const { embeddings, model } = await aiProvider.embedTexts({
        config,
        apiKey,
        inputs: [input.query, ...docs],
        signal,
      });
      const queryVec = embeddings[0] ?? [];
      const cosine = (a: number[], b: number[]): number => {
        const len = Math.min(a.length, b.length);
        if (len === 0) return 0;
        let dot = 0;
        let normA = 0;
        let normB = 0;
        for (let i = 0; i < len; i += 1) {
          const va = a[i] ?? 0;
          const vb = b[i] ?? 0;
          dot += va * vb;
          normA += va * va;
          normB += vb * vb;
        }
        const denom = Math.sqrt(normA) * Math.sqrt(normB);
        return denom > 0 ? dot / denom : 0;
      };
      const scored = sources.map((src, idx) => ({
        sourceId: src.id,
        title: src.title,
        score: Math.round(cosine(queryVec, embeddings[idx + 1] ?? []) * 1000) / 1000,
      }));
      scored.sort((a, b) => b.score - a.score);
      return { model, results: scored };
    } finally {
      cleanup();
    }
  }

  getDiagnosticsSummary() {
    return this.logger.getDiagnosticsSummary();
  }
}
