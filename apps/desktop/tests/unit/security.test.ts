import { describe, expect, it, vi } from 'vitest';
import {
  attachWindowSecurityGuards,
  buildContentSecurityPolicy,
  getHardenedWebPreferences,
  isAllowedAppUrl,
} from '../../src/main/security.js';

describe('@ucs/desktop security hardening (§9.1)', () => {
  it('enforces strict Electron WebPreferences', () => {
    const prefs = getHardenedWebPreferences('/app/preload.cjs');
    expect(prefs.contextIsolation).toBe(true);
    expect(prefs.nodeIntegration).toBe(false);
    expect(prefs.sandbox).toBe(true);
    expect(prefs.webSecurity).toBe(true);
    expect(prefs.allowRunningInsecureContent).toBe(false);
    expect(prefs.navigateOnDragDrop).toBe(false);
    expect(prefs.preload).toBe('/app/preload.cjs');
  });

  it('builds a restrictive production CSP with zero network connect-src and derives dev ws origin', () => {
    const csp = buildContentSecurityPolicy();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('unsafe-inline');

    const devCsp = buildContentSecurityPolicy('http://localhost:5179');
    expect(devCsp).toContain('ws://localhost:5179');
    expect(devCsp).not.toContain('ws://localhost:5173');
  });

  it('denies popups and blocks external & prefix-spoofed navigation attempts', () => {
    let windowOpenHandler: (() => { action: string }) | undefined;
    let willNavigateHandler:
      ((event: { preventDefault: () => void }, url: string) => void) | undefined;

    const fakeWin = {
      webContents: {
        setWindowOpenHandler(fn: () => { action: string }) {
          windowOpenHandler = fn;
        },
        on(eventName: string, fn: (event: { preventDefault: () => void }, url: string) => void) {
          if (eventName === 'will-navigate') willNavigateHandler = fn;
        },
        getURL: () => 'file:///app/index.html',
      },
    };

    attachWindowSecurityGuards(fakeWin as never, 'http://localhost:5173');

    expect(windowOpenHandler?.()).toEqual({ action: 'deny' });

    const preventExternal = vi.fn();
    willNavigateHandler?.({ preventDefault: preventExternal }, 'https://evil.example.com');
    expect(preventExternal).toHaveBeenCalledTimes(1);

    // Classic origin-prefix bypass must be blocked
    const preventSpoofed = vi.fn();
    willNavigateHandler?.({ preventDefault: preventSpoofed }, 'http://localhost:5173.evil.com/');
    expect(preventSpoofed).toHaveBeenCalledTimes(1);

    const preventSameFile = vi.fn();
    willNavigateHandler?.({ preventDefault: preventSameFile }, 'file:///app/index.html');
    expect(preventSameFile).not.toHaveBeenCalled();

    expect(isAllowedAppUrl('file:///app/index.html')).toBe(true);
    expect(isAllowedAppUrl('http://localhost:5173/index.html', 'http://localhost:5173')).toBe(true);
    expect(isAllowedAppUrl('http://localhost:5173.evil.com', 'http://localhost:5173')).toBe(false);
    expect(isAllowedAppUrl('https://evil.example.com')).toBe(false);
  });
});
