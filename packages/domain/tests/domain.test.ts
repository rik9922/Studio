import { describe, expect, it } from 'vitest';
import { PROJECT_DB_SCHEMA_VERSION } from '@ucs/contracts';
import {
  createInitialManifest,
  evaluateManifestCompatibility,
  generateUuidV7,
  sanitizeProjectDirectoryName,
} from '../src/index.js';

describe('@ucs/domain', () => {
  describe('generateUuidV7', () => {
    it('generates valid RFC 9562 UUIDv7 strings with monotonic ordering', () => {
      const fixedNow = 1_760_000_000_000;
      const ids = Array.from({ length: 20 }, () => generateUuidV7(fixedNow));
      const uuidV7Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

      for (const id of ids) {
        expect(id).toMatch(uuidV7Regex);
      }

      const unique = new Set(ids);
      expect(unique.size).toBe(20);

      for (let i = 1; i < ids.length; i += 1) {
        expect(ids[i]! > ids[i - 1]!).toBe(true);
      }
    });
  });

  describe('evaluateManifestCompatibility (§37.3)', () => {
    const baseManifest = createInitialManifest({
      projectId: '01950000-0000-7000-8000-000000000001',
      title: 'Test Book',
      language: 'en',
      projectType: 'book',
      nowIso: '2026-12-05T10:00:00.000Z',
    });

    it('returns read-write for matching versions', () => {
      const res = evaluateManifestCompatibility(
        baseManifest,
        '0.1.0',
        '1.0.0',
        PROJECT_DB_SCHEMA_VERSION,
      );
      expect(res.mode).toBe('read-write');
      expect(res.warnings).toEqual([]);
    });

    it('permits compatible minor format additions with informational warning', () => {
      const res = evaluateManifestCompatibility(
        { ...baseManifest, formatVersion: '1.2.0' },
        '0.1.0',
        '1.0.0',
        PROJECT_DB_SCHEMA_VERSION,
      );
      expect(res.mode).toBe('read-write');
      expect(res.warnings.length).toBe(1);
    });

    it('rejects unknown major format versions as unsupported', () => {
      const res = evaluateManifestCompatibility(
        { ...baseManifest, formatVersion: '2.0.0' },
        '0.1.0',
        '1.0.0',
        PROJECT_DB_SCHEMA_VERSION,
      );
      expect(res.mode).toBe('unsupported');
    });

    it('opens read-only when minimumReaderVersion exceeds current app version', () => {
      const res = evaluateManifestCompatibility(
        { ...baseManifest, minimumReaderVersion: '0.5.0' },
        '0.1.0',
        '1.0.0',
        PROJECT_DB_SCHEMA_VERSION,
      );
      expect(res.mode).toBe('read-only');
      expect(res.warnings.length).toBeGreaterThan(0);
    });

    it('opens read-only when database schemaVersion exceeds supported schema', () => {
      const futureSchema = PROJECT_DB_SCHEMA_VERSION + 2;
      const res = evaluateManifestCompatibility(
        {
          ...baseManifest,
          schemaVersion: futureSchema,
          database: { ...baseManifest.database, schemaVersion: futureSchema },
        },
        '0.1.0',
        '1.0.0',
        PROJECT_DB_SCHEMA_VERSION,
      );
      expect(res.mode).toBe('read-only');
    });
  });

  describe('sanitizeProjectDirectoryName', () => {
    it('strips cross-platform forbidden characters and normalizes spaces', () => {
      expect(sanitizeProjectDirectoryName('  My: Novel? <Draft/1>  ')).toBe('My-Novel-Draft1');
      expect(sanitizeProjectDirectoryName('Title...')).toBe('Title');
    });

    it('guards Windows reserved device names including dotted extensions', () => {
      expect(sanitizeProjectDirectoryName('CON')).toBe('CON-project');
      expect(sanitizeProjectDirectoryName('nul')).toBe('nul-project');
      expect(sanitizeProjectDirectoryName('LPT1')).toBe('LPT1-project');
      expect(sanitizeProjectDirectoryName('CON.txt')).toBe('CON-project.txt');
      expect(sanitizeProjectDirectoryName('nul.backup.1')).toBe('nul-project.backup.1');
    });

    it('never leaves trailing dots or hyphens after 80-char truncation or leading dots', () => {
      const dottedBoundary = sanitizeProjectDirectoryName(`${'a'.repeat(79)}.b`);
      expect(dottedBoundary.endsWith('.')).toBe(false);
      expect(dottedBoundary.length).toBeLessThanOrEqual(80);

      const spacedBoundary = sanitizeProjectDirectoryName(`${'a'.repeat(79)} b`);
      expect(spacedBoundary.endsWith('-')).toBe(false);
      expect(spacedBoundary.length).toBeLessThanOrEqual(80);

      expect(sanitizeProjectDirectoryName('.hidden-book')).toBe('hidden-book');
    });

    it('falls back cleanly on empty or symbol-only titles', () => {
      expect(sanitizeProjectDirectoryName('   ')).toBe('untitled-project');
      expect(sanitizeProjectDirectoryName('<>:"/\\|?*')).toBe('untitled-project');
    });
  });
});
