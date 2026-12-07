import React, { useCallback, useEffect, useState } from 'react';
import type {
  AiProviderId,
  AiStatusResult,
  DiagnosticsSummary,
  ThemePreference,
} from '@ucs/contracts';
import { Badge, Banner, Button, resolveTheme, ThemeSelector } from '@ucs/design-system';
import { useSystemTheme } from '../hooks/useSystemTheme.js';
import { invokeCommand } from '../ipc-client.js';
import { useStudioStore } from '../store/useStudioStore.js';
import { GlobalBanners } from './GlobalBanners.js';

export function PreferencesView(): React.ReactElement {
  const preferences = useStudioStore((s) => s.preferences);
  const previousView = useStudioStore((s) => s.previousView);
  const activeProject = useStudioStore((s) => s.activeProject);
  const setView = useStudioStore((s) => s.setView);
  const updatePreferences = useStudioStore((s) => s.updatePreferences);
  const resetSetup = useStudioStore((s) => s.resetSetup);
  const resetLayout = useStudioStore((s) => s.resetLayout);
  const setTourOpen = useStudioStore((s) => s.setTourOpen);

  const [workspacePath, setWorkspacePath] = useState(preferences?.defaultWorkspacePath ?? '');
  const [diagnostics, setDiagnostics] = useState<DiagnosticsSummary | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatusResult | null>(null);
  const [keyProvider, setKeyProvider] = useState<AiProviderId>('groq');
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [aiMsg, setAiMsg] = useState<{ tone: 'info' | 'success' | 'danger'; text: string } | null>(
    null,
  );
  const systemTheme = useSystemTheme();
  const currentTheme: ThemePreference = preferences?.theme ?? 'dark';
  const resolvedTheme = resolveTheme(currentTheme, systemTheme);

  const loadAiStatus = useCallback(async () => {
    try {
      const status = await invokeCommand('ai.getStatus', {});
      setAiStatus(status);
    } catch {
      setAiStatus(null);
    }
  }, []);

  useEffect(() => {
    setWorkspacePath(preferences?.defaultWorkspacePath ?? '');
  }, [preferences?.defaultWorkspacePath]);

  useEffect(() => {
    void invokeCommand('diagnostics.getSummary', {})
      .then(setDiagnostics)
      .catch(() => setDiagnostics(null));
    void loadAiStatus();
  }, [loadAiStatus]);

  const handleBrowse = async () => {
    const picked = await invokeCommand('workspace.pickDirectory', {
      title: 'Select Default Workspace Location',
      defaultPath: workspacePath || undefined,
    });
    if (!picked.cancelled && picked.path) {
      setWorkspacePath(picked.path);
      await updatePreferences({ defaultWorkspacePath: picked.path });
    }
  };

  const handleBack = () => {
    setView(activeProject ? 'workspace' : previousView === 'welcome' ? 'welcome' : 'home');
  };

  return (
    <div className="studio-view-frame">
      <header className="studio-topbar" aria-label="Preferences Titlebar">
        <div className="studio-topbar__left">
          <Button size="sm" variant="ghost" onClick={handleBack} data-testid="preferences-back-btn">
            ← Back
          </Button>
          <span className="studio-topbar__brand">Preferences</span>
        </div>
        <div className="studio-topbar__right">
          <Badge tone="neutral">Local Offline</Badge>
        </div>
      </header>

      <GlobalBanners />

      <main className="studio-page" aria-label="Preferences">
        <div className="studio-page__container" data-testid="preferences-view">
          <header>
            <h1 className="studio-hero__title">Preferences</h1>
            <p className="studio-hero__lead">
              Workspace storage, accessibility defaults, and local redacted diagnostics.
            </p>
          </header>

          <section className="studio-card" aria-labelledby="pref-storage-heading">
            <h2 id="pref-storage-heading" className="studio-card__title">
              Storage & First-Launch Setup
            </h2>
            <div className="studio-stack">
              <div className="ucs-field">
                <label htmlFor="pref-workspace-path" className="ucs-field__label">
                  Default Workspace Folder
                </label>
                <div className="studio-row">
                  <input
                    id="pref-workspace-path"
                    className="ucs-input"
                    style={{ flex: 1 }}
                    value={workspacePath}
                    onChange={(e) => setWorkspacePath(e.target.value)}
                  />
                  <Button onClick={handleBrowse}>Browse…</Button>
                  <Button
                    variant="primary"
                    disabled={!workspacePath.trim()}
                    onClick={() => {
                      const trimmed = workspacePath.trim();
                      if (!trimmed) return;
                      void updatePreferences({ defaultWorkspacePath: trimmed });
                    }}
                  >
                    Save Path
                  </Button>
                </div>
              </div>

              <div className="studio-row">
                <Button onClick={() => setTourOpen(true)}>Replay Guided Tour</Button>
                <Button onClick={() => void resetLayout()}>Reset Workspace Layout</Button>
                <Button
                  variant="ghost"
                  onClick={() => void resetSetup()}
                  data-testid="preferences-reset-setup-btn"
                >
                  Reset First-Launch Welcome
                </Button>
              </div>
            </div>
          </section>

          <section className="studio-card" aria-labelledby="pref-a11y-heading">
            <h2 id="pref-a11y-heading" className="studio-card__title">
              Appearance & Accessibility
            </h2>
            <p className="studio-card__subtitle">
              Showcase Violet (Dark) is the primary default. Switch between Light, Dark, or System
              appearance, and enable high-contrast or reduced-motion modes — all changes apply
              immediately and persist locally.
            </p>
            <div className="studio-stack">
              <div className="ucs-field">
                <span id="pref-theme-label" className="ucs-field__label">
                  Studio Theme
                </span>
                <div className="studio-row">
                  <ThemeSelector
                    value={currentTheme}
                    ariaLabelledBy="pref-theme-label"
                    onChange={(theme) => void updatePreferences({ theme })}
                  />
                  {currentTheme === 'system' ? (
                    <Badge tone="info" title="Follows operating system appearance">
                      Following OS ({resolvedTheme === 'dark' ? 'Dark' : 'Light'})
                    </Badge>
                  ) : null}
                </div>
                <span className="ucs-field__hint">
                  Daylight Studio (Light), Dark, and High Contrast are available for visual comfort
                  and accessibility.
                </span>
              </div>
              <label className="studio-row" style={{ gap: '8px' }}>
                <input
                  type="checkbox"
                  data-testid="pref-high-contrast-toggle"
                  checked={preferences?.highContrast ?? false}
                  onChange={(e) => void updatePreferences({ highContrast: e.target.checked })}
                />
                <span>Enable High-Contrast Interface Borders & Text</span>
              </label>
              <label className="studio-row" style={{ gap: '8px' }}>
                <input
                  type="checkbox"
                  data-testid="pref-reduced-motion-toggle"
                  checked={preferences?.reducedMotion ?? false}
                  onChange={(e) => void updatePreferences({ reducedMotion: e.target.checked })}
                />
                <span>Force Reduced Motion (instant transitions)</span>
              </label>
            </div>
          </section>

          <section className="studio-card" aria-labelledby="pref-privacy-heading">
            <h2 id="pref-privacy-heading" className="studio-card__title">
              Privacy & Local Diagnostics
            </h2>
            <p className="studio-card__subtitle">
              Zero telemetry, zero background network calls, and zero cloud accounts. Local
              diagnostic logs automatically redact manuscript content and sensitive fields.
            </p>
            {diagnostics ? (
              <dl className="kv-list">
                <div className="kv-row">
                  <dt>Local Log Directory</dt>
                  <dd className="studio-mono">{diagnostics.logDirectory}</dd>
                </div>
                <div className="kv-row">
                  <dt>Recent Redacted Events ({diagnostics.recentEvents.length})</dt>
                  <dd>
                    {diagnostics.recentEvents.length === 0 ? (
                      'No diagnostic events recorded yet.'
                    ) : (
                      <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                        {diagnostics.recentEvents.slice(-6).map((evt, i) => (
                          <li key={`${evt.timestamp}-${i}`} className="studio-mono">
                            [{evt.level}] {evt.event}
                          </li>
                        ))}
                      </ul>
                    )}
                  </dd>
                </div>
              </dl>
            ) : null}
          </section>

          <section
            className="studio-card"
            aria-labelledby="pref-ai-heading"
            data-testid="pref-ai-connectors"
          >
            <div className="studio-row studio-row--between">
              <div>
                <h2 id="pref-ai-heading" className="studio-card__title">
                  Optional BYOK AI &amp; Research Connectors
                </h2>
                <p className="studio-card__subtitle">
                  Disabled by default. Keys are encrypted via OS keychain (
                  <code>electron.safeStorage</code>) and never written in plaintext or emitted in
                  logs.
                </p>
              </div>
              <Badge tone={aiStatus?.config.enabled ? 'warning' : 'neutral'}>
                {aiStatus?.config.enabled ? 'Enabled (Explicit Only)' : 'Disabled (Offline)'}
              </Badge>
            </div>

            {aiMsg ? <Banner tone={aiMsg.tone}>{aiMsg.text}</Banner> : null}

            {aiStatus ? (
              <div className="studio-stack" style={{ gap: '10px', marginTop: '8px' }}>
                <label className="studio-row" style={{ gap: '8px' }}>
                  <input
                    type="checkbox"
                    data-testid="pref-ai-enabled-toggle"
                    checked={aiStatus.config.enabled}
                    onChange={(e) => {
                      const nextEnabled = e.target.checked;
                      setAiStatus((prev) =>
                        prev ? { ...prev, config: { ...prev.config, enabled: nextEnabled } } : prev,
                      );
                      void invokeCommand('ai.updateConfig', {
                        enabled: nextEnabled,
                      })
                        .then((next) => {
                          setAiStatus(next);
                          setAiMsg({
                            tone: 'info',
                            text: next.config.enabled
                              ? 'Optional AI connectors enabled for explicit user requests only.'
                              : 'AI connectors disabled (strict offline mode).',
                          });
                        })
                        .catch((err) => {
                          setAiStatus((prev) =>
                            prev
                              ? { ...prev, config: { ...prev.config, enabled: !nextEnabled } }
                              : prev,
                          );
                          setAiMsg({
                            tone: 'danger',
                            text:
                              err instanceof Error ? err.message : 'Failed to update AI settings.',
                          });
                        });
                    }}
                  />
                  <span>Enable Optional BYOK AI &amp; Jina Research Connectors</span>
                </label>

                <div className="studio-grid-2">
                  <div className="ucs-field">
                    <label htmlFor="pref-ai-provider" className="ucs-field__label">
                      Active Rewrite Provider
                    </label>
                    <select
                      id="pref-ai-provider"
                      data-testid="pref-ai-provider-select"
                      className="ucs-select"
                      value={aiStatus.config.activeProvider}
                      onChange={async (e) => {
                        const next = await invokeCommand('ai.updateConfig', {
                          activeProvider: e.target.value as AiProviderId,
                        });
                        setAiStatus(next);
                      }}
                    >
                      <option value="ollama">Local Ollama (http://localhost:11434)</option>
                      <option value="groq">Groq (openai/gpt-oss-120b + whisper-large-v3)</option>
                      <option value="openrouter">OpenRouter</option>
                    </select>
                    <span className="ucs-field__hint">
                      Jina AI key (below) powers Reader URL capture, OCR, embeddings &amp; rerank.
                    </span>
                  </div>
                  <div className="ucs-field">
                    <label htmlFor="pref-ollama-url" className="ucs-field__label">
                      Local Ollama Endpoint
                    </label>
                    <input
                      id="pref-ollama-url"
                      className="ucs-input"
                      value={aiStatus.config.ollamaBaseUrl}
                      onChange={(e) =>
                        setAiStatus((prev) =>
                          prev
                            ? {
                                ...prev,
                                config: { ...prev.config, ollamaBaseUrl: e.target.value },
                              }
                            : prev,
                        )
                      }
                      onBlur={async (e) => {
                        try {
                          const next = await invokeCommand('ai.updateConfig', {
                            ollamaBaseUrl: e.target.value.trim(),
                          });
                          setAiStatus(next);
                        } catch (err) {
                          setAiMsg({
                            tone: 'danger',
                            text: err instanceof Error ? err.message : 'Invalid Ollama URL.',
                          });
                        }
                      }}
                    />
                  </div>
                </div>

                <div
                  className="studio-stack"
                  style={{
                    gap: '8px',
                    padding: '10px',
                    border: '1px solid var(--ucs-color-border)',
                    borderRadius: '8px',
                  }}
                >
                  <div className="studio-row studio-row--between">
                    <strong>Encrypted Key Vault (safeStorage)</strong>
                    <Badge tone={aiStatus.vaultAvailable ? 'success' : 'warning'}>
                      {aiStatus.vaultAvailable ? 'Keychain Active' : 'OS Keychain Unavailable'}
                    </Badge>
                  </div>

                  <div className="studio-row" style={{ flexWrap: 'wrap', gap: '6px' }}>
                    {(['groq', 'openrouter', 'jina', 'ollama'] as AiProviderId[]).map((p) => (
                      <Badge key={p} tone={aiStatus.configuredKeys[p] ? 'success' : 'neutral'}>
                        {p}: {aiStatus.configuredKeys[p] ? 'Stored' : 'Not Set'}
                      </Badge>
                    ))}
                  </div>

                  <form
                    className="studio-row"
                    style={{ gap: '6px' }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!apiKeyDraft.trim()) return;
                      try {
                        const next = await invokeCommand('ai.setApiKey', {
                          provider: keyProvider,
                          apiKey: apiKeyDraft.trim(),
                        });
                        setApiKeyDraft('');
                        setAiStatus(next);
                        setAiMsg({
                          tone: 'success',
                          text: `Encrypted ${keyProvider} key saved in OS keychain.`,
                        });
                      } catch (err) {
                        setAiKeySafeClear(setApiKeyDraft);
                        setAiMsg({
                          tone: 'danger',
                          text: err instanceof Error ? err.message : 'Failed to store API key.',
                        });
                      }
                    }}
                  >
                    <select
                      aria-label="Provider for API key"
                      className="ucs-select"
                      style={{ maxWidth: '140px' }}
                      value={keyProvider}
                      onChange={(e) => setKeyProvider(e.target.value as AiProviderId)}
                      data-testid="pref-ai-key-provider"
                    >
                      <option value="groq">Groq</option>
                      <option value="openrouter">OpenRouter</option>
                      <option value="jina">Jina AI</option>
                      <option value="ollama">Ollama (optional)</option>
                    </select>
                    <input
                      type="password"
                      autoComplete="off"
                      className="ucs-input"
                      style={{ flex: 1 }}
                      placeholder="Paste API key (stored encrypted; never logged)"
                      value={apiKeyDraft}
                      onChange={(e) => setApiKeyDraft(e.target.value)}
                      data-testid="pref-ai-key-input"
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={!apiKeyDraft.trim() || !aiStatus.vaultAvailable}
                      data-testid="pref-ai-key-save-btn"
                    >
                      Save Key
                    </Button>
                    {aiStatus.configuredKeys[keyProvider] ? (
                      <Button
                        variant="danger"
                        onClick={async () => {
                          const next = await invokeCommand('ai.deleteApiKey', {
                            provider: keyProvider,
                          });
                          setAiStatus(next);
                          setAiMsg({ tone: 'info', text: `Removed ${keyProvider} key.` });
                        }}
                        data-testid="pref-ai-key-delete-btn"
                      >
                        Remove
                      </Button>
                    ) : null}
                  </form>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      </main>
    </div>
  );
}

function setAiKeySafeClear(setter: (val: string) => void): void {
  setter('');
}
