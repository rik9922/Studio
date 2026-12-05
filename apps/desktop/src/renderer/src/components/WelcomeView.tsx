import React, { useEffect, useState } from 'react';
import { Badge, Banner, Button, ThemeToggle } from '@ucs/design-system';
import { useSystemTheme } from '../hooks/useSystemTheme.js';
import { invokeCommand } from '../ipc-client.js';
import { useStudioStore } from '../store/useStudioStore.js';

function formatBytes(bytes: number | null): string {
  if (bytes === null) return 'Unavailable';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB free`;
  return `${Math.round(bytes / (1024 * 1024))} MB free`;
}

export function WelcomeView(): React.ReactElement {
  const preferences = useStudioStore((s) => s.preferences);
  const environmentCheck = useStudioStore((s) => s.environmentCheck);
  const completeSetup = useStudioStore((s) => s.completeSetup);
  const updatePreferences = useStudioStore((s) => s.updatePreferences);
  const refreshEnvironmentCheck = useStudioStore((s) => s.refreshEnvironmentCheck);
  const setTourOpen = useStudioStore((s) => s.setTourOpen);
  const loading = useStudioStore((s) => s.loading);
  const systemTheme = useSystemTheme();

  const [workspacePath, setWorkspacePath] = useState(preferences?.defaultWorkspacePath ?? '');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (preferences?.defaultWorkspacePath && !workspacePath) {
      setWorkspacePath(preferences.defaultWorkspacePath);
    }
  }, [preferences?.defaultWorkspacePath, workspacePath]);

  const handleBrowse = async () => {
    const picked = await invokeCommand('workspace.pickDirectory', {
      title: 'Choose Default Workspace Folder',
      defaultPath: workspacePath || undefined,
    });
    if (!picked.cancelled && picked.path) {
      setWorkspacePath(picked.path);
      setLocalError(null);
    }
  };

  const handleContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!workspacePath.trim()) {
      setLocalError('Please provide a local workspace directory path.');
      return;
    }
    try {
      await completeSetup(workspacePath.trim(), preferences?.tourCompleted ?? false);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to save workspace location.');
    }
  };

  return (
    <main className="studio-page" aria-label="First-Launch Welcome">
      <div className="studio-page__container" data-testid="welcome-view">
        <header>
          <div className="studio-row studio-row--between" style={{ marginBottom: '8px' }}>
            <div className="studio-row">
              <Badge tone="info">Offline-First Desktop Studio</Badge>
              <Badge tone="neutral">Desktop Studio</Badge>
            </div>
            <ThemeToggle
              theme={preferences?.theme ?? 'light'}
              systemTheme={systemTheme}
              onSelectTheme={(theme) => void updatePreferences({ theme })}
              size="sm"
              testId="welcome-theme-toggle-btn"
            />
          </div>
          <h1 className="studio-hero__title">Welcome to Universal Creative Studio</h1>
          <p className="studio-hero__lead">
            Create, structure, and manage your creative projects completely offline. No account,
            internet connection, or cloud subscription is required.
          </p>
        </header>

        <section className="studio-card" aria-labelledby="storage-heading">
          <h2 id="storage-heading" className="studio-card__title">
            Choose Your Local Workspace Folder
          </h2>
          <p className="studio-card__subtitle">
            Each project is stored as a portable folder package on your device. This workspace
            location serves as your default home and local index — never the only copy of your work,
            and you can move or back up project folders freely.
          </p>

          <form onSubmit={handleContinue} className="studio-stack">
            <div className="ucs-field">
              <label htmlFor="welcome-workspace-path" className="ucs-field__label">
                Default Workspace Directory
              </label>
              <div className="studio-row">
                <input
                  id="welcome-workspace-path"
                  data-testid="welcome-workspace-input"
                  className="ucs-input"
                  style={{ flex: 1 }}
                  value={workspacePath}
                  onChange={(e) => setWorkspacePath(e.target.value)}
                />
                <Button onClick={handleBrowse}>Browse…</Button>
              </div>
              <span className="ucs-field__hint">
                New projects will be created inside this folder unless you pick a custom location.
              </span>
            </div>

            {localError ? <Banner tone="danger">{localError}</Banner> : null}

            <div className="studio-row studio-row--between" style={{ marginTop: '8px' }}>
              <Button variant="ghost" onClick={() => setTourOpen(true)}>
                Take Short Guided Tour
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={loading}
                data-testid="welcome-continue-btn"
              >
                {loading ? 'Checking Storage…' : 'Accept & Open Studio'}
              </Button>
            </div>
          </form>
        </section>

        <section className="studio-card" aria-labelledby="env-heading">
          <div className="studio-row studio-row--between">
            <div>
              <h2 id="env-heading" className="studio-card__title">
                Local Environment Check
              </h2>
              <p className="studio-card__subtitle" style={{ marginBottom: 0 }}>
                Verified locally on your machine — zero network requests made.
              </p>
            </div>
            <Button size="sm" onClick={() => void refreshEnvironmentCheck()}>
              Re-check
            </Button>
          </div>

          {environmentCheck ? (
            <div className="studio-grid-2" style={{ marginTop: '16px' }}>
              <dl className="kv-list">
                <div className="kv-row">
                  <dt>Offline Readiness</dt>
                  <dd>
                    <Badge tone={environmentCheck.offlineReady ? 'success' : 'danger'}>
                      {environmentCheck.offlineReady ? 'Ready (Offline)' : 'Attention Needed'}
                    </Badge>
                  </dd>
                </div>
                <div className="kv-row">
                  <dt>Storage Writable</dt>
                  <dd>
                    {environmentCheck.storageWritable
                      ? 'Yes — writable'
                      : 'No — choose another folder'}
                  </dd>
                </div>
                <div className="kv-row">
                  <dt>Available Disk Space</dt>
                  <dd>{formatBytes(environmentCheck.availableDiskBytes)}</dd>
                </div>
              </dl>
              <dl className="kv-list">
                <div className="kv-row">
                  <dt>Application Version</dt>
                  <dd className="studio-mono">{environmentCheck.appVersion}</dd>
                </div>
                <div className="kv-row">
                  <dt>Local Storage Engine</dt>
                  <dd className="studio-mono">
                    Local Database Ready (v{environmentCheck.sqliteVersion})
                  </dd>
                </div>
                <div className="kv-row">
                  <dt>Platform</dt>
                  <dd className="studio-mono">
                    {environmentCheck.platform} ({environmentCheck.arch})
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}

          {environmentCheck && environmentCheck.warnings.length > 0 ? (
            <div style={{ marginTop: '12px' }}>
              <Banner tone="warning">{environmentCheck.warnings.join(' ')}</Banner>
            </div>
          ) : null}
        </section>
      </div>
    </main>
  );
}
