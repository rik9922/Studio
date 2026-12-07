import type { ThemePreference } from '@ucs/contracts';

export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'ucs-theme';
export const CONTRAST_STORAGE_KEY = 'ucs-contrast';
export const REDUCED_MOTION_STORAGE_KEY = 'ucs-reduced-motion';
export const LIGHT_CANVAS_HEX = '#f7f4ee';
export const DARK_CANVAS_HEX = '#080615';
export const LIGHT_HC_CANVAS_HEX = '#ffffff';
export const DARK_HC_CANVAS_HEX = '#000000';

export interface AccessibilityPreferencesCache {
  highContrast: boolean;
  reducedMotion: boolean;
}

export interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface MinimalRootElement {
  dataset: Record<string, string | undefined>;
}

export interface MinimalDocument {
  documentElement: MinimalRootElement;
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function getSystemTheme(
  matchMediaFn?: (query: string) => { matches: boolean },
): ResolvedTheme {
  const fn =
    matchMediaFn ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia.bind(window)
      : undefined);
  if (!fn) {
    return 'light';
  }
  return fn('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function resolveTheme(
  preference: ThemePreference,
  systemTheme: ResolvedTheme,
): ResolvedTheme {
  return preference === 'system' ? systemTheme : preference;
}

export function getNextQuickToggleTheme(
  preference: ThemePreference,
  systemTheme: ResolvedTheme,
): ResolvedTheme {
  const effective = resolveTheme(preference, systemTheme);
  return effective === 'dark' ? 'light' : 'dark';
}

export function readCachedTheme(storage?: MinimalStorage | null): ThemePreference | null {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return null;
    const value = store.getItem(THEME_STORAGE_KEY);
    return isThemePreference(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeCachedTheme(theme: ThemePreference, storage?: MinimalStorage | null): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return;
    store.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage may be unavailable; theme still applies cleanly in memory and SQLite.
  }
}

export function readCachedAccessibility(
  storage?: MinimalStorage | null,
): AccessibilityPreferencesCache {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return { highContrast: false, reducedMotion: false };
    return {
      highContrast: store.getItem(CONTRAST_STORAGE_KEY) === 'high',
      reducedMotion: store.getItem(REDUCED_MOTION_STORAGE_KEY) === 'true',
    };
  } catch {
    return { highContrast: false, reducedMotion: false };
  }
}

export function writeCachedAccessibility(
  prefs: AccessibilityPreferencesCache,
  storage?: MinimalStorage | null,
): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return;
    store.setItem(CONTRAST_STORAGE_KEY, prefs.highContrast ? 'high' : 'normal');
    store.setItem(REDUCED_MOTION_STORAGE_KEY, prefs.reducedMotion ? 'true' : 'false');
  } catch {
    // Storage may be unavailable; accessibility attributes still apply in memory and SQLite.
  }
}

export function applyAccessibilityToDocument(
  prefs: AccessibilityPreferencesCache,
  doc?: MinimalDocument | null,
): void {
  const target = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!target) return;
  target.documentElement.dataset['contrast'] = prefs.highContrast ? 'high' : 'normal';
  target.documentElement.dataset['reducedMotion'] = prefs.reducedMotion ? 'true' : 'false';
}

/**
 * Applies Light, Dark, or System preference to `<html data-theme="..." data-theme-preference="...">`.
 *
 * - `'light'`  -> sets `data-theme="light"` (forces Daylight Studio light default)
 * - `'dark'`   -> sets `data-theme="dark"` (forces explicit dark theme)
 * - `'system'` -> omits `data-theme` so CSS `@media (prefers-color-scheme: dark)`
 *                 `:root:not([data-theme='light'])` tracks OS appearance natively.
 */
export function applyThemeToDocument(
  preference: ThemePreference,
  doc?: MinimalDocument | null,
): void {
  const target = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!target) return;

  target.documentElement.dataset['themePreference'] = preference;
  if (preference === 'system') {
    delete target.documentElement.dataset['theme'];
  } else {
    target.documentElement.dataset['theme'] = preference;
  }
}

/**
 * Synchronously applies the cached theme & accessibility attributes before React mounts
 * to avoid startup flash without requiring an inline `<script>` (fully compliant with
 * Electron strict CSP `script-src 'self'`).
 * Defaults to `'dark'` (Showcase Violet) when no user preference has been saved yet.
 */
export function applyInitialCachedTheme(
  doc?: MinimalDocument | null,
  storage?: MinimalStorage | null,
): ThemePreference {
  const cached = readCachedTheme(storage) ?? 'dark';
  applyThemeToDocument(cached, doc);
  applyAccessibilityToDocument(readCachedAccessibility(storage), doc);
  return cached;
}
