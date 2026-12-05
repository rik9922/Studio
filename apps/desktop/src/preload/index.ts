import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
  APP_VERSION,
  IPC_CHANNEL_COMMAND,
  IPC_CHANNEL_EVENT,
  type CommandName,
  type CommandRequest,
  type CommandResponse,
  type CommandResultMap,
  type DomainEvent,
  type StudioBridgeApi,
} from '@ucs/contracts';

/**
 * Narrow, explicitly allowlisted preload bridge (Spec §9.1, ADR-001, ADR-002).
 * Never exposes raw `ipcRenderer`, `process`, or Node APIs to the renderer.
 */
const studioApi: StudioBridgeApi = {
  invoke<C extends CommandName>(
    request: CommandRequest<C>,
  ): Promise<CommandResponse<CommandResultMap[C]>> {
    return ipcRenderer.invoke(IPC_CHANNEL_COMMAND, request) as Promise<
      CommandResponse<CommandResultMap[C]>
    >;
  },

  onEvent(listener: (event: DomainEvent) => void): () => void {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, payload: DomainEvent) => {
      listener(payload);
    };
    ipcRenderer.on(IPC_CHANNEL_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNEL_EVENT, handler);
    };
  },

  getRuntimeInfo() {
    return {
      platform: process.platform,
      appVersion: APP_VERSION,
    };
  },

  getPathForFile(file: unknown): string | null {
    try {
      if (!file || typeof file !== 'object') return null;
      const p = webUtils.getPathForFile(file as File);
      return p || null;
    } catch {
      return null;
    }
  },
};

contextBridge.exposeInMainWorld('studioApi', studioApi);
