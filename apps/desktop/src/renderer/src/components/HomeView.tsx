import React, { useMemo, useState } from 'react';
import { Badge, Button, Dialog, EmptyState, ThemeToggle } from '@ucs/design-system';
import { BookOpen, FolderOpen, HardDrive, Plus, Sparkles, Wand2 } from 'lucide-react';
import { useSystemTheme } from '../hooks/useSystemTheme.js';
import { invokeCommand } from '../ipc-client.js';
import { useStudioStore } from '../store/useStudioStore.js';
import { GlobalBanners } from './GlobalBanners.js';
import { ProjectCoverArt, ShowcaseHeroArt } from './ShowcaseArt.js';

export function HomeView(): React.ReactElement {
  const recents = useStudioStore((s) => s.recents);
  const preferences = useStudioStore((s) => s.preferences);
  const updatePreferences = useStudioStore((s) => s.updatePreferences);
  const systemTheme = useSystemTheme();
  const setNewProjectOpen = useStudioStore((s) => s.setNewProjectOpen);
  const setTourOpen = useStudioStore((s) => s.setTourOpen);
  const setView = useStudioStore((s) => s.setView);
  const openSampleBook = useStudioStore((s) => s.openSampleBook);
  const openProjectById = useStudioStore((s) => s.openProjectById);
  const openProjectByPath = useStudioStore((s) => s.openProjectByPath);
  const restoreArchive = useStudioStore((s) => s.restoreArchive);
  const renameProject = useStudioStore((s) => s.renameProject);
  const duplicateProject = useStudioStore((s) => s.duplicateProject);
  const archiveProject = useStudioStore((s) => s.archiveProject);
  const removeRecent = useStudioStore((s) => s.removeRecent);

  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [openByPathDialog, setOpenByPathDialog] = useState(false);
  const [manualPath, setManualPath] = useState('');
  const [restoreDialog, setRestoreDialog] = useState(false);
  const [restoreArchivePath, setRestoreArchivePath] = useState('');
  const [restoreNewTitle, setRestoreNewTitle] = useState('');
  const [renameTarget, setRenameTarget] = useState<{ projectId: string; title: string } | null>(
    null,
  );
  const [renameInput, setRenameInput] = useState('');

  const filteredRecents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recents.filter((entry) => {
      if (!showArchived && entry.archived) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.projectType.toLowerCase().includes(q) ||
        entry.packagePath.toLowerCase().includes(q)
      );
    });
  }, [recents, query, showArchived]);

  const handleBrowseExisting = async () => {
    const picked = await invokeCommand('workspace.pickDirectory', {
      title: 'Open Portable Project Folder',
      defaultPath: preferences?.defaultWorkspacePath,
    });
    if (!picked.cancelled && picked.path) {
      await openProjectByPath(picked.path);
    }
  };

  const handleOpenManualPath = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualPath.trim()) return;
    setOpenByPathDialog(false);
    await openProjectByPath(manualPath.trim());
    setManualPath('');
  };

  const handleBrowseRestoreArchive = async () => {
    const picked = await invokeCommand('workspace.pickFile', {
      title: 'Select Portable Project Archive (.zip)',
      filters: [{ name: 'UCS Portable Archive', extensions: ['zip'] }],
    });
    if (!picked.cancelled && picked.path) {
      setRestoreArchivePath(picked.path);
    }
  };

  const handleSubmitRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreArchivePath.trim()) return;
    try {
      await restoreArchive(restoreArchivePath.trim(), restoreNewTitle.trim() || undefined);
      setRestoreDialog(false);
      setRestoreArchivePath('');
      setRestoreNewTitle('');
    } catch {
      // banner error already set by store
    }
  };

  const handleSubmitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameInput.trim()) return;
    await renameProject(renameTarget.projectId, renameInput.trim());
    setRenameTarget(null);
  };

  return (
    <div className="studio-view-frame">
      <header className="studio-topbar" aria-label="Projects Titlebar">
        <div className="studio-topbar__left">
          <span className="studio-topbar__brand">Universal Creative Studio</span>
          <span className="studio-topbar__crumb">/ Projects</span>
        </div>
        <div className="studio-topbar__right">
          <Button size="sm" variant="ghost" onClick={() => setTourOpen(true)}>
            Learn / Tour
          </Button>
          <ThemeToggle
            theme={preferences?.theme ?? 'dark'}
            systemTheme={systemTheme}
            onSelectTheme={(theme) => void updatePreferences({ theme })}
            size="sm"
            testId="home-theme-toggle-btn"
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setView('preferences')}
            data-testid="home-preferences-btn"
          >
            Preferences
          </Button>
        </div>
      </header>

      <GlobalBanners />

      <main className="studio-page studio-page--showcase" aria-label="Home and Recent Projects">
        <div
          className="studio-page__container studio-page__container--wide"
          data-testid="home-view"
        >
          <section className="home-showcase-hero">
            <div className="home-showcase-hero__copy">
              <span className="home-eyebrow">
                <Sparkles size={13} strokeWidth={1.8} />
                Your local studio
              </span>
              <h1 className="studio-hero__title">
                Every story starts
                <span className="home-showcase-hero__accent"> somewhere.</span>
              </h1>
              <p className="studio-hero__lead">
                Write, research, compose, and publish beautiful books in one offline-first
                workspace. Every project is a folder you own — no cloud required.
              </p>
              <div className="home-showcase-hero__actions">
                <Button
                  variant="primary"
                  onClick={() => setNewProjectOpen(true)}
                  data-testid="home-new-project-btn"
                >
                  <Plus size={15} strokeWidth={2} style={{ marginRight: 5 }} />
                  New Project
                </Button>
                <Button onClick={() => void openSampleBook()} data-testid="home-open-sample-btn">
                  <BookOpen size={14} strokeWidth={1.8} style={{ marginRight: 5 }} />
                  Open Sample Book
                </Button>
                <Button
                  variant="ghost"
                  onClick={handleBrowseExisting}
                  data-testid="home-open-project-btn"
                >
                  <FolderOpen size={14} strokeWidth={1.8} style={{ marginRight: 5 }} />
                  Open Project Folder
                </Button>
              </div>
              <div className="home-showcase-hero__meta">
                <span>
                  <HardDrive size={13} strokeWidth={1.8} />
                  Local-first by design
                </span>
                <span>
                  <Wand2 size={13} strokeWidth={1.8} />
                  Print-ready exports
                </span>
              </div>
            </div>
            <div className="home-showcase-hero__art" aria-hidden="true">
              <ShowcaseHeroArt />
            </div>
          </section>

          <div className="home-stats" aria-label="Studio statistics">
            <div className="home-stat">
              <b>{recents.filter((entry) => !entry.archived).length}</b>
              <span>Local projects</span>
            </div>
            <div className="home-stat">
              <b>{recents.reduce((total, entry) => total + entry.documentCount, 0)}</b>
              <span>Documents</span>
            </div>
            <div className="home-stat">
              <b>{recents.filter((entry) => entry.archived).length}</b>
              <span>Archived</span>
            </div>
            <div className="home-stat">
              <b>100%</b>
              <span>Local and private</span>
            </div>
          </div>

          <section className="home-recents-section" aria-labelledby="recents-heading">
            <div className="home-recents-header">
              <div>
                <span className="home-eyebrow">Your library</span>
                <h2 id="recents-heading" className="home-recents-title">
                  Recent projects
                  <span className="home-recents-count">{filteredRecents.length}</span>
                </h2>
              </div>
              <div className="home-recents-tools">
                <input
                  aria-label="Filter recent projects"
                  className="ucs-input home-filter"
                  placeholder="Search projects…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setOpenByPathDialog(true)}
                  data-testid="home-open-path-btn"
                >
                  Open by Path
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setRestoreDialog(true)}
                  data-testid="home-restore-archive-btn"
                >
                  Restore Archive
                </Button>
                <label className="home-archived-toggle">
                  <input
                    type="checkbox"
                    checked={showArchived}
                    onChange={(e) => setShowArchived(e.target.checked)}
                  />
                  Show archived
                </label>
              </div>
            </div>

            {filteredRecents.length === 0 ? (
              <div className="home-empty-shell">
                <EmptyState
                  title={recents.length === 0 ? 'No local projects yet' : 'No matching projects'}
                  description={
                    recents.length === 0
                      ? 'Use New Project above to create a portable package, or open the sample book to explore the studio.'
                      : 'Adjust your search filter or toggle "Show archived" to see hidden projects.'
                  }
                />
              </div>
            ) : (
              <div className="project-card-grid" data-testid="recent-projects-list">
                {filteredRecents.map((entry) => (
                  <article
                    key={entry.projectId}
                    className={`project-card${entry.archived ? ' project-card--archived' : ''}`}
                    data-testid={`recent-item-${entry.projectId}`}
                    title={entry.packagePath}
                  >
                    <div
                      className={`project-card__cover${entry.coverDataUrl ? ' project-card__cover--image' : ''}`}
                    >
                      {entry.coverDataUrl ? (
                        <img
                          src={entry.coverDataUrl}
                          alt={`${entry.title} cover`}
                          className="project-card__cover-img"
                        />
                      ) : (
                        <ProjectCoverArt title={entry.title} />
                      )}
                      <div className="project-card__cover-shade" aria-hidden="true" />
                      <div className="project-card__cover-copy">
                        <span className="project-card__cover-kicker">{entry.projectType}</span>
                        <strong className="project-card__cover-title">{entry.title}</strong>
                        <span className="project-card__cover-meta">
                          {entry.documentCount}{' '}
                          {entry.documentCount === 1 ? 'document' : 'documents'}
                          {entry.author ? ` · ${entry.author}` : ''}
                        </span>
                      </div>
                      {entry.archived ? (
                        <span className="project-card__archived-flag">Archived</span>
                      ) : null}
                    </div>

                    <div className="project-card__body">
                      <span className="recent-item__title">{entry.title}</span>
                      {entry.author || entry.subtitle ? (
                        <span className="ucs-field__hint" style={{ margin: 0 }}>
                          {[entry.author, entry.subtitle].filter(Boolean).join(' · ')}
                        </span>
                      ) : null}
                      <div className="studio-row" style={{ gap: '6px', marginTop: 'auto' }}>
                        <Badge tone="neutral">{entry.projectType}</Badge>
                        <Badge tone="info">
                          {entry.documentCount} {entry.documentCount === 1 ? 'doc' : 'docs'}
                        </Badge>
                        {!entry.existsOnDisk ? (
                          <Badge tone="danger">Not found on disk</Badge>
                        ) : null}
                      </div>
                      <span className="ucs-field__hint" style={{ margin: 0 }}>
                        Updated {new Date(entry.updatedAt).toLocaleDateString()}
                      </span>
                    </div>

                    <div className="project-card__footer" style={{ flexWrap: 'wrap' }}>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!entry.existsOnDisk}
                        onClick={() => void openProjectById(entry.projectId)}
                      >
                        Open
                      </Button>
                      <div className="studio-row" style={{ gap: '4px' }}>
                        <Button
                          size="sm"
                          disabled={!entry.existsOnDisk}
                          onClick={() => {
                            setRenameTarget({ projectId: entry.projectId, title: entry.title });
                            setRenameInput(entry.title);
                          }}
                        >
                          Rename
                        </Button>
                        <Button
                          size="sm"
                          disabled={!entry.existsOnDisk}
                          onClick={() => void duplicateProject(entry.projectId)}
                        >
                          Duplicate
                        </Button>
                        <Button
                          size="sm"
                          disabled={!entry.existsOnDisk}
                          onClick={() => void archiveProject(entry.projectId, !entry.archived)}
                        >
                          {entry.archived ? 'Unarchive' : 'Archive'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Remove from Recents list without deleting files on disk"
                          onClick={() => void removeRecent(entry.projectId)}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <Dialog
            open={openByPathDialog}
            title="Open Portable Project by Path"
            onClose={() => setOpenByPathDialog(false)}
            testId="open-by-path-dialog"
          >
            <form onSubmit={handleOpenManualPath} className="studio-stack">
              <div className="ucs-field">
                <label htmlFor="manual-project-path" className="ucs-field__label">
                  Project Package Directory Path
                </label>
                <input
                  id="manual-project-path"
                  data-testid="open-by-path-input"
                  className="ucs-input"
                  placeholder="/path/to/My-Book-Project"
                  value={manualPath}
                  onChange={(e) => setManualPath(e.target.value)}
                  autoFocus
                  required
                />
                <span className="ucs-field__hint">Select a Studio project folder to open.</span>
              </div>
              <div className="studio-row studio-row--between">
                <Button variant="ghost" onClick={() => setOpenByPathDialog(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" data-testid="open-by-path-submit">
                  Open Package
                </Button>
              </div>
            </form>
          </Dialog>

          <Dialog
            open={Boolean(renameTarget)}
            title="Rename Project"
            onClose={() => setRenameTarget(null)}
            testId="rename-project-dialog"
          >
            <form onSubmit={handleSubmitRename} className="studio-stack">
              <div className="ucs-field">
                <label htmlFor="rename-project-input" className="ucs-field__label">
                  New Project Title
                </label>
                <input
                  id="rename-project-input"
                  data-testid="rename-project-input"
                  className="ucs-input"
                  value={renameInput}
                  onChange={(e) => setRenameInput(e.target.value)}
                  autoFocus
                  required
                />
              </div>
              <div className="studio-row studio-row--between">
                <Button variant="ghost" onClick={() => setRenameTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" data-testid="rename-project-submit">
                  Save Name
                </Button>
              </div>
            </form>
          </Dialog>
          <Dialog
            open={restoreDialog}
            title="Restore Project from Portable Archive"
            onClose={() => setRestoreDialog(false)}
            testId="restore-archive-dialog"
          >
            <form onSubmit={handleSubmitRestore} className="studio-stack">
              <div className="ucs-field">
                <label htmlFor="restore-archive-path" className="ucs-field__label">
                  Archive File Path (.ucs-archive.zip)
                </label>
                <div className="studio-row">
                  <input
                    id="restore-archive-path"
                    data-testid="restore-archive-path-input"
                    className="ucs-input"
                    style={{ flex: 1 }}
                    placeholder="/path/to/My-Book.ucs-archive.zip"
                    value={restoreArchivePath}
                    onChange={(e) => setRestoreArchivePath(e.target.value)}
                    required
                  />
                  <Button onClick={() => void handleBrowseRestoreArchive()}>Browse…</Button>
                </div>
              </div>
              <div className="ucs-field">
                <label htmlFor="restore-archive-title" className="ucs-field__label">
                  Restored Project Title (Optional)
                </label>
                <input
                  id="restore-archive-title"
                  className="ucs-input"
                  placeholder="Defaults to original title (Restored)"
                  value={restoreNewTitle}
                  onChange={(e) => setRestoreNewTitle(e.target.value)}
                />
              </div>
              <div className="studio-row studio-row--between">
                <Button variant="ghost" onClick={() => setRestoreDialog(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" data-testid="restore-archive-submit">
                  Verify & Restore Project
                </Button>
              </div>
            </form>
          </Dialog>
        </div>
      </main>
    </div>
  );
}
