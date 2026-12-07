import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CodexEntry,
  CodexEntryKind,
  DocumentContentResult,
  DocumentStatus,
  DocumentSummary,
  DocumentType,
  ManuscriptDocument,
  ResearchAnnotation,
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
import {
  analyzeProseDiagnostics,
  computeWritingStreak,
  detectCodexMentions,
  extractInlineSuggestions,
  resolveInlineSuggestionMarksInDoc,
} from '@ucs/domain';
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
  PenLine,
  ArrowLeft,
  Command,
  PanelLeft,
  PanelRight,
  PanelLeftClose,
  Maximize2,
  Minimize2,
  BookmarkCheck,
  Trash2,
  Settings,
  Play,
  Pause,
  RotateCcw,
  Flame,
  Timer,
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
import { GlobalBanners } from './GlobalBanners.js';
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
  const reorderDocuments = useStudioStore((s) => s.reorderDocuments);
  const writingRituals = useStudioStore((s) => s.writingRituals);
  const sessionWordDelta = useStudioStore((s) => s.sessionWordDelta);
  const loadWritingRituals = useStudioStore((s) => s.loadWritingRituals);
  const updateWritingRituals = useStudioStore((s) => s.updateWritingRituals);
  const addSessionWords = useStudioStore((s) => s.addSessionWords);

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
  const [splitDocSeed, setSplitDocSeed] = useState<{
    documentId: string;
    title: string;
    document: ManuscriptDocument;
  } | null>(null);
  const [splitResearch, setSplitResearch] = useState<ResearchSource[]>([]);
  const [splitAnnotations, setSplitAnnotations] = useState<ResearchAnnotation[]>([]);
  const [researchSourcesList, setResearchSourcesList] = useState<ResearchSource[]>([]);
  const [suggestingMode, setSuggestingMode] = useState(false);
  const [jumpToThreadId, setJumpToThreadId] = useState<string | null>(null);
  const [codexEntries, setCodexEntries] = useState<CodexEntry[]>([]);
  const [codexFilter, setCodexFilter] = useState<'all' | CodexEntryKind>('all');
  const [codexKind, setCodexKind] = useState<CodexEntryKind>('character');
  const [codexName, setCodexName] = useState('');
  const [codexAliases, setCodexAliases] = useState('');
  const [codexSummary, setCodexSummary] = useState('');
  const [codexEditingId, setCodexEditingId] = useState<string | null>(null);
  const [compInspectorEl, setCompInspectorEl] = useState<HTMLDivElement | null>(null);
  const [docThreads, setDocThreads] = useState<ReviewThread[]>([]);
  const [docSuggestions, setDocSuggestions] = useState<ReviewSuggestion[]>([]);
  const [inlineCommentBody, setInlineCommentBody] = useState('');
  const [aiOriginalPassage, setAiOriginalPassage] = useState('');
  const [aiInstruction, setAiInstruction] = useState('Tighten prose and sharpen clarity');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiRequestId, setAiRequestId] = useState<string | null>(null);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1360,
  );
  const lastDocTabRef = useRef<string | null>(null);
  const [wordGoal, setWordGoal] = useState(1500);
  const [draggedSectionId, setDraggedSectionId] = useState<string | null>(null);
  const [dragOverSectionId, setDragOverSectionId] = useState<string | null>(null);
  const [synopsisDrafts, setSynopsisDrafts] = useState<Record<string, string>>({});
  const [docSynopsisDraft, setDocSynopsisDraft] = useState('');
  const [inspectorTab, setInspectorTab] = useState<
    'outline' | 'notes' | 'comments' | 'prose' | 'codex' | 'history'
  >('outline');
  const [compositionMode, setCompositionMode] = useState(false);
  const [typewriterScroll, setTypewriterScroll] = useState(true);
  const [paragraphFocus, setParagraphFocus] = useState(false);
  const [overviewCoverUrl, setOverviewCoverUrl] = useState<string | null>(null);
  const [revisionDiff, setRevisionDiff] = useState<RevisionCompareResult | null>(null);
  const [draggedDocId, setDraggedDocId] = useState<string | null>(null);
  const [dragOverDocId, setDragOverDocId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastKnownDocWordsRef = useRef<Record<string, number>>({});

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

  useEffect(() => {
    if (activeTabId.startsWith('doc:')) {
      lastDocTabRef.current = activeTabId;
    }
  }, [activeTabId]);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void invokeCommand('ai.getStatus', {})
      .then((res) => {
        if (!cancelled) setAiEnabled(res.config.enabled);
      })
      .catch(() => {
        if (!cancelled) setAiEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeProject?.manifest.projectId]);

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
      lastKnownDocWordsRef.current[targetDocumentId] = content.stats.wordCount;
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
    setDocSynopsisDraft(activeDocument.synopsis ?? '');
    setSynopsisDrafts(
      Object.fromEntries(activeDocument.sections.map((s) => [s.id, s.synopsis ?? ''])),
    );
  }, [activeDocument]);

  const refreshProjectResearchAndCodex = useCallback(async () => {
    if (!activeProject) {
      setResearchSourcesList([]);
      setCodexEntries([]);
      return;
    }
    try {
      const [sources, codex] = await Promise.all([
        invokeCommand('research.listSources', { projectId: activeProject.manifest.projectId }),
        invokeCommand('codex.list', { projectId: activeProject.manifest.projectId }),
      ]);
      setResearchSourcesList(sources);
      setCodexEntries(codex);
    } catch {
      // ignore if not ready
    }
  }, [activeProject]);

  useEffect(() => {
    void refreshProjectResearchAndCodex();
  }, [activeProject?.manifest.projectId, activeTabId, refreshProjectResearchAndCodex]);

  const refreshDocReviewContext = useCallback(() => {
    if (!activeProject || !activeDocument) {
      setDocThreads([]);
      setDocSuggestions([]);
      return;
    }
    void Promise.all([
      invokeCommand('review.listThreads', {
        projectId: activeProject.manifest.projectId,
        documentId: activeDocument.id,
      }),
      invokeCommand('review.listSuggestions', {
        projectId: activeProject.manifest.projectId,
        documentId: activeDocument.id,
      }),
    ])
      .then(([th, su]) => {
        setDocThreads(th);
        setDocSuggestions(su);
      })
      .catch(() => {
        // ignore if unavailable
      });
  }, [activeProject, activeDocument]);

  useEffect(() => {
    if (!activeProject || !activeDocument) {
      setDocThreads([]);
      setDocSuggestions([]);
      return;
    }
    let cancelled = false;
    void Promise.all([
      invokeCommand('review.listThreads', {
        projectId: activeProject.manifest.projectId,
        documentId: activeDocument.id,
      }),
      invokeCommand('review.listSuggestions', {
        projectId: activeProject.manifest.projectId,
        documentId: activeDocument.id,
      }),
    ])
      .then(([th, su]) => {
        if (!cancelled) {
          setDocThreads(th);
          setDocSuggestions(su);
        }
      })
      .catch(() => {
        // ignore if unavailable
      });
    return () => {
      cancelled = true;
    };
  }, [activeProject?.manifest.projectId, activeDocument?.id]);

  const proseDiagnostics = useMemo(
    () => (docContent ? analyzeProseDiagnostics(docContent.document) : null),
    [docContent],
  );
  const inlineDocSuggestions = useMemo(
    () => (docContent ? extractInlineSuggestions(docContent.document) : []),
    [docContent],
  );
  const codexMentionsById = useMemo(() => {
    const map = new Map<string, { mentionCount: number; snippets: string[] }>();
    if (!docContent || codexEntries.length === 0) return map;
    for (const item of detectCodexMentions(docContent.document, codexEntries)) {
      map.set(item.entryId, { mentionCount: item.mentionCount, snippets: item.snippets });
    }
    return map;
  }, [docContent, codexEntries]);

  useEffect(() => {
    const coverId = activeProject?.manifest.coverAssetId;
    if (!activeProject || !coverId) {
      setOverviewCoverUrl(null);
      return;
    }
    let cancelled = false;
    void invokeCommand('asset.readDataUrl', {
      projectId: activeProject.manifest.projectId,
      assetId: coverId,
    })
      .then((res) => {
        if (!cancelled) setOverviewCoverUrl(res.dataUrl);
      })
      .catch(() => {
        if (!cancelled) setOverviewCoverUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeProject?.manifest.projectId, activeProject?.manifest.coverAssetId]);

  useEffect(() => {
    void loadWritingRituals();
  }, [loadWritingRituals]);

  useEffect(() => {
    if (!writingRituals?.sprintEndsAt) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [writingRituals?.sprintEndsAt]);

  useEffect(() => {
    const onStudioAction = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail === 'new-document' && !activeProject?.readOnly) {
        setNewDocOpen(true);
      } else if (detail === 'toggle-composition-mode') {
        setCompositionMode((prev) => !prev);
      }
    };
    window.addEventListener('ucs:studio-action', onStudioAction);
    return () => window.removeEventListener('ucs:studio-action', onStudioAction);
  }, [activeProject?.readOnly]);

  useEffect(() => {
    if (!compositionMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const slashOpen = Boolean(document.querySelector('[data-testid="editor-slash-menu"]'));
        const findOpen = Boolean(document.querySelector('[data-testid="editor-find-bar"]'));
        const dialogOpen = Boolean(document.querySelector('[role="dialog"]'));
        if (!slashOpen && !findOpen && !dialogOpen) {
          setCompositionMode(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [compositionMode]);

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
      const prevWords = lastKnownDocWordsRef.current[targetDocumentId];
      if (typeof prevWords === 'number' && updated.stats.wordCount > prevWords) {
        addSessionWords(updated.stats.wordCount - prevWords);
      }
      lastKnownDocWordsRef.current[targetDocumentId] = updated.stats.wordCount;
      if (activeDocumentIdRef.current === targetDocumentId) {
        setDocContent(updated);
        if (createRevision) {
          const revList = await invokeCommand('revision.list', {
            projectId: targetProjectId,
            documentId: targetDocumentId,
          });
          if (activeDocumentIdRef.current === targetDocumentId) {
            setRevisions(revList);
            setInspectorTab('history');
          }
        }
      }
      void refreshActiveDocuments();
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

  const isComposing = compositionMode && Boolean(activeDocument && editorDocSeed);
  const isNarrowViewport = viewportWidth < 1100;
  const tabHidesOuterInspector =
    activeTabId === 'publish' || activeTabId === 'preview3d' || activeTabId === 'research';
  const showRibbon = !isComposing && !layout.focusMode && layout.leftPanelOpen;
  const showLeft = showRibbon && !isNarrowViewport;
  const showRight =
    !isComposing &&
    !layout.focusMode &&
    layout.rightPanelOpen &&
    !tabHidesOuterInspector &&
    !isNarrowViewport;

  const dailyGoalWords = writingRituals?.dailyGoalWords ?? 500;
  const streakSummary = computeWritingStreak(writingRituals?.history ?? [], dailyGoalWords);
  const dailyProgressPct = Math.min(
    100,
    Math.round((streakSummary.todayWords / Math.max(1, dailyGoalWords)) * 100),
  );
  const sprintDurationSec = (writingRituals?.sprintDurationMinutes ?? 25) * 60;
  const activeSprintEndMs = writingRituals?.sprintEndsAt
    ? Date.parse(writingRituals.sprintEndsAt)
    : null;
  const sprintRunning = Boolean(activeSprintEndMs && activeSprintEndMs > nowMs);
  const sprintCompleted = Boolean(activeSprintEndMs && activeSprintEndMs <= nowMs);
  const sprintDisplaySec = sprintRunning
    ? Math.max(0, Math.ceil((activeSprintEndMs! - nowMs) / 1000))
    : sprintCompleted
      ? 0
      : (writingRituals?.sprintRemainingSeconds ?? sprintDurationSec);
  const sprintClock = `${String(Math.floor(sprintDisplaySec / 60)).padStart(2, '0')}:${String(
    sprintDisplaySec % 60,
  ).padStart(2, '0')}`;

  const binderGroups: ReadonlyArray<{
    id: string;
    label: string;
    note?: string;
    docs: DocumentSummary[];
  }> = [
    {
      id: 'frontmatter',
      label: 'Front Matter',
      docs: activeProject.documents.filter((d) => d.documentType === 'frontmatter'),
    },
    {
      id: 'chapters',
      label: 'Chapters',
      docs: activeProject.documents.filter(
        (d) => d.documentType === 'manuscript' || d.documentType === 'chapter',
      ),
    },
    {
      id: 'backmatter',
      label: 'Back Matter',
      docs: activeProject.documents.filter((d) => d.documentType === 'backmatter'),
    },
    {
      id: 'notes',
      label: 'Material Notes',
      note: 'Excluded from exports',
      docs: activeProject.documents.filter((d) => d.documentType === 'notes'),
    },
  ];
  const totalManuscriptWords = activeProject.documents
    .filter((d) => d.documentType !== 'notes')
    .reduce((sum, d) => sum + (d.wordCount ?? 0), 0);

  const handleDocumentDrop = (targetDocId: string) => {
    if (!draggedDocId || draggedDocId === targetDocId || activeProject.readOnly) {
      setDraggedDocId(null);
      setDragOverDocId(null);
      return;
    }
    const ids = activeProject.documents.map((d) => d.id);
    const fromIdx = ids.indexOf(draggedDocId);
    const toIdx = ids.indexOf(targetDocId);
    if (fromIdx !== -1 && toIdx !== -1) {
      const next = [...ids];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved!);
      void reorderDocuments(next);
    }
    setDraggedDocId(null);
    setDragOverDocId(null);
  };

  return (
    <div
      className={`studio-view-frame ${isComposing ? 'ucs-composition-backdrop' : ''}`}
      data-testid={isComposing ? 'composition-mode-backdrop' : 'workspace-view'}
    >
      {isComposing && activeDocument ? (
        <div className="ucs-composition-hud" data-testid="composition-mode-hud">
          <div className="ucs-composition-hud__left">
            <span className="ucs-composition-hud__title">{activeDocument.title}</span>
            <SaveStateBadge state={saveState} />
            {docContent ? (
              <span className="ucs-composition-hud__words">{docContent.stats.wordCount} words</span>
            ) : null}
          </div>
          <div className="ucs-composition-hud__right">
            <Button
              size="sm"
              variant={typewriterScroll ? 'primary' : 'ghost'}
              onClick={() => setTypewriterScroll((v) => !v)}
              data-testid="composition-typewriter-toggle"
            >
              Typewriter
            </Button>
            <Button
              size="sm"
              variant={paragraphFocus ? 'primary' : 'ghost'}
              onClick={() => setParagraphFocus((v) => !v)}
              data-testid="composition-paragraph-focus-toggle"
            >
              Para Focus
            </Button>
            {!activeProject.readOnly ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('ucs:editor-action', { detail: 'save-revision' }),
                  )
                }
                data-testid="composition-save-revision-btn"
              >
                <BookmarkCheck size={14} aria-hidden="true" />
                <span>Snapshot</span>
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="default"
              onClick={() => setCompositionMode(false)}
              data-testid="exit-composition-mode-btn"
            >
              <Minimize2 size={14} aria-hidden="true" />
              <span>Exit (Esc)</span>
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Top Application Bar (§24.4) */}
          <header className="studio-topbar" aria-label="Workspace Application Bar">
            <div className="studio-topbar__left">
              <Button
                size="sm"
                variant="ghost"
                className="ucs-btn--icon"
                onClick={() => void closeActiveProject()}
                data-testid="topbar-home-btn"
                aria-label="Back to Projects"
                title="Back to Projects"
              >
                <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" />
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
                const resolveTargetTab = (): string => {
                  if (p.id !== 'write') return p.tab;
                  if (activeTabId.startsWith('doc:')) return activeTabId;
                  const isValidDocTab = (tab: string | null | undefined): tab is string =>
                    Boolean(
                      tab &&
                      tab.startsWith('doc:') &&
                      activeProject.documents.some((d) => `doc:${d.id}` === tab),
                    );
                  if (isValidDocTab(lastDocTabRef.current)) return lastDocTabRef.current;
                  const openDocTab = [...layout.openTabIds].reverse().find((t) => isValidDocTab(t));
                  return openDocTab ?? 'overview';
                };
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`studio-persona ${active ? 'studio-persona--active' : ''}`}
                    aria-pressed={active}
                    onClick={() => void openTab(resolveTargetTab())}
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
                title={`Command palette (${modSymbol}K)`}
              >
                <Command size={14} strokeWidth={2} aria-hidden="true" />
                <span className="studio-topbar__shortcut">{modSymbol}K</span>
              </Button>
              <Button
                size="sm"
                variant={layout.leftPanelOpen && !layout.focusMode ? 'default' : 'ghost'}
                className="ucs-btn--icon"
                onClick={() =>
                  void updateLayout({ focusMode: false, leftPanelOpen: !layout.leftPanelOpen })
                }
                data-testid="toggle-left-panel-btn"
                aria-pressed={showLeft}
                aria-label="Toggle Navigator"
                title="Toggle Navigator"
              >
                <PanelLeft size={15} strokeWidth={1.9} aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                variant={layout.rightPanelOpen && !layout.focusMode ? 'default' : 'ghost'}
                className="ucs-btn--icon"
                onClick={() => {
                  void updateLayout({ focusMode: false, rightPanelOpen: !layout.rightPanelOpen });
                }}
                data-testid="toggle-right-panel-btn"
                aria-pressed={showRight}
                aria-label="Toggle Inspector"
                title="Toggle Inspector"
              >
                <PanelRight size={15} strokeWidth={1.9} aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                variant={layout.focusMode ? 'primary' : 'ghost'}
                className="ucs-btn--icon"
                onClick={() => void updateLayout({ focusMode: !layout.focusMode })}
                data-testid="toggle-focus-mode-btn"
                aria-pressed={layout.focusMode}
                aria-label={layout.focusMode ? 'Show Panels' : 'Hide Panels'}
                title={layout.focusMode ? 'Show Panels' : 'Hide Panels'}
              >
                <PanelLeftClose size={15} strokeWidth={1.9} aria-hidden="true" />
              </Button>
              {activeDocument ? (
                <Button
                  size="sm"
                  variant={compositionMode ? 'primary' : 'ghost'}
                  className="ucs-btn--icon"
                  onClick={() => setCompositionMode((v) => !v)}
                  data-testid="toggle-composition-mode-btn"
                  aria-pressed={compositionMode}
                  aria-label={compositionMode ? 'Exit Composition Mode' : 'Enter Composition Mode'}
                  title={compositionMode ? 'Exit Composition Mode' : 'Enter Composition Mode'}
                >
                  <Maximize2 size={15} strokeWidth={1.9} aria-hidden="true" />
                </Button>
              ) : null}
              <ThemeToggle
                theme={preferences?.theme ?? 'dark'}
                systemTheme={systemTheme}
                onSelectTheme={(theme) => void updatePreferences({ theme })}
                size="sm"
                compact
                testId="topbar-theme-toggle-btn"
              />
              <Button
                size="sm"
                variant="ghost"
                className="ucs-btn--icon"
                onClick={() => setView('preferences')}
                aria-label="Preferences"
                title="Preferences"
              >
                <Settings size={15} strokeWidth={1.9} aria-hidden="true" />
              </Button>
            </div>
          </header>

          <GlobalBanners />
        </>
      )}

      {/* Main 3-Column Body */}
      <div className="workspace-body">
        {showRibbon ? (
          <>
            <nav
              className="ucs-icon-ribbon"
              aria-label="Studio Tools Ribbon"
              data-testid="left-icon-ribbon"
            >
              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'overview' ? 'is-active' : ''}`}
                onClick={() => void openTab('overview')}
                title="Project Dashboard"
                aria-label="Project Dashboard"
                data-testid="nav-overview-btn"
              >
                <LayoutGrid size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'research' ? 'is-active' : ''}`}
                onClick={() => void openTab('research')}
                title="Research & Citations"
                aria-label="Research & Citations"
                data-testid="nav-research-btn"
              >
                <BookOpen size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'composition' ? 'is-active' : ''}`}
                onClick={() => void openTab('composition')}
                title="Page Layout"
                aria-label="Page Layout"
                data-testid="nav-composition-btn"
              >
                <Layers size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'publish' ? 'is-active' : ''}`}
                onClick={() => void openTab('publish')}
                title="Publish & Preview"
                aria-label="Publish & Preview"
                data-testid="nav-publish-btn"
              >
                <BookMarked size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'preview3d' ? 'is-active' : ''}`}
                onClick={() => void openTab('preview3d')}
                title="3D Book Preview"
                aria-label="3D Book Preview"
                data-testid="nav-preview3d-btn"
              >
                <Box size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>

              <div className="ucs-ribbon-divider" />

              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'search' ? 'is-active' : ''}`}
                onClick={() => void openTab('search')}
                title="Search"
                aria-label="Search"
                data-testid="nav-search-btn"
              >
                <Search size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'assets' ? 'is-active' : ''}`}
                onClick={() => void openTab('assets')}
                title="Assets"
                aria-label="Assets"
                data-testid="nav-assets-btn"
              >
                <Image size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'import' ? 'is-active' : ''}`}
                onClick={() => void openTab('import')}
                title="Import (MD / DOCX)"
                aria-label="Import (MD / DOCX)"
                data-testid="nav-import-btn"
              >
                <FileInput size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'review' ? 'is-active' : ''}`}
                onClick={() => void openTab('review')}
                title="Review & Gates"
                aria-label="Review & Gates"
                data-testid="nav-review-btn"
              >
                <MessageSquareCheck size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'sync' ? 'is-active' : ''}`}
                onClick={() => void openTab('sync')}
                title="Sync & Conflicts"
                aria-label="Sync & Conflicts"
                data-testid="nav-sync-btn"
              >
                <RefreshCw size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'extensions' ? 'is-active' : ''}`}
                onClick={() => void openTab('extensions')}
                title="Extensions"
                aria-label="Extensions"
                data-testid="nav-extensions-btn"
              >
                <Puzzle size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`ucs-ribbon-btn ${activeTabId === 'package' ? 'is-active' : ''}`}
                onClick={() => void openTab('package')}
                title="Package & Backup"
                aria-label="Package & Backup"
                data-testid="nav-package-settings-btn"
              >
                <HardDriveDownload size={17} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </nav>

            {showLeft ? (
              <>
                <aside
                  className="workspace-panel workspace-panel--left"
                  style={{ width: `${leftWidth}px` }}
                  aria-label="Project Navigator"
                  data-testid="left-navigator"
                >
                  <div className="workspace-panel__header">
                    <span>Binder · {totalManuscriptWords}w</span>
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

                  <nav className="workspace-panel__content" aria-label="Manuscript Binder">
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
                      <div className="studio-stack" style={{ gap: '10px' }}>
                        {binderGroups.map((group) =>
                          group.docs.length === 0 ? null : (
                            <div
                              key={group.id}
                              className="ucs-binder-group"
                              data-testid={`binder-group-${group.id}`}
                            >
                              <div className="ucs-binder-group__header">
                                <span>{group.label}</span>
                                {group.note ? (
                                  <span className="ucs-binder-group__note">{group.note}</span>
                                ) : (
                                  <span className="ucs-binder-group__count">
                                    {group.docs.length}
                                  </span>
                                )}
                              </div>
                              <div className="studio-stack" style={{ gap: '4px' }}>
                                {group.docs.map((doc) => {
                                  const tabId = `doc:${doc.id}`;
                                  const isActive = activeTabId === tabId;
                                  return (
                                    <button
                                      key={doc.id}
                                      type="button"
                                      data-testid={`nav-doc-${doc.id}`}
                                      className={`ucs-binder-card ${isActive ? 'is-active' : ''} ${
                                        dragOverDocId === doc.id ? 'is-drag-over' : ''
                                      }`}
                                      draggable={!activeProject.readOnly}
                                      onDragStart={(e) => {
                                        setDraggedDocId(doc.id);
                                        e.dataTransfer.effectAllowed = 'move';
                                        e.dataTransfer.setData('text/plain', doc.id);
                                      }}
                                      onDragOver={(e) => {
                                        if (!activeProject.readOnly && draggedDocId) {
                                          e.preventDefault();
                                          setDragOverDocId(doc.id);
                                        }
                                      }}
                                      onDragLeave={() => {
                                        if (dragOverDocId === doc.id) setDragOverDocId(null);
                                      }}
                                      onDrop={(e) => {
                                        e.preventDefault();
                                        handleDocumentDrop(doc.id);
                                      }}
                                      onDragEnd={() => {
                                        setDraggedDocId(null);
                                        setDragOverDocId(null);
                                      }}
                                      onClick={() => void openTab(tabId)}
                                    >
                                      <div className="ucs-binder-card__top">
                                        <span className="ucs-binder-card__title">
                                          <FileText
                                            size={13}
                                            strokeWidth={1.8}
                                            aria-hidden="true"
                                          />
                                          <span>{doc.title}</span>
                                        </span>
                                        <span
                                          className={`ucs-binder-status is-${doc.status ?? 'draft'}`}
                                        >
                                          {doc.status ?? 'draft'}
                                        </span>
                                      </div>
                                      <div className="ucs-binder-card__excerpt">
                                        {doc.excerpt ||
                                          doc.synopsis ||
                                          'Empty scene — start drafting…'}
                                      </div>
                                      <div className="ucs-binder-card__meta">
                                        <span>
                                          {doc.documentType === 'notes'
                                            ? 'Material Note'
                                            : `${doc.wordCount ?? 0} words`}
                                        </span>
                                        {doc.sections.length > 0 ? (
                                          <span>{doc.sections.length} sec</span>
                                        ) : null}
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ),
                        )}
                      </div>
                    )}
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
          </>
        ) : null}

        {/* Central Multi-Tab Work Surface */}
        <main className="workspace-center" aria-label="Central Work Surface">
          {!isComposing ? (
            <div
              className="workspace-tabs"
              role="tablist"
              aria-label="Open Workspace Tabs"
              data-testid="workspace-tabs"
              onWheel={(e) => {
                if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  e.currentTarget.scrollLeft += e.deltaY;
                }
              }}
            >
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
          ) : null}

          <div
            className={`workspace-surface ${
              isComposing
                ? 'ucs-composition-scroll'
                : activeTabId === 'composition' ||
                    activeTabId === 'publish' ||
                    activeTabId === 'preview3d' ||
                    activeTabId === 'research' ||
                    (activeTabId.startsWith('doc:') && (docViewMode === 'corkboard' || splitOpen))
                  ? 'workspace-surface--full'
                  : activeTabId.startsWith('doc:')
                    ? 'ucs-surface--editor'
                    : ''
            }`}
          >
            <div
              className={`workspace-surface__paper ${
                isComposing
                  ? 'ucs-composition-paper'
                  : activeTabId === 'composition' ||
                      activeTabId === 'publish' ||
                      activeTabId === 'preview3d' ||
                      activeTabId === 'research' ||
                      (activeTabId.startsWith('doc:') && (docViewMode === 'corkboard' || splitOpen))
                    ? 'workspace-surface__paper--full'
                    : activeTabId.startsWith('doc:')
                      ? 'ucs-paper--editor'
                      : ''
              }`}
            >
              {activeProject.integrity.warnings.length > 0 ? (
                <Banner tone="warning">{activeProject.integrity.warnings.join(' ')}</Banner>
              ) : null}

              {activeTabId === 'overview' ? (
                <div className="ucs-book-dashboard" data-testid="book-dashboard">
                  <div className="ucs-book-dashboard__hero">
                    {overviewCoverUrl ? (
                      <div className="ucs-book-dashboard__cover">
                        <img src={overviewCoverUrl} alt={`${activeProject.manifest.title} cover`} />
                      </div>
                    ) : null}
                    <div className="ucs-book-dashboard__meta">
                      <div className="studio-row" style={{ marginBottom: '6px' }}>
                        <Badge tone="info">{activeProject.manifest.projectType}</Badge>
                        <Badge tone="neutral">
                          {activeProject.documents.length}{' '}
                          {activeProject.documents.length === 1 ? 'document' : 'documents'}
                        </Badge>
                        <Badge tone="neutral">
                          {activeProject.documents
                            .filter((d) => d.documentType !== 'notes')
                            .reduce((sum, d) => sum + (d.wordCount ?? 0), 0)}{' '}
                          manuscript words
                        </Badge>
                      </div>
                      <h1 className="studio-hero__title">{activeProject.manifest.title}</h1>
                      {activeProject.manifest.subtitle ? (
                        <p className="studio-hero__lead">{activeProject.manifest.subtitle}</p>
                      ) : null}
                      {activeProject.manifest.author ? (
                        <p className="ucs-field__hint" style={{ margin: '4px 0 0' }}>
                          By {activeProject.manifest.author}
                        </p>
                      ) : null}
                      <div className="studio-row" style={{ marginTop: '12px' }}>
                        {activeProject.documents[0] ? (
                          <Button
                            variant="primary"
                            onClick={() => void openTab(`doc:${activeProject.documents[0]!.id}`)}
                            data-testid="overview-continue-writing-btn"
                          >
                            Continue Writing
                          </Button>
                        ) : null}
                        {!activeProject.readOnly ? (
                          <Button
                            variant={activeProject.documents[0] ? 'default' : 'primary'}
                            onClick={() => setNewDocOpen(true)}
                            data-testid="overview-new-doc-btn"
                          >
                            New Document
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="ucs-dashboard-launchpad">
                    <button
                      type="button"
                      className="ucs-launchpad-card"
                      onClick={() => void openTab('research')}
                    >
                      <BookOpen size={18} aria-hidden="true" />
                      <div>
                        <strong>Research &amp; Citations</strong>
                        <span>Sources, annotations &amp; notes</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="ucs-launchpad-card"
                      onClick={() => void openTab('composition')}
                    >
                      <Layers size={18} aria-hidden="true" />
                      <div>
                        <strong>Composition Studio</strong>
                        <span>Spatial spreads &amp; frames</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="ucs-launchpad-card"
                      onClick={() => void openTab('publish')}
                    >
                      <BookMarked size={18} aria-hidden="true" />
                      <div>
                        <strong>Publish &amp; Preview</strong>
                        <span>Print PDF, EPUB 3.4 &amp; DOCX</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="ucs-launchpad-card"
                      onClick={() => void openTab('preview3d')}
                    >
                      <Box size={18} aria-hidden="true" />
                      <div>
                        <strong>3D Book Proof</strong>
                        <span>Interactive cover &amp; spread</span>
                      </div>
                    </button>
                  </div>

                  <section aria-labelledby="overview-docs-heading">
                    <div className="studio-row studio-row--between" style={{ marginBottom: '8px' }}>
                      <h2
                        id="overview-docs-heading"
                        className="studio-card__title"
                        style={{ margin: 0 }}
                      >
                        Project Documents ({activeProject.documents.length})
                      </h2>
                      <div className="studio-row" style={{ gap: '6px' }}>
                        <Button size="sm" variant="ghost" onClick={() => void openTab('import')}>
                          Import
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => void openTab('package')}>
                          Settings &amp; Backup
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void duplicateProject(activeProject.manifest.projectId)}
                        >
                          Duplicate
                        </Button>
                        {!activeProject.readOnly ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void archiveProject(
                                activeProject.manifest.projectId,
                                !activeProject.manifest.archived,
                              )
                            }
                          >
                            {activeProject.manifest.archived ? 'Unarchive' : 'Archive'}
                          </Button>
                        ) : null}
                      </div>
                    </div>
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
                              <div className="studio-row" style={{ gap: '8px' }}>
                                <span className="recent-item__title">{doc.title}</span>
                                <Badge tone="neutral">{doc.status ?? 'draft'}</Badge>
                              </div>
                              <span className="ucs-field__hint">
                                {doc.documentType} · {doc.wordCount ?? 0} words ·{' '}
                                {doc.sections.length}{' '}
                                {doc.sections.length === 1 ? 'section' : 'sections'}
                              </span>
                            </div>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => void openTab(`doc:${doc.id}`)}
                            >
                              Open
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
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
                  inspectorPortalTarget={showRight ? compInspectorEl : null}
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
                  darkMode={
                    preferences?.theme === 'dark' ||
                    (preferences?.theme !== 'light' && systemTheme === 'dark')
                  }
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
                  {!isComposing ? (
                    <div className="ucs-doc-header" data-testid="doc-studio-mode-bar">
                      <div className="ucs-doc-header__title-wrap">
                        <h1 className="ucs-doc-header__title" data-testid="active-document-heading">
                          {activeDocument.title}
                        </h1>
                        <span className="ucs-doc-header__meta">
                          {activeDocument.status ?? 'draft'}
                          {docContent ? ` · ${docContent.stats.wordCount} words` : ''}
                          {docContent && wordGoal > 0
                            ? ` · ${Math.min(100, Math.round((docContent.stats.wordCount / wordGoal) * 100))}% goal`
                            : ''}
                        </span>
                      </div>

                      <div className="ucs-doc-header__actions">
                        <Button
                          size="sm"
                          variant={docViewMode === 'corkboard' ? 'primary' : 'ghost'}
                          onClick={() =>
                            setDocViewMode((m) => (m === 'editor' ? 'corkboard' : 'editor'))
                          }
                          data-testid="doc-corkboard-btn"
                        >
                          <Kanban size={13} aria-hidden="true" />
                          <span>Corkboard</span>
                        </Button>
                        <Button
                          size="sm"
                          variant={splitOpen ? 'primary' : 'ghost'}
                          onClick={async () => {
                            const next = !splitOpen;
                            setSplitOpen(next);
                            if (next) {
                              const [sources, anns] = await Promise.all([
                                invokeCommand('research.listSources', {
                                  projectId: activeProject.manifest.projectId,
                                }),
                                invokeCommand('research.listAnnotations', {
                                  projectId: activeProject.manifest.projectId,
                                }),
                              ]);
                              setSplitResearch(sources);
                              setSplitAnnotations(anns);
                            }
                          }}
                          data-testid="doc-split-btn"
                        >
                          <Columns2 size={13} aria-hidden="true" />
                          <span>Split</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setCompositionMode(true)}
                          title="Enter distraction-free Composition Mode"
                          data-testid="doc-composition-mode-btn"
                        >
                          <Maximize2 size={13} aria-hidden="true" />
                          <span>Compose</span>
                        </Button>
                        {!activeProject.readOnly ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeleteConfirmDoc(activeDocument)}
                            title="Delete Document"
                            aria-label="Delete Document"
                            data-testid="doc-delete-btn"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {docViewMode === 'corkboard' && !isComposing ? (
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
                          description="Add chapters or scenes in the Inspector to organize your manuscript on the corkboard."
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
                    <div className={splitOpen ? 'ucs-split-editor-grid' : undefined}>
                      <div className={splitOpen ? 'ucs-split-editor-grid__main' : undefined}>
                        {editorDocSeed && editorDocSeed.documentId === activeDocument.id ? (
                          <ManuscriptEditor
                            key={activeDocument.id}
                            projectId={activeProject.manifest.projectId}
                            documentId={activeDocument.id}
                            initialDocument={editorDocSeed.document}
                            readOnly={activeProject.readOnly}
                            researchSources={researchSourcesList}
                            suggestingMode={suggestingMode}
                            onToggleSuggestingMode={() => setSuggestingMode((v) => !v)}
                            onInlineReviewMutated={refreshDocReviewContext}
                            jumpToThreadId={jumpToThreadId}
                            onJumpHandled={() => setJumpToThreadId(null)}
                            scrollToBlockIndex={scrollToBlockIndex}
                            compositionMode={isComposing}
                            typewriterScroll={typewriterScroll}
                            paragraphFocus={paragraphFocus}
                            onToggleTypewriterScroll={() => setTypewriterScroll((v) => !v)}
                            onToggleParagraphFocus={() => setParagraphFocus((v) => !v)}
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
                          style={{ gap: '10px', maxHeight: '620px', overflow: 'auto' }}
                        >
                          <div className="studio-row studio-row--between">
                            <strong>
                              {splitSource === 'research' ? 'Pinned Research' : 'Dual-Pane Editor'}
                            </strong>
                            <select
                              aria-label="Split reference source"
                              className="ucs-select"
                              value={splitSource}
                              onChange={async (e) => {
                                const val = e.target.value;
                                setSplitSource(val);
                                if (val === 'research') {
                                  const [src, anns] = await Promise.all([
                                    invokeCommand('research.listSources', {
                                      projectId: activeProject.manifest.projectId,
                                    }),
                                    invokeCommand('research.listAnnotations', {
                                      projectId: activeProject.manifest.projectId,
                                    }),
                                  ]);
                                  setSplitResearch(src);
                                  setSplitAnnotations(anns);
                                  setSplitDocSeed(null);
                                } else {
                                  const dc = await invokeCommand('document.getContent', {
                                    projectId: activeProject.manifest.projectId,
                                    documentId: val,
                                  });
                                  lastKnownDocWordsRef.current[dc.documentId] = dc.stats.wordCount;
                                  setSplitDocSeed({
                                    documentId: dc.documentId,
                                    title: dc.title,
                                    document: dc.document,
                                  });
                                }
                              }}
                              data-testid="doc-split-source-select"
                            >
                              <option value="research">Pinned Research</option>
                              {activeProject.documents
                                .filter((d) => d.id !== activeDocument.id)
                                .map((d) => (
                                  <option key={d.id} value={d.id}>
                                    Edit Doc: {d.title}
                                  </option>
                                ))}
                            </select>
                          </div>

                          {splitSource === 'research' ? (
                            <div
                              className="studio-stack"
                              style={{ gap: '8px' }}
                              data-testid="doc-split-research-pane"
                            >
                              {splitResearch.length === 0 ? (
                                <span
                                  style={{
                                    fontSize: '0.8125rem',
                                    color: 'var(--ucs-color-text-secondary)',
                                  }}
                                >
                                  No research sources yet. Add sources in Research &amp; Citations
                                  or type @ in prose to cite.
                                </span>
                              ) : (
                                splitResearch.map((src) => {
                                  const srcAnns = splitAnnotations.filter(
                                    (a) => a.sourceId === src.id,
                                  );
                                  const citeText = `${src.authors[0] ? `${src.authors[0]}, ` : ''}${src.title}${src.publicationDate ? ` (${src.publicationDate})` : ''}`;
                                  return (
                                    <div
                                      key={src.id}
                                      style={{
                                        padding: '8px',
                                        border: '1px solid var(--ucs-color-border)',
                                        borderRadius: '6px',
                                        fontSize: '0.8125rem',
                                      }}
                                    >
                                      <div className="studio-row studio-row--between">
                                        <strong>{src.title}</strong>
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          onClick={() =>
                                            void navigator.clipboard?.writeText(citeText)
                                          }
                                        >
                                          Copy
                                        </Button>
                                      </div>
                                      <div style={{ color: 'var(--ucs-color-text-secondary)' }}>
                                        {src.authors.join(', ') || 'Unknown author'}
                                        {src.publicationDate ? ` · ${src.publicationDate}` : ''}
                                      </div>
                                      {srcAnns.slice(0, 2).map((a) => (
                                        <div
                                          key={a.id}
                                          style={{
                                            marginTop: '4px',
                                            paddingLeft: '6px',
                                            borderLeft: '2px solid var(--ucs-color-border)',
                                            fontSize: '0.75rem',
                                          }}
                                        >
                                          {a.locator ? <strong>{a.locator}: </strong> : null}
                                          {a.noteText}
                                        </div>
                                      ))}
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          ) : splitDocSeed ? (
                            <div data-testid="doc-split-editor-pane">
                              <ManuscriptEditor
                                key={`split:${splitDocSeed.documentId}`}
                                projectId={activeProject.manifest.projectId}
                                documentId={splitDocSeed.documentId}
                                initialDocument={splitDocSeed.document}
                                readOnly={activeProject.readOnly}
                                researchSources={researchSourcesList}
                                onSaveContent={handleSaveEditorContent}
                                onDirtyChange={(dirty) => {
                                  if (dirty && !activeProject.readOnly) {
                                    setSaveState('Saving');
                                  }
                                }}
                              />
                            </div>
                          ) : null}
                        </aside>
                      ) : null}
                    </div>
                  )}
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
                <Badge tone="neutral">
                  {activeDocument ? (activeDocument.status ?? 'draft') : 'Project'}
                </Badge>
              </div>
              <div className="workspace-panel__content">
                {activeDocument ? (
                  <div className="studio-stack" style={{ gap: '10px' }}>
                    {/* Scene / Document Synopsis & Status Header */}
                    <section className="ucs-inspector-summary" data-testid="inspector-scene-header">
                      <div className="ucs-status-pills" role="group" aria-label="Document status">
                        {(['draft', 'revise', 'final'] as DocumentStatus[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            data-testid={`inspector-status-${st}`}
                            className={`ucs-status-pill ${
                              (activeDocument.status ?? 'draft') === st ? 'is-active' : ''
                            }`}
                            disabled={activeProject.readOnly}
                            onClick={() =>
                              void renameDocument(
                                activeDocument.id,
                                undefined,
                                undefined,
                                undefined,
                                {
                                  status: st,
                                },
                              )
                            }
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                      <textarea
                        aria-label="Document synopsis"
                        data-testid="inspector-doc-synopsis"
                        className="ucs-textarea ucs-inspector-synopsis"
                        rows={2}
                        placeholder="Add scene or chapter synopsis…"
                        value={docSynopsisDraft}
                        disabled={activeProject.readOnly}
                        onChange={(e) => setDocSynopsisDraft(e.target.value)}
                        onBlur={() => {
                          if (
                            !activeProject.readOnly &&
                            docSynopsisDraft !== (activeDocument.synopsis ?? '')
                          ) {
                            void renameDocument(
                              activeDocument.id,
                              undefined,
                              undefined,
                              undefined,
                              {
                                synopsis: docSynopsisDraft,
                              },
                            );
                          }
                        }}
                      />
                    </section>

                    {/* 6-Tab Inspector Switcher: Outline · Notes · Comments · Prose · Codex · History */}
                    <div
                      className="ucs-inspector-tabs"
                      role="tablist"
                      aria-label="Inspector Sections"
                      data-testid="inspector-tablist"
                    >
                      {(
                        [
                          ['outline', 'Outline'],
                          ['notes', 'Notes'],
                          ['comments', 'Comments'],
                          ['prose', 'Prose'],
                          ['codex', 'Codex'],
                          ['history', 'History'],
                        ] as const
                      ).map(([tabKey, label]) => (
                        <button
                          key={tabKey}
                          type="button"
                          role="tab"
                          aria-selected={inspectorTab === tabKey}
                          data-testid={`inspector-tab-${tabKey}`}
                          className={`ucs-inspector-tab ${
                            inspectorTab === tabKey ? 'is-active' : ''
                          }`}
                          onClick={() => setInspectorTab(tabKey)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {inspectorTab === 'outline' ? (
                      <div className="studio-stack" style={{ gap: '12px' }}>
                        {docContent ? (
                          <section className="studio-stack" style={{ gap: '6px' }}>
                            <div className="nav-section-label" style={{ padding: 0 }}>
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
                          <div className="nav-section-label" style={{ padding: 0 }}>
                            Sections ({activeDocument.sections.length})
                          </div>
                          {activeDocument.sections.length > 0 ? (
                            <div
                              className="studio-stack"
                              style={{ gap: '4px' }}
                              data-testid="document-sections-list"
                            >
                              {activeDocument.sections.map((sec, idx) => (
                                <div key={sec.id} className="ucs-inspector-section-row">
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    <strong>#{sec.position + 1}</strong> {sec.title}
                                  </span>
                                  {!activeProject.readOnly ? (
                                    <div
                                      className="studio-row"
                                      style={{ gap: '2px', flexShrink: 0 }}
                                    >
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
                                        onClick={() =>
                                          void deleteSection(activeDocument.id, sec.id)
                                        }
                                        aria-label={`Delete ${sec.title}`}
                                      >
                                        ✕
                                      </Button>
                                    </div>
                                  ) : null}
                                </div>
                              ))}
                            </div>
                          ) : null}
                          {!activeProject.readOnly ? (
                            <form
                              onSubmit={handleAddSection}
                              className="studio-stack"
                              style={{ gap: '6px' }}
                            >
                              <div className="studio-row" style={{ gap: '4px' }}>
                                <input
                                  aria-label="New section title"
                                  data-testid="new-section-title"
                                  className="ucs-input"
                                  style={{ flex: 1, minWidth: 0 }}
                                  placeholder="Add scene/section…"
                                  value={newSectionTitle}
                                  onChange={(e) => setNewSectionTitle(e.target.value)}
                                />
                                <select
                                  aria-label="New section kind"
                                  className="ucs-select"
                                  style={{ width: '92px' }}
                                  value={newSectionKind}
                                  onChange={(e) => setNewSectionKind(e.target.value as SectionKind)}
                                >
                                  <option value="chapter">Chapter</option>
                                  <option value="part">Part</option>
                                  <option value="section">Section</option>
                                  <option value="frontmatter">Front</option>
                                  <option value="backmatter">Back</option>
                                </select>
                              </div>
                              <Button
                                type="submit"
                                size="sm"
                                variant="default"
                                data-testid="add-section-btn"
                              >
                                + Add Section
                              </Button>
                            </form>
                          ) : null}
                        </section>

                        {docContent ? (
                          <dl className="kv-list">
                            <div className="kv-row">
                              <dt>Word Count</dt>
                              <dd data-testid="inspector-word-count">
                                {docContent.stats.wordCount} words ·{' '}
                                {docContent.stats.characterCount} chars
                              </dd>
                            </div>
                            <div className="kv-row">
                              <dt>Reading Time</dt>
                              <dd>~{docContent.stats.readingTimeMinutes} min</dd>
                            </div>
                            <div className="kv-row">
                              <dt>Document Goal</dt>
                              <dd>
                                <input
                                  aria-label="Document word count goal"
                                  data-testid="doc-word-goal-input"
                                  type="number"
                                  min={50}
                                  max={500000}
                                  step={50}
                                  className="ucs-input"
                                  style={{ width: '96px', padding: '2px 6px' }}
                                  value={wordGoal}
                                  disabled={activeProject.readOnly}
                                  onChange={(e) =>
                                    setWordGoal(Math.max(0, Number(e.target.value) || 0))
                                  }
                                  onBlur={() => {
                                    if (!activeProject.readOnly && activeDocument) {
                                      void updateDocumentGoal(activeDocument.id, wordGoal);
                                    }
                                  }}
                                />
                              </dd>
                            </div>
                          </dl>
                        ) : null}

                        <details
                          className="ucs-inspector-disclosure"
                          data-testid="inspector-metadata-disclosure"
                        >
                          <summary>Document Details &amp; Rename</summary>
                          <div className="studio-stack" style={{ gap: '8px', marginTop: '8px' }}>
                            <form
                              onSubmit={handleSaveDocMeta}
                              className="studio-stack"
                              style={{ gap: '6px' }}
                            >
                              <div className="ucs-field">
                                <label htmlFor="doc-title-input" className="ucs-field__label">
                                  Title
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
                              {!activeProject.readOnly ? (
                                <Button
                                  type="submit"
                                  size="sm"
                                  variant="primary"
                                  data-testid="doc-save-meta-btn"
                                >
                                  Save Properties
                                </Button>
                              ) : null}
                            </form>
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
                                <dt>Updated</dt>
                                <dd>{new Date(activeDocument.updatedAt).toLocaleString()}</dd>
                              </div>
                            </dl>
                          </div>
                        </details>
                      </div>
                    ) : inspectorTab === 'notes' ? (
                      <div className="studio-stack" style={{ gap: '10px' }}>
                        <div className="nav-section-label" style={{ padding: 0 }}>
                          Section Synopses ({activeDocument.sections.length})
                        </div>
                        {activeDocument.sections.length === 0 ? (
                          <p className="ucs-field__hint" style={{ margin: 0 }}>
                            Add sections in the Outline tab to track scene-level synopses.
                          </p>
                        ) : (
                          activeDocument.sections.map((sec) => (
                            <div key={sec.id} className="ucs-field">
                              <label className="ucs-field__label">{sec.title}</label>
                              <textarea
                                className="ucs-textarea"
                                rows={2}
                                placeholder="Scene notes…"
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
                            </div>
                          ))
                        )}
                      </div>
                    ) : inspectorTab === 'comments' ? (
                      <div
                        className="studio-stack"
                        style={{ gap: '8px' }}
                        data-testid="inspector-comments-panel"
                      >
                        <div className="studio-row studio-row--between">
                          <span className="nav-section-label" style={{ padding: 0 }}>
                            Threads ({docThreads.length}) · Edits (
                            {docSuggestions.filter((s) => s.status === 'open').length +
                              inlineDocSuggestions.filter(
                                (i) => !docSuggestions.some((s) => s.id === i.suggestionId),
                              ).length}
                            )
                          </span>
                          <Button size="sm" variant="ghost" onClick={() => void openTab('review')}>
                            Full Review
                          </Button>
                        </div>
                        {inlineDocSuggestions.length > 0 && docContent ? (
                          <div
                            className="studio-stack"
                            style={{ gap: '6px' }}
                            data-testid="inspector-inline-suggestions"
                          >
                            {inlineDocSuggestions.map((ins) => {
                              const linkedDb = docSuggestions.find(
                                (s) => s.id === ins.suggestionId,
                              );
                              if (linkedDb && linkedDb.status !== 'open') return null;
                              return (
                                <div key={ins.suggestionId} className="ucs-inspector-comment-card">
                                  <div className="studio-row studio-row--between">
                                    <strong>Tracked Edit</strong>
                                    <Badge tone="warning">pending</Badge>
                                  </div>
                                  {ins.deletedText ? (
                                    <div
                                      style={{
                                        fontSize: '0.75rem',
                                        color: 'var(--ucs-color-danger)',
                                        textDecoration: 'line-through',
                                      }}
                                    >
                                      {ins.deletedText}
                                    </div>
                                  ) : null}
                                  {ins.insertedText ? (
                                    <div
                                      style={{
                                        fontSize: '0.75rem',
                                        color: 'var(--ucs-color-success)',
                                        fontWeight: 600,
                                      }}
                                    >
                                      {ins.insertedText}
                                    </div>
                                  ) : null}
                                  {!activeProject.readOnly ? (
                                    <div
                                      className="studio-row"
                                      style={{ gap: '4px', marginTop: '6px' }}
                                    >
                                      <Button
                                        size="sm"
                                        variant="primary"
                                        data-testid={`inspector-accept-inline-${ins.suggestionId}`}
                                        onClick={async () => {
                                          if (linkedDb) {
                                            const res = await invokeCommand(
                                              'review.resolveSuggestion',
                                              {
                                                projectId: activeProject.manifest.projectId,
                                                suggestionId: linkedDb.id,
                                                action: 'accept',
                                              },
                                            );
                                            if (res.updatedDocument) {
                                              setDocContent(res.updatedDocument);
                                              setEditorDocSeed({
                                                documentId: activeDocument.id,
                                                document: res.updatedDocument.document,
                                              });
                                            }
                                          } else {
                                            const { updatedDoc, matched } =
                                              resolveInlineSuggestionMarksInDoc(
                                                docContent.document,
                                                ins.suggestionId,
                                                'accept',
                                              );
                                            if (matched) {
                                              const saved = await invokeCommand(
                                                'document.saveContent',
                                                {
                                                  projectId: activeProject.manifest.projectId,
                                                  documentId: activeDocument.id,
                                                  document: updatedDoc,
                                                  createRevision: true,
                                                  revisionSource: 'suggestion',
                                                },
                                              );
                                              setDocContent(saved);
                                              setEditorDocSeed({
                                                documentId: activeDocument.id,
                                                document: saved.document,
                                              });
                                            }
                                          }
                                          refreshDocReviewContext();
                                        }}
                                      >
                                        Accept
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        data-testid={`inspector-reject-inline-${ins.suggestionId}`}
                                        onClick={async () => {
                                          if (linkedDb) {
                                            const res = await invokeCommand(
                                              'review.resolveSuggestion',
                                              {
                                                projectId: activeProject.manifest.projectId,
                                                suggestionId: linkedDb.id,
                                                action: 'reject',
                                              },
                                            );
                                            if (res.updatedDocument) {
                                              setDocContent(res.updatedDocument);
                                              setEditorDocSeed({
                                                documentId: activeDocument.id,
                                                document: res.updatedDocument.document,
                                              });
                                            }
                                          } else {
                                            const { updatedDoc, matched } =
                                              resolveInlineSuggestionMarksInDoc(
                                                docContent.document,
                                                ins.suggestionId,
                                                'reject',
                                              );
                                            if (matched) {
                                              const saved = await invokeCommand(
                                                'document.saveContent',
                                                {
                                                  projectId: activeProject.manifest.projectId,
                                                  documentId: activeDocument.id,
                                                  document: updatedDoc,
                                                },
                                              );
                                              setDocContent(saved);
                                              setEditorDocSeed({
                                                documentId: activeDocument.id,
                                                document: saved.document,
                                              });
                                            }
                                          }
                                          refreshDocReviewContext();
                                        }}
                                      >
                                        Reject
                                      </Button>
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                        {!activeProject.readOnly ? (
                          <div className="studio-stack" style={{ gap: '6px' }}>
                            <textarea
                              aria-label="Quick inline comment"
                              className="ucs-textarea"
                              rows={2}
                              placeholder="Post editorial note…"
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
                        {!activeProject.readOnly ? (
                          aiEnabled ? (
                            <div
                              className="ucs-inspector-comment-card studio-stack"
                              style={{ gap: '6px' }}
                              data-testid="inspector-ai-copilot"
                            >
                              <div className="studio-row studio-row--between">
                                <strong>AI Copilot Diff (Optional)</strong>
                                <Badge tone="neutral">Non-destructive</Badge>
                              </div>
                              <textarea
                                aria-label="Passage for AI suggestion"
                                className="ucs-textarea"
                                rows={2}
                                placeholder="Paste exact passage from document…"
                                value={aiOriginalPassage}
                                onChange={(e) => setAiOriginalPassage(e.target.value)}
                                data-testid="ai-copilot-passage-input"
                              />
                              <input
                                aria-label="AI rewrite instruction"
                                className="ucs-input"
                                value={aiInstruction}
                                onChange={(e) => setAiInstruction(e.target.value)}
                                data-testid="ai-copilot-instruction-input"
                              />
                              <div className="studio-row" style={{ gap: '6px' }}>
                                <Button
                                  size="sm"
                                  disabled={
                                    aiBusy || !aiOriginalPassage.trim() || !aiInstruction.trim()
                                  }
                                  data-testid="ai-copilot-suggest-btn"
                                  onClick={async () => {
                                    const reqId =
                                      typeof crypto !== 'undefined' &&
                                      typeof crypto.randomUUID === 'function'
                                        ? crypto.randomUUID()
                                        : `rewrite-${Date.now()}`;
                                    setAiRequestId(reqId);
                                    setAiBusy(true);
                                    setAiNotice(null);
                                    try {
                                      const res = await invokeCommand('ai.suggestRewrite', {
                                        projectId: activeProject.manifest.projectId,
                                        documentId: activeDocument.id,
                                        originalText: aiOriginalPassage.trim(),
                                        instruction: aiInstruction.trim(),
                                        requestId: reqId,
                                      });
                                      setAiNotice(
                                        `Proposed diff created (${res.provider}:${res.model}). Review & Accept in Review Studio.`,
                                      );
                                      setAiOriginalPassage('');
                                      refreshDocReviewContext();
                                    } catch (err) {
                                      setAiNotice(
                                        err instanceof Error
                                          ? err.message
                                          : 'AI rewrite skipped or cancelled.',
                                      );
                                    } finally {
                                      setAiBusy(false);
                                      setAiRequestId(null);
                                    }
                                  }}
                                >
                                  {aiBusy ? 'Requesting Diff…' : 'Propose AI Suggestion Diff'}
                                </Button>
                                {aiBusy && aiRequestId ? (
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    data-testid="ai-copilot-cancel-btn"
                                    onClick={async () => {
                                      try {
                                        await invokeCommand('ai.cancelJob', {
                                          requestId: aiRequestId,
                                        });
                                      } catch {
                                        // ignore if already finished
                                      }
                                    }}
                                  >
                                    Cancel
                                  </Button>
                                ) : null}
                              </div>
                              {aiNotice ? (
                                <span
                                  style={{
                                    fontSize: '0.72rem',
                                    color: 'var(--ucs-color-text-secondary)',
                                  }}
                                >
                                  {aiNotice}
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <div
                              className="ucs-inspector-comment-card studio-row studio-row--between"
                              data-testid="inspector-ai-disabled-hint"
                            >
                              <span
                                style={{
                                  fontSize: '0.72rem',
                                  color: 'var(--ucs-color-text-muted)',
                                }}
                              >
                                AI Copilot off (offline mode)
                              </span>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setView('preferences')}
                              >
                                Preferences
                              </Button>
                            </div>
                          )
                        ) : null}
                        {docThreads.length === 0 ? (
                          <p className="ucs-field__hint" style={{ margin: 0 }}>
                            No review comments on this document yet. Select text in the editor to
                            anchor one directly.
                          </p>
                        ) : (
                          docThreads.map((th) => (
                            <div
                              key={th.id}
                              className="ucs-inspector-comment-card"
                              style={{ cursor: 'pointer' }}
                              onClick={() => setJumpToThreadId(th.id)}
                              title="Jump to anchored passage"
                            >
                              <div className="studio-row studio-row--between">
                                <strong>{th.comments[0]?.authorName ?? 'Reviewer'}</strong>
                                <Badge tone={th.status === 'open' ? 'warning' : 'success'}>
                                  {th.status}
                                </Badge>
                              </div>
                              {th.anchorQuote ? (
                                <div
                                  style={{
                                    marginTop: '3px',
                                    fontSize: '0.72rem',
                                    color: 'var(--ucs-color-text-muted)',
                                    fontStyle: 'italic',
                                  }}
                                >
                                  &ldquo;{th.anchorQuote}&rdquo;
                                </div>
                              ) : null}
                              <p style={{ margin: '4px 0 0', fontSize: '0.8rem' }}>
                                {th.comments[0]?.body ?? ''}
                              </p>
                            </div>
                          ))
                        )}
                      </div>
                    ) : inspectorTab === 'prose' ? (
                      <section
                        className="studio-stack"
                        style={{ gap: '10px' }}
                        data-testid="inspector-prose-panel"
                      >
                        <div className="studio-row studio-row--between">
                          <span className="nav-section-label" style={{ padding: 0 }}>
                            Offline Prose Diagnostics
                          </span>
                          <Badge tone="neutral">100% Local</Badge>
                        </div>
                        {proseDiagnostics ? (
                          <>
                            <div className="ucs-prose-metrics">
                              <div className="ucs-prose-metric">
                                <span className="ucs-prose-metric__label">Sentences</span>
                                <strong>{proseDiagnostics.sentenceCount}</strong>
                              </div>
                              <div className="ucs-prose-metric">
                                <span className="ucs-prose-metric__label">Avg Words</span>
                                <strong>{proseDiagnostics.avgSentenceWords}</strong>
                              </div>
                              <div className="ucs-prose-metric">
                                <span className="ucs-prose-metric__label">Pacing σ</span>
                                <strong>{proseDiagnostics.sentenceLengthStdDev}</strong>
                              </div>
                              <div className="ucs-prose-metric">
                                <span className="ucs-prose-metric__label">FK Grade</span>
                                <strong>{proseDiagnostics.readabilityGrade}</strong>
                              </div>
                            </div>

                            <div className="studio-stack" style={{ gap: '4px' }}>
                              <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                Sentence Length Pacing
                              </span>
                              <div className="ucs-pacing-bars" aria-label="Sentence pacing chart">
                                {proseDiagnostics.sentenceLengths.slice(0, 28).map((len, idx) => (
                                  <span
                                    key={idx}
                                    className={`ucs-pacing-bar ${
                                      len <= 9 ? 'is-short' : len <= 22 ? 'is-medium' : 'is-long'
                                    }`}
                                    style={{
                                      height: `${Math.min(28, Math.max(4, Math.round(len * 0.9)))}px`,
                                    }}
                                    title={`Sentence ${idx + 1}: ${len} words`}
                                  />
                                ))}
                              </div>
                              <span
                                style={{
                                  fontSize: '0.72rem',
                                  color: 'var(--ucs-color-text-secondary)',
                                }}
                              >
                                Short {proseDiagnostics.pacingBuckets.short} · Med{' '}
                                {proseDiagnostics.pacingBuckets.medium} · Long{' '}
                                {proseDiagnostics.pacingBuckets.long}
                              </span>
                            </div>

                            <div className="studio-stack" style={{ gap: '4px' }}>
                              <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                Repeated &amp; Echo Words ({proseDiagnostics.repeatedWords.length})
                              </span>
                              {proseDiagnostics.repeatedWords.length === 0 ? (
                                <span className="ucs-field__hint" style={{ fontSize: '0.75rem' }}>
                                  No adjacent duplicates or close echoes detected.
                                </span>
                              ) : (
                                proseDiagnostics.repeatedWords.slice(0, 6).map((rw, idx) => (
                                  <div key={idx} className="ucs-diag-hit">
                                    <Badge tone={rw.kind === 'adjacent' ? 'danger' : 'warning'}>
                                      {rw.kind}
                                    </Badge>{' '}
                                    <strong>{rw.word}</strong> ×{rw.count}
                                  </div>
                                ))
                              )}
                            </div>

                            <div className="studio-stack" style={{ gap: '4px' }}>
                              <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                Passive Voice ({proseDiagnostics.passiveVoiceHits.length})
                              </span>
                              {proseDiagnostics.passiveVoiceHits.slice(0, 4).map((hit, idx) => (
                                <div key={idx} className="ucs-diag-hit">
                                  <strong>{hit.match}</strong> — {hit.excerpt}
                                </div>
                              ))}
                            </div>

                            <div className="studio-stack" style={{ gap: '4px' }}>
                              <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                Filter / Crutch Words ({proseDiagnostics.filterWordHits.length})
                              </span>
                              {proseDiagnostics.filterWordHits.slice(0, 5).map((hit, idx) => (
                                <div key={idx} className="ucs-diag-hit">
                                  <strong>{hit.match}</strong> — {hit.excerpt}
                                </div>
                              ))}
                            </div>
                          </>
                        ) : null}
                      </section>
                    ) : inspectorTab === 'codex' ? (
                      <section
                        className="studio-stack"
                        style={{ gap: '8px' }}
                        data-testid="inspector-codex-panel"
                      >
                        <div className="studio-row studio-row--between">
                          <span className="nav-section-label" style={{ padding: 0 }}>
                            Project Codex ({codexEntries.length})
                          </span>
                          <select
                            aria-label="Filter codex entries"
                            className="ucs-select"
                            style={{ maxWidth: '110px', fontSize: '0.75rem' }}
                            value={codexFilter}
                            onChange={(e) =>
                              setCodexFilter(e.target.value as 'all' | CodexEntryKind)
                            }
                          >
                            <option value="all">All</option>
                            <option value="character">Characters</option>
                            <option value="location">Locations</option>
                            <option value="term">Terms</option>
                          </select>
                        </div>

                        {!activeProject.readOnly ? (
                          <form
                            className="studio-stack ucs-codex-form"
                            style={{ gap: '6px' }}
                            onSubmit={async (e) => {
                              e.preventDefault();
                              if (!codexName.trim()) return;
                              await invokeCommand('codex.upsert', {
                                projectId: activeProject.manifest.projectId,
                                ...(codexEditingId ? { id: codexEditingId } : {}),
                                kind: codexKind,
                                name: codexName.trim(),
                                aliases: codexAliases
                                  .split(',')
                                  .map((a) => a.trim())
                                  .filter(Boolean),
                                summary: codexSummary.trim(),
                                notes: '',
                              });
                              setCodexEditingId(null);
                              setCodexName('');
                              setCodexAliases('');
                              setCodexSummary('');
                              await refreshProjectResearchAndCodex();
                            }}
                          >
                            <div className="studio-row" style={{ gap: '4px' }}>
                              <select
                                aria-label="Codex category"
                                className="ucs-select"
                                style={{ width: '105px' }}
                                value={codexKind}
                                onChange={(e) => setCodexKind(e.target.value as CodexEntryKind)}
                                data-testid="codex-kind-select"
                              >
                                <option value="character">Character</option>
                                <option value="location">Location</option>
                                <option value="term">Term</option>
                              </select>
                              <input
                                className="ucs-input"
                                placeholder="Name (e.g. Elena Vance)"
                                value={codexName}
                                onChange={(e) => setCodexName(e.target.value)}
                                data-testid="codex-name-input"
                                required
                              />
                            </div>
                            <input
                              className="ucs-input"
                              placeholder="Aliases (comma-separated)"
                              value={codexAliases}
                              onChange={(e) => setCodexAliases(e.target.value)}
                              data-testid="codex-aliases-input"
                            />
                            <input
                              className="ucs-input"
                              placeholder="1-line canon summary"
                              value={codexSummary}
                              onChange={(e) => setCodexSummary(e.target.value)}
                              data-testid="codex-summary-input"
                            />
                            <Button
                              type="submit"
                              size="sm"
                              variant="primary"
                              data-testid="codex-save-btn"
                            >
                              {codexEditingId ? 'Save Entry' : '+ Add Codex Entry'}
                            </Button>
                          </form>
                        ) : null}

                        <div
                          className="studio-stack"
                          style={{ gap: '6px' }}
                          data-testid="codex-entries-list"
                        >
                          {codexEntries
                            .filter((e) => (codexFilter === 'all' ? true : e.kind === codexFilter))
                            .map((entry) => {
                              const m = codexMentionsById.get(entry.id);
                              return (
                                <div key={entry.id} className="ucs-inspector-comment-card">
                                  <div className="studio-row studio-row--between">
                                    <div className="studio-row" style={{ gap: '4px' }}>
                                      <Badge tone="neutral">{entry.kind}</Badge>
                                      <strong>{entry.name}</strong>
                                    </div>
                                    <Badge
                                      tone={(m?.mentionCount ?? 0) > 0 ? 'success' : 'neutral'}
                                    >
                                      {m?.mentionCount ?? 0} in doc
                                    </Badge>
                                  </div>
                                  {entry.aliases.length > 0 ? (
                                    <div
                                      style={{
                                        fontSize: '0.72rem',
                                        color: 'var(--ucs-color-text-muted)',
                                      }}
                                    >
                                      aka {entry.aliases.join(', ')}
                                    </div>
                                  ) : null}
                                  {entry.summary ? (
                                    <p style={{ margin: '3px 0 0', fontSize: '0.78rem' }}>
                                      {entry.summary}
                                    </p>
                                  ) : null}
                                  {m && m.snippets.length > 0 ? (
                                    <div
                                      style={{
                                        marginTop: '4px',
                                        fontSize: '0.72rem',
                                        color: 'var(--ucs-color-text-secondary)',
                                      }}
                                    >
                                      {m.snippets[0]}
                                    </div>
                                  ) : null}
                                  {!activeProject.readOnly ? (
                                    <div
                                      className="studio-row"
                                      style={{ gap: '4px', marginTop: '4px' }}
                                    >
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => {
                                          setCodexEditingId(entry.id);
                                          setCodexKind(entry.kind);
                                          setCodexName(entry.name);
                                          setCodexAliases(entry.aliases.join(', '));
                                          setCodexSummary(entry.summary);
                                        }}
                                      >
                                        Edit
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={async () => {
                                          await invokeCommand('codex.delete', {
                                            projectId: activeProject.manifest.projectId,
                                            entryId: entry.id,
                                          });
                                          await refreshProjectResearchAndCodex();
                                        }}
                                      >
                                        Delete
                                      </Button>
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })}
                        </div>
                      </section>
                    ) : (
                      <section className="studio-stack" style={{ gap: '6px' }}>
                        <div className="studio-row studio-row--between">
                          <span className="nav-section-label" style={{ padding: 0 }}>
                            Revisions ({revisions.length})
                          </span>
                          {!activeProject.readOnly ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                if (docViewMode === 'editor') {
                                  window.dispatchEvent(
                                    new CustomEvent('ucs:editor-action', {
                                      detail: 'save-revision',
                                    }),
                                  );
                                } else {
                                  void handleCreateManualRevision();
                                }
                              }}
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
                            {revisions.slice(0, 12).map((rev) => (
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
                    )}
                  </div>
                ) : activeTabId === 'composition' ? (
                  <div
                    ref={setCompInspectorEl}
                    data-testid="comp-unified-inspector"
                    className="studio-stack"
                    style={{ gap: '10px' }}
                  />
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

                {/* Daily Goal Ring, 7-Day Streak & Writing Sprint Timer (P1) */}
                <section className="ucs-rituals-card" data-testid="inspector-writing-rituals">
                  <div className="ucs-rituals-card__top">
                    <div className="ucs-goal-ring-wrap" data-testid="rituals-goal-ring">
                      <svg viewBox="0 0 48 48" className="ucs-goal-ring" aria-hidden="true">
                        <circle cx="24" cy="24" r="20" className="ucs-goal-ring__track" />
                        <circle
                          cx="24"
                          cy="24"
                          r="20"
                          className="ucs-goal-ring__fill"
                          strokeDasharray={`${Math.round((dailyProgressPct / 100) * 125.66)} 125.66`}
                        />
                      </svg>
                      <span className="ucs-goal-ring__pct">{dailyProgressPct}%</span>
                    </div>
                    <div className="ucs-rituals-card__stats">
                      <strong>
                        {streakSummary.todayWords} / {dailyGoalWords} today
                      </strong>
                      <span>+{sessionWordDelta} session</span>
                      <span className="ucs-streak-badge">
                        <Flame size={12} aria-hidden="true" />
                        <span>{streakSummary.streakDays}-day streak</span>
                      </span>
                    </div>
                  </div>

                  <div className="ucs-streak-dots" aria-label="Last 7 days writing streak">
                    {streakSummary.last7Days.map((day) => (
                      <span
                        key={day.date}
                        title={`${day.date}: ${day.wordsWritten} words`}
                        className={`ucs-streak-dot ${
                          day.metGoal ? 'is-goal' : day.wordsWritten > 0 ? 'is-active' : ''
                        }`}
                      />
                    ))}
                  </div>

                  <div className="ucs-sprint-panel" data-testid="sprint-timer-panel">
                    <div className="studio-row studio-row--between">
                      <span className="studio-row" style={{ gap: '4px', fontSize: '0.75rem' }}>
                        <Timer size={13} aria-hidden="true" />
                        <strong data-testid="sprint-timer-display">{sprintClock}</strong>
                        {sprintCompleted ? <Badge tone="success">Done</Badge> : null}
                      </span>
                      <div className="studio-row" style={{ gap: '3px' }}>
                        {[15, 25, 45].map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            className={`ucs-sprint-preset ${
                              (writingRituals?.sprintDurationMinutes ?? 25) === mins
                                ? 'is-active'
                                : ''
                            }`}
                            onClick={() =>
                              void updateWritingRituals({
                                sprintDurationMinutes: mins,
                                sprintEndsAt: null,
                                sprintRemainingSeconds: mins * 60,
                              })
                            }
                          >
                            {mins}m
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="studio-row" style={{ gap: '4px' }}>
                      <Button
                        size="sm"
                        variant={sprintRunning ? 'primary' : 'default'}
                        data-testid="sprint-start-pause-btn"
                        onClick={() => {
                          if (sprintRunning) {
                            void updateWritingRituals({
                              sprintEndsAt: null,
                              sprintRemainingSeconds: sprintDisplaySec,
                            });
                          } else {
                            const sec = sprintDisplaySec > 0 ? sprintDisplaySec : sprintDurationSec;
                            void updateWritingRituals({
                              sprintEndsAt: new Date(Date.now() + sec * 1000).toISOString(),
                              sprintRemainingSeconds: null,
                            });
                          }
                        }}
                      >
                        {sprintRunning ? <Pause size={12} /> : <Play size={12} />}
                        <span>{sprintRunning ? 'Pause' : 'Start Sprint'}</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        data-testid="sprint-reset-btn"
                        onClick={() =>
                          void updateWritingRituals({
                            sprintEndsAt: null,
                            sprintRemainingSeconds: sprintDurationSec,
                          })
                        }
                      >
                        <RotateCcw size={12} />
                      </Button>
                    </div>
                  </div>
                </section>
              </div>
            </aside>
          </>
        ) : null}
      </div>

      {/* Bottom Status Area (§14.2, §23.3, §24.4) — hidden only in fullscreen Composition Mode */}
      {!isComposing ? (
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
            <span className="ucs-statusbar-rituals" data-testid="statusbar-rituals">
              +{sessionWordDelta} session · {streakSummary.todayWords}/{dailyGoalWords} today ·{' '}
              {streakSummary.streakDays}d streak{sprintRunning ? ` · ⏱ ${sprintClock}` : ''}
            </span>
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
      ) : null}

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
