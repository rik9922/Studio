import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ProjectManifestSchema,
  StudioError,
  type ArchiveExportResult,
  type ProjectManifest,
} from '@ucs/contracts';
import {
  generateUuidV7,
  type ProjectDatabaseFactory,
  type ProjectDatabaseHandle,
} from '@ucs/domain';
import {
  STANDARD_PROJECT_DIRECTORIES,
  resolveUniqueChildPath,
  sanitizeFolderName,
} from './paths.js';
import { createZipBuffer, readZipBuffer, type ZipInputEntry } from './zip.js';

interface ArchiveManifestFile {
  archiveFormat: 'ucs-portable-archive';
  archiveVersion: '1.0.0';
  exportedAt: string;
  projectId: string;
  title: string;
  files: Array<{
    path: string;
    sha256: string;
    byteSize: number;
  }>;
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function collectFilesRecursive(
  baseDir: string,
  subDir: string,
  out: Array<{ relPath: string; absPath: string }>,
): void {
  const full = path.join(baseDir, subDir);
  if (!fs.existsSync(full)) return;
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (
      entry.name === '.project.lock' ||
      entry.name.endsWith('-wal') ||
      entry.name.endsWith('-shm')
    ) {
      continue;
    }
    const rel = subDir ? `${subDir}/${entry.name}` : entry.name;
    const abs = path.join(full, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(baseDir, rel, out);
    } else if (entry.isFile()) {
      out.push({ relPath: rel, absPath: abs });
    }
  }
}

/**
 * Exports a complete, portable `.ucs-archive.zip` containing `project.json`,
 * a consistent SQLite backup snapshot, all `assets/`, `revisions/`, `exports/`,
 * and a SHA-256 `archive-manifest.json` (UCS-PROJ-004).
 */
export async function exportPortableProjectArchive(params: {
  packagePath: string;
  manifest: ProjectManifest;
  destinationZipPath: string;
  liveDbHandle: ProjectDatabaseHandle;
}): Promise<ArchiveExportResult> {
  const { packagePath, manifest, destinationZipPath, liveDbHandle } = params;
  const nowIso = new Date().toISOString();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-archive-stage-'));

  try {
    // 1. Consistent online SQLite backup via node:sqlite backup()
    const tempDbPath = path.join(tempDir, 'project.sqlite');
    await liveDbHandle.backupTo(tempDbPath);
    const dbBytes = fs.readFileSync(tempDbPath);

    const zipEntries: ZipInputEntry[] = [];
    const fileRecords: ArchiveManifestFile['files'] = [];

    const addFile = (relPath: string, data: Buffer) => {
      zipEntries.push({ name: relPath, data });
      fileRecords.push({
        path: relPath,
        sha256: sha256Hex(data),
        byteSize: data.length,
      });
    };

    // 2. Include project.json and consistent database/project.sqlite
    const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    addFile('project.json', manifestBytes);
    addFile('database/project.sqlite', dbBytes);

    // 3. Include assets/, originals/, revisions/, exports/
    for (const dir of ['assets', 'originals', 'revisions', 'exports']) {
      const files: Array<{ relPath: string; absPath: string }> = [];
      collectFilesRecursive(packagePath, dir, files);
      for (const f of files) {
        addFile(f.relPath, fs.readFileSync(f.absPath));
      }
    }

    const archiveManifest: ArchiveManifestFile = {
      archiveFormat: 'ucs-portable-archive',
      archiveVersion: '1.0.0',
      exportedAt: nowIso,
      projectId: manifest.projectId,
      title: manifest.title,
      files: fileRecords,
    };
    const archiveManifestBytes = Buffer.from(
      `${JSON.stringify(archiveManifest, null, 2)}\n`,
      'utf8',
    );
    const manifestSha256 = sha256Hex(archiveManifestBytes);
    zipEntries.push({ name: 'archive-manifest.json', data: archiveManifestBytes });

    const zipBuf = createZipBuffer(zipEntries);
    fs.mkdirSync(path.dirname(destinationZipPath), { recursive: true });
    const tmpDest = `${destinationZipPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpDest, zipBuf);
    fs.renameSync(tmpDest, destinationZipPath);

    return {
      archivePath: destinationZipPath,
      createdAt: nowIso,
      byteSize: zipBuf.length,
      fileCount: fileRecords.length,
      manifestSha256,
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

/**
 * Restores a portable `.ucs-archive.zip` into a new local project directory,
 * verifying SHA-256 checksums, project manifest validity, and SQLite integrity (UCS-PROJ-005).
 */
export async function restorePortableProjectArchive(params: {
  archivePath: string;
  destinationParentDirectory: string;
  dbFactory: ProjectDatabaseFactory;
  appVersion: string;
  newTitle?: string;
}): Promise<{ packagePath: string; manifest: ProjectManifest }> {
  const { archivePath, destinationParentDirectory, dbFactory, appVersion, newTitle } = params;

  if (!fs.existsSync(archivePath)) {
    throw new StudioError('PROJECT_NOT_FOUND', `Archive file not found at "${archivePath}".`);
  }

  const zipBuf = fs.readFileSync(archivePath);
  const entries = readZipBuffer(zipBuf);
  const byName = new Map(entries.map((e) => [e.name, e.data]));

  const rawArchiveManifest = byName.get('archive-manifest.json');
  if (!rawArchiveManifest) {
    throw new StudioError(
      'IMPORT_UNSUPPORTED',
      'Archive integrity error: missing required archive-manifest.json.',
    );
  }
  let parsedArchiveManifest: ArchiveManifestFile;
  try {
    parsedArchiveManifest = JSON.parse(rawArchiveManifest.toString('utf8')) as ArchiveManifestFile;
  } catch {
    throw new StudioError('IMPORT_UNSUPPORTED', 'Archive manifest JSON is corrupted.');
  }
  if (!Array.isArray(parsedArchiveManifest.files) || parsedArchiveManifest.files.length === 0) {
    throw new StudioError(
      'IMPORT_UNSUPPORTED',
      'Archive manifest is missing file checksum entries.',
    );
  }
  const verifiedPaths = new Set<string>();
  for (const fileEntry of parsedArchiveManifest.files) {
    const data = byName.get(fileEntry.path);
    if (!data) {
      throw new StudioError(
        'ASSET_MISSING',
        `Archive integrity error: missing file "${fileEntry.path}".`,
      );
    }
    const actualHash = sha256Hex(data);
    if (actualHash !== fileEntry.sha256) {
      throw new StudioError(
        'ASSET_HASH_MISMATCH',
        `Archive integrity error: SHA-256 mismatch for "${fileEntry.path}".`,
      );
    }
    verifiedPaths.add(fileEntry.path);
  }
  if (!verifiedPaths.has('project.json') || !verifiedPaths.has('database/project.sqlite')) {
    throw new StudioError(
      'IMPORT_UNSUPPORTED',
      'Archive manifest must cover both project.json and database/project.sqlite.',
    );
  }

  const rawManifest = byName.get('project.json');
  const rawDb = byName.get('database/project.sqlite');
  if (!rawManifest || !rawDb) {
    throw new StudioError(
      'IMPORT_UNSUPPORTED',
      'Archive is missing required project.json or database/project.sqlite.',
    );
  }

  let manifestJson: unknown;
  try {
    manifestJson = JSON.parse(rawManifest.toString('utf8'));
  } catch {
    throw new StudioError('SCHEMA_UNSUPPORTED', 'Restored project.json is not valid JSON.');
  }
  const parsedManifest = ProjectManifestSchema.safeParse(manifestJson);
  if (!parsedManifest.success) {
    throw new StudioError(
      'SCHEMA_UNSUPPORTED',
      `Restored project.json is invalid: ${parsedManifest.error.issues.map((i) => i.message).join('; ')}`,
    );
  }

  fs.mkdirSync(destinationParentDirectory, { recursive: true });
  const nowIso = new Date().toISOString();
  const restoredProjectId = generateUuidV7();
  const restoredTitle = newTitle?.trim() || `${parsedManifest.data.title} (Restored)`;

  const finalManifest: ProjectManifest = {
    ...parsedManifest.data,
    projectId: restoredProjectId,
    title: restoredTitle,
    archived: false,
    updatedAt: nowIso,
    lastSavedByVersion: appVersion,
  };

  const baseName = sanitizeFolderName(restoredTitle);
  const stageDir = path.join(
    destinationParentDirectory,
    `.ucs-restore-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
  );

  try {
    fs.mkdirSync(stageDir, { recursive: true });
    for (const dir of [...STANDARD_PROJECT_DIRECTORIES, 'assets/originals', 'revisions']) {
      fs.mkdirSync(path.join(stageDir, dir), { recursive: true });
    }

    const resolvedStageDir = path.resolve(stageDir);
    for (const [entryName, data] of byName.entries()) {
      if (entryName === 'archive-manifest.json' || entryName === 'project.json') continue;
      const target = path.resolve(resolvedStageDir, entryName);
      if (!target.startsWith(`${resolvedStageDir}${path.sep}`)) {
        throw new StudioError(
          'VALIDATION_ERROR',
          `Archive entry escapes staging directory: "${entryName}"`,
        );
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
    }

    // Verify SQLite integrity and rebind identity so restored project is independent
    const restoredDbPath = path.join(stageDir, 'database', 'project.sqlite');
    const db = dbFactory.openProjectDatabase(restoredDbPath, { readOnly: false });
    try {
      const check = db.checkIntegrity();
      if (!check.ok) {
        throw new StudioError(
          'SCHEMA_UNSUPPORTED',
          'Restored SQLite database failed PRAGMA integrity_check.',
        );
      }
      db.rebindProjectIdentity(restoredProjectId, restoredTitle, nowIso);
    } finally {
      db.close();
    }

    fs.writeFileSync(
      path.join(stageDir, 'project.json'),
      `${JSON.stringify(finalManifest, null, 2)}\n`,
      'utf8',
    );

    const finalPath = resolveUniqueChildPath(destinationParentDirectory, baseName);
    fs.renameSync(stageDir, finalPath);

    return {
      packagePath: finalPath,
      manifest: finalManifest,
    };
  } catch (err) {
    fs.rmSync(stageDir, { recursive: true, force: true });
    throw err;
  }
}
