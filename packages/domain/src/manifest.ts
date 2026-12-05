import {
  APP_NAME,
  APP_VERSION,
  PROJECT_DB_SCHEMA_VERSION,
  PROJECT_FORMAT_NAME,
  PROJECT_FORMAT_VERSION,
  StudioError,
  type CompatibilityMode,
  type ProjectManifest,
  type ProjectType,
  type WorkspaceLayout,
} from '@ucs/contracts';

export interface ParsedSemVer {
  major: number;
  minor: number;
  patch: number;
}

export function parseSemVer(version: string): ParsedSemVer {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!match) {
    throw new StudioError('SCHEMA_UNSUPPORTED', `Invalid semantic version "${version}".`);
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

export function compareSemVer(a: string, b: string): number {
  const va = parseSemVer(a);
  const vb = parseSemVer(b);
  if (va.major !== vb.major) return va.major - vb.major;
  if (va.minor !== vb.minor) return va.minor - vb.minor;
  return va.patch - vb.patch;
}

export interface CompatibilityEvaluation {
  mode: CompatibilityMode;
  warnings: string[];
  reason?: string;
}

/**
 * Evaluates manifest compatibility according to Spec §5.2 and §37.3:
 * - Reject unknown major `formatVersion`
 * - Reject unsupported database schema versions exceeding what this app can safely read
 * - Offer read-only inspection if `minimumReaderVersion > currentAppVersion` or newer minor format version with unknown features
 * - Permit compatible minor additions
 */
export function evaluateManifestCompatibility(
  manifest: ProjectManifest,
  currentAppVersion: string = APP_VERSION,
  supportedFormatVersion: string = PROJECT_FORMAT_VERSION,
  supportedDbSchemaVersion: number = PROJECT_DB_SCHEMA_VERSION,
): CompatibilityEvaluation {
  const warnings: string[] = [];

  if (manifest.format !== PROJECT_FORMAT_NAME) {
    return {
      mode: 'unsupported',
      warnings,
      reason: `Unsupported project format "${String(manifest.format)}".`,
    };
  }

  let manifestFormat: ParsedSemVer;
  let supportedFormat: ParsedSemVer;
  try {
    manifestFormat = parseSemVer(manifest.formatVersion);
    supportedFormat = parseSemVer(supportedFormatVersion);
  } catch {
    return {
      mode: 'unsupported',
      warnings,
      reason: `Unparseable formatVersion "${manifest.formatVersion}".`,
    };
  }

  if (manifestFormat.major !== supportedFormat.major) {
    return {
      mode: 'unsupported',
      warnings,
      reason: `Project format major version ${manifest.formatVersion} is incompatible with supported format ${supportedFormatVersion}.`,
    };
  }

  if (
    manifest.database.schemaVersion > supportedDbSchemaVersion ||
    manifest.schemaVersion > supportedDbSchemaVersion
  ) {
    return {
      mode: 'read-only',
      warnings: [
        `Project database schema v${Math.max(manifest.database.schemaVersion, manifest.schemaVersion)} is newer than supported v${supportedDbSchemaVersion}. Opened read-only to prevent unsafe writes.`,
      ],
      reason: 'Database schema is newer than this application version.',
    };
  }

  if (compareSemVer(manifest.minimumReaderVersion, currentAppVersion) > 0) {
    return {
      mode: 'read-only',
      warnings: [
        `Project requires application v${manifest.minimumReaderVersion} or newer for writes (running v${currentAppVersion}). Opened in read-only mode.`,
      ],
      reason: 'minimumReaderVersion exceeds current application version.',
    };
  }

  if (manifestFormat.minor > supportedFormat.minor) {
    warnings.push(
      `Project uses newer minor format v${manifest.formatVersion}; unrecognized optional fields will be preserved.`,
    );
  }

  return { mode: 'read-write', warnings };
}

export interface CreateManifestParams {
  projectId: string;
  title: string;
  subtitle?: string;
  author?: string;
  language: string;
  description?: string;
  projectType: ProjectType;
  intendedOutput?: string;
  nowIso: string;
  appVersion?: string;
  features?: string[];
}

export function createInitialManifest(params: CreateManifestParams): ProjectManifest {
  const appVersion = params.appVersion ?? APP_VERSION;
  return {
    format: PROJECT_FORMAT_NAME,
    formatVersion: PROJECT_FORMAT_VERSION,
    minimumReaderVersion: appVersion,
    createdByVersion: appVersion,
    lastSavedByVersion: appVersion,
    schemaVersion: PROJECT_DB_SCHEMA_VERSION,
    projectId: params.projectId,
    title: params.title.trim(),
    ...(params.subtitle?.trim() ? { subtitle: params.subtitle.trim() } : {}),
    ...(params.author?.trim() ? { author: params.author.trim() } : {}),
    language: params.language.trim() || 'en',
    ...(params.description?.trim() ? { description: params.description.trim() } : {}),
    projectType: params.projectType,
    ...(params.intendedOutput?.trim() ? { intendedOutput: params.intendedOutput.trim() } : {}),
    archived: false,
    createdAt: params.nowIso,
    updatedAt: params.nowIso,
    application: {
      name: APP_NAME,
      version: appVersion,
    },
    database: {
      path: 'database/project.sqlite',
      schemaVersion: PROJECT_DB_SCHEMA_VERSION,
    },
    assetStore: {
      path: 'assets/sha256',
      algorithm: 'sha256',
    },
    features: params.features ?? ['structured-documents', 'sqlite-wal', 'fts5'],
  };
}

export function createDefaultWorkspaceLayout(): WorkspaceLayout {
  return {
    leftPanelOpen: true,
    leftPanelWidth: 260,
    rightPanelOpen: true,
    rightPanelWidth: 290,
    focusMode: false,
    activeNavSection: 'documents',
    openTabIds: [],
    activeTabId: null,
  };
}

const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

/**
 * Produces a cross-platform (macOS + Windows) safe folder name for a portable project package.
 */
export function sanitizeProjectDirectoryName(title: string): string {
  const withoutControls = Array.from(title.trim())
    .filter((ch) => ch.charCodeAt(0) >= 0x20)
    .join('');
  const cleaned = withoutControls
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/\s+/g, '-')
    .replace(/^\.+/g, '')
    .slice(0, 80)
    .replace(/[. -]+$/g, '')
    .replace(/^-+/g, '');

  if (!cleaned) {
    return 'untitled-project';
  }

  const dotIndex = cleaned.indexOf('.');
  const baseSegment = dotIndex === -1 ? cleaned : cleaned.slice(0, dotIndex);
  if (WINDOWS_RESERVED_NAMES.has(baseSegment.toUpperCase())) {
    const safeBase = `${baseSegment}-project`;
    const candidate = dotIndex === -1 ? safeBase : `${safeBase}${cleaned.slice(dotIndex)}`;
    return candidate.slice(0, 80).replace(/[. -]+$/g, '');
  }

  return cleaned;
}
