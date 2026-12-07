import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiConnectorConfigSchema } from '@ucs/contracts';
import { MainAiProviderAdapter } from '../../src/main/ai-provider.js';

describe('MainAiProviderAdapter hardening (Spec §32)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects non-http/https schemes and malformed URLs in captureUrl before calling Jina Reader', async () => {
    const adapter = new MainAiProviderAdapter();
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    for (const badUrl of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'ftp://example.com/file',
      'data:text/html,hi',
      'not a valid url',
    ]) {
      await expect(adapter.captureUrl({ url: badUrl, apiKey: null })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    }
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockResolvedValueOnce({
      ok: true,
      text: async () => 'Title: Survey Monograph\n\nClean Markdown body.',
    });
    const res = await adapter.captureUrl({ url: 'https://example.org/survey', apiKey: null });
    expect(res.title).toBe('Survey Monograph');
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://r.jina.ai/https://example.org/survey',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('passes explicit max_tokens: 4096 on Groq reasoning calls', async () => {
    const adapter = new MainAiProviderAdapter();
    const fetchSpy = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'Tighter prose.' } }],
      }),
    });
    vi.stubGlobal('fetch', fetchSpy);

    const config = AiConnectorConfigSchema.parse({ enabled: true, activeProvider: 'groq' });
    const res = await adapter.suggestRewrite({
      provider: 'groq',
      config,
      apiKey: 'gsk_mockOnlyKey12345',
      originalText: 'Original sentence.',
      instruction: 'Tighten.',
    });

    expect(res.proposedText).toBe('Tighter prose.');
    expect(res.model).toBe('openai/gpt-oss-120b');
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const sentBody = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sentBody['max_tokens']).toBe(4096);
  });
});
