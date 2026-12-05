import React, { useEffect, useState } from 'react';
import type { DiagnosticsSummary, ThemePreference } from '@ucs/contracts';
import { Badge, Button, resolveTheme, ThemeSelector } from '@ucs/design-system';
import { useSystemTheme } from '../hooks/useSystemTheme.js';
import { invokeCommand } from '../ipc-client.js';
import { useStudioStore } from '../store/useStudioStore.js';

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
  const systemTheme = useSystemTheme();
  const currentTheme: ThemePreference = preferences?.theme ?? 'light';
  const resolvedTheme = resolveTheme(currentTheme, systemTheme);

  useEffect(() => {
    setWorkspacePath(preferences?.defaultWorkspacePath ?? '');
  }, [preferences?.defaultWorkspacePath]);

  useEffect(() => {
    void invokeCommand('diagnostics.getSummary', {})
      .then(setDiagnostics)
      .catch(() => setDiagnostics(null));
  }, []);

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
    <main className="studio-page" aria-label="Preferences">
      <div className="studio-page__container" data-testid="preferences-view">
        <header className="studio-row studio-row--between">
          <div>
            <h1 className="studio-hero__title">Preferences</h1>
            <p className="studio-hero__lead">
              Workspace storage, accessibility defaults, and local redacted diagnostics.
            </p>
          </div>
          <Button onClick={handleBack} data-testid="preferences-back-btn">
            ← Back
          </Button>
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
            Daylight Studio (Light) is the primary default per Spec §34.1. Switch between Light,
            Dark, or System appearance, and enable high-contrast or reduced-motion modes — all
            changes apply immediately and persist locally.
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
                Dark mode and high contrast are accessibility preferences as well as visual themes.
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
            Zero telemetry, zero background network calls, and zero cloud accounts. Local diagnostic
            logs automatically redact manuscript content and sensitive fields.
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
      </div>
    </main>
  );
}
