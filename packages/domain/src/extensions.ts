import {
  ExtensionManifestSchema,
  type ExtensionManifest,
  type ExtensionRiskLevel,
} from '@ucs/contracts';

export const SUPPORTED_EXTENSION_API_VERSION = '1.0';

function isSafeRelativeEntryPoint(entryPoint: string): boolean {
  const trimmed = entryPoint.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('\\')) return false;
  if (/^[A-Za-z]:/.test(trimmed)) return false;
  if (trimmed.includes('\0')) return false;
  const parts = trimmed.split(/[/\\]/);
  return parts.every((part) => part !== '..' && part !== '.');
}

export function classifyExtensionRisk(manifest: ExtensionManifest): ExtensionRiskLevel {
  if (manifest.permissions.includes('network-sync')) {
    return 'high';
  }
  if (
    manifest.permissions.includes('write-annotations') ||
    manifest.permissions.includes('export-format')
  ) {
    return 'medium';
  }
  return 'low';
}

export function validateExtensionManifest(
  raw: unknown,
  supportedApiVersion: string = SUPPORTED_EXTENSION_API_VERSION,
): {
  valid: boolean;
  manifest: ExtensionManifest | null;
  riskLevel: ExtensionRiskLevel;
  errors: string[];
  warnings: string[];
} {
  const parsed = ExtensionManifestSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      valid: false,
      manifest: null,
      riskLevel: 'high',
      errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'manifest'}: ${i.message}`),
      warnings: [],
    };
  }

  const manifest = parsed.data;
  const errors: string[] = [];
  const warnings: string[] = [];

  if (manifest.apiVersion !== supportedApiVersion) {
    errors.push(
      `Extension requires apiVersion "${manifest.apiVersion}", but studio supports "${supportedApiVersion}".`,
    );
  }

  if (!isSafeRelativeEntryPoint(manifest.entryPoint)) {
    errors.push('Extension entryPoint must be a clean relative path inside the plugin folder.');
  }

  const riskLevel = classifyExtensionRisk(manifest);
  if (riskLevel === 'high') {
    warnings.push(
      'Requests network-sync capability: review source provenance carefully before enabling.',
    );
  }

  return {
    valid: errors.length === 0,
    manifest,
    riskLevel,
    errors,
    warnings,
  };
}
