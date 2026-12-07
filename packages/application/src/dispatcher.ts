import {
  COMMAND_PAYLOAD_SCHEMAS,
  CommandRequestEnvelopeSchema,
  StudioError,
  type CommandName,
  type CommandPayloadMap,
  type CommandResponse,
} from '@ucs/contracts';
import { generateUuidV7, type LoggerPort } from '@ucs/domain';
import type { StudioApplicationService } from './studio-service.js';

function isAllowlistedCommand(command: string): command is CommandName {
  return Object.prototype.hasOwnProperty.call(COMMAND_PAYLOAD_SCHEMAS, command);
}

/**
 * Validated IPC command dispatcher enforcing Spec §36.1 envelope & §9.1 explicit allowlist.
 */
export class CommandDispatcher {
  private readonly service: StudioApplicationService;
  private readonly logger: LoggerPort;

  constructor(service: StudioApplicationService, logger: LoggerPort) {
    this.service = service;
    this.logger = logger;
  }

  async dispatch(rawRequest: unknown): Promise<CommandResponse<unknown>> {
    const correlationId = generateUuidV7();

    const envelopeParsed = CommandRequestEnvelopeSchema.safeParse(rawRequest);
    if (!envelopeParsed.success) {
      const requestId =
        typeof (rawRequest as { requestId?: unknown })?.requestId === 'string'
          ? (rawRequest as { requestId: string }).requestId
          : 'invalid-request';
      return {
        requestId,
        ok: false,
        correlationId,
        error: {
          code: 'VALIDATION_ERROR',
          message: `Invalid IPC request envelope: ${envelopeParsed.error.issues.map((i) => i.message).join('; ')}`,
          retryable: false,
        },
      };
    }

    const { requestId, command, payload } = envelopeParsed.data;

    if (!isAllowlistedCommand(command)) {
      this.logger.warn('ipc.command_rejected', { correlationId, command });
      return {
        requestId,
        ok: false,
        correlationId,
        error: {
          code: 'PERMISSION_DENIED',
          message: `Command "${command}" is not in the explicit IPC allowlist.`,
          retryable: false,
        },
      };
    }

    const payloadSchema = COMMAND_PAYLOAD_SCHEMAS[command];
    const parsedPayload = payloadSchema.safeParse(payload);
    if (!parsedPayload.success) {
      this.logger.warn('ipc.payload_invalid', { correlationId, command });
      return {
        requestId,
        ok: false,
        correlationId,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsedPayload.error.issues
            .map((i) => (i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message))
            .join('; '),
          retryable: false,
        },
      };
    }

    try {
      const result = await this.executeCommand(command, parsedPayload.data, correlationId);
      return {
        requestId,
        ok: true,
        result,
        correlationId,
      };
    } catch (err) {
      if (err instanceof StudioError) {
        this.logger.warn('ipc.command_failed', {
          correlationId,
          command,
          code: err.code,
        });
        return {
          requestId,
          ok: false,
          correlationId,
          error: err.toPayload(),
        };
      }

      this.logger.error('ipc.command_internal_error', {
        correlationId,
        command,
        errorName: err instanceof Error ? err.name : 'UnknownError',
      });

      return {
        requestId,
        ok: false,
        correlationId,
        error: {
          code: 'INTERNAL_ERROR',
          message: `An unexpected internal error occurred (reference: ${correlationId}).`,
          retryable: false,
        },
      };
    }
  }

  private async executeCommand(
    command: CommandName,
    payload: unknown,
    correlationId: string,
  ): Promise<unknown> {
    switch (command) {
      case 'workspace.getState':
        return this.service.getWorkspaceState();
      case 'workspace.completeSetup':
        return this.service.completeSetup(payload as CommandPayloadMap['workspace.completeSetup']);
      case 'workspace.resetSetup':
        return this.service.resetSetup();
      case 'workspace.updatePreferences':
        return this.service.updatePreferences(
          payload as CommandPayloadMap['workspace.updatePreferences'],
        );
      case 'workspace.saveLayout':
        return this.service.saveLayout(
          payload as CommandPayloadMap['workspace.saveLayout'],
          correlationId,
        );
      case 'workspace.resetLayout':
        return this.service.resetLayout(correlationId);
      case 'workspace.listRecents':
        return this.service.listRecents();
      case 'workspace.removeRecent':
        return this.service.removeRecent(
          (payload as CommandPayloadMap['workspace.removeRecent']).projectId,
        );
      case 'workspace.pickDirectory':
        return this.service.pickDirectory(payload as CommandPayloadMap['workspace.pickDirectory']);
      case 'workspace.pickFile':
        return this.service.pickFile(payload as CommandPayloadMap['workspace.pickFile']);
      case 'workspace.pickSavePath':
        return this.service.pickSavePath(payload as CommandPayloadMap['workspace.pickSavePath']);
      case 'workspace.runEnvironmentCheck':
        return this.service.runEnvironmentCheck();
      case 'workspace.getWritingRituals':
        return this.service.getWritingRituals();
      case 'workspace.updateWritingRituals':
        return this.service.updateWritingRituals(
          payload as CommandPayloadMap['workspace.updateWritingRituals'],
        );
      case 'project.create':
        return this.service.createProject(
          payload as CommandPayloadMap['project.create'],
          correlationId,
        );
      case 'project.createDemo':
        return this.service.createDemoProject(correlationId);
      case 'project.open':
        return this.service.openProject(
          payload as CommandPayloadMap['project.open'],
          correlationId,
        );
      case 'project.close':
        return this.service.closeProject(
          (payload as CommandPayloadMap['project.close']).projectId,
          correlationId,
        );
      case 'project.rename':
        return this.service.renameProject(
          payload as CommandPayloadMap['project.rename'],
          correlationId,
        );
      case 'project.updateMetadata':
        return this.service.updateProjectMetadata(
          payload as CommandPayloadMap['project.updateMetadata'],
          correlationId,
        );
      case 'project.duplicate':
        return this.service.duplicateProject(
          payload as CommandPayloadMap['project.duplicate'],
          correlationId,
        );
      case 'project.archive':
        return this.service.archiveProject(
          payload as CommandPayloadMap['project.archive'],
          correlationId,
        );
      case 'project.inspect':
        return this.service.inspectProject(
          (payload as CommandPayloadMap['project.inspect']).projectPath,
        );
      case 'document.create':
        return this.service.createDocument(
          payload as CommandPayloadMap['document.create'],
          correlationId,
        );
      case 'document.list':
        return this.service.listDocuments(
          (payload as CommandPayloadMap['document.list']).projectId,
        );
      case 'document.rename':
        return this.service.renameDocument(
          payload as CommandPayloadMap['document.rename'],
          correlationId,
        );
      case 'document.reorder':
        return this.service.reorderDocuments(
          payload as CommandPayloadMap['document.reorder'],
          correlationId,
        );
      case 'document.delete':
        return this.service.deleteDocument(
          payload as CommandPayloadMap['document.delete'],
          correlationId,
        );
      case 'document.createSection':
        return this.service.createSection(
          payload as CommandPayloadMap['document.createSection'],
          correlationId,
        );
      case 'document.updateSection':
        return this.service.updateSection(
          payload as CommandPayloadMap['document.updateSection'],
          correlationId,
        );
      case 'document.deleteSection':
        return this.service.deleteSection(
          payload as CommandPayloadMap['document.deleteSection'],
          correlationId,
        );
      case 'document.getContent':
        return this.service.getDocumentContent(payload as CommandPayloadMap['document.getContent']);
      case 'document.saveContent':
        return this.service.saveDocumentContent(
          payload as CommandPayloadMap['document.saveContent'],
          correlationId,
        );
      case 'document.search':
        return this.service.searchDocuments(payload as CommandPayloadMap['document.search']);
      case 'revision.list':
        return this.service.listRevisions(payload as CommandPayloadMap['revision.list']);
      case 'revision.create':
        return this.service.createRevision(
          payload as CommandPayloadMap['revision.create'],
          correlationId,
        );
      case 'revision.restore':
        return this.service.restoreRevision(
          payload as CommandPayloadMap['revision.restore'],
          correlationId,
        );
      case 'revision.compare':
        return this.service.compareRevision(payload as CommandPayloadMap['revision.compare']);
      case 'asset.list':
        return this.service.listAssets((payload as CommandPayloadMap['asset.list']).projectId);
      case 'asset.import':
        return this.service.importAsset(
          payload as CommandPayloadMap['asset.import'],
          correlationId,
        );
      case 'asset.readDataUrl':
        return this.service.readAssetDataUrl(payload as CommandPayloadMap['asset.readDataUrl']);
      case 'asset.audit':
        return this.service.auditAssets((payload as CommandPayloadMap['asset.audit']).projectId);
      case 'asset.delete':
        return this.service.deleteAsset(
          payload as CommandPayloadMap['asset.delete'],
          correlationId,
        );
      case 'backup.create':
        return this.service.createBackup(
          payload as CommandPayloadMap['backup.create'],
          correlationId,
        );
      case 'backup.exportArchive':
        return this.service.exportArchive(
          payload as CommandPayloadMap['backup.exportArchive'],
          correlationId,
        );
      case 'backup.restoreArchive':
        return this.service.restoreArchive(
          payload as CommandPayloadMap['backup.restoreArchive'],
          correlationId,
        );
      case 'import.markdown':
        return this.service.importMarkdown(
          payload as CommandPayloadMap['import.markdown'],
          correlationId,
        );
      case 'import.docx':
        return this.service.importDocx(payload as CommandPayloadMap['import.docx'], correlationId);
      case 'import.listJobs':
        return this.service.listImportJobs(
          (payload as CommandPayloadMap['import.listJobs']).projectId,
        );
      case 'edition.list':
        return this.service.listEditionProfiles(
          (payload as CommandPayloadMap['edition.list']).projectId,
        );
      case 'edition.create':
        return this.service.createEditionProfile(
          payload as CommandPayloadMap['edition.create'],
          correlationId,
        );
      case 'edition.update':
        return this.service.updateEditionProfile(
          payload as CommandPayloadMap['edition.update'],
          correlationId,
        );
      case 'edition.delete':
        return this.service.deleteEditionProfile(payload as CommandPayloadMap['edition.delete']);
      case 'publish.preflight':
        return this.service.runPreflight(payload as CommandPayloadMap['publish.preflight']);
      case 'publish.preview':
        return this.service.generatePagePreview(payload as CommandPayloadMap['publish.preview']);
      case 'publish.exportPdf':
        return this.service.exportPdf(
          payload as CommandPayloadMap['publish.exportPdf'],
          correlationId,
        );
      case 'publish.exportEpub':
        return this.service.exportEpub(
          payload as CommandPayloadMap['publish.exportEpub'],
          correlationId,
        );
      case 'publish.exportHtml':
        return this.service.exportHtml(
          payload as CommandPayloadMap['publish.exportHtml'],
          correlationId,
        );
      case 'publish.exportMarkdown':
        return this.service.exportMarkdown(
          payload as CommandPayloadMap['publish.exportMarkdown'],
          correlationId,
        );
      case 'publish.exportDocx':
        return this.service.exportDocx(
          payload as CommandPayloadMap['publish.exportDocx'],
          correlationId,
        );
      case 'publish.listJobs':
        return this.service.listExportJobs(
          (payload as CommandPayloadMap['publish.listJobs']).projectId,
        );
      case 'composition.listPages':
        return this.service.listCompositionPages(
          (payload as CommandPayloadMap['composition.listPages']).projectId,
        );
      case 'composition.createPage':
        return this.service.createCompositionPage(
          payload as CommandPayloadMap['composition.createPage'],
          correlationId,
        );
      case 'composition.updatePage':
        return this.service.updateCompositionPage(
          payload as CommandPayloadMap['composition.updatePage'],
          correlationId,
        );
      case 'composition.deletePage':
        return this.service.deleteCompositionPage(
          payload as CommandPayloadMap['composition.deletePage'],
          correlationId,
        );
      case 'composition.saveFrames':
        return this.service.saveCompositionFrames(
          payload as CommandPayloadMap['composition.saveFrames'],
          correlationId,
        );
      case 'composition.preflight':
        return this.service.runCompositionPreflight(
          (payload as CommandPayloadMap['composition.preflight']).projectId,
        );
      case 'composition.exportPdf':
        return this.service.exportCompositionPdf(
          payload as CommandPayloadMap['composition.exportPdf'],
          correlationId,
        );
      case 'composition.listMasters':
        return this.service.listCompositionMasters(
          (payload as CommandPayloadMap['composition.listMasters']).projectId,
        );
      case 'composition.saveMaster':
        return this.service.saveCompositionMaster(
          payload as CommandPayloadMap['composition.saveMaster'],
          correlationId,
        );
      case 'composition.applyMaster':
        return this.service.applyCompositionMaster(
          payload as CommandPayloadMap['composition.applyMaster'],
          correlationId,
        );
      case 'composition.deleteMaster':
        return this.service.deleteCompositionMaster(
          payload as CommandPayloadMap['composition.deleteMaster'],
          correlationId,
        );
      case 'research.listSources':
        return this.service.listResearchSources(
          (payload as CommandPayloadMap['research.listSources']).projectId,
        );
      case 'research.createSource':
        return this.service.createResearchSource(
          payload as CommandPayloadMap['research.createSource'],
          correlationId,
        );
      case 'research.updateSource':
        return this.service.updateResearchSource(
          payload as CommandPayloadMap['research.updateSource'],
          correlationId,
        );
      case 'research.deleteSource':
        return this.service.deleteResearchSource(
          payload as CommandPayloadMap['research.deleteSource'],
          correlationId,
        );
      case 'research.listAnnotations':
        return this.service.listResearchAnnotations(
          payload as CommandPayloadMap['research.listAnnotations'],
        );
      case 'research.createAnnotation':
        return this.service.createResearchAnnotation(
          payload as CommandPayloadMap['research.createAnnotation'],
          correlationId,
        );
      case 'research.deleteAnnotation':
        return this.service.deleteResearchAnnotation(
          payload as CommandPayloadMap['research.deleteAnnotation'],
          correlationId,
        );
      case 'research.detectDuplicates':
        return this.service.detectDuplicateResearchSources(
          (payload as CommandPayloadMap['research.detectDuplicates']).projectId,
        );
      case 'research.generateBibliography':
        return this.service.generateResearchBibliography(
          payload as CommandPayloadMap['research.generateBibliography'],
        );
      case 'research.preflight':
        return this.service.runCitationPreflight(
          (payload as CommandPayloadMap['research.preflight']).projectId,
        );
      case 'research.importText':
        return this.service.importResearchText(
          payload as CommandPayloadMap['research.importText'],
          correlationId,
        );
      case 'codex.list':
        return this.service.listCodexEntries(payload as CommandPayloadMap['codex.list']);
      case 'codex.upsert':
        return this.service.upsertCodexEntry(
          payload as CommandPayloadMap['codex.upsert'],
          correlationId,
        );
      case 'codex.delete':
        return this.service.deleteCodexEntry(
          payload as CommandPayloadMap['codex.delete'],
          correlationId,
        );
      case 'review.listThreads':
        return this.service.listReviewThreads(payload as CommandPayloadMap['review.listThreads']);
      case 'review.createThread':
        return this.service.createReviewThread(
          payload as CommandPayloadMap['review.createThread'],
          correlationId,
        );
      case 'review.addComment':
        return this.service.addReviewComment(
          payload as CommandPayloadMap['review.addComment'],
          correlationId,
        );
      case 'review.setThreadStatus':
        return this.service.setReviewThreadStatus(
          payload as CommandPayloadMap['review.setThreadStatus'],
          correlationId,
        );
      case 'review.listSuggestions':
        return this.service.listReviewSuggestions(
          payload as CommandPayloadMap['review.listSuggestions'],
        );
      case 'review.createSuggestion':
        return this.service.createReviewSuggestion(
          payload as CommandPayloadMap['review.createSuggestion'],
          correlationId,
        );
      case 'review.resolveSuggestion':
        return this.service.resolveReviewSuggestion(
          payload as CommandPayloadMap['review.resolveSuggestion'],
          correlationId,
        );
      case 'review.listGates':
        return this.service.listEditorialGates(
          (payload as CommandPayloadMap['review.listGates']).projectId,
        );
      case 'review.setGateStage':
        return this.service.setEditorialGateStage(
          payload as CommandPayloadMap['review.setGateStage'],
          correlationId,
        );
      case 'extensions.list':
        return this.service.listExtensions();
      case 'extensions.inspectPackage':
        return this.service.inspectExtensionPackage(
          payload as CommandPayloadMap['extensions.inspectPackage'],
        );
      case 'extensions.installLocal':
        return this.service.installLocalExtension(
          payload as CommandPayloadMap['extensions.installLocal'],
          correlationId,
        );
      case 'extensions.setEnabled':
        return this.service.setExtensionEnabled(
          payload as CommandPayloadMap['extensions.setEnabled'],
          correlationId,
        );
      case 'extensions.uninstall':
        return this.service.uninstallExtension(
          payload as CommandPayloadMap['extensions.uninstall'],
          correlationId,
        );
      case 'extensions.execute':
        return this.service.executeExtension(
          payload as CommandPayloadMap['extensions.execute'],
          correlationId,
        );
      case 'sync.getStatus':
        return this.service.getSyncStatus(
          (payload as CommandPayloadMap['sync.getStatus']).projectId,
        );
      case 'sync.configure':
        return this.service.configureSync(
          payload as CommandPayloadMap['sync.configure'],
          correlationId,
        );
      case 'sync.runNow':
        return this.service.runSyncNow(
          (payload as CommandPayloadMap['sync.runNow']).projectId,
          correlationId,
        );
      case 'sync.listConflicts':
        return this.service.listSyncConflicts(
          (payload as CommandPayloadMap['sync.listConflicts']).projectId,
        );
      case 'sync.resolveConflict':
        return this.service.resolveSyncConflict(
          payload as CommandPayloadMap['sync.resolveConflict'],
          correlationId,
        );
      case 'sync.exportAuditLog':
        return this.service.exportSyncAuditLog(
          payload as CommandPayloadMap['sync.exportAuditLog'],
          correlationId,
        );
      case 'preview3d.saveMockup':
        return this.service.savePreview3DMockup(
          payload as CommandPayloadMap['preview3d.saveMockup'],
          correlationId,
        );
      case 'preview3d.saveVideo':
        return this.service.savePreview3DVideo(
          payload as CommandPayloadMap['preview3d.saveVideo'],
          correlationId,
        );
      case 'ai.getStatus':
        return this.service.getAiStatus();
      case 'ai.updateConfig':
        return this.service.updateAiConfig(
          payload as CommandPayloadMap['ai.updateConfig'],
          correlationId,
        );
      case 'ai.setApiKey':
        return this.service.setAiApiKey(
          payload as CommandPayloadMap['ai.setApiKey'],
          correlationId,
        );
      case 'ai.deleteApiKey':
        return this.service.deleteAiApiKey(
          payload as CommandPayloadMap['ai.deleteApiKey'],
          correlationId,
        );
      case 'ai.suggestRewrite':
        return this.service.suggestAiRewrite(
          payload as CommandPayloadMap['ai.suggestRewrite'],
          correlationId,
        );
      case 'ai.transcribeAudio':
        return this.service.transcribeAiAudio(payload as CommandPayloadMap['ai.transcribeAudio']);
      case 'ai.captureUrl':
        return this.service.captureAiUrl(
          payload as CommandPayloadMap['ai.captureUrl'],
          correlationId,
        );
      case 'ai.ocrImage':
        return this.service.ocrAiImage(payload as CommandPayloadMap['ai.ocrImage']);
      case 'ai.rerankResearch':
        return this.service.rerankAiResearch(payload as CommandPayloadMap['ai.rerankResearch']);
      case 'ai.embedResearch':
        return this.service.embedAiResearch(payload as CommandPayloadMap['ai.embedResearch']);
      case 'ai.cancelJob':
        return this.service.cancelAiJob(payload as CommandPayloadMap['ai.cancelJob']);
      case 'diagnostics.getSummary':
        return this.service.getDiagnosticsSummary();
    }
  }
}
