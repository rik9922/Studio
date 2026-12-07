import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  applyAccessibilityToDocument,
  applyInitialCachedTheme,
  applyThemeToDocument,
  CONTRAST_STORAGE_KEY,
  getNextQuickToggleTheme,
  getSystemTheme,
  isThemePreference,
  readCachedAccessibility,
  readCachedTheme,
  REDUCED_MOTION_STORAGE_KEY,
  resolveTheme,
  THEME_STORAGE_KEY,
  writeCachedAccessibility,
  writeCachedTheme,
  type MinimalDocument,
  type MinimalStorage,
} from '../src/theme/theme.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const designSystemCssPath = path.resolve(__dirname, '../src/styles/design-system.css');
const desktopAppCssPath = path.resolve(
  __dirname,
  '../../../apps/desktop/src/renderer/src/styles/app.css',
);

const cssSource = fs.readFileSync(designSystemCssPath, 'utf8');

function extractRuleBlock(css: string, selectorStart: string, fromIndex = 0): string {
  const idx = css.indexOf(selectorStart, fromIndex);
  expect(idx, `Expected CSS selector block "${selectorStart}" to exist`).toBeGreaterThanOrEqual(0);
  const openBrace = css.indexOf('{', idx);
  expect(openBrace).toBeGreaterThan(idx);
  let depth = 0;
  for (let i = openBrace; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') {
      depth--;
      if (depth === 0) {
        return css.slice(openBrace + 1, i);
      }
    }
  }
  throw new Error(`Unclosed CSS block for "${selectorStart}"`);
}

function parseCustomProperties(block: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  const regex = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(block)) !== null) {
    const key = match[1];
    const value = match[2]?.trim().replace(/\s+/g, ' ');
    if (key && value) {
      tokens[key] = value;
    }
  }
  return tokens;
}

function relativeLuminance(hex: string): number {
  const clean = hex.trim().replace(/^#/, '');
  expect(clean).toMatch(/^[0-9a-f]{6}$/i);
  const channels = [0, 2, 4].map((offset) => {
    const srgb = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = Math.max(relativeLuminance(fgHex), relativeLuminance(bgHex));
  const l2 = Math.min(relativeLuminance(fgHex), relativeLuminance(bgHex));
  return (l1 + 0.05) / (l2 + 0.05);
}

function resolveColorToken(tokens: Record<string, string>, name: string): string {
  let current = tokens[name];
  expect(current, `Missing CSS token ${name}`).toBeDefined();
  let guard = 0;
  while (current && current.startsWith('var(') && guard < 5) {
    const ref = current.slice(4, -1).trim();
    current = tokens[ref];
    guard++;
  }
  expect(current, `Could not resolve token ${name}`).toMatch(/^#[0-9a-f]{6}$/i);
  return current!;
}

describe('@ucs/design-system — Daylight Studio Light / Dark / System Theme (UCS-SHELL-009)', () => {
  const lightBlock = extractRuleBlock(cssSource, ':root {');
  const darkBlock = extractRuleBlock(cssSource, "[data-theme='dark'] {");
  const mediaDarkOuterIdx = cssSource.indexOf('@media (prefers-color-scheme: dark)');
  const systemDarkBlock = extractRuleBlock(
    cssSource,
    ":root:not([data-theme='light']) {",
    mediaDarkOuterIdx,
  );
  const hcLightBlock = extractRuleBlock(cssSource, ":root[data-contrast='high'] {");
  const hcDarkBlock = extractRuleBlock(
    cssSource,
    ":root[data-theme='dark'][data-contrast='high'] {",
  );
  const hcSystemDarkIdx = cssSource.indexOf(
    ":root:not([data-theme='light'])[data-contrast='high']",
  );
  const hcSystemDarkBlock = extractRuleBlock(
    cssSource,
    ":root:not([data-theme='light'])[data-contrast='high'] {",
    hcSystemDarkIdx,
  );

  const lightTokens = parseCustomProperties(lightBlock);
  const darkTokens = { ...lightTokens, ...parseCustomProperties(darkBlock) };
  const darkOnlyTokens = parseCustomProperties(darkBlock);
  const systemDarkOnlyTokens = parseCustomProperties(systemDarkBlock);
  const hcLightTokens = { ...lightTokens, ...parseCustomProperties(hcLightBlock) };
  const hcDarkTokens = { ...darkTokens, ...parseCustomProperties(hcDarkBlock) };
  const hcDarkOnlyTokens = parseCustomProperties(hcDarkBlock);
  const hcSystemDarkOnlyTokens = parseCustomProperties(hcSystemDarkBlock);

  it('orders the 3-layer cascade correctly and keeps dark & system-dark token blocks identical', () => {
    const rootIdx = cssSource.indexOf(':root {');
    const explicitDarkIdx = cssSource.indexOf("[data-theme='dark'] {");
    const systemDarkIdx = cssSource.indexOf('@media (prefers-color-scheme: dark)');
    const hcLightIdx = cssSource.indexOf(":root[data-contrast='high'] {");
    const hcDarkIdx = cssSource.indexOf(":root[data-theme='dark'][data-contrast='high'] {");

    expect(rootIdx).toBeGreaterThanOrEqual(0);
    expect(explicitDarkIdx).toBeGreaterThan(rootIdx);
    expect(systemDarkIdx).toBeGreaterThan(explicitDarkIdx);
    expect(hcLightIdx).toBeGreaterThan(systemDarkIdx);
    expect(hcDarkIdx).toBeGreaterThan(hcLightIdx);

    // Prevent drift between explicit [data-theme='dark'] and system prefers-color-scheme fallback
    expect(systemDarkOnlyTokens).toEqual(darkOnlyTokens);
    expect(hcSystemDarkOnlyTokens).toEqual(hcDarkOnlyTokens);

    // Verify color-scheme declarations for native scrollbars & form controls
    expect(lightBlock).toContain('color-scheme: light;');
    expect(darkBlock).toContain('color-scheme: dark;');
    expect(systemDarkBlock).toContain('color-scheme: dark;');
  });

  it('meets WCAG 2.1 AA (>= 4.5:1) across all semantic text, button, and badge pairs in Light & Dark themes', () => {
    const requiredPairs: ReadonlyArray<[string, string, number]> = [
      // Primary text: WCAG AAA (>= 7.0:1) on all surfaces
      ['--color-text-primary', '--color-canvas', 7.0],
      ['--color-text-primary', '--color-surface', 7.0],
      ['--color-text-primary', '--color-surface-elevated', 7.0],
      // Secondary & muted text: WCAG AA (>= 4.5:1) on all surfaces
      ['--color-text-secondary', '--color-canvas', 4.5],
      ['--color-text-secondary', '--color-surface', 4.5],
      ['--color-text-secondary', '--color-surface-elevated', 4.5],
      ['--color-text-muted', '--color-canvas', 4.5],
      ['--color-text-muted', '--color-surface', 4.5],
      ['--color-text-muted', '--color-surface-elevated', 4.5],
      ['--color-text-muted', '--color-surface-hover', 4.5],
      ['--color-text-muted', '--color-selection', 4.5],
      // Primary & danger buttons: WCAG AA (>= 4.5:1)
      ['--color-text-on-accent', '--color-accent-primary', 4.5],
      ['--color-text-on-accent', '--color-accent-primary-hover', 4.5],
      ['--color-text-on-accent', '--color-accent-primary-active', 4.5],
      ['--color-text-on-accent', '--color-danger', 4.5],
      ['--color-text-on-accent', '--color-danger-hover', 4.5],
      ['--color-text-on-accent', '--color-danger-active', 4.5],
      // Active nav / toggle hover / badges / banners on soft & hover backgrounds: WCAG AA (>= 4.5:1)
      ['--color-accent-primary', '--color-canvas', 4.5],
      ['--color-accent-primary', '--color-surface', 4.5],
      ['--color-accent-primary', '--color-accent-primary-soft', 4.5],
      ['--color-accent-primary-hover', '--color-surface-hover', 4.5],
      ['--color-focus-ring', '--color-surface-elevated', 4.5],
      ['--color-focus-ring', '--color-canvas', 4.5],
      ['--color-accent-secondary', '--color-canvas', 4.5],
      ['--color-accent-secondary', '--color-accent-secondary-soft', 4.5],
      ['--color-accent-premium', '--color-accent-premium-soft', 4.5],
      ['--color-success', '--color-success-soft', 4.5],
      ['--color-warning', '--color-warning-soft', 4.5],
      ['--color-danger', '--color-danger-soft', 4.5],
      // UCS aliases resolve identically
      ['--ucs-color-info', '--ucs-color-info-bg', 4.5],
      ['--ucs-color-accent', '--ucs-color-accent-subtle', 4.5],
    ];

    for (const [themeName, tokens] of [
      ['Light (Daylight Studio)', lightTokens],
      ['Dark', darkTokens],
    ] as const) {
      for (const [fgToken, bgToken, minRatio] of requiredPairs) {
        const fg = resolveColorToken(tokens, fgToken);
        const bg = resolveColorToken(tokens, bgToken);
        const ratio = contrastRatio(fg, bg);
        expect(
          ratio,
          `${themeName}: ${fgToken} (${fg}) on ${bgToken} (${bg}) was ${ratio.toFixed(2)}:1 (expected >= ${minRatio}:1)`,
        ).toBeGreaterThanOrEqual(minRatio);
      }
    }
  });

  it('meets WCAG 2.1 AAA (>= 7.0:1) across both Light and Dark High-Contrast themes (§34.1, §34.5)', () => {
    const hcPairs: ReadonlyArray<[string, string]> = [
      ['--color-text-primary', '--color-canvas'],
      ['--color-text-primary', '--color-surface'],
      ['--color-text-primary', '--color-surface-elevated'],
      ['--color-text-secondary', '--color-surface-elevated'],
      ['--color-text-muted', '--color-surface-elevated'],
      ['--color-text-muted', '--color-surface-hover'],
      ['--color-text-muted', '--color-selection'],
      ['--color-text-on-accent', '--color-accent-primary'],
      ['--color-text-on-accent', '--color-danger'],
      ['--color-text-on-accent', '--color-danger-active'],
      ['--color-accent-primary', '--color-canvas'],
      ['--color-accent-primary', '--color-accent-primary-soft'],
      ['--color-accent-primary-hover', '--color-surface-hover'],
      ['--color-focus-ring', '--color-surface-elevated'],
      ['--color-focus-ring', '--color-canvas'],
      ['--color-accent-secondary', '--color-accent-secondary-soft'],
      ['--color-accent-premium', '--color-accent-premium-soft'],
      ['--color-success', '--color-success-soft'],
      ['--color-warning', '--color-warning-soft'],
      ['--color-danger', '--color-danger-soft'],
    ];

    for (const [themeName, tokens] of [
      ['High-Contrast Light', hcLightTokens],
      ['High-Contrast Dark', hcDarkTokens],
    ] as const) {
      for (const [fgToken, bgToken] of hcPairs) {
        const fg = resolveColorToken(tokens, fgToken);
        const bg = resolveColorToken(tokens, bgToken);
        const ratio = contrastRatio(fg, bg);
        expect(
          ratio,
          `${themeName}: ${fgToken} (${fg}) on ${bgToken} (${bg}) was ${ratio.toFixed(2)}:1 (expected >= 7.0:1 AAA)`,
        ).toBeGreaterThanOrEqual(7.0);
      }
    }
  });

  it('uses zero hardcoded color literals in desktop app.css (§34.2)', () => {
    const appCss = fs.readFileSync(desktopAppCssPath, 'utf8');
    expect(appCss).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(appCss).not.toMatch(/rgba?\(/i);
    expect(appCss).not.toMatch(/hsla?\(/i);
  });

  it('resolves, toggles, persists, and recovers safely from invalid or unavailable storage', () => {
    expect(isThemePreference('light')).toBe(true);
    expect(isThemePreference('dark')).toBe(true);
    expect(isThemePreference('system')).toBe(true);
    expect(isThemePreference('auto')).toBe(false);
    expect(isThemePreference('')).toBe(false);
    expect(isThemePreference(null)).toBe(false);

    expect(getSystemTheme(() => ({ matches: true }))).toBe('dark');
    expect(getSystemTheme(() => ({ matches: false }))).toBe('light');

    expect(resolveTheme('light', 'dark')).toBe('light');
    expect(resolveTheme('dark', 'light')).toBe('dark');
    expect(resolveTheme('system', 'dark')).toBe('dark');
    expect(resolveTheme('system', 'light')).toBe('light');

    expect(getNextQuickToggleTheme('light', 'light')).toBe('dark');
    expect(getNextQuickToggleTheme('dark', 'light')).toBe('light');
    expect(getNextQuickToggleTheme('system', 'dark')).toBe('light');
    expect(getNextQuickToggleTheme('system', 'light')).toBe('dark');

    // Document attribute application for Light / Dark / System
    const fakeDoc: MinimalDocument = { documentElement: { dataset: {} } };
    applyThemeToDocument('light', fakeDoc);
    expect(fakeDoc.documentElement.dataset['theme']).toBe('light');
    expect(fakeDoc.documentElement.dataset['themePreference']).toBe('light');

    applyThemeToDocument('dark', fakeDoc);
    expect(fakeDoc.documentElement.dataset['theme']).toBe('dark');
    expect(fakeDoc.documentElement.dataset['themePreference']).toBe('dark');

    applyThemeToDocument('system', fakeDoc);
    expect(fakeDoc.documentElement.dataset['theme']).toBeUndefined();
    expect(fakeDoc.documentElement.dataset['themePreference']).toBe('system');

    // In-memory storage round-trip + invalid value fallback to Dark (Showcase Violet default)
    const map = new Map<string, string>();
    const memStorage: MinimalStorage = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
    };
    expect(readCachedTheme(memStorage)).toBeNull();
    expect(applyInitialCachedTheme(fakeDoc, memStorage)).toBe('dark');
    expect(fakeDoc.documentElement.dataset['theme']).toBe('dark');

    writeCachedTheme('light', memStorage);
    expect(map.get(THEME_STORAGE_KEY)).toBe('light');
    expect(applyInitialCachedTheme(fakeDoc, memStorage)).toBe('light');
    expect(fakeDoc.documentElement.dataset['theme']).toBe('light');

    writeCachedTheme('system', memStorage);
    expect(applyInitialCachedTheme(fakeDoc, memStorage)).toBe('system');
    expect(fakeDoc.documentElement.dataset['theme']).toBeUndefined();
    expect(fakeDoc.documentElement.dataset['themePreference']).toBe('system');

    // Corrupted cached value safely falls back to Dark default
    map.set(THEME_STORAGE_KEY, 'sepia-invalid');
    expect(readCachedTheme(memStorage)).toBeNull();
    expect(applyInitialCachedTheme(fakeDoc, memStorage)).toBe('dark');
    expect(fakeDoc.documentElement.dataset['theme']).toBe('dark');

    // Accessibility cache round-trip + pre-mount restoration (zero high-contrast flash)
    writeCachedAccessibility({ highContrast: true, reducedMotion: true }, memStorage);
    expect(map.get(CONTRAST_STORAGE_KEY)).toBe('high');
    expect(map.get(REDUCED_MOTION_STORAGE_KEY)).toBe('true');
    expect(readCachedAccessibility(memStorage)).toEqual({
      highContrast: true,
      reducedMotion: true,
    });
    expect(applyInitialCachedTheme(fakeDoc, memStorage)).toBe('dark');
    expect(fakeDoc.documentElement.dataset['contrast']).toBe('high');
    expect(fakeDoc.documentElement.dataset['reducedMotion']).toBe('true');

    applyAccessibilityToDocument({ highContrast: false, reducedMotion: false }, fakeDoc);
    expect(fakeDoc.documentElement.dataset['contrast']).toBe('normal');
    expect(fakeDoc.documentElement.dataset['reducedMotion']).toBe('false');

    // Throwing storage never crashes boot or writes
    const throwingStorage: MinimalStorage = {
      getItem() {
        throw new Error('SecurityError: storage disabled');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };
    expect(() => writeCachedTheme('dark', throwingStorage)).not.toThrow();
    expect(() =>
      writeCachedAccessibility({ highContrast: true, reducedMotion: true }, throwingStorage),
    ).not.toThrow();
    expect(readCachedTheme(throwingStorage)).toBeNull();
    expect(readCachedAccessibility(throwingStorage)).toEqual({
      highContrast: false,
      reducedMotion: false,
    });
    expect(applyInitialCachedTheme(fakeDoc, throwingStorage)).toBe('dark');
    expect(fakeDoc.documentElement.dataset['contrast']).toBe('normal');
    expect(fakeDoc.documentElement.dataset['reducedMotion']).toBe('false');
  });
});
