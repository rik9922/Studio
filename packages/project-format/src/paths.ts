import fs from 'node:fs';
import path from 'node:path';
import { StudioError } from '@ucs/contracts';

export const STANDARD_PROJECT_DIRECTORIES = [
  'database',
  'assets/sha256',
  'originals',
  'exports',
  'previews',
  'backups',
  'logs',
] as const;

export function sanitizeFolderName(raw: string): string {
  const withoutControl = Array.from(raw.trim())
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('');
  const cleaned = withoutControl
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 80);
  return cleaned || 'Studio-Project';
}

export function resolveUniqueChildPath(parentDir: string, baseName: string): string {
  const initial = path.join(parentDir, baseName);
  if (!fs.existsSync(initial)) return initial;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = path.join(parentDir, `${baseName}-${i}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  return path.join(parentDir, `${baseName}-${Date.now()}`);
}

const WINDOWS_DRIVE_REGEX = /^[a-zA-Z]:/;

function isOutsideRoot(rootCanonical: string, targetPath: string): boolean {
  const rel = path.relative(rootCanonical, targetPath);
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
}

/**
 * Resolves `relativePath` strictly inside `projectRoot` (Spec §5.2, §9.2, ADR-004).
 * Rejects null bytes, absolute POSIX/Windows paths, `..` traversal, root self-references,
 * and live or dangling symlinks escaping root.
 */
export function resolveSafeProjectPath(projectRoot: string, relativePath: string): string {
  if (!relativePath || relativePath.includes('\0')) {
    throw new StudioError('PERMISSION_DENIED', 'Invalid empty or null-containing project path.');
  }

  if (
    path.isAbsolute(relativePath) ||
    relativePath.startsWith('/') ||
    relativePath.startsWith('\\') ||
    WINDOWS_DRIVE_REGEX.test(relativePath)
  ) {
    throw new StudioError(
      'PERMISSION_DENIED',
      `Absolute paths are forbidden inside portable project manifests: "${relativePath}".`,
    );
  }

  const normalizedSegments = relativePath.replace(/\\/g, '/').split('/');
  if (normalizedSegments.some((seg) => seg === '..')) {
    throw new StudioError(
      'PERMISSION_DENIED',
      `Path traversal detected in project manifest path: "${relativePath}".`,
    );
  }

  const rootResolved = path.resolve(projectRoot);
  const rootCanonical = fs.existsSync(rootResolved) ? fs.realpathSync(rootResolved) : rootResolved;
  const candidate = path.resolve(rootCanonical, ...normalizedSegments.filter(Boolean));

  const relativeCheck = path.relative(rootCanonical, candidate);
  if (!relativeCheck || isOutsideRoot(rootCanonical, candidate)) {
    throw new StudioError(
      'PERMISSION_DENIED',
      `Resolved path escapes or targets project root: "${relativePath}".`,
    );
  }

  // Walk from candidate up to root using lstatSync so BOTH live and dangling symlinks are inspected.
  let probe = candidate;
  while (probe !== rootCanonical && probe !== path.dirname(probe)) {
    let stat: fs.Stats | null;
    try {
      stat = fs.lstatSync(probe);
    } catch {
      stat = null;
    }

    if (stat) {
      if (stat.isSymbolicLink()) {
        let currentLink = probe;
        for (let hops = 0; hops < 16; hops += 1) {
          let linkStat: fs.Stats;
          try {
            linkStat = fs.lstatSync(currentLink);
          } catch {
            break;
          }
          if (!linkStat.isSymbolicLink()) {
            const realTarget = fs.realpathSync(currentLink);
            if (isOutsideRoot(rootCanonical, realTarget)) {
              throw new StudioError(
                'PERMISSION_DENIED',
                `Symlink target escapes project root for path: "${relativePath}".`,
              );
            }
            break;
          }
          const rawTarget = fs.readlinkSync(currentLink);
          const linkDir = path.dirname(currentLink);
          const linkDirCanonical = fs.existsSync(linkDir) ? fs.realpathSync(linkDir) : linkDir;
          currentLink = path.resolve(linkDirCanonical, rawTarget);
          if (isOutsideRoot(rootCanonical, currentLink)) {
            throw new StudioError(
              'PERMISSION_DENIED',
              `Symlink target escapes project root for path: "${relativePath}".`,
            );
          }
        }
      } else {
        const realProbe = fs.realpathSync(probe);
        if (isOutsideRoot(rootCanonical, realProbe)) {
          throw new StudioError(
            'PERMISSION_DENIED',
            `Symlink target escapes project root for path: "${relativePath}".`,
          );
        }
        break;
      }
    }

    probe = path.dirname(probe);
  }

  return candidate;
}

/**
 * Writes UTF-8 content atomically using write-temp -> fsync -> rename on the same volume (§27.2).
 */
export function writeFileAtomicSync(targetPath: string, content: string, tempSuffix: string): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = path.join(dir, `.${path.basename(targetPath)}.tmp.${tempSuffix}`);
  let fd: number | null = null;
  try {
    fd = fs.openSync(tempPath, 'wx', 0o600);
    fs.writeFileSync(fd, content, { encoding: 'utf8' });
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tempPath, targetPath);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error
      }
    }
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}
