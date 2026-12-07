import type { BrowserWindow, WebPreferences } from 'electron';

/**
 * Hardened BrowserWindow WebPreferences per Spec §9.1 and Threat Model Baseline.
 */
export function getHardenedWebPreferences(preloadPath: string): WebPreferences {
  return {
    preload: preloadPath,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    navigateOnDragDrop: false,
    spellcheck: true,
  };
}

/**
 * Builds restrictive Content Security Policy (Spec §9.1).
 * In production builds, `connect-src 'none'` enforces zero silent network requests (§0.2.7, §9.4).
 */
export function buildContentSecurityPolicy(devServerOrigin?: string): string {
  if (devServerOrigin) {
    let wsOrigin = 'ws://localhost:5173';
    try {
      const parsed = new URL(devServerOrigin);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      wsOrigin = `${wsProto}//${parsed.host}`;
    } catch {
      // fall back to default local Vite websocket origin
    }
    return [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline' ${devServerOrigin}`,
      `style-src 'self' 'unsafe-inline' ${devServerOrigin}`,
      "img-src 'self' data:",
      "font-src 'self'",
      `connect-src 'self' ${devServerOrigin} ${wsOrigin}`,
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join('; ');
  }

  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * Builds an isolated Content Security Policy for headless HTML-to-PDF rendering.
 * Allows inline `<style>` / `style="..."` and `data:` images while blocking scripts and network access.
 */
export function buildPdfRendererContentSecurityPolicy(): string {
  return [
    "default-src 'none'",
    "script-src 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * Validates that a navigation or IPC sender URL is strictly the local file bundle or allowed dev origin.
 */
export function isAllowedAppUrl(targetUrl: string, allowedOrigin?: string): boolean {
  if (!targetUrl) return false;
  try {
    const parsed = new URL(targetUrl);
    if (allowedOrigin && parsed.origin === allowedOrigin) {
      return true;
    }
    if (parsed.protocol === 'file:') {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Blocks arbitrary navigation and popup creation (Spec §9.1).
 */
export function attachWindowSecurityGuards(win: BrowserWindow, allowedOrigin?: string): void {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (allowedOrigin && parsed.origin === allowedOrigin) {
        return;
      }
      if (parsed.protocol === 'file:') {
        const current = win.webContents.getURL();
        if (current && targetUrl === current) {
          return;
        }
      }
    } catch {
      // Invalid URL — block navigation
    }
    event.preventDefault();
  });
}
