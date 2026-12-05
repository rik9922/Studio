import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { StudioError } from '@ucs/contracts';
import { createInitialManifest, generateUuidV7 } from '@ucs/domain';
import { SqliteProjectDatabaseFactory } from '@ucs/persistence-sqlite';
import {
  cleanupIncompleteStagingPackages,
  FilesystemProjectPackageStore,
  resolveSafeProjectPath,
  STANDARD_PROJECT_DIRECTORIES,
} from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // ignore
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('@ucs/project-format', () => {
  describe('resolveSafeProjectPath (§5.2, §9.2)', () => {
    it('resolves valid relative paths strictly inside project root', () => {
      const root = makeTempDir('ucs-path-');
      const resolved = resolveSafeProjectPath(root, 'database/project.sqlite');
      expect(resolved).toBe(path.join(fs.realpathSync(root), 'database', 'project.sqlite'));
    });

    it('rejects parent traversal, absolute paths, Windows drive paths, root self-ref, and null bytes', () => {
      const root = makeTempDir('ucs-path-bad-');
      const malicious = [
        '../outside.txt',
        'database/../../etc/passwd',
        '/etc/passwd',
        '\\Windows\\System32',
        'C:\\Users\\secret.txt',
        'C:relative.sqlite',
        '.',
        './',
        'database/file\0.sqlite',
      ];
      for (const candidate of malicious) {
        expect(() => resolveSafeProjectPath(root, candidate)).toThrow(StudioError);
        try {
          resolveSafeProjectPath(root, candidate);
        } catch (err) {
          expect((err as StudioError).code).toBe('PERMISSION_DENIED');
        }
      }
    });

    it('rejects live and dangling symlinks that escape project root', () => {
      const root = makeTempDir('ucs-sym-root-');
      const outside = makeTempDir('ucs-sym-out-');
      const linkPath = path.join(root, 'escape');
      fs.symlinkSync(outside, linkPath, 'dir');

      expect(() => resolveSafeProjectPath(root, 'escape/secret.txt')).toThrow(StudioError);

      // Dangling symlink pointing to a non-existent file outside root
      fs.mkdirSync(path.join(root, 'database'), { recursive: true });
      const danglingTarget = path.join(outside, 'does-not-exist-yet.sqlite');
      fs.symlinkSync(danglingTarget, path.join(root, 'database', 'project.sqlite'));
      expect(() => resolveSafeProjectPath(root, 'database/project.sqlite')).toThrow(StudioError);
    });
  });

  describe('FilesystemProjectPackageStore', () => {
    const dbFactory = new SqliteProjectDatabaseFactory();
    const store = new FilesystemProjectPackageStore(dbFactory);

    it('creates atomic portable packages with standard directories and unique folder naming', async () => {
      const workspace = makeTempDir('ucs-pkg-');
      const now = new Date().toISOString();

      const m1 = createInitialManifest({
        projectId: generateUuidV7(),
        title: 'Atlas of Wind',
        language: 'en',
        projectType: 'book',
        nowIso: now,
      });

      const first = await store.createAtomicPackage({
        parentDirectory: workspace,
        manifest: m1,
        starterStructure: 'book-starter',
      });

      expect(path.basename(first.packagePath)).toBe('Atlas-of-Wind');
      expect(first.integrity.valid).toBe(true);
      for (const rel of STANDARD_PROJECT_DIRECTORIES) {
        expect(fs.existsSync(path.join(first.packagePath, rel))).toBe(true);
      }

      const m2 = createInitialManifest({
        projectId: generateUuidV7(),
        title: 'Atlas of Wind',
        language: 'en',
        projectType: 'book',
        nowIso: now,
      });
      const second = await store.createAtomicPackage({
        parentDirectory: workspace,
        manifest: m2,
        starterStructure: 'blank',
      });
      expect(path.basename(second.packagePath)).toBe('Atlas-of-Wind-2');

      // Ensure zero leftover staging directories
      const entries = fs.readdirSync(workspace);
      expect(entries.filter((e) => e.startsWith('.ucs-tmp-'))).toEqual([]);
    });

    it('cleans up temporary staging artifacts on failed creation (read-only parent)', async () => {
      if (process.platform === 'win32') return; // POSIX chmod 0500 check
      const roWorkspace = makeTempDir('ucs-ro-');
      fs.chmodSync(roWorkspace, 0o500);

      const m = createInitialManifest({
        projectId: generateUuidV7(),
        title: 'Blocked Project',
        language: 'en',
        projectType: 'book',
        nowIso: new Date().toISOString(),
      });

      await expect(
        store.createAtomicPackage({
          parentDirectory: roWorkspace,
          manifest: m,
          starterStructure: 'blank',
        }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      expect(fs.readdirSync(roWorkspace)).toEqual([]);
    });

    it('rejects untrusted manifests declaring path-traversal database paths', async () => {
      const pkg = makeTempDir('ucs-evil-manifest-');
      const badManifest = {
        ...createInitialManifest({
          projectId: generateUuidV7(),
          title: 'Evil',
          language: 'en',
          projectType: 'book',
          nowIso: new Date().toISOString(),
        }),
        database: {
          path: '../../etc/passwd',
          schemaVersion: 1,
        },
      };
      fs.writeFileSync(path.join(pkg, 'project.json'), JSON.stringify(badManifest), 'utf8');

      await expect(store.readManifest(pkg)).rejects.toMatchObject({
        code: 'PERMISSION_DENIED',
      });
    });

    it('rejects symlinked project.json escaping project root', async () => {
      const pkg = makeTempDir('ucs-sym-manifest-');
      const outside = makeTempDir('ucs-sym-manifest-out-');
      const outsideManifest = path.join(outside, 'project.json');
      fs.writeFileSync(
        outsideManifest,
        JSON.stringify(
          createInitialManifest({
            projectId: generateUuidV7(),
            title: 'Outside',
            language: 'en',
            projectType: 'book',
            nowIso: new Date().toISOString(),
          }),
        ),
        'utf8',
      );
      fs.symlinkSync(outsideManifest, path.join(pkg, 'project.json'));

      await expect(store.readManifest(pkg)).rejects.toMatchObject({
        code: 'PERMISSION_DENIED',
      });
    });

    it('handles concurrent atomic creations with identical titles cleanly', async () => {
      const workspace = makeTempDir('ucs-concurrent-');
      const now = new Date().toISOString();
      const creations = Array.from({ length: 4 }, () =>
        store.createAtomicPackage({
          parentDirectory: workspace,
          manifest: createInitialManifest({
            projectId: generateUuidV7(),
            title: 'Parallel Book',
            language: 'en',
            projectType: 'book',
            nowIso: now,
          }),
          starterStructure: 'blank',
        }),
      );
      const results = await Promise.all(creations);
      const uniquePaths = new Set(results.map((r) => r.packagePath));
      expect(uniquePaths.size).toBe(4);
    });

    it('enforces exclusive project locks and recovers stale dead-PID locks', async () => {
      const workspace = makeTempDir('ucs-lock-');
      const m = createInitialManifest({
        projectId: generateUuidV7(),
        title: 'Locked Book',
        language: 'en',
        projectType: 'book',
        nowIso: new Date().toISOString(),
      });
      const { packagePath } = await store.createAtomicPackage({
        parentDirectory: workspace,
        manifest: m,
        starterStructure: 'blank',
      });

      await store.acquireLock(packagePath, 'actor-A');
      // Re-entrant acquire by same actor & process succeeds
      await store.acquireLock(packagePath, 'actor-A');
      // Another actor is rejected with PROJECT_LOCKED
      await expect(store.acquireLock(packagePath, 'actor-B')).rejects.toMatchObject({
        code: 'PROJECT_LOCKED',
      });

      await store.releaseLock(packagePath, 'actor-A');

      // Simulate stale lock from a dead process PID
      fs.writeFileSync(
        path.join(packagePath, '.project.lock'),
        JSON.stringify({
          pid: 999_999,
          actorId: 'crashed-actor',
          acquiredAt: new Date().toISOString(),
        }),
      );
      await store.acquireLock(packagePath, 'actor-B');
      await store.releaseLock(packagePath, 'actor-B');
    });

    it('removes incomplete .ucs-tmp-* directories without harming real projects', () => {
      const workspace = makeTempDir('ucs-cleanup-');
      fs.mkdirSync(path.join(workspace, '.ucs-tmp-interrupted-1'));
      fs.mkdirSync(path.join(workspace, 'Real-Project'));

      const removed = cleanupIncompleteStagingPackages(workspace);
      expect(removed).toEqual(['.ucs-tmp-interrupted-1']);
      expect(fs.existsSync(path.join(workspace, 'Real-Project'))).toBe(true);
    });
  });
});
