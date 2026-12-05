import fs from 'node:fs';
import path from 'node:path';
import { APP_VERSION, type EnvironmentCheck } from '@ucs/contracts';
import type { EnvironmentProbePort } from '@ucs/domain';

export class NodeEnvironmentProbe implements EnvironmentProbePort {
  private readonly getSqliteVersionFn: () => string;

  constructor(getSqliteVersionFn: () => string) {
    this.getSqliteVersionFn = getSqliteVersionFn;
  }

  async check(workspacePath: string): Promise<EnvironmentCheck> {
    const warnings: string[] = [];
    let storageWritable: boolean;
    let availableDiskBytes: number | null;
    const resolved = path.resolve(workspacePath);

    try {
      fs.mkdirSync(resolved, { recursive: true });
      fs.accessSync(resolved, fs.constants.W_OK);
      storageWritable = true;
    } catch {
      storageWritable = false;
      warnings.push(
        `Default workspace location "${resolved}" is not writable. Select another local folder.`,
      );
    }

    try {
      const targetForStat = fs.existsSync(resolved) ? resolved : path.dirname(resolved);
      const stat = await fs.promises.statfs(targetForStat);
      availableDiskBytes = Number(stat.bavail) * Number(stat.bsize);
      if (availableDiskBytes < 100 * 1024 * 1024) {
        warnings.push('Less than 100 MB of free disk space is available on this volume.');
      }
    } catch {
      availableDiskBytes = null;
    }

    let sqliteVersion = 'unknown';
    try {
      sqliteVersion = this.getSqliteVersionFn();
    } catch {
      warnings.push('Local SQLite runtime check failed.');
    }

    return {
      checkedAt: new Date().toISOString(),
      appVersion: APP_VERSION,
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.versions.node,
      sqliteVersion,
      workspacePath: resolved,
      storageWritable,
      availableDiskBytes,
      offlineReady: storageWritable && sqliteVersion !== 'unknown',
      warnings,
    };
  }
}
