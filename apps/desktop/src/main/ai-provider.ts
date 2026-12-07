import { StudioError, type AiConnectorConfig, type AiProviderId } from '@ucs/contracts';
import type { AiProviderPort } from '@ucs/domain';
import { scrubSecretsFromText } from '@ucs/persistence-sqlite';

function normalizeSafeError(err: unknown, fallback: string): StudioError {
  if (err instanceof StudioError) return err;
  const raw = err instanceof Error ? err.message : fallback;
  const safeMsg = scrubSecretsFromText(raw);
  return new StudioError('INTERNAL_ERROR', safeMsg || fallback);
}

/**
 * Main-process-only AI & Research HTTP adapter (Spec §32).
 * Renderer retains `connect-src 'none'` and never handles raw provider endpoints or API keys.
 */
export class MainAiProviderAdapter implements AiProviderPort {
  async suggestRewrite(params: {
    provider: AiProviderId;
    config: AiConnectorConfig;
    apiKey: string | null;
    originalText: string;
    instruction: string;
    signal?: AbortSignal;
  }): Promise<{ proposedText: string; model: string }> {
    const { provider, config, apiKey, originalText, instruction, signal } = params;
    const systemPrompt =
      'You are an editorial copyeditor. Rewrite ONLY the provided manuscript passage according to the instruction. Return only the revised passage text with no preamble or commentary.';
    const userPrompt = `Instruction: ${instruction}\n\nPassage:\n${originalText}`;

    try {
      if (provider === 'ollama') {
        const endpoint = new URL('/api/chat', config.ollamaBaseUrl).toString();
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: config.ollamaModel,
            stream: false,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
          signal,
        });
        if (!res.ok) {
          throw new StudioError('INTERNAL_ERROR', `Ollama request failed with HTTP ${res.status}.`);
        }
        const json = (await res.json()) as { message?: { content?: string } };
        const text = json.message?.content?.trim();
        if (!text) {
          throw new StudioError('INTERNAL_ERROR', 'Ollama returned an empty rewrite.');
        }
        return { proposedText: text, model: config.ollamaModel };
      }

      const isGroq = provider === 'groq';
      const url = isGroq
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://openrouter.ai/api/v1/chat/completions';
      const model = isGroq ? config.groqModel : config.openrouterModel;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey ?? ''}`,
      };
      if (!isGroq) {
        headers['X-Title'] = 'Universal Creative Studio';
      }

      const requestBody: Record<string, unknown> = {
        model,
        temperature: 0.35,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      };
      if (isGroq) {
        requestBody['max_tokens'] = 4096;
      }

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody),
        signal,
      });
      if (!res.ok) {
        throw new StudioError(
          'INTERNAL_ERROR',
          `${provider} completion failed with HTTP ${res.status}.`,
        );
      }
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = json.choices?.[0]?.message?.content?.trim();
      if (!text) {
        throw new StudioError('INTERNAL_ERROR', `${provider} returned an empty rewrite.`);
      }
      return { proposedText: text, model };
    } catch (err) {
      throw normalizeSafeError(err, 'AI rewrite request failed.');
    }
  }

  async transcribeAudio(params: {
    config: AiConnectorConfig;
    apiKey: string | null;
    audioBuffer: Buffer;
    fileName: string;
    mimeType: string;
    signal?: AbortSignal;
  }): Promise<{ text: string; model: string }> {
    const { config, apiKey, audioBuffer, fileName, mimeType, signal } = params;
    try {
      const form = new FormData();
      const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType });
      form.append('file', blob, fileName);
      form.append('model', config.groqWhisperModel);

      const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey ?? ''}`,
        },
        body: form,
        signal,
      });
      if (!res.ok) {
        throw new StudioError(
          'INTERNAL_ERROR',
          `Groq Whisper transcription failed with HTTP ${res.status}.`,
        );
      }
      const json = (await res.json()) as { text?: string };
      return { text: (json.text ?? '').trim(), model: config.groqWhisperModel };
    } catch (err) {
      throw normalizeSafeError(err, 'Audio transcription failed.');
    }
  }

  async captureUrl(params: {
    url: string;
    apiKey: string | null;
    signal?: AbortSignal;
  }): Promise<{ title: string; markdown: string }> {
    const { url, apiKey, signal } = params;
    try {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(url.trim());
      } catch {
        throw new StudioError('VALIDATION_ERROR', 'Invalid URL format for Jina Reader capture.');
      }
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new StudioError(
          'VALIDATION_ERROR',
          'Only http:// and https:// URLs are allowed for Jina Reader capture.',
        );
      }
      const safeUrl = parsedUrl.toString();

      const headers: Record<string, string> = {
        Accept: 'text/markdown',
      };
      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }
      const res = await fetch(`https://r.jina.ai/${safeUrl}`, {
        method: 'GET',
        headers,
        signal,
      });
      if (!res.ok) {
        throw new StudioError('INTERNAL_ERROR', `Jina Reader failed with HTTP ${res.status}.`);
      }
      const markdown = (await res.text()).trim();
      if (!markdown) {
        throw new StudioError('INTERNAL_ERROR', 'Jina Reader returned empty Markdown content.');
      }
      const titleMatch = /^Title:\s*(.+)$/m.exec(markdown) ?? /^#\s+(.+)$/m.exec(markdown);
      const title = titleMatch?.[1]?.trim() || parsedUrl.hostname;
      return { title, markdown };
    } catch (err) {
      throw normalizeSafeError(err, 'Jina URL capture failed.');
    }
  }

  async ocrImage(params: {
    config: AiConnectorConfig;
    apiKey: string | null;
    imageBuffer: Buffer;
    mimeType: string;
    signal?: AbortSignal;
  }): Promise<{ markdown: string; model: string }> {
    const { config, apiKey, imageBuffer, mimeType, signal } = params;
    try {
      const dataUrl = `data:${mimeType};base64,${imageBuffer.toString('base64')}`;
      const res = await fetch('https://api.jina.ai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey ?? ''}`,
        },
        body: JSON.stringify({
          model: config.jinaOcrModel,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Extract all text from this image as clean Markdown.' },
                { type: 'image_url', image_url: { url: dataUrl } },
              ],
            },
          ],
        }),
        signal,
      });
      if (!res.ok) {
        throw new StudioError('INTERNAL_ERROR', `Jina OCR failed with HTTP ${res.status}.`);
      }
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const markdown = json.choices?.[0]?.message?.content?.trim() ?? '';
      return { markdown, model: config.jinaOcrModel };
    } catch (err) {
      throw normalizeSafeError(err, 'Jina OCR failed.');
    }
  }

  async rerankDocuments(params: {
    config: AiConnectorConfig;
    apiKey: string | null;
    query: string;
    documents: string[];
    signal?: AbortSignal;
  }): Promise<Array<{ index: number; relevanceScore: number }>> {
    const { config, apiKey, query, documents, signal } = params;
    try {
      const res = await fetch('https://api.jina.ai/v1/rerank', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey ?? ''}`,
        },
        body: JSON.stringify({
          model: config.jinaRerankModel,
          query,
          documents,
          top_n: Math.min(documents.length, 20),
        }),
        signal,
      });
      if (!res.ok) {
        throw new StudioError('INTERNAL_ERROR', `Jina Rerank failed with HTTP ${res.status}.`);
      }
      const json = (await res.json()) as {
        results?: Array<{ index: number; relevance_score: number }>;
      };
      return (json.results ?? []).map((r) => ({
        index: r.index,
        relevanceScore: r.relevance_score,
      }));
    } catch (err) {
      throw normalizeSafeError(err, 'Jina Research Rerank failed.');
    }
  }

  async embedTexts(params: {
    config: AiConnectorConfig;
    apiKey: string | null;
    inputs: string[];
    signal?: AbortSignal;
  }): Promise<{ embeddings: number[][]; model: string }> {
    const { config, apiKey, inputs, signal } = params;
    try {
      const res = await fetch('https://api.jina.ai/v1/embeddings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey ?? ''}`,
        },
        body: JSON.stringify({
          model: config.jinaEmbeddingsModel,
          task: 'retrieval.passage',
          input: inputs,
        }),
        signal,
      });
      if (!res.ok) {
        throw new StudioError('INTERNAL_ERROR', `Jina Embeddings failed with HTTP ${res.status}.`);
      }
      const json = (await res.json()) as {
        data?: Array<{ index: number; embedding: number[] }>;
      };
      const sorted = [...(json.data ?? [])].sort((a, b) => a.index - b.index);
      return {
        embeddings: sorted.map((d) => d.embedding ?? []),
        model: config.jinaEmbeddingsModel,
      };
    } catch (err) {
      throw normalizeSafeError(err, 'Jina Embeddings failed.');
    }
  }
}
