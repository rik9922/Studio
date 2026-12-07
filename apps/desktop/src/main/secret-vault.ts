import fs from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';
import { StudioError, type AiProviderId } from '@ucs/contracts';
import type { SecretVaultPort } from '@ucs/domain';

type EncryptedStoreMap = Partial<Record<AiProviderId, string>>;

/**
 * OS keychain-backed BYOK secret vault using Electron's `safeStorage` (Spec §32 / §9.1).
 * Never stores plaintext API keys in SQLite or JSON and refuses writes when OS encryption is unavailable.
 */
export class ElectronSecretVault implements SecretVaultPort {
  private readonly vaultFilePath: string;

  constructor(vaultFilePath: string) {
    this.vaultFilePath = vaultFilePath;
  }

  isAvailable(): boolean {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  private readRawMap(): EncryptedStoreMap {
    if (!fs.existsSync(this.vaultFilePath)) {
      return {};
    }
    try {
      const raw = fs.readFileSync(this.vaultFilePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {};
      }
      return parsed as EncryptedStoreMap;
    } catch {
      return {};
    }
  }

  private writeRawMap(map: EncryptedStoreMap): void {
    fs.mkdirSync(path.dirname(this.vaultFilePath), { recursive: true, mode: 0o700 });
    const tmp = `${this.vaultFilePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(map, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.vaultFilePath);
  }

  hasSecret(provider: AiProviderId): boolean {
    if (!this.isAvailable()) return false;
    const map = this.readRawMap();
    return typeof map[provider] === 'string' && map[provider]!.length > 0;
  }

  getSecret(provider: AiProviderId): string | null {
    if (!this.isAvailable()) return null;
    const map = this.readRawMap();
    const cipherB64 = map[provider];
    if (!cipherB64) return null;
    try {
      const decrypted = safeStorage.decryptString(Buffer.from(cipherB64, 'base64'));
      return decrypted.trim() || null;
    } catch {
      return null;
    }
  }

  setSecret(provider: AiProviderId, value: string): void {
    if (!this.isAvailable()) {
      throw new StudioError(
        'PERMISSION_DENIED',
        'OS keychain encryption (safeStorage) is unavailable; plaintext API key storage is disabled.',
      );
    }
    const trimmed = value.trim();
    if (!trimmed) {
      throw new StudioError('VALIDATION_ERROR', 'API key cannot be empty.');
    }
    const encrypted = safeStorage.encryptString(trimmed).toString('base64');
    const map = this.readRawMap();
    map[provider] = encrypted;
    this.writeRawMap(map);
  }

  deleteSecret(provider: AiProviderId): boolean {
    const map = this.readRawMap();
    if (!(provider in map)) return false;
    delete map[provider];
    this.writeRawMap(map);
    return true;
  }
}
