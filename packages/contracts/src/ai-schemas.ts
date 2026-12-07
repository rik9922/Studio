import { z } from 'zod';

// ============================================================================
// Security-Hardened Optional BYOK AI & Research Connectors (Spec §32 / Stage P3)
// ============================================================================

export const AiProviderIdSchema = z.enum(['ollama', 'groq', 'openrouter', 'jina']);
export type AiProviderId = z.infer<typeof AiProviderIdSchema>;

export const AiConnectorConfigSchema = z.object({
  enabled: z.boolean().default(false),
  activeProvider: AiProviderIdSchema.default('ollama'),
  ollamaBaseUrl: z.string().url().max(512).default('http://localhost:11434'),
  ollamaModel: z.string().trim().min(1).max(160).default('llama3.2'),
  groqModel: z.string().trim().min(1).max(160).default('openai/gpt-oss-120b'),
  groqWhisperModel: z.string().trim().min(1).max(160).default('whisper-large-v3'),
  openrouterModel: z.string().trim().min(1).max(160).default('anthropic/claude-3.5-sonnet'),
  jinaRerankModel: z.string().trim().min(1).max(160).default('jina-reranker-v2-base-multilingual'),
  jinaEmbeddingsModel: z.string().trim().min(1).max(160).default('jina-embeddings-v3'),
  jinaOcrModel: z.string().trim().min(1).max(160).default('jina-ocr-v1'),
});
export type AiConnectorConfig = z.infer<typeof AiConnectorConfigSchema>;

export const AiStatusResultSchema = z.object({
  config: AiConnectorConfigSchema,
  vaultAvailable: z.boolean(),
  configuredKeys: z.object({
    ollama: z.boolean(),
    groq: z.boolean(),
    openrouter: z.boolean(),
    jina: z.boolean(),
  }),
});
export type AiStatusResult = z.infer<typeof AiStatusResultSchema>;

export const AiUpdateConfigPayloadSchema = z
  .object({
    enabled: z.boolean().optional(),
    activeProvider: AiProviderIdSchema.optional(),
    ollamaBaseUrl: z.string().url().max(512).optional(),
    ollamaModel: z.string().trim().min(1).max(160).optional(),
    groqModel: z.string().trim().min(1).max(160).optional(),
    groqWhisperModel: z.string().trim().min(1).max(160).optional(),
    openrouterModel: z.string().trim().min(1).max(160).optional(),
    jinaRerankModel: z.string().trim().min(1).max(160).optional(),
    jinaEmbeddingsModel: z.string().trim().min(1).max(160).optional(),
    jinaOcrModel: z.string().trim().min(1).max(160).optional(),
  })
  .strict();

export const AiSetApiKeyPayloadSchema = z
  .object({
    provider: AiProviderIdSchema,
    apiKey: z.string().trim().min(4).max(512),
  })
  .strict();

export const AiDeleteApiKeyPayloadSchema = z
  .object({
    provider: AiProviderIdSchema,
  })
  .strict();

export const AiSuggestRewritePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128),
    originalText: z.string().min(1).max(8000),
    instruction: z.string().trim().min(1).max(1000),
    provider: AiProviderIdSchema.optional(),
    requestId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const AiTranscribeAudioPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    documentId: z.string().min(1).max(128).optional(),
    audioBase64: z.string().min(16).max(20_000_000),
    fileName: z.string().trim().min(1).max(255).default('voice-note.webm'),
    mimeType: z.string().trim().min(3).max(120).default('audio/webm'),
    requestId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const AiCaptureUrlPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    url: z.string().trim().url().max(2048),
    createResearchSource: z.boolean().default(true),
    requestId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const AiOcrImagePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    assetId: z.string().min(1).max(128),
    requestId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const AiRerankResearchPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    query: z.string().trim().min(1).max(1000),
    requestId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const AiEmbedResearchPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    query: z.string().trim().min(1).max(1000),
    requestId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const AiCancelJobPayloadSchema = z
  .object({
    requestId: z.string().min(1).max(128),
  })
  .strict();
