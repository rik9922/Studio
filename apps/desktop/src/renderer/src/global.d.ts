import type { StudioBridgeApi } from '@ucs/contracts';

declare global {
  interface Window {
    studioApi: StudioBridgeApi;
  }
}

export {};
