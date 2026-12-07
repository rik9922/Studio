import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { APP_VERSION, type DiagnosticsSummary } from '@ucs/contracts';
import type { LoggerPort } from '@ucs/domain';

const REDACTED_KEYS = new Set([
  'content',
  'body',
  'text',
  'manuscript',
  'title',
  'subtitle',
  'author',
  'description',
  'path',
  'packagepath',
  'projectpath',
  'parentdirectory',
  'filepath',
  'directory',
  'sourcename',
  'assetname',
  'originalname',
  'email',
  'username',
  'user',
  'password',
  'secret',
  'token',
  'authorization',
  'apikey',
  'api_key',
  'secretvalue',
  'bearer',
  'authheader',
  'prompt',
  'messages',
  'key',
  'x-api-key',
  'originaltext',
  'proposedtext',
  'cookie',
]);

const SECRET_REGEX_PATTERNS: ReadonlyArray<{ pattern: RegExp; replacement: string }> = [
  {
    pattern: /(?<![A-Za-z0-9])sk-or-v1-[A-Za-z0-9_-]{6,}(?![A-Za-z0-9_-])/g,
    replacement: '[REDACTED:OPENROUTER_KEY]',
  },
  {
    pattern: /(?<![A-Za-z0-9])gsk_[A-Za-z0-9_-]{6,}(?![A-Za-z0-9_-])/g,
    replacement: '[REDACTED:GROQ_KEY]',
  },
  {
    pattern: /(?<![A-Za-z0-9])jina_[A-Za-z0-9_-]{6,}(?![A-Za-z0-9_-])/g,
    replacement: '[REDACTED:JINA_KEY]',
  },
  {
    pattern: /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{6,}(?![A-Za-z0-9_-])/g,
    replacement: '[REDACTED:API_KEY]',
  },
  { pattern: /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, replacement: '$1[REDACTED]' },
  { pattern: /\b(x-api-key\s*[:=]\s*)\S+/gi, replacement: '$1[REDACTED]' },
];

export function scrubSecretsFromText(raw: string): string {
  let out = raw;
  for (const { pattern, replacement } of SECRET_REGEX_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function redactStringPath(raw: string): string {
  const scrubbed = scrubSecretsFromText(raw);
  const home = os.homedir();
  if (home && scrubbed.startsWith(home)) {
    return `<HOME>${scrubbed.slice(home.length)}`;
  }
  return scrubbed;
}

function redactValue(value: unknown): unknown {
  if (typeof value === 'string') {
    const sanitized = redactStringPath(value);
    if (sanitized.length > 256) {
      return `${sanitized.slice(0, 64)}…[TRUNCATED]`;
    }
    return sanitized;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item));
  }
  if (value && typeof value === 'object') {
    return redactMeta(value as Record<string, unknown>);
  }
  return value;
}

function redactMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      safe[key] = '[REDACTED]';
    } else {
      safe[key] = redactValue(value);
    }
  }
  return safe;
}

interface LogRecord {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  event: string;
  correlationId?: string;
  meta?: Record<string, unknown>;
}

/**
 * Local-only structured diagnostics logger (Spec §9.4, ADR-013).
 * Never transmits network telemetry and redacts secrets / manuscript content.
 */
export class LocalRedactedLogger implements LoggerPort {
  private readonly logDirectory: string;
  private readonly logFilePath: string;
  private readonly ringBuffer: LogRecord[] = [];
  private readonly maxBuffer = 100;

  constructor(logDirectory: string) {
    this.logDirectory = logDirectory;
    fs.mkdirSync(logDirectory, { recursive: true });
    this.logFilePath = path.join(logDirectory, 'studio.log.jsonl');
  }

  private write(
    level: 'info' | 'warn' | 'error',
    event: string,
    meta?: Record<string, unknown>,
  ): void {
    const safeMeta = redactMeta(meta);
    const correlationId =
      typeof safeMeta?.['correlationId'] === 'string' ? safeMeta['correlationId'] : undefined;
    const record: LogRecord = {
      timestamp: new Date().toISOString(),
      level,
      event,
      ...(correlationId ? { correlationId } : {}),
      ...(safeMeta ? { meta: safeMeta } : {}),
    };

    this.ringBuffer.push(record);
    if (this.ringBuffer.length > this.maxBuffer) {
      this.ringBuffer.shift();
    }

    try {
      fs.appendFileSync(this.logFilePath, `${JSON.stringify(record)}\n`, { encoding: 'utf8' });
    } catch {
      // Never crash application flow if diagnostics log file is temporarily unwritable.
    }
  }

  info(event: string, meta?: Record<string, unknown>): void {
    this.write('info', event, meta);
  }

  warn(event: string, meta?: Record<string, unknown>): void {
    this.write('warn', event, meta);
  }

  error(event: string, meta?: Record<string, unknown>): void {
    this.write('error', event, meta);
  }

  getDiagnosticsSummary(): DiagnosticsSummary {
    return {
      generatedAt: new Date().toISOString(),
      appVersion: APP_VERSION,
      platform: process.platform,
      arch: process.arch,
      logDirectory: redactStringPath(this.logDirectory),
      recentEvents: this.ringBuffer.slice(-25).map((r) => ({
        timestamp: r.timestamp,
        level: r.level,
        event: r.event,
        ...(r.correlationId ? { correlationId: r.correlationId } : {}),
      })),
    };
  }
}
