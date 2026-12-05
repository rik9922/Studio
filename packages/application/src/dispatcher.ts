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
      case 'workspace.runEnvironmentCheck':
        return this.service.runEnvironmentCheck();
      case 'project.create':
        return this.service.createProject(
          payload as CommandPayloadMap['project.create'],
          correlationId,
        );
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
      case 'diagnostics.getSummary':
        return this.service.getDiagnosticsSummary();
    }
  }
}
