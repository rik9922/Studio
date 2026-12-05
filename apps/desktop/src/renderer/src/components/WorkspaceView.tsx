import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DocumentContentResult,
  DocumentSummary,
  DocumentType,
  ManuscriptDocument,
  ResearchSource,
  ReviewSuggestion,
  ReviewThread,
  RevisionCompareResult,
  RevisionSummary,
  SectionKind,
} from '@ucs/contracts';
import {
  Badge,
  Banner,
  Button,
  Dialog,
  EmptyState,
  SaveStateBadge,
  ThemeToggle,
} from '@ucs/design-system';
import { extractPlainText } from '@ucs/domain';
import { useSystemTheme } from '../hooks/useSystemTheme.js';
import { invokeCommand } from '../ipc-client.js';
import { useStudioStore } from '../store/useStudioStore.js';
import {
  LayoutGrid,
  Search,
  Image,
  BookOpen,
  MessageSquareCheck,
  FileInput,
  Layers,
  BookMarked,
  Box,
  Puzzle,
  RefreshCw,
  HardDriveDownload,
  FileText,
  Columns2,
  Kanban,
  MessageSquarePlus,
  PenLine,
} from 'lucide-react';

const STUDIO_PERSONAS: ReadonlyArray<{
  id: string;
  label: string;
  tab: string;
  icon: typeof PenLine;
  matches: (tabId: string) => boolean;
}> = [
  {
    id: 'write',
    label: 'Write',
    tab: 'overview',
    icon: PenLine,
    matches: (t) => t === 'overview' || t.startsWith('doc:') || t === 'review' || t === 'search',
  },
  {
    id: 'research',
    label: 'Research',
    tab: 'research',
    icon: BookOpen,
    matches: (t) => t === 'research',
  },
  {
    id: 'layout',
    label: 'Layout',
    tab: 'composition',
    icon: Layers,
    matches: (t) => t === 'composition',
  },
  {
    id: 'publish',
    label: 'Publish',
    tab: 'publish',
    icon: BookMarked,
    matches: (t) => t === 'publish',
  },
  { id: '3d', label: '3D Book', tab: 'preview3d', icon: Box, matches: (t) => t === 'preview3d' },
];
import { AssetsStudioView } from './AssetsStudioView.js';
import { CompositionStudioView } from './CompositionStudioView.js';
import { ExtensionsView } from './ExtensionsView.js';
import { ImportStudioView } from './ImportStudioView.js';
import { Preview3DView } from './Preview3DView.js';
import { PublishStudioView } from './PublishStudioView.js';
import { ResearchStudioView } from './ResearchStudioView.js';
import { ReviewStudioView } from './ReviewStudioView.js';
import { SearchStudioView } from './SearchStudioView.js';
import { SyncStudioView } from './SyncStudioView.js';
import { ManuscriptEditor } from './editor/ManuscriptEditor.js';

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
  const updateDocumentGoal = useStudioStore((s) => s.updateDocumentGoal);
  const deleteDocument = useStudioStore((s) => s.deleteDocument);
  const createSection = useStudioStore((s) => s.createSection);
  const updateSection = useStudioStore((s) => s.updateSection);
  const deleteSection = useStudioStore((s) => s.deleteSection);
  const refreshActiveDocuments = useStudioStore((s) => s.refreshActiveDocuments);
  const setSaveState = useStudioStore((s) => s.setSaveState);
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
  const [backupNote, setBackupNote] = useState<{
    tone: 'success' | 'danger';
    message: string;
  } | null>(null);
  const [deleteConfirmDoc, setDeleteConfirmDoc] = useState<DocumentSummary | null>(null);

  // Active Document canonical content, outline, stats & revisions (M2-M3)
  const [docContent, setDocContent] = useState<DocumentContentResult | null>(null);
  const [editorDocSeed, setEditorDocSeed] = useState<{
    documentId: string;
    document: ManuscriptDocument;
  } | null>(null);
  const [revisions, setRevisions] = useState<RevisionSummary[]>([]);
  const [scrollToBlockIndex, setScrollToBlockIndex] = useState<number | null>(null);
  const loadSeqRef = useRef(0);
  const activeDocumentIdRef = useRef<string | null>(null);

  // Scrivener-Grade Writing Upgrades (Corkboard, Split Pane, Word Goal, Diff, Inline Review)
  const [docViewMode, setDocViewMode] = useState<'editor' | 'corkboard'>('editor');
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitSource, setSplitSource] = useState<string>('research');
  const [splitRefText, setSplitRefText] = useState<string>('');
  const [splitResearch, setSplitResearch] = useState<ResearchSource[]>([]);
  const [inlineReviewOpen, setInlineReviewOpen] = useState(false);
  const [docThreads, setDocThreads] = useState<ReviewThread[]>([]);
  const [docSuggestions, setDocSuggestions] = useState<ReviewSuggestion[]>([]);
  const [inlineCommentBody, setInlineCommentBody] = useState('');
  const [wordGoal, setWordGoal] = useState(1500);
  const [draggedSectionId, setDraggedSectionId] = useState<string | null>(null);
  const [dragOverSectionId, setDragOverSectionId] = useState<string | null>(null);
  const [synopsisDrafts, setSynopsisDrafts] = useState<Record<string, string>>({});
  const [revisionDiff, setRevisionDiff] = useState<RevisionCompareResult | null>(null);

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
    setBackupNote(null);
    setDeleteConfirmDoc(null);
  }, [activeProject?.manifest.projectId]);

  const activeTabId = layout.activeTabId ?? 'overview';
  const activeDocument: DocumentSummary | null =
    activeProject && activeTabId.startsWith('doc:')
      ? (activeProject.documents.find((d) => `doc:${d.id}` === activeTabId) ?? null)
      : null;
  activeDocumentIdRef.current = activeDocument?.id ?? null;

  useEffect(() => {
    if (activeDocument) {
      setEditDocTitle(activeDocument.title);
      setEditDocLanguage(activeDocument.language);
    }
  }, [activeDocument]);

  const loadActiveDocumentContent = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    if (!activeProject || !activeDocument) {
      setDocContent(null);
      setEditorDocSeed(null);
      setRevisions([]);
      return;
    }
    const targetProjectId = activeProject.manifest.projectId;
    const targetDocumentId = activeDocument.id;
    try {
      const [content, revList] = await Promise.all([
        invokeCommand('document.getContent', {
          projectId: targetProjectId,
          documentId: targetDocumentId,
        }),
        invokeCommand('revision.list', {
          projectId: targetProjectId,
          documentId: targetDocumentId,
        }),
      ]);
      if (seq !== loadSeqRef.current) return;
      setDocContent(content);
      setEditorDocSeed({ documentId: targetDocumentId, document: content.document });
      setRevisions(revList);
    } catch {
      if (seq !== loadSeqRef.current) return;
      setDocContent(null);
      setEditorDocSeed(null);
    }
  }, [activeProject, activeDocument]);

  useEffect(() => {
    void loadActiveDocumentContent();
  }, [activeProject?.manifest.projectId, activeDocument?.id]);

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

  const handleExternalDocumentModified = useCallback(
    (updated: DocumentContentResult) => {
      if (activeDocumentIdRef.current === updated.documentId) {
        setDocContent(updated);
        setEditorDocSeed({
          documentId: updated.documentId,
          document: updated.document,
        });
      }
      void refreshActiveDocuments();
    },
    [refreshActiveDocuments],
  );

  useEffect(() => {
    if (!activeDocument) return;
    setWordGoal(activeDocument.wordGoal ?? 1500);
    setSynopsisDrafts(
      Object.fromEntries(activeDocument.sections.map((s) => [s.id, s.synopsis ?? ''])),
    );
  }, [activeDocument]);

  useEffect(() => {
    const onStudioAction = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail === 'new-document' && !activeProject?.readOnly) {
        setNewDocOpen(true);
      }
    };
    window.addEventListener('ucs:studio-action', onStudioAction);
    return () => window.removeEventListener('ucs:studio-action', onStudioAction);
  }, [activeProject?.readOnly]);

  const tabLabel = (tabId: string): string => {
    if (tabId === 'overview') return 'Project Overview';
    if (tabId === 'search') return 'Search';
    if (tabId === 'assets') return 'Assets';
    if (tabId === 'research') return 'Research & Citations';
    if (tabId === 'review') return 'Review & Gates';
    if (tabId === 'import') return 'Import';
    if (tabId === 'composition') return 'Composition Studio';
    if (tabId === 'preview3d') return '3D Book Preview';
    if (tabId === 'publish') return 'Publish & Preview';
    if (tabId === 'extensions') return 'Extensions';
    if (tabId === 'sync') return 'Sync & Conflicts';
    if (tabId === 'package') return 'Package & Backup';
    if (tabId.startsWith('doc:')) {
      const doc = activeProject.documents.find((d) => `doc:${d.id}` === tabId);
      return doc ? doc.title : 'Document';
    }
    return tabId;
  };

  const handleSaveEditorContent = async (
    targetProjectId: string,
    targetDocumentId: string,
    nextDoc: ManuscriptDocument,
    createRevision = false,
  ): Promise<void> => {
    if (activeProject.readOnly) return;
    setSaveState('Saving');
    try {
      const updated = await invokeCommand('document.saveContent', {
        projectId: targetProjectId,
        documentId: targetDocumentId,
        document: nextDoc,
        ...(createRevision ? { createRevision: true, revisionSource: 'manual' as const } : {}),
      });
      if (activeDocumentIdRef.current === targetDocumentId) {
        setDocContent(updated);
        if (createRevision) {
          const revList = await invokeCommand('revision.list', {
            projectId: targetProjectId,
            documentId: targetDocumentId,
          });
          if (activeDocumentIdRef.current === targetDocumentId) {
            setRevisions(revList);
          }
        }
      }
      setSaveState('Saved');
    } catch {
      setSaveState('Save failed');
    }
  };

  const handleCreateManualRevision = async () => {
    if (!activeDocument || activeProject.readOnly) return;
    setSaveState('Saving');
    try {
      await invokeCommand('revision.create', {
        projectId: activeProject.manifest.projectId,
        documentId: activeDocument.id,
        source: 'manual',
      });
      const revList = await invokeCommand('revision.list', {
        projectId: activeProject.manifest.projectId,
        documentId: activeDocument.id,
      });
      setRevisions(revList);
      setSaveState('Saved');
    } catch {
      setSaveState('Save failed');
    }
  };

  const handleRestoreRevision = async (revisionId: string) => {
    if (!activeDocument || activeProject.readOnly) return;
    setSaveState('Saving');
    try {
      const restored = await invokeCommand('revision.restore', {
        projectId: activeProject.manifest.projectId,
        documentId: activeDocument.id,
        revisionId,
      });
      setDocContent(restored);
      setEditorDocSeed({ documentId: activeDocument.id, document: restored.document });
      const revList = await invokeCommand('revision.list', {
        projectId: activeProject.manifest.projectId,
        documentId: activeDocument.id,
      });
      setRevisions(revList);
      setSaveState('Saved');
    } catch {
      setSaveState('Save failed');
    }
  };

  const handleCreateLocalBackup = async () => {
    try {
      const res = await invokeCommand('backup.create', {
        projectId: activeProject.manifest.projectId,
      });
      setBackupNote({
        tone: 'success',
        message: `SQLite backup created (${res.byteSize} bytes, integrity ${res.integrityOk ? 'OK' : 'FAILED'}) at ${res.backupPath}`,
      });
    } catch (err) {
      setBackupNote({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Backup failed.',
      });
    }
  };

  const handleExportPortableArchive = async () => {
    try {
      const res = await invokeCommand('backup.exportArchive', {
        projectId: activeProject.manifest.projectId,
      });
      setBackupNote({
        tone: 'success',
        message: `Portable archive exported (${res.fileCount} files, ${res.byteSize} bytes) to ${res.archivePath}`,
      });
    } catch (err) {
      setBackupNote({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Archive export failed.',
      });
    }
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

        <nav
          className="studio-persona-bar"
          aria-label="Studio Personas"
          data-testid="studio-persona-bar"
        >
          {STUDIO_PERSONAS.map((p) => {
            const Icon = p.icon;
            const active = p.matches(activeTabId);
            return (
              <button
                key={p.id}
                type="button"
                className={`studio-persona ${active ? 'studio-persona--active' : ''}`}
                aria-pressed={active}
                onClick={() => void openTab(p.tab)}
                data-testid={`persona-${p.id}-btn`}
              >
                <Icon size={15} strokeWidth={1.85} aria-hidden="true" />
                <span>{p.label}</span>
              </button>
            );
          })}
        </nav>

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
                <div className="studio-stack" style={{ gap: '3px' }}>
                  <div className="nav-section-label">Studio</div>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'overview' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('overview')}
                  >
                    <span className="nav-item__label">
                      <LayoutGrid size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Project Overview</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'research' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('research')}
                    data-testid="nav-research-btn"
                  >
                    <span className="nav-item__label">
                      <BookOpen size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Research &amp; Citations</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'composition' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('composition')}
                    data-testid="nav-composition-btn"
                  >
                    <span className="nav-item__label">
                      <Layers size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Page Layout</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'publish' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('publish')}
                    data-testid="nav-publish-btn"
                  >
                    <span className="nav-item__label">
                      <BookMarked size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Publish &amp; Preview</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'preview3d' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('preview3d')}
                    data-testid="nav-preview3d-btn"
                  >
                    <span className="nav-item__label">
                      <Box size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>3D Book Preview</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'review' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('review')}
                    data-testid="nav-review-btn"
                  >
                    <span className="nav-item__label">
                      <MessageSquareCheck size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Review &amp; Gates</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'search' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('search')}
                    data-testid="nav-search-btn"
                  >
                    <span className="nav-item__label">
                      <Search size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Search</span>
                    </span>
                  </button>
                </div>

                <div className="nav-divider" />

                <div className="studio-stack" style={{ gap: '3px' }}>
                  <div className="nav-section-label">Library &amp; Tools</div>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'assets' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('assets')}
                    data-testid="nav-assets-btn"
                  >
                    <span className="nav-item__label">
                      <Image size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Assets</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'import' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('import')}
                    data-testid="nav-import-btn"
                  >
                    <span className="nav-item__label">
                      <FileInput size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Import (MD / DOCX)</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'sync' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('sync')}
                    data-testid="nav-sync-btn"
                  >
                    <span className="nav-item__label">
                      <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Sync &amp; Conflicts</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'extensions' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('extensions')}
                    data-testid="nav-extensions-btn"
                  >
                    <span className="nav-item__label">
                      <Puzzle size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Extensions</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`nav-item ${activeTabId === 'package' ? 'nav-item--active' : ''}`}
                    onClick={() => void openTab('package')}
                    data-testid="nav-package-settings-btn"
                  >
                    <span className="nav-item__label">
                      <HardDriveDownload size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Package &amp; Backup</span>
                    </span>
                  </button>
                </div>

                <div className="nav-divider" />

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
                          <span className="nav-item__label" style={{ overflow: 'hidden' }}>
                            <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {doc.title}
                            </span>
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

          <div
            className={`workspace-surface ${
              activeTabId === 'composition' ||
              activeTabId === 'publish' ||
              activeTabId === 'preview3d' ||
              (activeTabId.startsWith('doc:') && (docViewMode === 'corkboard' || splitOpen))
                ? 'workspace-surface--full'
                : ''
            }`}
          >
            <div
              className={`workspace-surface__paper ${
                activeTabId === 'composition' ||
                activeTabId === 'publish' ||
                activeTabId === 'preview3d' ||
                (activeTabId.startsWith('doc:') && (docViewMode === 'corkboard' || splitOpen))
                  ? 'workspace-surface__paper--full'
                  : ''
              }`}
            >
              {activeProject.integrity.warnings.length > 0 ? (
                <Banner tone="warning">{activeProject.integrity.warnings.join(' ')}</Banner>
              ) : null}

              {activeTabId === 'overview' ? (
                <>
                  <div>
                    <div className="studio-row" style={{ marginBottom: '8px' }}>
                      <Badge tone="info">{activeProject.manifest.projectType}</Badge>
                      <Badge tone="neutral">
                        {activeProject.documents.length}{' '}
                        {activeProject.documents.length === 1 ? 'document' : 'documents'}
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
                    <Button onClick={() => void openTab('assets')}>Assets</Button>
                    <Button onClick={() => void openTab('research')}>Research</Button>
                    <Button onClick={() => void openTab('review')}>Review &amp; Gates</Button>
                    <Button onClick={() => void openTab('import')}>Import MD / DOCX</Button>
                    <Button onClick={() => void openTab('composition')}>Composition Studio</Button>
                    <Button onClick={() => void openTab('publish')}>Publish & Preview</Button>
                    <Button onClick={() => void openTab('preview3d')}>3D Preview</Button>
                    <Button onClick={() => void openTab('extensions')}>Extensions</Button>
                    <Button onClick={() => void openTab('sync')}>Sync &amp; Conflicts</Button>
                    <Button onClick={() => void openTab('package')}>Package & Backup</Button>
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
              ) : activeTabId === 'search' ? (
                <SearchStudioView
                  projectId={activeProject.manifest.projectId}
                  onOpenDocument={(docId) => void openTab(`doc:${docId}`)}
                />
              ) : activeTabId === 'assets' ? (
                <AssetsStudioView
                  projectId={activeProject.manifest.projectId}
                  readOnly={activeProject.readOnly}
                  coverAssetId={activeProject.manifest.coverAssetId ?? null}
                  onSetCoverAsset={async (assetId) => {
                    await updateProjectMetadata({
                      projectId: activeProject.manifest.projectId,
                      coverAssetId: assetId,
                    });
                  }}
                />
              ) : activeTabId === 'research' ? (
                <ResearchStudioView
                  projectId={activeProject.manifest.projectId}
                  documents={activeProject.documents}
                  readOnly={activeProject.readOnly}
                  onOpenDocument={(docId) => void openTab(`doc:${docId}`)}
                />
              ) : activeTabId === 'review' ? (
                <ReviewStudioView
                  projectId={activeProject.manifest.projectId}
                  documents={activeProject.documents}
                  readOnly={activeProject.readOnly}
                  onOpenDocument={(docId) => void openTab(`doc:${docId}`)}
                  onDocumentModified={handleExternalDocumentModified}
                />
              ) : activeTabId === 'import' ? (
                <ImportStudioView
                  projectId={activeProject.manifest.projectId}
                  readOnly={activeProject.readOnly}
                  onDocumentImported={async (docId) => {
                    await refreshActiveDocuments();
                    await openTab(`doc:${docId}`);
                  }}
                  onOpenDocument={(docId) => void openTab(`doc:${docId}`)}
                />
              ) : activeTabId === 'composition' ? (
                <CompositionStudioView
                  projectId={activeProject.manifest.projectId}
                  readOnly={activeProject.readOnly}
                />
              ) : activeTabId === 'publish' ? (
                <PublishStudioView
                  projectId={activeProject.manifest.projectId}
                  manifest={activeProject.manifest}
                  documents={activeProject.documents}
                  readOnly={activeProject.readOnly}
                />
              ) : activeTabId === 'preview3d' ? (
                <Preview3DView
                  projectId={activeProject.manifest.projectId}
                  manifest={activeProject.manifest}
                  documents={activeProject.documents}
                  reducedMotion={preferences?.reducedMotion ?? false}
                  onReturnTo2DProof={() => void openTab('publish')}
                />
              ) : activeTabId === 'extensions' ? (
                <ExtensionsView projectId={activeProject.manifest.projectId} />
              ) : activeTabId === 'sync' ? (
                <SyncStudioView
                  projectId={activeProject.manifest.projectId}
                  readOnly={activeProject.readOnly}
                  onDocumentModified={handleExternalDocumentModified}
                />
              ) : activeTabId === 'package' ? (
                <>
                  <div>
                    <h1 className="studio-hero__title">Package & Project Settings</h1>
                    <p className="studio-hero__lead">
                      Editable project identity, package metadata, and local integrity verification.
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
                        <dt>Compatibility Versions</dt>
                        <dd className="studio-mono">
                          format={activeProject.manifest.formatVersion} · minReader=
                          {activeProject.manifest.minimumReaderVersion} · createdBy=
                          {activeProject.manifest.createdByVersion} · lastSavedBy=
                          {activeProject.manifest.lastSavedByVersion}
                        </dd>
                      </div>
                    </dl>
                  </section>

                  <section className="studio-stack" aria-labelledby="pkg-backup-heading">
                    <div className="studio-row studio-row--between">
                      <h2
                        id="pkg-backup-heading"
                        className="studio-card__title"
                        style={{ margin: 0 }}
                      >
                        Backups & Portable Archive
                      </h2>
                    </div>
                    <div className="studio-row">
                      <Button
                        onClick={() => void handleCreateLocalBackup()}
                        data-testid="create-backup-btn"
                      >
                        Create Local Backup
                      </Button>
                      <Button
                        variant="primary"
                        onClick={() => void handleExportPortableArchive()}
                        data-testid="export-archive-btn"
                      >
                        Export Portable Archive (.zip)
                      </Button>
                    </div>
                    {backupNote ? (
                      <Banner tone={backupNote.tone}>{backupNote.message}</Banner>
                    ) : null}
                  </section>
                </>
              ) : activeDocument ? (
                <>
                  <div className="studio-row studio-row--between" style={{ flexWrap: 'wrap' }}>
                    <div>
                      <div className="studio-row" style={{ marginBottom: '8px' }}>
                        <Badge tone="info">{activeDocument.documentType}</Badge>
                        {docContent ? (
                          <>
                            <Badge tone="neutral">{docContent.stats.wordCount} words</Badge>
                            <Badge tone="neutral">
                              ~{docContent.stats.readingTimeMinutes} min read
                            </Badge>
                            {wordGoal > 0 ? (
                              <Badge
                                tone={
                                  docContent.stats.wordCount >= wordGoal ? 'success' : 'neutral'
                                }
                              >
                                Goal{' '}
                                {Math.min(
                                  100,
                                  Math.round((docContent.stats.wordCount / wordGoal) * 100),
                                )}
                                %
                              </Badge>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                      <h1 className="studio-hero__title" data-testid="active-document-heading">
                        {activeDocument.title}
                      </h1>
                    </div>

                    <div className="studio-toolbar__group" data-testid="doc-studio-mode-bar">
                      <Button
                        size="sm"
                        variant={docViewMode === 'corkboard' ? 'primary' : 'ghost'}
                        onClick={() =>
                          setDocViewMode((m) => (m === 'editor' ? 'corkboard' : 'editor'))
                        }
                        data-testid="doc-corkboard-btn"
                      >
                        <Kanban size={14} style={{ marginRight: 4 }} />
                        Corkboard
                      </Button>
                      <Button
                        size="sm"
                        variant={splitOpen ? 'primary' : 'ghost'}
                        onClick={async () => {
                          const next = !splitOpen;
                          setSplitOpen(next);
                          if (next) {
                            const sources = await invokeCommand('research.listSources', {
                              projectId: activeProject.manifest.projectId,
                            });
                            setSplitResearch(sources);
                          }
                        }}
                        data-testid="doc-split-btn"
                      >
                        <Columns2 size={14} style={{ marginRight: 4 }} />
                        Split Reference
                      </Button>
                      <Button
                        size="sm"
                        variant={inlineReviewOpen ? 'primary' : 'ghost'}
                        onClick={async () => {
                          const next = !inlineReviewOpen;
                          setInlineReviewOpen(next);
                          if (next) {
                            const [th, su] = await Promise.all([
                              invokeCommand('review.listThreads', {
                                projectId: activeProject.manifest.projectId,
                                documentId: activeDocument.id,
                              }),
                              invokeCommand('review.listSuggestions', {
                                projectId: activeProject.manifest.projectId,
                                documentId: activeDocument.id,
                              }),
                            ]);
                            setDocThreads(th);
                            setDocSuggestions(su);
                          }
                        }}
                        data-testid="doc-inline-review-btn"
                      >
                        <MessageSquarePlus size={14} style={{ marginRight: 4 }} />
                        Inline Review
                      </Button>
                      <label className="studio-row" style={{ gap: '4px', fontSize: '0.75rem' }}>
                        Goal:
                        <input
                          aria-label="Document word count goal"
                          data-testid="doc-word-goal-input"
                          type="number"
                          min={50}
                          max={500000}
                          step={50}
                          className="ucs-input"
                          style={{ width: '78px', padding: '2px 6px' }}
                          value={wordGoal}
                          disabled={activeProject.readOnly}
                          onChange={(e) => setWordGoal(Math.max(0, Number(e.target.value) || 0))}
                          onBlur={() => {
                            if (!activeProject.readOnly && activeDocument) {
                              void updateDocumentGoal(activeDocument.id, wordGoal);
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  {docViewMode === 'corkboard' ? (
                    <div
                      data-testid="doc-corkboard-view"
                      className="studio-card studio-stack"
                      style={{ gap: '12px' }}
                    >
                      <div className="studio-row studio-row--between">
                        <div>
                          <strong>
                            Section Corkboard ({activeDocument.sections.length} cards)
                          </strong>
                          <span
                            className="ucs-field__hint"
                            style={{ marginLeft: '10px', fontSize: '0.78rem' }}
                          >
                            Drag cards to reorder · Edit synopses inline
                          </span>
                        </div>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => setDocViewMode('editor')}
                        >
                          Back to Manuscript Editor
                        </Button>
                      </div>
                      {activeDocument.sections.length === 0 ? (
                        <EmptyState
                          title="No section index cards"
                          description="Add chapters or scenes below to organize your manuscript on the corkboard."
                        />
                      ) : (
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                            gap: '12px',
                          }}
                        >
                          {activeDocument.sections.map((sec, idx) => (
                            <div
                              key={sec.id}
                              data-testid={`corkboard-card-${idx}`}
                              className={`studio-card studio-stack corkboard-card ${
                                dragOverSectionId === sec.id ? 'corkboard-card--drag-over' : ''
                              }`}
                              style={{ gap: '8px', padding: '12px' }}
                              draggable={!activeProject.readOnly}
                              onDragStart={(e) => {
                                setDraggedSectionId(sec.id);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', sec.id);
                              }}
                              onDragOver={(e) => {
                                if (!activeProject.readOnly && draggedSectionId) {
                                  e.preventDefault();
                                  setDragOverSectionId(sec.id);
                                }
                              }}
                              onDragLeave={() => {
                                if (dragOverSectionId === sec.id) {
                                  setDragOverSectionId(null);
                                }
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                const sourceId =
                                  draggedSectionId ?? e.dataTransfer.getData('text/plain');
                                setDraggedSectionId(null);
                                setDragOverSectionId(null);
                                if (sourceId && sourceId !== sec.id && !activeProject.readOnly) {
                                  void updateSection(activeDocument.id, sourceId, {
                                    targetPosition: idx,
                                  });
                                }
                              }}
                              onDragEnd={() => {
                                setDraggedSectionId(null);
                                setDragOverSectionId(null);
                              }}
                            >
                              <div className="studio-row studio-row--between">
                                <Badge tone="info">#{idx + 1}</Badge>
                                <Badge tone="neutral">{sec.kind}</Badge>
                              </div>
                              <strong>{sec.title}</strong>
                              <textarea
                                aria-label={`Synopsis for ${sec.title}`}
                                data-testid={`corkboard-synopsis-${idx}`}
                                className="ucs-textarea"
                                rows={3}
                                placeholder="Write a scene or chapter synopsis…"
                                value={synopsisDrafts[sec.id] ?? sec.synopsis ?? ''}
                                disabled={activeProject.readOnly}
                                onChange={(e) =>
                                  setSynopsisDrafts((prev) => ({
                                    ...prev,
                                    [sec.id]: e.target.value,
                                  }))
                                }
                                onBlur={() => {
                                  const draft = synopsisDrafts[sec.id] ?? '';
                                  if (!activeProject.readOnly && draft !== (sec.synopsis ?? '')) {
                                    void updateSection(activeDocument.id, sec.id, {
                                      synopsis: draft,
                                    });
                                  }
                                }}
                              />
                              {!activeProject.readOnly ? (
                                <div className="studio-row" style={{ gap: '6px' }}>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={idx === 0}
                                    onClick={() =>
                                      void updateSection(activeDocument.id, sec.id, {
                                        moveDirection: 'up',
                                      })
                                    }
                                  >
                                    ← Move
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={idx === activeDocument.sections.length - 1}
                                    onClick={() =>
                                      void updateSection(activeDocument.id, sec.id, {
                                        moveDirection: 'down',
                                      })
                                    }
                                  >
                                    Move →
                                  </Button>
                                </div>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      style={
                        splitOpen
                          ? {
                              display: 'grid',
                              gridTemplateColumns: 'minmax(360px, 1.35fr) minmax(260px, 1fr)',
                              gap: '14px',
                              alignItems: 'start',
                            }
                          : undefined
                      }
                    >
                      <div>
                        {editorDocSeed && editorDocSeed.documentId === activeDocument.id ? (
                          <ManuscriptEditor
                            key={activeDocument.id}
                            projectId={activeProject.manifest.projectId}
                            documentId={activeDocument.id}
                            initialDocument={editorDocSeed.document}
                            readOnly={activeProject.readOnly}
                            scrollToBlockIndex={scrollToBlockIndex}
                            onScrollHandled={() => setScrollToBlockIndex(null)}
                            onSaveContent={handleSaveEditorContent}
                            onDirtyChange={(dirty) => {
                              if (dirty && !activeProject.readOnly) {
                                setSaveState('Saving');
                              }
                            }}
                          />
                        ) : null}
                      </div>

                      {splitOpen ? (
                        <aside
                          className="studio-card studio-stack"
                          data-testid="doc-split-pane"
                          style={{ gap: '10px', maxHeight: '560px', overflow: 'auto' }}
                        >
                          <div className="studio-row studio-row--between">
                            <strong>Split Reference</strong>
                            <select
                              aria-label="Split reference source"
                              className="ucs-select"
                              value={splitSource}
                              onChange={async (e) => {
                                const val = e.target.value;
                                setSplitSource(val);
                                if (val === 'research') {
                                  const src = await invokeCommand('research.listSources', {
                                    projectId: activeProject.manifest.projectId,
                                  });
                                  setSplitResearch(src);
                                } else {
                                  const dc = await invokeCommand('document.getContent', {
                                    projectId: activeProject.manifest.projectId,
                                    documentId: val,
                                  });
                                  setSplitRefText(extractPlainText(dc.document));
                                }
                              }}
                            >
                              <option value="research">Research Sources</option>
                              {activeProject.documents
                                .filter((d) => d.id !== activeDocument.id)
                                .map((d) => (
                                  <option key={d.id} value={d.id}>
                                    Doc: {d.title}
                                  </option>
                                ))}
                            </select>
                          </div>

                          {splitSource === 'research' ? (
                            splitResearch.length === 0 ? (
                              <span
                                style={{
                                  fontSize: '0.8125rem',
                                  color: 'var(--ucs-color-text-secondary)',
                                }}
                              >
                                No research sources yet. Add sources in Research &amp; Citations to
                                view here.
                              </span>
                            ) : (
                              splitResearch.map((src) => (
                                <div
                                  key={src.id}
                                  style={{
                                    padding: '8px',
                                    border: '1px solid var(--ucs-color-border)',
                                    borderRadius: '6px',
                                    fontSize: '0.8125rem',
                                  }}
                                >
                                  <strong>{src.title}</strong>
                                  <div style={{ color: 'var(--ucs-color-text-secondary)' }}>
                                    {src.authors.join(', ') || 'Unknown author'}
                                  </div>
                                </div>
                              ))
                            )
                          ) : (
                            <pre
                              style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: '0.8125rem' }}
                            >
                              {splitRefText || '[Empty document]'}
                            </pre>
                          )}
                        </aside>
                      ) : null}
                    </div>
                  )}

                  {inlineReviewOpen ? (
                    <div
                      className="studio-card studio-stack"
                      data-testid="doc-inline-review-panel"
                      style={{ gap: '8px' }}
                    >
                      <div className="studio-row studio-row--between">
                        <strong>
                          Inline Review ({docThreads.length} threads · {docSuggestions.length}{' '}
                          suggestions)
                        </strong>
                        <Button size="sm" onClick={() => void openTab('review')}>
                          Open Full Review Studio
                        </Button>
                      </div>
                      {!activeProject.readOnly ? (
                        <div className="studio-row">
                          <input
                            aria-label="Quick inline comment"
                            className="ucs-input"
                            style={{ flex: 1 }}
                            placeholder="Post review note on this chapter…"
                            value={inlineCommentBody}
                            onChange={(e) => setInlineCommentBody(e.target.value)}
                          />
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={!inlineCommentBody.trim()}
                            onClick={async () => {
                              const created = await invokeCommand('review.createThread', {
                                projectId: activeProject.manifest.projectId,
                                documentId: activeDocument.id,
                                authorName: 'Author',
                                body: inlineCommentBody.trim(),
                              });
                              setInlineCommentBody('');
                              setDocThreads((prev) => [created, ...prev]);
                            }}
                          >
                            Post Note
                          </Button>
                        </div>
                      ) : null}
                      {docThreads.slice(0, 4).map((th) => (
                        <div key={th.id} style={{ fontSize: '0.8125rem' }}>
                          <Badge tone={th.status === 'open' ? 'warning' : 'success'}>
                            {th.status}
                          </Badge>{' '}
                          <strong>{th.comments[0]?.authorName ?? 'Reviewer'}:</strong>{' '}
                          {th.comments[0]?.body ?? ''}
                        </div>
                      ))}
                    </div>
                  ) : null}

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
                        {activeDocument.sections.map((sec, idx) => (
                          <div key={sec.id} className="recent-item">
                            <div className="studio-row">
                              <span className="studio-mono">#{sec.position + 1}</span>
                              <strong>{sec.title}</strong>
                            </div>
                            <div className="studio-row" style={{ gap: '6px' }}>
                              <Badge tone="neutral">{sec.kind}</Badge>
                              {!activeProject.readOnly ? (
                                <>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={idx === 0}
                                    onClick={() =>
                                      void updateSection(activeDocument.id, sec.id, {
                                        moveDirection: 'up',
                                      })
                                    }
                                    aria-label={`Move ${sec.title} up`}
                                  >
                                    ↑
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={idx === activeDocument.sections.length - 1}
                                    onClick={() =>
                                      void updateSection(activeDocument.id, sec.id, {
                                        moveDirection: 'down',
                                      })
                                    }
                                    aria-label={`Move ${sec.title} down`}
                                  >
                                    ↓
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => void deleteSection(activeDocument.id, sec.id)}
                                    aria-label={`Delete ${sec.title}`}
                                  >
                                    ✕
                                  </Button>
                                </>
                              ) : null}
                            </div>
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
                  <div className="studio-stack">
                    {docContent ? (
                      <section className="studio-stack" style={{ gap: '6px' }}>
                        <div
                          style={{
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            color: 'var(--ucs-color-text-muted)',
                          }}
                        >
                          Live Outline ({docContent.outline.length})
                        </div>
                        {docContent.outline.length === 0 ? (
                          <p className="ucs-field__hint" style={{ margin: 0 }}>
                            Add headings (H1–H3) to build a clickable outline.
                          </p>
                        ) : (
                          <div
                            className="studio-stack"
                            style={{ gap: '2px' }}
                            data-testid="inspector-outline"
                          >
                            {docContent.outline.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                className="nav-item"
                                style={{ paddingLeft: `${(item.level - 1) * 12 + 8}px` }}
                                onClick={() => setScrollToBlockIndex(item.blockIndex)}
                              >
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {item.text}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </section>
                    ) : null}

                    <section className="studio-stack" style={{ gap: '6px' }}>
                      <div className="studio-row studio-row--between">
                        <span
                          style={{
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            color: 'var(--ucs-color-text-muted)',
                          }}
                        >
                          Revisions ({revisions.length})
                        </span>
                        {!activeProject.readOnly ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleCreateManualRevision()}
                            data-testid="inspector-create-revision-btn"
                          >
                            + Snapshot
                          </Button>
                        ) : null}
                      </div>
                      {revisions.length === 0 ? (
                        <p className="ucs-field__hint" style={{ margin: 0 }}>
                          No snapshots yet. Click &ldquo;Save Revision&rdquo; to create one.
                        </p>
                      ) : (
                        <div
                          className="studio-stack"
                          style={{ gap: '6px' }}
                          data-testid="inspector-revisions-list"
                        >
                          {revisions.slice(0, 8).map((rev) => (
                            <div
                              key={rev.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '6px',
                                fontSize: '0.75rem',
                                padding: '4px 6px',
                                border: '1px solid var(--ucs-color-border)',
                                borderRadius: 'var(--ucs-radius-sm)',
                              }}
                            >
                              <div>
                                <strong>Rev #{rev.revisionNumber}</strong> · {rev.source}
                                <div style={{ color: 'var(--ucs-color-text-muted)' }}>
                                  {new Date(rev.createdAt).toLocaleTimeString()}
                                </div>
                              </div>
                              <div className="studio-row" style={{ gap: '4px' }}>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  data-testid={`compare-rev-${rev.revisionNumber}`}
                                  onClick={async () => {
                                    const diff = await invokeCommand('revision.compare', {
                                      projectId: activeProject.manifest.projectId,
                                      documentId: activeDocument.id,
                                      revisionId: rev.id,
                                    });
                                    setRevisionDiff(diff);
                                  }}
                                >
                                  Diff
                                </Button>
                                {!activeProject.readOnly ? (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => void handleRestoreRevision(rev.id)}
                                  >
                                    Restore
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    <dl className="kv-list">
                      {docContent ? (
                        <>
                          <div className="kv-row">
                            <dt>Word Count</dt>
                            <dd data-testid="inspector-word-count">
                              {docContent.stats.wordCount} words · {docContent.stats.characterCount}{' '}
                              chars
                            </dd>
                          </div>
                          <div className="kv-row">
                            <dt>Reading Time</dt>
                            <dd>~{docContent.stats.readingTimeMinutes} min</dd>
                          </div>
                        </>
                      ) : null}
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
                  </div>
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
          {activeDocument && docContent ? (
            <span data-testid="statusbar-word-count">
              {docContent.stats.wordCount} words · ~{docContent.stats.readingTimeMinutes} min read
            </span>
          ) : (
            <span>
              {activeProject.documents.length}{' '}
              {activeProject.documents.length === 1 ? 'document' : 'documents'}
            </span>
          )}
        </div>
        <div className="studio-statusbar__group">
          <span>Local Offline · Private</span>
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
      <Dialog
        open={Boolean(revisionDiff)}
        title={
          revisionDiff
            ? `Visual Diff: Rev #${revisionDiff.revisionNumber} vs Current (${revisionDiff.beforeWords} -> ${revisionDiff.afterWords} words)`
            : 'Revision Diff'
        }
        onClose={() => setRevisionDiff(null)}
        testId="revision-diff-dialog"
      >
        {revisionDiff ? (
          <div
            className="studio-stack"
            style={{ gap: '8px', maxHeight: '360px', overflow: 'auto' }}
          >
            {revisionDiff.lines.map((line, idx) => (
              <div
                key={idx}
                style={{
                  fontFamily: 'var(--ucs-font-code)',
                  fontSize: '0.8125rem',
                  padding: '3px 8px',
                  borderRadius: '4px',
                  background:
                    line.kind === 'added'
                      ? 'var(--ucs-color-success-bg)'
                      : line.kind === 'removed'
                        ? 'var(--ucs-color-danger-bg)'
                        : undefined,
                }}
              >
                {line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}
                {line.text || ' '}
              </div>
            ))}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
