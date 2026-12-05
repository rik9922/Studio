import React, { useMemo, useState } from 'react';
import { Badge, Button, Dialog, EmptyState, ThemeToggle } from '@ucs/design-system';
import { useSystemTheme } from '../hooks/useSystemTheme.js';
import { invokeCommand } from '../ipc-client.js';
import { useStudioStore } from '../store/useStudioStore.js';

export function HomeView(): React.ReactElement {
  const recents = useStudioStore((s) => s.recents);
  const preferences = useStudioStore((s) => s.preferences);
  const updatePreferences = useStudioStore((s) => s.updatePreferences);
  const systemTheme = useSystemTheme();
  const setNewProjectOpen = useStudioStore((s) => s.setNewProjectOpen);
  const setTourOpen = useStudioStore((s) => s.setTourOpen);
  const setView = useStudioStore((s) => s.setView);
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
    <main className="studio-page" aria-label="Home and Recent Projects">
      <div className="studio-page__container" data-testid="home-view">
        <header className="studio-row studio-row--between">
          <div>
            <h1 className="studio-hero__title">Projects</h1>
            <p className="studio-hero__lead">
              Local workspace:{' '}
              <span className="studio-mono">{preferences?.defaultWorkspacePath}</span>
            </p>
          </div>
          <div className="studio-row">
            <Button
              variant="primary"
              onClick={() => setNewProjectOpen(true)}
              data-testid="home-new-project-btn"
            >
              New Project
            </Button>
            <Button onClick={handleBrowseExisting} data-testid="home-open-project-btn">
              Open Project Folder…
            </Button>
            <Button
              variant="ghost"
              onClick={() => setOpenByPathDialog(true)}
              data-testid="home-open-path-btn"
            >
              Open by Path
            </Button>
            <Button
              variant="ghost"
              onClick={() => setRestoreDialog(true)}
              data-testid="home-restore-archive-btn"
            >
              Restore Archive
            </Button>
            <Button variant="ghost" onClick={() => setTourOpen(true)}>
              Learn / Tour
            </Button>
            <ThemeToggle
              theme={preferences?.theme ?? 'light'}
              systemTheme={systemTheme}
              onSelectTheme={(theme) => void updatePreferences({ theme })}
              size="md"
              testId="home-theme-toggle-btn"
            />
            <Button
              variant="ghost"
              onClick={() => setView('preferences')}
              data-testid="home-preferences-btn"
            >
              Preferences
            </Button>
          </div>
        </header>

        <section className="studio-card" aria-labelledby="recents-heading">
          <div className="studio-row studio-row--between" style={{ marginBottom: '16px' }}>
            <h2 id="recents-heading" className="studio-card__title" style={{ margin: 0 }}>
              Recent Projects ({filteredRecents.length})
            </h2>
            <div className="studio-row">
              <input
                aria-label="Filter recent projects"
                className="ucs-input"
                style={{ width: '240px', padding: '5px 10px' }}
                placeholder="Filter by title or path…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <label className="studio-row" style={{ gap: '6px', fontSize: '0.8125rem' }}>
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
            <EmptyState
              title={recents.length === 0 ? 'No local projects yet' : 'No matching projects'}
              description={
                recents.length === 0
                  ? 'Create a portable project package to begin organizing your manuscript locally.'
                  : 'Adjust your search filter or toggle "Show archived" to see hidden projects.'
              }
              action={
                recents.length === 0 ? (
                  <Button variant="primary" onClick={() => setNewProjectOpen(true)}>
                    Create Your First Project
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="recent-list" data-testid="recent-projects-list">
              {filteredRecents.map((entry) => (
                <article
                  key={entry.projectId}
                  className="recent-item"
                  data-testid={`recent-item-${entry.projectId}`}
                >
                  <div className="recent-item__meta">
                    <div className="studio-row" style={{ gap: '8px' }}>
                      <span className="recent-item__title">{entry.title}</span>
                      <Badge tone="neutral">{entry.projectType}</Badge>
                      <Badge tone="info">
                        {entry.documentCount} {entry.documentCount === 1 ? 'doc' : 'docs'}
                      </Badge>
                      {entry.archived ? <Badge tone="warning">Archived</Badge> : null}
                      {!entry.existsOnDisk ? <Badge tone="danger">Not found on disk</Badge> : null}
                    </div>
                    <div className="recent-item__path" title={entry.packagePath}>
                      {entry.packagePath}
                    </div>
                  </div>

                  <div className="studio-row" style={{ flexShrink: 0 }}>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!entry.existsOnDisk}
                      onClick={() => void openProjectById(entry.projectId)}
                    >
                      Open
                    </Button>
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
              <span className="ucs-field__hint">
                Select a folder containing a valid project.json manifest and
                database/project.sqlite.
              </span>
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
  );
}
