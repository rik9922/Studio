import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  APP_VERSION,
  IPC_SCHEMA_VERSION,
  StudioError,
  type AiConnectorConfig,
  type AiProviderId,
} from '@ucs/contracts';
import type { AiProviderPort, DirectoryPickerPort, SecretVaultPort } from '@ucs/domain';
import {
  LocalRedactedLogger,
  SqliteProjectDatabaseFactory,
  SqliteWorkspaceRepository,
  scrubSecretsFromText,
} from '@ucs/persistence-sqlite';
import { FilesystemProjectPackageStore } from '@ucs/project-format';
import { CommandDispatcher } from '../src/dispatcher.js';
import { NodeEnvironmentProbe } from '../src/environment-probe.js';
import { StudioApplicationService } from '../src/studio-service.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

class InMemoryTestVault implements SecretVaultPort {
  private readonly secrets = new Map<AiProviderId, string>();
  constructor(private readonly available = true) {}

  isAvailable(): boolean {
    return this.available;
  }

  hasSecret(provider: AiProviderId): boolean {
    return this.available && this.secrets.has(provider);
  }

  getSecret(provider: AiProviderId): string | null {
    if (!this.available) return null;
    return this.secrets.get(provider) ?? null;
  }

  setSecret(provider: AiProviderId, value: string): void {
    if (!this.available) {
      throw new StudioError('PERMISSION_DENIED', 'Vault encryption unavailable');
    }
    this.secrets.set(provider, value);
  }

  deleteSecret(provider: AiProviderId): boolean {
    return this.secrets.delete(provider);
  }
}

function createHarness(options?: { vaultAvailable?: boolean; aiProvider?: AiProviderPort }) {
  const rootDir = makeTempDir('ucs-p3-ai-');
  const workspaceDir = path.join(rootDir, 'Workspace');
  const logDir = path.join(rootDir, 'logs');
  fs.mkdirSync(workspaceDir, { recursive: true });

  const logger = new LocalRedactedLogger(logDir);
  const workspaceRepo = new SqliteWorkspaceRepository(
    path.join(rootDir, 'workspace.sqlite'),
    workspaceDir,
  );
  const dbFactory = new SqliteProjectDatabaseFactory();
  const packageStore = new FilesystemProjectPackageStore(dbFactory, APP_VERSION);
  const directoryPicker: DirectoryPickerPort = {
    pickDirectory: async () => ({ cancelled: true, path: null }),
  };

  const defaultMockAi: AiProviderPort = {
    async suggestRewrite(params) {
      return {
        proposedText: `Refined: ${params.originalText}`,
        model:
          params.provider === 'groq'
            ? params.config.groqModel
            : params.provider === 'openrouter'
              ? params.config.openrouterModel
              : params.config.ollamaModel,
      };
    },
    async transcribeAudio(params) {
      return {
        text: 'Transcribed audio note about northern cartography.',
        model: params.config.groqWhisperModel,
      };
    },
    async captureUrl(params) {
      return {
        title: 'Mock Captured Monograph',
        markdown: `# Mock Captured Monograph\n\nCaptured from ${params.url}\n\nClean research prose.`,
      };
    },
    async ocrImage(params) {
      return {
        markdown: 'OCR plate inscription: Longitude 14W.',
        model: params.config.jinaOcrModel,
      };
    },
    async rerankDocuments(params) {
      return params.documents.map((_, idx) => ({
        index: idx,
        relevanceScore: 1 / (idx + 1),
      }));
    },
    async embedTexts(params) {
      return {
        model: params.config.jinaEmbeddingsModel,
        embeddings: params.inputs.map((_, idx) => [idx === 0 ? 1 : 0.8 / idx, 0.2]),
      };
    },
  };

  const vault = new InMemoryTestVault(options?.vaultAvailable ?? true);
  const service = new StudioApplicationService({
    workspaceRepo,
    packageStore,
    dbFactory,
    logger,
    directoryPicker,
    environmentProbe: new NodeEnvironmentProbe(() => '3.49.0'),
    secretVault: vault,
    aiProvider: options?.aiProvider ?? defaultMockAi,
  });
  const dispatcher = new CommandDispatcher(service, logger);

  const invoke = async <T>(command: string, payload: Record<string, unknown>): Promise<T> => {
    const res = await dispatcher.dispatch({
      schemaVersion: IPC_SCHEMA_VERSION,
      requestId: `req-${Date.now()}-${Math.random()}`,
      command,
      payload,
    });
    if (!res.ok) {
      throw new StudioError(res.error.code, res.error.message);
    }
    return res.result as T;
  };

  return { rootDir, workspaceDir, logDir, logger, workspaceRepo, service, vault, invoke };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('Stage P3 — Security-Hardened Optional BYOK AI & Research Connectors (Spec §32)', () => {
  it('scrubs gsk_, sk-or-v1-, jina_, sk-, and Bearer tokens from logs and error strings', () => {
    const syntheticGroq = 'gsk_' + 'mockPrefixValue987654';
    const syntheticOr = 'sk-or-v1-' + 'mockOpenRouterValue99';
    const syntheticJina = 'jina_' + 'mockJinaValue888777';
    const syntheticSk = 'sk-' + 'mockGenericKey12345';
    const sample = `Auth header Bearer ${syntheticGroq}; alt=${syntheticOr}; jina=${syntheticJina}; sk=${syntheticSk}; prefixed=foo_${syntheticGroq}`;

    const scrubbed = scrubSecretsFromText(sample);
    expect(scrubbed).not.toContain(syntheticGroq);
    expect(scrubbed).not.toContain(syntheticOr);
    expect(scrubbed).not.toContain(syntheticJina);
    expect(scrubbed).not.toContain(syntheticSk);
    expect(scrubbed).toContain('[REDACTED:GROQ_KEY]');
    expect(scrubbed).toContain('[REDACTED:OPENROUTER_KEY]');
    expect(scrubbed).toContain('[REDACTED:JINA_KEY]');
    expect(scrubbed).toContain('[REDACTED:API_KEY]');

    const { logDir, logger, service, workspaceRepo } = createHarness();
    try {
      logger.error('ai.request_failed', {
        detail: `Failed calling provider with ${syntheticGroq} and Bearer ${syntheticJina}`,
        apiKey: syntheticOr,
        key: 'ollama-raw-key-123',
        'x-api-key': 'raw-x-api-key',
        messages: [{ role: 'user', content: 'sensitive prose' }],
      });
      const logContent = fs.readFileSync(path.join(logDir, 'studio.log.jsonl'), 'utf8');
      expect(logContent).not.toContain(syntheticGroq);
      expect(logContent).not.toContain(syntheticOr);
      expect(logContent).not.toContain(syntheticJina);
      expect(logContent).not.toContain('ollama-raw-key-123');
      expect(logContent).not.toContain('raw-x-api-key');
      expect(logContent).not.toContain('sensitive prose');
      expect(logContent).toContain('[REDACTED]');
    } finally {
      void service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('keeps AI connectors disabled by default and refuses plaintext key storage when vault is unavailable', async () => {
    const { workspaceDir, service, workspaceRepo, invoke } = createHarness({
      vaultAvailable: false,
    });
    try {
      const created = await invoke<{
        manifest: { projectId: string };
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'Offline Default Check',
        projectType: 'book',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;
      const docId = created.documents[0]!.id;

      const status = await invoke<{
        config: AiConnectorConfig;
        vaultAvailable: boolean;
        configuredKeys: Record<AiProviderId, boolean>;
      }>('ai.getStatus', {});
      expect(status.config.enabled).toBe(false);
      expect(status.vaultAvailable).toBe(false);

      await expect(
        invoke('ai.setApiKey', {
          provider: 'groq',
          apiKey: 'gsk_' + 'syntheticKeyShouldReject',
        }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      await expect(
        invoke('ai.suggestRewrite', {
          projectId,
          documentId: docId,
          originalText: 'Original sentence.',
          instruction: 'Make tighter.',
        }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });

  it('executes passage-scoped AI suggestions as non-destructive diffs, Jina URL capture to SHA-256 asset, audio transcription, OCR, rerank, and AbortController cancellation', async () => {
    let abortObserved = false;
    const { rootDir, workspaceDir, service, workspaceRepo, invoke } = createHarness({
      vaultAvailable: true,
      aiProvider: {
        async suggestRewrite(params) {
          if (params.instruction === 'WAIT_ABORT') {
            return await new Promise((_, reject) => {
              params.signal?.addEventListener('abort', () => {
                abortObserved = true;
                reject(new StudioError('INTERNAL_ERROR', 'Cancelled by user'));
              });
            });
          }
          return {
            proposedText: `Crisper: ${params.originalText}`,
            model: params.config.groqModel,
          };
        },
        async transcribeAudio(params) {
          return { text: 'Voice memo transcript.', model: params.config.groqWhisperModel };
        },
        async captureUrl(params) {
          return {
            title: 'Cartographic Survey Notes',
            markdown: `# Cartographic Survey Notes\n\nSource: ${params.url}\n\nParagraph text.`,
          };
        },
        async ocrImage(params) {
          return { markdown: 'Compass Bearing 042 deg', model: params.config.jinaOcrModel };
        },
        async rerankDocuments(params) {
          return params.documents.map((_, i) => ({ index: i, relevanceScore: 0.9 - i * 0.2 }));
        },
        async embedTexts(params) {
          return {
            model: params.config.jinaEmbeddingsModel,
            embeddings: params.inputs.map((_, i) => (i === 0 ? [1, 0] : [0.95 / i, 0.1])),
          };
        },
      },
    });

    try {
      const created = await invoke<{
        manifest: { projectId: string };
        documents: Array<{ id: string }>;
      }>('project.create', {
        title: 'AI Assisted Monograph',
        projectType: 'book',
        parentDirectory: workspaceDir,
      });
      const projectId = created.manifest.projectId;
      const docId = created.documents[0]!.id;

      await invoke('document.saveContent', {
        projectId,
        documentId: docId,
        document: {
          schemaVersion: 1,
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'The misty harbor opened before dawn.' }],
            },
          ],
        },
      });

      // Enable AI connectors + store encrypted synthetic keys
      await invoke('ai.updateConfig', { enabled: true, activeProvider: 'groq' });
      const groqDummy = 'gsk_' + 'testOnlyKey123456';
      const jinaDummy = 'jina_' + 'testOnlyKey123456';
      await invoke('ai.setApiKey', { provider: 'groq', apiKey: groqDummy });
      const afterKey = await invoke('ai.setApiKey', { provider: 'jina', apiKey: jinaDummy });

      // Raw keys NEVER appear in ai.getStatus or workspace DB
      expect(JSON.stringify(afterKey)).not.toContain(groqDummy);
      expect(JSON.stringify(afterKey)).not.toContain(jinaDummy);
      const wsRaw = fs.readFileSync(path.join(rootDir, 'workspace.sqlite')).toString('latin1');
      expect(wsRaw).not.toContain(groqDummy);
      expect(wsRaw).not.toContain(jinaDummy);

      // 1. Passage-scoped rewrite creates ReviewSuggestion diff without altering manuscript
      const rewrite = await invoke<{
        suggestion: { id: string; originalText: string; proposedText: string; status: string };
        model: string;
        provider: AiProviderId;
      }>('ai.suggestRewrite', {
        projectId,
        documentId: docId,
        originalText: 'The misty harbor opened before dawn.',
        instruction: 'Sharpen imagery.',
      });
      expect(rewrite.provider).toBe('groq');
      expect(rewrite.model).toBe('openai/gpt-oss-120b');
      expect(rewrite.suggestion.status).toBe('open');
      expect(rewrite.suggestion.proposedText).toBe('Crisper: The misty harbor opened before dawn.');

      // Manuscript remains unchanged until explicitly accepted
      const docBeforeAccept = await invoke<{ document: unknown }>('document.getContent', {
        projectId,
        documentId: docId,
      });
      expect(JSON.stringify(docBeforeAccept.document)).not.toContain('Crisper:');

      // 2. Jina URL capture -> SHA-256 Markdown asset + web ResearchSource
      const captured = await invoke<{
        asset: { id: string; mimeType: string; sha256: string };
        source?: { id: string; sourceType: string; assetId: string | null };
      }>('ai.captureUrl', {
        projectId,
        url: 'https://example.org/survey-notes',
        createResearchSource: true,
      });
      expect(captured.asset.mimeType).toBe('text/markdown');
      expect(captured.asset.sha256).toHaveLength(64);
      expect(captured.source?.assetId).toBe(captured.asset.id);

      // 3. Groq Whisper audio transcription
      const transcript = await invoke<{ text: string; model: string }>('ai.transcribeAudio', {
        projectId,
        audioBase64: Buffer.from('FAKE_WEBM_AUDIO_BYTES').toString('base64'),
        fileName: 'memo.webm',
        mimeType: 'audio/webm',
      });
      expect(transcript.model).toBe('whisper-large-v3');
      expect(transcript.text).toBe('Voice memo transcript.');

      // 4. Jina OCR + Research Rerank
      const pngPath = path.join(rootDir, 'plate.png');
      fs.writeFileSync(
        pngPath,
        Buffer.from(
          '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
          'hex',
        ),
      );
      const imgAsset = await invoke<{ id: string }>('asset.import', {
        projectId,
        sourcePath: pngPath,
      });
      const ocr = await invoke<{ markdown: string; model: string }>('ai.ocrImage', {
        projectId,
        assetId: imgAsset.id,
      });
      expect(ocr.model).toBe('jina-ocr-v1');
      expect(ocr.markdown).toContain('Compass Bearing');

      const ranked = await invoke<{
        results: Array<{ sourceId: string; title: string; score: number }>;
      }>('ai.rerankResearch', {
        projectId,
        query: 'cartography survey',
      });
      expect(ranked.results).toHaveLength(1);
      expect(ranked.results[0]!.title).toBe('Cartographic Survey Notes');

      // 4b. Jina Embeddings semantic search
      const embedded = await invoke<{
        model: string;
        results: Array<{ sourceId: string; title: string; score: number }>;
      }>('ai.embedResearch', {
        projectId,
        query: 'cartography survey',
      });
      expect(embedded.model).toBe('jina-embeddings-v3');
      expect(embedded.results).toHaveLength(1);
      expect(embedded.results[0]!.score).toBeGreaterThan(0.9);

      // 4c. Reject jina cleanly if passed as rewrite provider
      await expect(
        invoke('ai.suggestRewrite', {
          projectId,
          documentId: docId,
          originalText: 'The misty harbor opened before dawn.',
          instruction: 'Tighten.',
          provider: 'jina',
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

      // 5. AbortController job cancellation
      const pendingPromise = invoke('ai.suggestRewrite', {
        projectId,
        documentId: docId,
        originalText: 'The misty harbor opened before dawn.',
        instruction: 'WAIT_ABORT',
        requestId: 'job-abort-test',
      });
      await new Promise((r) => setTimeout(r, 20));
      const cancelRes = await invoke<{ cancelled: boolean }>('ai.cancelJob', {
        requestId: 'job-abort-test',
      });
      expect(cancelRes.cancelled).toBe(true);
      await expect(pendingPromise).rejects.toBeTruthy();
      expect(abortObserved).toBe(true);
    } finally {
      await service.closeAllProjects();
      workspaceRepo.close();
    }
  });
});
