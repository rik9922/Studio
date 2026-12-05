import {
  IPC_SCHEMA_VERSION,
  StudioError,
  type CommandName,
  type CommandPayloadMap,
  type CommandResultMap,
} from '@ucs/contracts';

function nextRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function invokeCommand<C extends CommandName>(
  command: C,
  payload: CommandPayloadMap[C],
  meta?: { projectId?: string; expectedRevision?: number },
): Promise<CommandResultMap[C]> {
  if (!window.studioApi) {
    throw new StudioError(
      'INTERNAL_ERROR',
      'Desktop preload bridge is unavailable. Launch inside Universal Creative Studio.',
    );
  }

  const response = await window.studioApi.invoke({
    requestId: nextRequestId(),
    command,
    schemaVersion: IPC_SCHEMA_VERSION,
    payload,
    ...(meta?.projectId ? { projectId: meta.projectId } : {}),
    ...(typeof meta?.expectedRevision === 'number'
      ? { expectedRevision: meta.expectedRevision }
      : {}),
  });

  if (!response.ok) {
    throw new StudioError(response.error.code, response.error.message, {
      retryable: response.error.retryable,
      details: response.error.details,
    });
  }

  return response.result;
}
