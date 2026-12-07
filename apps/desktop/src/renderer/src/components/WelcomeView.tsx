import React, { useEffect, useState } from 'react';
import { Badge, Banner, Button, ThemeToggle } from '@ucs/design-system';
import { ArrowRight, Check, FolderOpen, Play, ShieldCheck } from 'lucide-react';
import { useSystemTheme } from '../hooks/useSystemTheme.js';
import { invokeCommand } from '../ipc-client.js';
import { useStudioStore } from '../store/useStudioStore.js';
import { GlobalBanners } from './GlobalBanners.js';
import { ProjectCoverArt } from './ShowcaseArt.js';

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
    <div className="studio-view-frame">
      <header className="studio-topbar" aria-label="Welcome Titlebar">
        <div className="studio-topbar__left">
          <span className="studio-topbar__brand">Universal Creative Studio</span>
          <Badge tone="info">Offline-First</Badge>
        </div>
        <div className="studio-topbar__right">
          <ThemeToggle
            theme={preferences?.theme ?? 'dark'}
            systemTheme={systemTheme}
            onSelectTheme={(theme) => void updatePreferences({ theme })}
            size="sm"
            testId="welcome-theme-toggle-btn"
          />
        </div>
      </header>

      <GlobalBanners />

      <main className="studio-page welcome-page" aria-label="First-Launch Welcome">
        <div
          className="studio-page__container studio-page__container--wide"
          data-testid="welcome-view"
        >
          <div className="welcome-showcase">
            <section className="welcome-showcase__copy">
              <span className="home-eyebrow">
                <span className="welcome-eyebrow-dot" aria-hidden="true" />A local-first book studio
              </span>
              <h1 className="welcome-title">
                Write, shape, and publish a book
                <em> without leaving your desk.</em>
              </h1>
              <p className="welcome-lede">
                A calm writing surface, a research library, print layout, and a 3D proof — all
                inside one project folder you own.
              </p>

              <div className="welcome-points">
                <div className="welcome-point">
                  <span className="welcome-point__tick">
                    <Check size={11} strokeWidth={2.4} />
                  </span>
                  Projects live in a folder on your machine. No account, no cloud.
                </div>
                <div className="welcome-point">
                  <span className="welcome-point__tick">
                    <Check size={11} strokeWidth={2.4} />
                  </span>
                  Write in serif, structure in scenes, export a print-ready PDF.
                </div>
                <div className="welcome-point">
                  <span className="welcome-point__tick">
                    <Check size={11} strokeWidth={2.4} />
                  </span>
                  Every revision is local, inspectable, and yours to keep.
                </div>
              </div>

              <form onSubmit={handleContinue} className="welcome-setup-card">
                <div className="welcome-setup-card__head">
                  <span className="welcome-setup-step">01</span>
                  <div>
                    <h2>Choose your workspace</h2>
                    <p>
                      This is your default home for portable project folders. You can move or back
                      up any project freely.
                    </p>
                  </div>
                </div>

                <div className="ucs-field">
                  <label htmlFor="welcome-workspace-path" className="ucs-field__label">
                    Default Workspace Directory
                  </label>
                  <div className="welcome-path-row">
                    <input
                      id="welcome-workspace-path"
                      data-testid="welcome-workspace-input"
                      className="ucs-input"
                      value={workspacePath}
                      onChange={(e) => setWorkspacePath(e.target.value)}
                    />
                    <Button type="button" onClick={handleBrowse}>
                      <FolderOpen size={14} strokeWidth={1.8} style={{ marginRight: 5 }} />
                      Browse
                    </Button>
                  </div>
                  <span className="ucs-field__hint">
                    New projects will be created here unless you pick a custom location.
                  </span>
                </div>

                {localError ? <Banner tone="danger">{localError}</Banner> : null}

                <div className="welcome-setup-actions">
                  <Button type="button" variant="ghost" onClick={() => setTourOpen(true)}>
                    <Play size={13} strokeWidth={1.8} style={{ marginRight: 5 }} />
                    Take a short tour
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={loading}
                    data-testid="welcome-continue-btn"
                  >
                    {loading ? 'Checking Storage…' : 'Enter the Studio'}
                    {!loading ? (
                      <ArrowRight size={15} strokeWidth={2} style={{ marginLeft: 6 }} />
                    ) : null}
                  </Button>
                </div>
              </form>

              <div className="welcome-note">
                <ShieldCheck size={14} strokeWidth={1.8} />
                Local environment ready — no network requests, no account required.
              </div>
            </section>

            <aside className="welcome-showcase__visual" aria-label="Studio preview">
              <div className="welcome-visual-glow" aria-hidden="true" />
              <div className="welcome-book">
                <div className="welcome-book__spine" aria-hidden="true" />
                <div className="welcome-book__art">
                  <ProjectCoverArt title="The Cartographer's Atlas" />
                </div>
                <div className="welcome-book__copy">
                  <span>A novel</span>
                  <strong>The Cartographer&rsquo;s Atlas</strong>
                  <i aria-hidden="true" />
                  <span>Mara Vale</span>
                </div>
              </div>
              <div className="welcome-float welcome-float--saved">
                <span className="welcome-float__icon">
                  <ShieldCheck size={15} strokeWidth={1.9} />
                </span>
                <div>
                  <b>Yours, locally</b>
                  <span>Folder-based projects</span>
                </div>
              </div>
              <div className="welcome-float welcome-float--print">
                <span className="welcome-float__icon welcome-float__icon--teal">3D</span>
                <div>
                  <b>Print-ready</b>
                  <span>PDF, EPUB &amp; 3D proof</span>
                </div>
              </div>
              <div className="welcome-visual-caption">
                <span>One folder.</span> Your words, research, layout, and exports together.
              </div>
            </aside>
          </div>

          <section className="welcome-env" aria-labelledby="env-heading">
            <div className="welcome-env__head">
              <div>
                <span className="home-eyebrow">Local readiness</span>
                <h2 id="env-heading">Environment check</h2>
                <p>Verified on your machine — zero network requests made.</p>
              </div>
              <Button size="sm" onClick={() => void refreshEnvironmentCheck()}>
                Re-check
              </Button>
            </div>

            {environmentCheck ? (
              <div className="welcome-env__grid">
                <div className="welcome-env-stat">
                  <span>Offline readiness</span>
                  <strong>
                    <Badge tone={environmentCheck.offlineReady ? 'success' : 'danger'}>
                      {environmentCheck.offlineReady ? 'Ready (Offline)' : 'Attention Needed'}
                    </Badge>
                  </strong>
                </div>
                <div className="welcome-env-stat">
                  <span>Storage writable</span>
                  <strong>
                    {environmentCheck.storageWritable
                      ? 'Yes — writable'
                      : 'No — choose another folder'}
                  </strong>
                </div>
                <div className="welcome-env-stat">
                  <span>Available disk space</span>
                  <strong>{formatBytes(environmentCheck.availableDiskBytes)}</strong>
                </div>
              </div>
            ) : (
              <p className="welcome-env__pending">Checking local environment…</p>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
