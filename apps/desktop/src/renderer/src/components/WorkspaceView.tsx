import React, { useEffect, useRef, useState } from 'react';
import type { DocumentSummary, DocumentType, SectionKind } from '@ucs/contracts';
import {
  Badge,
  Banner,
  Button,
  Dialog,
  EmptyState,
  SaveStateBadge,
  ThemeToggle,
} from '@ucs/design-system';
import { useSystemTheme } from '../hooks/useSystemTheme.js';
import { invokeCommand } from '../ipc-client.js';
import { useStudioStore } from '../store/useStudioStore.js';

export function WorkspaceView(): React.ReactElement | null {
  const activeProject = useStudioStore((s) => s.activeProject);
  const preferences = useStudioStore((s) => s.preferences);
  const layout = useStudioStore((s) => s.layout);
  const saveState = useStudioStore((s) => s.saveState);
  const updatePreferences = useStudioStore((s) => s.updatePreferences);
  const updateLayout = useStudioStore((s) => s.updateLayout);
  const systemTheme = useSystemTheme();
  const resetLayout = useStudioStore((s) => s.resetLayout);
  const closeActiveProject = useStudioStore((s) => s.closeActiveProject);
  const setCommandPaletteOpen = useStudioStore((s) => s.setCommandPaletteOpen);
  const setView = useStudioStore((s) => s.setView);
  const openTab = useStudioStore((s) => s.openTab);
  const closeTab = useStudioStore((s) => s.closeTab);
  const createDocument = useStudioStore((s) => s.createDocument);
  const renameDocument = useStudioStore((s) => s.renameDocument);
  const deleteDocument = useStudioStore((s) => s.deleteDocument);
  const createSection = useStudioStore((s) => s.createSection);
  const updateProjectMetadata = useStudioStore((s) => s.updateProjectMetadata);
  const duplicateProject = useStudioStore((s) => s.duplicateProject);
  const archiveProject = useStudioStore((s) => s.archiveProject);

  const [leftWidth, setLeftWidth] = useState(layout.leftPanelWidth);
  const [rightWidth, setRightWidth] = useState(layout.rightPanelWidth);
  const [newDocOpen, setNewDocOpen] = useState(false);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocType, setNewDocType] = useState<DocumentType>('manuscript');
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newSectionKind, setNewSectionKind] = useState<SectionKind>('chapter');
  const [editDocTitle, setEditDocTitle] = useState('');
  const [editDocLanguage, setEditDocLanguage] = useState('en');

  // Project metadata form state
  const [metaTitle, setMetaTitle] = useState('');
  const [metaSubtitle, setMetaSubtitle] = useState('');
  const [metaAuthor, setMetaAuthor] = useState('');
  const [metaLanguage, setMetaLanguage] = useState('en');
  const [metaDescription, setMetaDescription] = useState('');
  const [integrityNote, setIntegrityNote] = useState<{
    tone: 'success' | 'warning' | 'danger';
    message: string;
  } | null>(null);
  const [deleteConfirmDoc, setDeleteConfirmDoc] = useState<DocumentSummary | null>(null);

  const isMac =
    typeof window !== 'undefined' && window.studioApi?.getRuntimeInfo().platform === 'darwin';
  const modSymbol = isMac ? '⌘' : 'Ctrl+';

  const dragRef = useRef<{
    side: 'left' | 'right';
    startX: number;
    startWidth: number;
    latestWidth: number;
  } | null>(null);
  const activeResizeCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      activeResizeCleanupRef.current?.();
      activeResizeCleanupRef.current = null;
    };
  }, []);

  useEffect(() => {
    setLeftWidth(layout.leftPanelWidth);
    setRightWidth(layout.rightPanelWidth);
  }, [layout.leftPanelWidth, layout.rightPanelWidth]);

  useEffect(() => {
    if (!activeProject) return;
    setMetaTitle(activeProject.manifest.title);
    setMetaSubtitle(activeProject.manifest.subtitle ?? '');
    setMetaAuthor(activeProject.manifest.author ?? '');
    setMetaLanguage(activeProject.manifest.language);
    setMetaDescription(activeProject.manifest.description ?? '');
  }, [activeProject]);

  useEffect(() => {
    setIntegrityNote(null);
    setDeleteConfirmDoc(null);
  }, [activeProject?.manifest.projectId]);

  const activeTabId = layout.activeTabId ?? 'overview';
  const activeDocument: DocumentSummary | null =
    activeProject && activeTabId.startsWith('doc:')
      ? (activeProject.documents.find((d) => `doc:${d.id}` === activeTabId) ?? null)
      : null;

  useEffect(() => {
    if (activeDocument) {
      setEditDocTitle(activeDocument.title);
      setEditDocLanguage(activeDocument.language);
    }
  }, [activeDocument]);

  if (!activeProject) {
    return null;
  }

  const startResize = (side: 'left' | 'right', e: React.PointerEvent) => {
    e.preventDefault();
    activeResizeCleanupRef.current?.();
    const initial = side === 'left' ? leftWidth : rightWidth;
    dragRef.current = {
      side,
      startX: e.clientX,
      startWidth: initial,
      latestWidth: initial,
    };

    const onMove = (moveEvent: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const delta = moveEvent.clientX - drag.startX;
      if (drag.side === 'left') {
        const clamped = Math.max(180, Math.min(520, Math.round(drag.startWidth + delta)));
        drag.latestWidth = clamped;
        setLeftWidth(clamped);
      } else {
        const clamped = Math.max(220, Math.min(520, Math.round(drag.startWidth - delta)));
        drag.latestWidth = clamped;
        setRightWidth(clamped);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      activeResizeCleanupRef.current = null;
    };

    const onUp = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      cleanup();
      if (drag?.side === 'left') {
        void updateLayout({ leftPanelWidth: drag.latestWidth });
      } else if (drag?.side === 'right') {
        void updateLayout({ rightPanelWidth: drag.latestWidth });
      }
    };

    const onCancel = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      cleanup();
      if (drag?.side === 'left') {
        setLeftWidth(drag.startWidth);
      } else if (drag?.side === 'right') {
        setRightWidth(drag.startWidth);
      }
    };

    activeResizeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  const tabLabel = (tabId: string): string => {
    if (tabId === 'overview') return 'Project Overview';
    if (tabId === 'package') return 'Package & Settings';
    if (tabId.startsWith('doc:')) {
      const doc = activeProject.documents.find((d) => `doc:${d.id}` === tabId);
      return doc ? doc.title : 'Document';
    }
    return tabId;
  };

  const handleCreateDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocTitle.trim()) return;
    await createDocument({
      title: newDocTitle.trim(),
      documentType: newDocType,
      language: activeProject.manifest.language || 'en',
    });
    setNewDocTitle('');
    setNewDocOpen(false);
  };

  const handleAddSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDocument || !newSectionTitle.trim()) return;
    await createSection(activeDocument.id, newSectionTitle.trim(), newSectionKind);
    setNewSectionTitle('');
  };

  const handleSaveDocMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDocument || !editDocTitle.trim()) return;
    await renameDocument(activeDocument.id, editDocTitle.trim(), editDocLanguage.trim() || 'en');
  };

  const handleSaveProjectMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!metaTitle.trim()) return;
    await updateProjectMetadata({
      projectId: activeProject.manifest.projectId,
      title: metaTitle.trim(),
      subtitle: metaSubtitle,
      author: metaAuthor,
      language: metaLanguage.trim() || 'en',
      description: metaDescription,
    });
  };

  const handleVerifyPackage = async () => {
    try {
      const inspected = await invokeCommand('project.inspect', {
        projectPath: activeProject.packagePath,
      });
      setIntegrityNote(
        inspected.integrity.valid
          ? {
              tone: 'success',
              message: `Verified at ${new Date(inspected.integrity.checkedAt).toLocaleTimeString()}: manifest valid, SQLite integrity OK, all standard directories present.`,
            }
          : {
              tone: 'warning',
              message: `Warnings: ${inspected.integrity.warnings.join('; ')}`,
            },
      );
    } catch (err) {
      setIntegrityNote({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Verification failed.',
      });
    }
  };

  const showLeft = !layout.focusMode && layout.leftPanelOpen;
  const showRight = !layout.focusMode && layout.rightPanelOpen;

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
      data-testid="workspace-view"
    >
      {/* Top Application Bar (§24.4) */}
      <header className="studio-topbar" aria-label="Workspace Application Bar">
        <div className="studio-topbar__left">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void closeActiveProject()}
            data-testid="topbar-home-btn"
          >
            ← Projects
          </Button>
          <span className="studio-topbar__brand" data-testid="workspace-project-title">
            {activeProject.manifest.title}
          </span>
          <span className="studio-topbar__crumb">/ {tabLabel(activeTabId)}</span>
          {activeProject.readOnly ? <Badge tone="warning">Read-only</Badge> : null}
        </div>

        <div className="studio-topbar__right">
          <Button
            size="sm"
            onClick={() => setCommandPaletteOpen(true)}
            data-testid="topbar-command-palette-btn"
            aria-label="Open Command Search"
          >
            Commands ({modSymbol}K)
          </Button>
          <Button
            size="sm"
            variant={layout.leftPanelOpen && !layout.focusMode ? 'default' : 'ghost'}
            onClick={() =>
              void updateLayout({ focusMode: false, leftPanelOpen: !layout.leftPanelOpen })
            }
            data-testid="toggle-left-panel-btn"
            aria-pressed={showLeft}
          >
            Navigator
          </Button>
          <Button
            size="sm"
            variant={layout.rightPanelOpen && !layout.focusMode ? 'default' : 'ghost'}
            onClick={() =>
              void updateLayout({ focusMode: false, rightPanelOpen: !layout.rightPanelOpen })
            }
            data-testid="toggle-right-panel-btn"
            aria-pressed={showRight}
          >
            Inspector
          </Button>
          <Button
            size="sm"
            variant={layout.focusMode ? 'primary' : 'ghost'}
            onClick={() => void updateLayout({ focusMode: !layout.focusMode })}
            data-testid="toggle-focus-mode-btn"
            aria-pressed={layout.focusMode}
          >
            {layout.focusMode ? 'Exit Focus' : 'Focus'}
          </Button>
          <ThemeToggle
            theme={preferences?.theme ?? 'light'}
            systemTheme={systemTheme}
            onSelectTheme={(theme) => void updatePreferences({ theme })}
            size="sm"
            testId="topbar-theme-toggle-btn"
          />
          <Button size="sm" variant="ghost" onClick={() => setView('preferences')}>
            Preferences
          </Button>
        </div>
      </header>

      {/* Main 3-Column Body */}
      <div className="workspace-body">
        {showLeft ? (
          <>
            <aside
              className="workspace-panel workspace-panel--left"
              style={{ width: `${leftWidth}px` }}
              aria-label="Project Navigator"
              data-testid="left-navigator"
            >
              <div className="workspace-panel__header">
                <span>Project Navigator</span>
                {!activeProject.readOnly ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setNewDocOpen(true)}
                    data-testid="nav-new-doc-btn"
                  >
                    + Doc
                  </Button>
                ) : null}
              </div>

              <nav className="workspace-panel__content" aria-label="Project Navigation">
                <div className="studio-stack" style={{ gap: '4px' }}>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'overview' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('overview')}
                  >
                    <span>Project Overview</span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'package' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('package')}
                    data-testid="nav-package-settings-btn"
                  >
                    <span>Package & Settings</span>
                  </button>
                </div>

                <div className="studio-stack" style={{ gap: '4px', marginTop: '8px' }}>
                  <div
                    style={{
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      color: 'var(--ucs-color-text-muted)',
                      padding: '0 8px',
                    }}
                  >
                    Documents ({activeProject.documents.length})
                  </div>
                  {activeProject.documents.length === 0 ? (
                    <p
                      style={{
                        fontSize: '0.8125rem',
                        color: 'var(--ucs-color-text-secondary)',
                        padding: '0 8px',
                        margin: 0,
                      }}
                    >
                      No documents yet.
                    </p>
                  ) : (
                    activeProject.documents.map((doc) => {
                      const tabId = `doc:${doc.id}`;
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          data-testid={`nav-doc-${doc.id}`}
                          className={`nav-item ${activeTabId === tabId ? 'nav-item--active' : ''}`}
                          onClick={() => void openTab(tabId)}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {doc.title}
                          </span>
                          <Badge tone="neutral">{doc.sections.length}</Badge>
                        </button>
                      );
                    })
                  )}
                </div>
              </nav>
            </aside>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize left navigator"
              aria-valuemin={180}
              aria-valuemax={520}
              aria-valuenow={leftWidth}
              tabIndex={0}
              className="workspace-resizer"
              data-testid="left-resizer"
              onPointerDown={(e) => startResize('left', e)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  void updateLayout({ leftPanelWidth: Math.max(180, leftWidth - 20) });
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  void updateLayout({ leftPanelWidth: Math.min(520, leftWidth + 20) });
                }
              }}
            />
          </>
        ) : null}

        {/* Central Multi-Tab Work Surface */}
        <main className="workspace-center" aria-label="Central Work Surface">
          <div className="workspace-tabs" role="tablist" aria-label="Open Workspace Tabs">
            {(layout.openTabIds.length > 0 ? layout.openTabIds : ['overview']).map((tabId) => {
              const isActive = activeTabId === tabId;
              return (
                <div
                  key={tabId}
                  role="tab"
                  aria-selected={isActive}
                  tabIndex={0}
                  data-testid={`workspace-tab-${tabId}`}
                  className={`workspace-tab ${isActive ? 'workspace-tab--active' : ''}`}
                  onClick={() => void openTab(tabId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void openTab(tabId);
                    }
                  }}
                >
                  <span>{tabLabel(tabId)}</span>
                  {layout.openTabIds.length > 1 ? (
                    <button
                      type="button"
                      className="workspace-tab__close"
                      aria-label={`Close ${tabLabel(tabId)} tab`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void closeTab(tabId);
                      }}
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="workspace-surface">
            <div className="workspace-surface__paper">
              {activeProject.integrity.warnings.length > 0 ? (
                <Banner tone="warning">{activeProject.integrity.warnings.join(' ')}</Banner>
              ) : null}

              {activeTabId === 'overview' ? (
                <>
                  <div>
                    <div className="studio-row" style={{ marginBottom: '8px' }}>
                      <Badge tone="info">{activeProject.manifest.projectType}</Badge>
                      <Badge tone="neutral">Format v{activeProject.manifest.formatVersion}</Badge>
                      <Badge tone="neutral">
                        DB Schema v{activeProject.manifest.database.schemaVersion}
                      </Badge>
                    </div>
                    <h1 className="studio-hero__title">{activeProject.manifest.title}</h1>
                    {activeProject.manifest.subtitle ? (
                      <p className="studio-hero__lead">{activeProject.manifest.subtitle}</p>
                    ) : null}
                  </div>

                  <div className="studio-row">
                    {!activeProject.readOnly ? (
                      <Button
                        variant="primary"
                        onClick={() => setNewDocOpen(true)}
                        data-testid="overview-new-doc-btn"
                      >
                        New Document
                      </Button>
                    ) : null}
                    <Button onClick={() => void openTab('package')}>Package & Settings</Button>
                    <Button onClick={() => void duplicateProject(activeProject.manifest.projectId)}>
                      Duplicate Project
                    </Button>
                    {!activeProject.readOnly ? (
                      <Button
                        onClick={() =>
                          void archiveProject(
                            activeProject.manifest.projectId,
                            !activeProject.manifest.archived,
                          )
                        }
                      >
                        {activeProject.manifest.archived ? 'Unarchive Project' : 'Archive Project'}
                      </Button>
                    ) : null}
                  </div>

                  <section aria-labelledby="overview-docs-heading">
                    <h2 id="overview-docs-heading" className="studio-card__title">
                      Project Documents ({activeProject.documents.length})
                    </h2>
                    {activeProject.documents.length === 0 ? (
                      <EmptyState
                        title="No documents in this project yet"
                        description="Create your first structured document to organize chapters and sections."
                        action={
                          !activeProject.readOnly ? (
                            <Button variant="primary" onClick={() => setNewDocOpen(true)}>
                              Create First Document
                            </Button>
                          ) : undefined
                        }
                      />
                    ) : (
                      <div className="recent-list">
                        {activeProject.documents.map((doc) => (
                          <div key={doc.id} className="recent-item">
                            <div className="recent-item__meta">
                              <span className="recent-item__title">{doc.title}</span>
                              <span className="ucs-field__hint">
                                {doc.documentType} · {doc.language} · {doc.sections.length}{' '}
                                {doc.sections.length === 1 ? 'section' : 'sections'}
                              </span>
                            </div>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => void openTab(`doc:${doc.id}`)}
                            >
                              Open Tab
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </>
              ) : activeTabId === 'package' ? (
                <>
                  <div>
                    <h1 className="studio-hero__title">Package & Project Settings</h1>
                    <p className="studio-hero__lead">
                      Manifest compatibility metadata, editable project identity, and local SQLite
                      package integrity verification.
                    </p>
                  </div>

                  <form onSubmit={handleSaveProjectMeta} className="studio-stack">
                    <div className="ucs-field">
                      <label htmlFor="meta-title" className="ucs-field__label">
                        Title
                      </label>
                      <input
                        id="meta-title"
                        data-testid="settings-project-title"
                        className="ucs-input"
                        value={metaTitle}
                        disabled={activeProject.readOnly}
                        onChange={(e) => setMetaTitle(e.target.value)}
                        required
                      />
                    </div>
                    <div className="studio-grid-2">
                      <div className="ucs-field">
                        <label htmlFor="meta-subtitle" className="ucs-field__label">
                          Subtitle
                        </label>
                        <input
                          id="meta-subtitle"
                          className="ucs-input"
                          value={metaSubtitle}
                          disabled={activeProject.readOnly}
                          onChange={(e) => setMetaSubtitle(e.target.value)}
                        />
                      </div>
                      <div className="ucs-field">
                        <label htmlFor="meta-author" className="ucs-field__label">
                          Author / Owner
                        </label>
                        <input
                          id="meta-author"
                          className="ucs-input"
                          value={metaAuthor}
                          disabled={activeProject.readOnly}
                          onChange={(e) => setMetaAuthor(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="ucs-field">
                      <label htmlFor="meta-lang" className="ucs-field__label">
                        Language
                      </label>
                      <input
                        id="meta-lang"
                        className="ucs-input"
                        value={metaLanguage}
                        disabled={activeProject.readOnly}
                        onChange={(e) => setMetaLanguage(e.target.value)}
                      />
                    </div>
                    <div className="ucs-field">
                      <label htmlFor="meta-desc" className="ucs-field__label">
                        Description
                      </label>
                      <textarea
                        id="meta-desc"
                        className="ucs-textarea"
                        value={metaDescription}
                        disabled={activeProject.readOnly}
                        onChange={(e) => setMetaDescription(e.target.value)}
                      />
                    </div>
                    {!activeProject.readOnly ? (
                      <div className="studio-row">
                        <Button
                          type="submit"
                          variant="primary"
                          data-testid="settings-save-meta-btn"
                        >
                          Save Project Metadata
                        </Button>
                      </div>
                    ) : null}
                  </form>

                  <section className="studio-stack" aria-labelledby="pkg-verify-heading">
                    <div className="studio-row studio-row--between">
                      <h2
                        id="pkg-verify-heading"
                        className="studio-card__title"
                        style={{ margin: 0 }}
                      >
                        Package Integrity & Portability
                      </h2>
                      <Button
                        size="sm"
                        onClick={() => void handleVerifyPackage()}
                        data-testid="verify-package-btn"
                      >
                        Verify Package Now
                      </Button>
                    </div>
                    {integrityNote ? (
                      <Banner tone={integrityNote.tone}>{integrityNote.message}</Banner>
                    ) : null}
                    <dl className="kv-list">
                      <div className="kv-row">
                        <dt>Package Path</dt>
                        <dd className="studio-mono">{activeProject.packagePath}</dd>
                      </div>
                      <div className="kv-row">
                        <dt>Compatibility Versions (§37.3)</dt>
                        <dd className="studio-mono">
                          format={activeProject.manifest.formatVersion} · minReader=
                          {activeProject.manifest.minimumReaderVersion} · createdBy=
                          {activeProject.manifest.createdByVersion} · lastSavedBy=
                          {activeProject.manifest.lastSavedByVersion}
                        </dd>
                      </div>
                    </dl>
                  </section>
                </>
              ) : activeDocument ? (
                <>
                  <div>
                    <div className="studio-row" style={{ marginBottom: '8px' }}>
                      <Badge tone="info">{activeDocument.documentType}</Badge>
                      <Badge tone="neutral">Schema v{activeDocument.schemaVersion}</Badge>
                    </div>
                    <h1 className="studio-hero__title" data-testid="active-document-heading">
                      {activeDocument.title}
                    </h1>
                  </div>

                  <Banner tone="info">
                    M1 Desktop Shell & Portable Package: document identity, metadata, and section
                    hierarchy are durably persisted in SQLite WAL. Rich ProseMirror manuscript body
                    editing arrives in Milestone M2–M3.
                  </Banner>

                  <form onSubmit={handleSaveDocMeta} className="studio-stack">
                    <div className="studio-grid-2">
                      <div className="ucs-field">
                        <label htmlFor="doc-title-input" className="ucs-field__label">
                          Document Title
                        </label>
                        <input
                          id="doc-title-input"
                          data-testid="doc-title-input"
                          className="ucs-input"
                          value={editDocTitle}
                          disabled={activeProject.readOnly}
                          onChange={(e) => setEditDocTitle(e.target.value)}
                          required
                        />
                      </div>
                      <div className="ucs-field">
                        <label htmlFor="doc-lang-input" className="ucs-field__label">
                          Language
                        </label>
                        <input
                          id="doc-lang-input"
                          className="ucs-input"
                          value={editDocLanguage}
                          disabled={activeProject.readOnly}
                          onChange={(e) => setEditDocLanguage(e.target.value)}
                        />
                      </div>
                    </div>
                    {!activeProject.readOnly ? (
                      <div className="studio-row studio-row--between">
                        <Button type="submit" variant="primary" data-testid="doc-save-meta-btn">
                          Save Document Properties
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => setDeleteConfirmDoc(activeDocument)}
                          data-testid="doc-delete-btn"
                        >
                          Delete Document
                        </Button>
                      </div>
                    ) : null}
                  </form>

                  <section className="studio-stack" aria-labelledby="sections-heading">
                    <h2 id="sections-heading" className="studio-card__title" style={{ margin: 0 }}>
                      Sections Outline ({activeDocument.sections.length})
                    </h2>
                    {activeDocument.sections.length === 0 ? (
                      <p className="ucs-field__hint">
                        No sections yet. Add a chapter or section below.
                      </p>
                    ) : (
                      <div className="recent-list" data-testid="document-sections-list">
                        {activeDocument.sections.map((sec) => (
                          <div key={sec.id} className="recent-item">
                            <div className="studio-row">
                              <span className="studio-mono">#{sec.position + 1}</span>
                              <strong>{sec.title}</strong>
                            </div>
                            <Badge tone="neutral">{sec.kind}</Badge>
                          </div>
                        ))}
                      </div>
                    )}

                    {!activeProject.readOnly ? (
                      <form onSubmit={handleAddSection} className="studio-row">
                        <input
                          aria-label="New section title"
                          data-testid="new-section-title"
                          className="ucs-input"
                          style={{ flex: 1 }}
                          placeholder="Add chapter or section title…"
                          value={newSectionTitle}
                          onChange={(e) => setNewSectionTitle(e.target.value)}
                        />
                        <select
                          aria-label="New section kind"
                          className="ucs-select"
                          style={{ width: '150px' }}
                          value={newSectionKind}
                          onChange={(e) => setNewSectionKind(e.target.value as SectionKind)}
                        >
                          <option value="chapter">Chapter</option>
                          <option value="part">Part</option>
                          <option value="section">Section</option>
                          <option value="frontmatter">Frontmatter</option>
                          <option value="backmatter">Backmatter</option>
                        </select>
                        <Button type="submit" variant="primary" data-testid="add-section-btn">
                          Add Section
                        </Button>
                      </form>
                    ) : null}
                  </section>
                </>
              ) : (
                <EmptyState
                  title="Select a document"
                  description="Choose a document from the Navigator or create a new one."
                />
              )}
            </div>
          </div>
        </main>

        {showRight ? (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize right inspector"
              aria-valuemin={220}
              aria-valuemax={520}
              aria-valuenow={rightWidth}
              tabIndex={0}
              className="workspace-resizer"
              data-testid="right-resizer"
              onPointerDown={(e) => startResize('right', e)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  void updateLayout({ rightPanelWidth: Math.min(520, rightWidth + 20) });
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  void updateLayout({ rightPanelWidth: Math.max(220, rightWidth - 20) });
                }
              }}
            />
            <aside
              className="workspace-panel workspace-panel--right"
              style={{ width: `${rightWidth}px` }}
              aria-label="Context Inspector"
              data-testid="right-inspector"
            >
              <div className="workspace-panel__header">
                <span>Inspector</span>
                <Badge tone="neutral">{activeDocument ? 'Document' : 'Project'}</Badge>
              </div>
              <div className="workspace-panel__content">
                {activeDocument ? (
                  <dl className="kv-list">
                    <div className="kv-row">
                      <dt>Document ID</dt>
                      <dd className="studio-mono">{activeDocument.id}</dd>
                    </div>
                    <div className="kv-row">
                      <dt>Type</dt>
                      <dd>{activeDocument.documentType}</dd>
                    </div>
                    <div className="kv-row">
                      <dt>Language</dt>
                      <dd>{activeDocument.language}</dd>
                    </div>
                    <div className="kv-row">
                      <dt>Sections</dt>
                      <dd>{activeDocument.sections.length}</dd>
                    </div>
                    <div className="kv-row">
                      <dt>Updated</dt>
                      <dd>{new Date(activeDocument.updatedAt).toLocaleString()}</dd>
                    </div>
                  </dl>
                ) : (
                  <dl className="kv-list">
                    <div className="kv-row">
                      <dt>Project ID</dt>
                      <dd className="studio-mono">{activeProject.manifest.projectId}</dd>
                    </div>
                    <div className="kv-row">
                      <dt>Intent</dt>
                      <dd>{activeProject.manifest.projectType}</dd>
                    </div>
                    <div className="kv-row">
                      <dt>Access Mode</dt>
                      <dd>{activeProject.compatibilityMode}</dd>
                    </div>
                    <div className="kv-row">
                      <dt>Asset Store</dt>
                      <dd className="studio-mono">
                        {activeProject.manifest.assetStore.path} (
                        {activeProject.manifest.assetStore.algorithm})
                      </dd>
                    </div>
                    <div className="kv-row">
                      <dt>Database</dt>
                      <dd className="studio-mono">{activeProject.manifest.database.path}</dd>
                    </div>
                    <div className="kv-row">
                      <dt>Integrity</dt>
                      <dd>
                        <Badge tone={activeProject.integrity.valid ? 'success' : 'warning'}>
                          {activeProject.integrity.valid ? 'Verified OK' : 'Warnings present'}
                        </Badge>
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            </aside>
          </>
        ) : null}
      </div>

      {/* Bottom Status Area (§14.2, §23.3, §24.4) — NEVER hidden even in Focus Mode */}
      <footer className="studio-statusbar" aria-label="Workspace Status Bar">
        <div className="studio-statusbar__group">
          <SaveStateBadge state={saveState} />
          <span>{tabLabel(activeTabId)}</span>
          <span>
            {activeProject.documents.length}{' '}
            {activeProject.documents.length === 1 ? 'document' : 'documents'}
          </span>
        </div>
        <div className="studio-statusbar__group">
          <span>Local Offline · SQLite WAL</span>
          <button
            type="button"
            className="ucs-btn ucs-btn--ghost ucs-btn--sm"
            onClick={() => void resetLayout()}
            data-testid="status-reset-layout-btn"
          >
            Reset Layout
          </button>
        </div>
      </footer>

      <Dialog
        open={newDocOpen}
        title="New Document"
        onClose={() => setNewDocOpen(false)}
        testId="new-document-dialog"
      >
        <form onSubmit={handleCreateDocument} className="studio-stack">
          <div className="ucs-field">
            <label htmlFor="new-doc-title" className="ucs-field__label">
              Document Title *
            </label>
            <input
              id="new-doc-title"
              data-testid="new-doc-title-input"
              className="ucs-input"
              placeholder="e.g., Part II — Field Notes"
              value={newDocTitle}
              onChange={(e) => setNewDocTitle(e.target.value)}
              autoFocus
              required
            />
          </div>
          <div className="ucs-field">
            <label htmlFor="new-doc-type" className="ucs-field__label">
              Document Type
            </label>
            <select
              id="new-doc-type"
              className="ucs-select"
              value={newDocType}
              onChange={(e) => setNewDocType(e.target.value as DocumentType)}
            >
              <option value="manuscript">Manuscript</option>
              <option value="chapter">Chapter</option>
              <option value="frontmatter">Frontmatter</option>
              <option value="backmatter">Backmatter</option>
              <option value="notes">Notes</option>
            </select>
          </div>
          <div className="studio-row studio-row--between">
            <Button variant="ghost" onClick={() => setNewDocOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" data-testid="new-doc-submit-btn">
              Create Document
            </Button>
          </div>
        </form>
      </Dialog>
      <Dialog
        open={Boolean(deleteConfirmDoc)}
        title="Delete Document"
        onClose={() => setDeleteConfirmDoc(null)}
        testId="confirm-delete-doc-dialog"
      >
        {deleteConfirmDoc ? (
          <div className="studio-stack">
            <Banner tone="warning">
              Deleting &ldquo;{deleteConfirmDoc.title}&rdquo; will permanently remove this document
              and its {deleteConfirmDoc.sections.length}{' '}
              {deleteConfirmDoc.sections.length === 1 ? 'section' : 'sections'} from the local
              project database. Duplicate your project first if you need a backup copy.
            </Banner>
            <div className="studio-row studio-row--between">
              <Button variant="ghost" onClick={() => setDeleteConfirmDoc(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                data-testid="confirm-delete-doc-btn"
                onClick={async () => {
                  const id = deleteConfirmDoc.id;
                  setDeleteConfirmDoc(null);
                  await deleteDocument(id);
                }}
              >
                Delete Permanently
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
