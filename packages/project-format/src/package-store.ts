import fs from 'node:fs';
import path from 'node:path';
import {
  APP_VERSION,
  ProjectManifestSchema,
  StudioError,
  type PackageIntegrityReport,
  type ProjectManifest,
  type StarterStructure,
} from '@ucs/contracts';
import {
  evaluateManifestCompatibility,
  generateUuidV7,
  sanitizeProjectDirectoryName,
  type ProjectDatabaseFactory,
  type ProjectDatabaseHandle,
  type ProjectPackageStore,
} from '@ucs/domain';
import {
  resolveSafeProjectPath,
  STANDARD_PROJECT_DIRECTORIES,
  writeFileAtomicSync,
} from './paths.js';

const MANIFEST_FILENAME = 'project.json';
const LOCK_FILENAME = '.project.lock';
const TEMP_PREFIX = '.ucs-tmp-';

interface LockFileRecord {
  pid: number;
  actorId: string;
  acquiredAt: string;
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'EPERM';
  }
}

function mapFsError(err: unknown, contextPath: string): StudioError {
  if (err instanceof StudioError) return err;
  const code = (err as NodeJS.ErrnoException)?.code;
  if (code === 'ENOSPC') {
    return new StudioError(
      'STORAGE_FULL',
      `Insufficient disk space while writing to "${contextPath}". Choose another drive or free up space.`,
      { retryable: false, cause: err },
    );
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return new StudioError(
      'PERMISSION_DENIED',
      `Storage location "${contextPath}" is not writable. Please choose an accessible local folder.`,
      { retryable: false, cause: err },
    );
  }
  if (code === 'ENOENT') {
    return new StudioError(
      'PROJECT_NOT_FOUND',
      `Path "${contextPath}" does not exist or could not be accessed.`,
      { retryable: false, cause: err },
    );
  }
  return new StudioError(
    'INTERNAL_ERROR',
    `Filesystem error at "${contextPath}": ${err instanceof Error ? err.message : 'unknown error'}`,
    { retryable: false, cause: err },
  );
}

function copyDirectoryRecursive(srcDir: string, destDir: string): void {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isSymbolicLink()) {
      // Never blindly copy symlinks out of untrusted packages (§9.2)
      continue;
    }
    if (entry.isDirectory()) {
      copyDirectoryRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export class FilesystemProjectPackageStore implements ProjectPackageStore {
  private readonly dbFactory: ProjectDatabaseFactory;
  private readonly appVersion: string;

  constructor(dbFactory: ProjectDatabaseFactory, appVersion: string = APP_VERSION) {
    this.dbFactory = dbFactory;
    this.appVersion = appVersion;
  }

  packageExists(packagePath: string): boolean {
    try {
      const manifestPath = resolveSafeProjectPath(packagePath, MANIFEST_FILENAME);
      return fs.existsSync(manifestPath);
    } catch {
      return false;
    }
  }

  resolveDatabasePath(packagePath: string, manifest: ProjectManifest): string {
    return resolveSafeProjectPath(packagePath, manifest.database.path);
  }

  private commitStagingDirectoryAtomically(
    parentDirectory: string,
    stagingPath: string,
    title: string,
  ): string {
    const baseName = sanitizeProjectDirectoryName(title);
    for (let counter = 1; counter <= 256; counter += 1) {
      const folderName = counter === 1 ? baseName : `${baseName}-${counter}`;
      const candidate = path.join(parentDirectory, folderName);
      if (fs.existsSync(candidate)) {
        continue;
      }
      try {
        fs.renameSync(stagingPath, candidate);
        return candidate;
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (
          (code === 'EEXIST' || code === 'ENOTEMPTY' || code === 'EPERM' || code === 'EBUSY') &&
          fs.existsSync(candidate)
        ) {
          continue;
        }
        throw err;
      }
    }
    throw new StudioError(
      'INTERNAL_ERROR',
      `Could not allocate a unique package directory for "${title}" after 256 attempts.`,
    );
  }

  async createAtomicPackage(params: {
    parentDirectory: string;
    manifest: ProjectManifest;
    starterStructure: StarterStructure;
  }): Promise<{ packagePath: string; integrity: PackageIntegrityReport }> {
    const parentResolved = path.resolve(params.parentDirectory);
    try {
      fs.mkdirSync(parentResolved, { recursive: true });
      fs.accessSync(parentResolved, fs.constants.W_OK);
    } catch (err) {
      throw mapFsError(err, parentResolved);
    }

    const stagingPath = path.join(parentResolved, `${TEMP_PREFIX}${generateUuidV7()}`);
    try {
      fs.mkdirSync(stagingPath, { recursive: false });
      for (const relDir of STANDARD_PROJECT_DIRECTORIES) {
        const dirPath = resolveSafeProjectPath(stagingPath, relDir);
        fs.mkdirSync(dirPath, { recursive: true });
      }

      const dbPath = this.resolveDatabasePath(stagingPath, params.manifest);
      this.dbFactory.initializeProjectDatabase(dbPath, params.manifest, params.starterStructure);

      await this.writeManifestAtomic(stagingPath, params.manifest);

      const stagedInspection = await this.inspectPackage(stagingPath);
      if (!stagedInspection.integrity.valid) {
        throw new StudioError(
          'INTERNAL_ERROR',
          `Staged project package failed validation: ${stagedInspection.integrity.warnings.join('; ')}`,
        );
      }

      const finalPath = this.commitStagingDirectoryAtomically(
        parentResolved,
        stagingPath,
        params.manifest.title,
      );

      return {
        packagePath: finalPath,
        integrity: stagedInspection.integrity,
      };
    } catch (err) {
      // Failure behavior (§23.2): remove ONLY the temporary package created by this operation.
      try {
        fs.rmSync(stagingPath, { recursive: true, force: true });
      } catch {
        // best-effort temp cleanup
      }
      throw mapFsError(err, parentResolved);
    }
  }

  async readManifest(packagePath: string): Promise<ProjectManifest> {
    const rootResolved = path.resolve(packagePath);
    const manifestPath = resolveSafeProjectPath(rootResolved, MANIFEST_FILENAME);
    if (!fs.existsSync(manifestPath)) {
      throw new StudioError(
        'PROJECT_NOT_FOUND',
        `No project.json manifest found at "${rootResolved}".`,
      );
    }

    let rawJson: unknown;
    try {
      const text = fs.readFileSync(manifestPath, 'utf8');
      rawJson = JSON.parse(text);
    } catch (err) {
      throw new StudioError(
        'SCHEMA_UNSUPPORTED',
        `Project manifest at "${manifestPath}" is not valid JSON.`,
        { cause: err },
      );
    }

    const parsed = ProjectManifestSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new StudioError(
        'SCHEMA_UNSUPPORTED',
        `Project manifest failed validation: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
      );
    }

    // Validate all declared paths stay inside PROJECT_ROOT before returning (§5.2)
    resolveSafeProjectPath(rootResolved, parsed.data.database.path);
    resolveSafeProjectPath(rootResolved, parsed.data.assetStore.path);

    return parsed.data;
  }

  async writeManifestAtomic(packagePath: string, manifest: ProjectManifest): Promise<void> {
    const rootResolved = path.resolve(packagePath);
    const validated = ProjectManifestSchema.parse(manifest);
    // Validate declared paths stay inside root
    resolveSafeProjectPath(rootResolved, validated.database.path);
    resolveSafeProjectPath(rootResolved, validated.assetStore.path);

    const manifestPath = resolveSafeProjectPath(rootResolved, MANIFEST_FILENAME);
    const serialized = `${JSON.stringify(validated, null, 2)}\n`;
    try {
      writeFileAtomicSync(manifestPath, serialized, generateUuidV7());
    } catch (err) {
      throw mapFsError(err, manifestPath);
    }
  }

  async inspectPackage(packagePath: string): Promise<{
    manifest: ProjectManifest;
    packagePath: string;
    integrity: PackageIntegrityReport;
  }> {
    const rootResolved = path.resolve(packagePath);
    const manifest = await this.readManifest(rootResolved);
    const compatibility = evaluateManifestCompatibility(manifest, this.appVersion);

    const warnings: string[] = [...compatibility.warnings];
    const missingDirectories: string[] = [];
    for (const relDir of STANDARD_PROJECT_DIRECTORIES) {
      const absDir = resolveSafeProjectPath(rootResolved, relDir);
      if (!fs.existsSync(absDir)) {
        missingDirectories.push(relDir);
      }
    }

    if (missingDirectories.length > 0) {
      warnings.push(`Missing standard package directories: ${missingDirectories.join(', ')}`);
    }

    const dbPath = this.resolveDatabasePath(rootResolved, manifest);
    let databaseIntegrityOk = false;
    if (!fs.existsSync(dbPath)) {
      warnings.push(`Project database file is missing at "${manifest.database.path}".`);
    } else if (compatibility.mode !== 'unsupported') {
      let handle: ProjectDatabaseHandle | null = null;
      try {
        handle = this.dbFactory.openProjectDatabase(dbPath, { readOnly: true });
        const check = handle.checkIntegrity();
        databaseIntegrityOk = check.ok;
        if (!check.ok) {
          warnings.push(`SQLite integrity check reported errors: ${check.details.join('; ')}`);
        }
      } catch (err) {
        warnings.push(
          `Failed to open project database: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
      } finally {
        handle?.close();
      }
    }

    const valid =
      compatibility.mode !== 'unsupported' &&
      databaseIntegrityOk &&
      missingDirectories.length === 0;

    return {
      manifest,
      packagePath: rootResolved,
      integrity: {
        checkedAt: new Date().toISOString(),
        valid,
        compatibilityMode: compatibility.mode,
        manifestValid: true,
        databaseIntegrityOk,
        requiredDirectoriesPresent: missingDirectories.length === 0,
        missingDirectories,
        warnings,
      },
    };
  }

  async duplicatePackage(params: {
    sourcePackagePath: string;
    destinationParentDirectory: string;
    newManifest: ProjectManifest;
    liveDbHandle?: ProjectDatabaseHandle | null;
  }): Promise<{ packagePath: string; integrity: PackageIntegrityReport }> {
    const sourceRoot = path.resolve(params.sourcePackagePath);
    const destParent = path.resolve(params.destinationParentDirectory);

    const sourceManifest = await this.readManifest(sourceRoot);
    const sourceDbPath = this.resolveDatabasePath(sourceRoot, sourceManifest);

    try {
      fs.mkdirSync(destParent, { recursive: true });
      fs.accessSync(destParent, fs.constants.W_OK);
    } catch (err) {
      throw mapFsError(err, destParent);
    }

    const stagingPath = path.join(destParent, `${TEMP_PREFIX}${generateUuidV7()}`);
    try {
      fs.mkdirSync(stagingPath, { recursive: false });
      for (const relDir of STANDARD_PROJECT_DIRECTORIES) {
        fs.mkdirSync(resolveSafeProjectPath(stagingPath, relDir), { recursive: true });
      }

      // Copy immutable content-addressed assets and originals
      copyDirectoryRecursive(
        resolveSafeProjectPath(sourceRoot, sourceManifest.assetStore.path),
        resolveSafeProjectPath(stagingPath, params.newManifest.assetStore.path),
      );
      copyDirectoryRecursive(
        resolveSafeProjectPath(sourceRoot, 'originals'),
        resolveSafeProjectPath(stagingPath, 'originals'),
      );

      // Copy SQLite database safely using SQLite's online backup API (§7.2)
      const destDbPath = this.resolveDatabasePath(stagingPath, params.newManifest);
      if (params.liveDbHandle) {
        await params.liveDbHandle.backupTo(destDbPath);
      } else {
        const roHandle = this.dbFactory.openProjectDatabase(sourceDbPath, { readOnly: true });
        try {
          await roHandle.backupTo(destDbPath);
        } finally {
          roHandle.close();
        }
      }

      // Rebind project identity inside the duplicated database
      const destDbHandle = this.dbFactory.openProjectDatabase(destDbPath, { readOnly: false });
      try {
        destDbHandle.rebindProjectIdentity(
          params.newManifest.projectId,
          params.newManifest.title,
          params.newManifest.updatedAt,
        );
      } finally {
        destDbHandle.close();
      }

      await this.writeManifestAtomic(stagingPath, params.newManifest);

      const stagedInspection = await this.inspectPackage(stagingPath);
      if (!stagedInspection.integrity.valid) {
        throw new StudioError('INTERNAL_ERROR', 'Duplicated project package failed validation.');
      }

      const finalPath = this.commitStagingDirectoryAtomically(
        destParent,
        stagingPath,
        params.newManifest.title,
      );

      return {
        packagePath: finalPath,
        integrity: stagedInspection.integrity,
      };
    } catch (err) {
      try {
        fs.rmSync(stagingPath, { recursive: true, force: true });
      } catch {
        // best-effort temp cleanup
      }
      throw mapFsError(err, destParent);
    }
  }

  async acquireLock(packagePath: string, actorId: string): Promise<void> {
    const rootResolved = path.resolve(packagePath);
    const lockPath = resolveSafeProjectPath(rootResolved, LOCK_FILENAME);
    const record: LockFileRecord = {
      pid: process.pid,
      actorId,
      acquiredAt: new Date().toISOString(),
    };

    const writeLockExclusive = (): boolean => {
      try {
        const fd = fs.openSync(lockPath, 'wx', 0o600);
        try {
          fs.writeFileSync(fd, JSON.stringify(record), 'utf8');
        } finally {
          fs.closeSync(fd);
        }
        return true;
      } catch (err: unknown) {
        if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') {
          return false;
        }
        throw mapFsError(err, lockPath);
      }
    };

    if (writeLockExclusive()) {
      return;
    }

    // Inspect existing lockfile
    try {
      const existingRaw = fs.readFileSync(lockPath, 'utf8');
      const existing = JSON.parse(existingRaw) as Partial<LockFileRecord>;
      if (existing.pid === process.pid && existing.actorId === actorId) {
        return; // Re-entrant lock by same process & actor
      }
      if (typeof existing.pid === 'number' && !isProcessAlive(existing.pid)) {
        // Stale lock from a crashed process — remove safely and re-acquire
        fs.rmSync(lockPath, { force: true });
        if (writeLockExclusive()) {
          return;
        }
      }
    } catch {
      // Unreadable lock file: refuse to clobber blindly unless stale
    }

    throw new StudioError(
      'PROJECT_LOCKED',
      'This project appears to be open in another studio window or process. Close the other window before opening.',
      { retryable: true },
    );
  }

  async releaseLock(packagePath: string, actorId: string): Promise<void> {
    const lockPath = resolveSafeProjectPath(path.resolve(packagePath), LOCK_FILENAME);
    if (!fs.existsSync(lockPath)) return;
    try {
      const existingRaw = fs.readFileSync(lockPath, 'utf8');
      const existing = JSON.parse(existingRaw) as Partial<LockFileRecord>;
      if (existing.pid === process.pid && existing.actorId === actorId) {
        fs.rmSync(lockPath, { force: true });
      }
    } catch {
      // Never delete another process's valid lock on parse error
    }
  }
}

/**
 * Cleans up leftover `.ucs-tmp-*` staging directories inside a workspace folder (§27.2).
 */
export function cleanupIncompleteStagingPackages(parentDirectory: string): string[] {
  const removed: string[] = [];
  if (!fs.existsSync(parentDirectory)) return removed;
  for (const entry of fs.readdirSync(parentDirectory, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith(TEMP_PREFIX)) {
      const target = path.join(parentDirectory, entry.name);
      try {
        fs.rmSync(target, { recursive: true, force: true });
        removed.push(entry.name);
      } catch {
        // ignore
      }
    }
  }
  return removed;
}
