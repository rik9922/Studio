import { create } from 'zustand';
import type {
  CommandPayloadMap,
  EnvironmentCheck,
  OpenedProject,
  RecentProjectEntry,
  SaveState,
  WorkspaceLayout,
  WorkspacePreferences,
  WritingRitualsState,
} from '@ucs/contracts';
import { invokeCommand } from '../ipc-client.js';

export type AppView = 'welcome' | 'home' | 'workspace' | 'preferences';

const DEFAULT_LAYOUT: WorkspaceLayout = {
  leftPanelOpen: true,
  leftPanelWidth: 260,
  rightPanelOpen: true,
  rightPanelWidth: 290,
  focusMode: false,
  activeNavSection: 'documents',
  openTabIds: [],
  activeTabId: null,
};

interface StudioStoreState {
  initialized: boolean;
  loading: boolean;
  view: AppView;
  previousView: AppView;
  preferences: WorkspacePreferences | null;
  layout: WorkspaceLayout;
  recents: RecentProjectEntry[];
  environmentCheck: EnvironmentCheck | null;
  activeProject: OpenedProject | null;
  saveState: SaveState;
  bannerError: string | null;
  bannerInfo: string | null;
  commandPaletteOpen: boolean;
  newProjectOpen: boolean;
  tourOpen: boolean;
  writingRituals: WritingRitualsState | null;
  sessionWordDelta: number;

  bootstrap: () => Promise<void>;
  refreshRecents: () => Promise<void>;
  refreshEnvironmentCheck: () => Promise<void>;
  completeSetup: (workspacePath: string, tourCompleted: boolean) => Promise<void>;
  resetSetup: () => Promise<void>;
  updatePreferences: (patch: CommandPayloadMap['workspace.updatePreferences']) => Promise<void>;
  updateLayout: (patch: Partial<WorkspaceLayout>) => Promise<void>;
  resetLayout: () => Promise<void>;
  openProjectByPath: (projectPath: string) => Promise<void>;
  openProjectById: (projectId: string) => Promise<void>;
  createProject: (input: CommandPayloadMap['project.create']) => Promise<void>;
  openSampleBook: () => Promise<void>;
  closeActiveProject: () => Promise<void>;
  renameProject: (projectId: string, title: string) => Promise<void>;
  updateProjectMetadata: (input: CommandPayloadMap['project.updateMetadata']) => Promise<void>;
  duplicateProject: (projectId: string, newTitle?: string) => Promise<void>;
  archiveProject: (projectId: string, archived: boolean) => Promise<void>;
  removeRecent: (projectId: string) => Promise<void>;
  createDocument: (input: Omit<CommandPayloadMap['document.create'], 'projectId'>) => Promise<void>;
  renameDocument: (
    documentId: string,
    title?: string,
    language?: string,
    wordGoal?: number,
    extra?: {
      documentType?: 'manuscript' | 'chapter' | 'notes' | 'frontmatter' | 'backmatter';
      status?: 'draft' | 'revise' | 'final';
      synopsis?: string;
      sortOrder?: number;
    },
  ) => Promise<void>;
  updateDocumentGoal: (documentId: string, wordGoal: number) => Promise<void>;
  deleteDocument: (documentId: string) => Promise<void>;
  reorderDocuments: (orderedDocumentIds: string[]) => Promise<void>;
  loadWritingRituals: () => Promise<void>;
  updateWritingRituals: (
    patch: CommandPayloadMap['workspace.updateWritingRituals'],
  ) => Promise<void>;
  addSessionWords: (delta: number) => void;
  createSection: (
    documentId: string,
    title: string,
    kind: 'part' | 'chapter' | 'section' | 'frontmatter' | 'backmatter',
  ) => Promise<void>;
  updateSection: (
    documentId: string,
    sectionId: string,
    patch: {
      title?: string;
      synopsis?: string;
      moveDirection?: 'up' | 'down';
      targetPosition?: number;
    },
  ) => Promise<void>;
  deleteSection: (documentId: string, sectionId: string) => Promise<void>;
  refreshActiveDocuments: () => Promise<void>;
  restoreArchive: (archivePath: string, newTitle?: string) => Promise<void>;
  setSaveState: (saveState: SaveState) => void;
  openTab: (tabId: string) => Promise<void>;
  closeTab: (tabId: string) => Promise<void>;
  setView: (view: AppView) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setNewProjectOpen: (open: boolean) => void;
  setTourOpen: (open: boolean) => void;
  clearMessages: () => void;
}

const MAX_OPEN_TABS = 32;

const STATIC_WORKSPACE_TABS = new Set([
  'overview',
  'package',
  'search',
  'assets',
  'import',
  'publish',
  'composition',
  'preview3d',
  'research',
  'review',
  'extensions',
  'sync',
]);

function filterValidProjectTabs(
  tabIds: string[],
  documents: ReadonlyArray<{ id: string }>,
): string[] {
  return tabIds.filter(
    (id) => STATIC_WORKSPACE_TABS.has(id) || documents.some((d) => `doc:${d.id}` === id),
  );
}
let layoutRequestSeq = 0;
let preferencesRequestSeq = 0;

function appendTabCapped(openTabIds: string[], tabId: string): string[] {
  if (openTabIds.includes(tabId)) return openTabIds;
  const next = [...openTabIds, tabId];
  if (next.length <= MAX_OPEN_TABS) return next;
  return next.slice(next.length - MAX_OPEN_TABS);
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'An unexpected error occurred.';
}

export const useStudioStore = create<StudioStoreState>((set, get) => ({
  initialized: false,
  loading: false,
  view: 'welcome',
  previousView: 'home',
  preferences: null,
  layout: DEFAULT_LAYOUT,
  recents: [],
  environmentCheck: null,
  activeProject: null,
  saveState: 'Saved',
  bannerError: null,
  bannerInfo: null,
  commandPaletteOpen: false,
  newProjectOpen: false,
  tourOpen: false,
  writingRituals: null,
  sessionWordDelta: 0,

  async bootstrap() {
    set({ loading: true, bannerError: null });
    try {
      const state = await invokeCommand('workspace.getState', {});
      const rituals = await invokeCommand('workspace.getWritingRituals', {}).catch(() => null);
      set({
        initialized: true,
        loading: false,
        preferences: state.preferences,
        layout: state.layout,
        recents: state.recents,
        environmentCheck: state.environmentCheck,
        writingRituals: rituals,
        view: state.preferences.setupComplete ? 'home' : 'welcome',
      });
    } catch (err) {
      set({
        initialized: true,
        loading: false,
        bannerError: getErrorMessage(err),
      });
    }
  },

  async refreshRecents() {
    try {
      const recents = await invokeCommand('workspace.listRecents', {});
      set({ recents });
    } catch (err) {
      set({ bannerError: getErrorMessage(err) });
    }
  },

  async refreshEnvironmentCheck() {
    try {
      const environmentCheck = await invokeCommand('workspace.runEnvironmentCheck', {});
      set({ environmentCheck });
    } catch (err) {
      set({ bannerError: getErrorMessage(err) });
    }
  },

  async completeSetup(workspacePath, tourCompleted) {
    set({ loading: true, bannerError: null });
    try {
      const preferences = await invokeCommand('workspace.completeSetup', {
        defaultWorkspacePath: workspacePath,
        tourCompleted,
      });
      const state = await invokeCommand('workspace.getState', {});
      set({
        loading: false,
        preferences,
        environmentCheck: state.environmentCheck,
        recents: state.recents,
        view: 'home',
        tourOpen: false,
      });
    } catch (err) {
      set({ loading: false, bannerError: getErrorMessage(err) });
      throw err;
    }
  },

  async resetSetup() {
    try {
      const preferences = await invokeCommand('workspace.resetSetup', {});
      set({ preferences, view: 'welcome', bannerInfo: 'First-launch setup reset.' });
    } catch (err) {
      set({ bannerError: getErrorMessage(err) });
    }
  },

  async updatePreferences(patch) {
    const seq = ++preferencesRequestSeq;
    const previous = get().preferences;
    const shouldCheckEnvironment = patch.defaultWorkspacePath !== undefined;

    // Apply instant optimistic updates for appearance/accessibility/tour toggles
    // so rapid toggling or keyboard arrow navigation never lags or races.
    if (previous && !shouldCheckEnvironment) {
      set({
        preferences: {
          ...previous,
          ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
          ...(typeof patch.highContrast === 'boolean' ? { highContrast: patch.highContrast } : {}),
          ...(typeof patch.reducedMotion === 'boolean'
            ? { reducedMotion: patch.reducedMotion }
            : {}),
          ...(typeof patch.tourCompleted === 'boolean'
            ? { tourCompleted: patch.tourCompleted }
            : {}),
        },
        bannerError: null,
      });
    }

    try {
      const preferences = await invokeCommand('workspace.updatePreferences', patch);
      if (shouldCheckEnvironment) {
        const environmentCheck = await invokeCommand('workspace.runEnvironmentCheck', {});
        if (seq === preferencesRequestSeq) {
          set({ preferences, environmentCheck, bannerError: null });
        }
      } else if (seq === preferencesRequestSeq) {
        set({ preferences, bannerError: null });
      }
    } catch (err) {
      if (seq === preferencesRequestSeq) {
        set({
          ...(previous ? { preferences: previous } : {}),
          bannerError: getErrorMessage(err),
        });
      }
    }
  },

  async updateLayout(patch) {
    const seq = ++layoutRequestSeq;
    const optimistic = { ...get().layout, ...patch };
    set({ layout: optimistic });
    try {
      const persisted = await invokeCommand('workspace.saveLayout', patch);
      if (seq === layoutRequestSeq) {
        set({ layout: persisted });
      }
    } catch (err) {
      if (seq === layoutRequestSeq) {
        set({ bannerError: getErrorMessage(err) });
      }
    }
  },

  async resetLayout() {
    const seq = ++layoutRequestSeq;
    try {
      const persisted = await invokeCommand('workspace.resetLayout', {});
      if (seq === layoutRequestSeq) {
        set({ layout: persisted, bannerInfo: 'Workspace layout restored to defaults.' });
      }
    } catch (err) {
      set({ bannerError: getErrorMessage(err) });
    }
  },

  async openProjectByPath(projectPath) {
    set({ loading: true, bannerError: null, bannerInfo: null });
    try {
      const previousActive = get().activeProject;
      const opened = await invokeCommand('project.open', { projectPath });
      if (previousActive && previousActive.manifest.projectId !== opened.manifest.projectId) {
        await invokeCommand('project.close', {
          projectId: previousActive.manifest.projectId,
        }).catch(() => {});
      }
      const recents = await invokeCommand('workspace.listRecents', {});
      const initialTab = opened.documents[0] ? `doc:${opened.documents[0].id}` : 'overview';
      const currentLayout = get().layout;
      const validExistingTabs = filterValidProjectTabs(currentLayout.openTabIds, opened.documents);
      const openTabIds =
        validExistingTabs.length > 0
          ? validExistingTabs
          : ['overview', ...(initialTab !== 'overview' ? [initialTab] : [])];
      const activeTabId =
        currentLayout.activeTabId && openTabIds.includes(currentLayout.activeTabId)
          ? currentLayout.activeTabId
          : initialTab;

      const seq = ++layoutRequestSeq;
      const persistedLayout = await invokeCommand('workspace.saveLayout', {
        openTabIds,
        activeTabId,
      });

      set({
        loading: false,
        activeProject: opened,
        recents,
        layout: seq === layoutRequestSeq ? persistedLayout : get().layout,
        saveState: opened.readOnly ? 'Read-only' : 'Saved',
        view: 'workspace',
      });
    } catch (err) {
      set({ loading: false, bannerError: getErrorMessage(err) });
    }
  },

  async openProjectById(projectId) {
    set({ loading: true, bannerError: null, bannerInfo: null });
    try {
      const previousActive = get().activeProject;
      const opened = await invokeCommand('project.open', { projectId });
      if (previousActive && previousActive.manifest.projectId !== opened.manifest.projectId) {
        await invokeCommand('project.close', {
          projectId: previousActive.manifest.projectId,
        }).catch(() => {});
      }
      const recents = await invokeCommand('workspace.listRecents', {});
      const initialTab = opened.documents[0] ? `doc:${opened.documents[0].id}` : 'overview';
      const currentLayout = get().layout;
      const validExistingTabs = filterValidProjectTabs(currentLayout.openTabIds, opened.documents);
      const openTabIds =
        validExistingTabs.length > 0
          ? validExistingTabs
          : ['overview', ...(initialTab !== 'overview' ? [initialTab] : [])];
      const activeTabId =
        currentLayout.activeTabId && openTabIds.includes(currentLayout.activeTabId)
          ? currentLayout.activeTabId
          : initialTab;

      const seq = ++layoutRequestSeq;
      const persistedLayout = await invokeCommand('workspace.saveLayout', {
        openTabIds,
        activeTabId,
      });

      set({
        loading: false,
        activeProject: opened,
        recents,
        layout: seq === layoutRequestSeq ? persistedLayout : get().layout,
        saveState: opened.readOnly ? 'Read-only' : 'Saved',
        view: 'workspace',
      });
    } catch (err) {
      set({ loading: false, bannerError: getErrorMessage(err) });
    }
  },

  async createProject(input) {
    set({ loading: true, bannerError: null, bannerInfo: null });
    try {
      const previousActive = get().activeProject;
      const opened = await invokeCommand('project.create', input);
      if (previousActive && previousActive.manifest.projectId !== opened.manifest.projectId) {
        await invokeCommand('project.close', {
          projectId: previousActive.manifest.projectId,
        }).catch(() => {});
      }
      const recents = await invokeCommand('workspace.listRecents', {});
      const initialTab = opened.documents[0] ? `doc:${opened.documents[0].id}` : 'overview';
      const openTabIds = initialTab === 'overview' ? ['overview'] : ['overview', initialTab];
      const seq = ++layoutRequestSeq;
      const persistedLayout = await invokeCommand('workspace.saveLayout', {
        openTabIds,
        activeTabId: initialTab,
      });

      set({
        loading: false,
        activeProject: opened,
        recents,
        layout: seq === layoutRequestSeq ? persistedLayout : get().layout,
        saveState: opened.readOnly ? 'Read-only' : 'Saved',
        newProjectOpen: false,
        view: 'workspace',
      });
    } catch (err) {
      set({ loading: false, bannerError: getErrorMessage(err) });
      throw err;
    }
  },

  async openSampleBook() {
    set({ loading: true, bannerError: null, bannerInfo: null });
    try {
      const previousActive = get().activeProject;
      const opened = await invokeCommand('project.createDemo', {});
      if (previousActive && previousActive.manifest.projectId !== opened.manifest.projectId) {
        await invokeCommand('project.close', {
          projectId: previousActive.manifest.projectId,
        }).catch(() => {});
      }
      const recents = await invokeCommand('workspace.listRecents', {});
      const initialTab = opened.documents[0] ? `doc:${opened.documents[0].id}` : 'overview';
      const openTabIds = ['overview', ...(initialTab !== 'overview' ? [initialTab] : [])];
      const seq = ++layoutRequestSeq;
      const persistedLayout = await invokeCommand('workspace.saveLayout', {
        openTabIds,
        activeTabId: initialTab,
      });

      set({
        loading: false,
        activeProject: opened,
        recents,
        layout: seq === layoutRequestSeq ? persistedLayout : get().layout,
        saveState: opened.readOnly ? 'Read-only' : 'Saved',
        bannerInfo: `Opened sample book "${opened.manifest.title}" — try Publish & Preview or 3D Book!`,
        view: 'workspace',
      });
    } catch (err) {
      set({ loading: false, bannerError: getErrorMessage(err) });
    }
  },

  async closeActiveProject() {
    const active = get().activeProject;
    if (active) {
      try {
        await invokeCommand('project.close', { projectId: active.manifest.projectId });
      } catch (err) {
        set({ bannerError: getErrorMessage(err) });
      }
    }
    const recents = await invokeCommand('workspace.listRecents', {}).catch(() => get().recents);
    set({
      activeProject: null,
      recents,
      view: 'home',
      saveState: 'Saved',
    });
  },

  async renameProject(projectId, title) {
    set({ saveState: 'Saving', bannerError: null });
    try {
      const updated = await invokeCommand('project.rename', { projectId, title });
      const recents = await invokeCommand('workspace.listRecents', {});
      const active = get().activeProject;
      set({
        activeProject: active?.manifest.projectId === projectId ? updated : active,
        recents,
        saveState: updated.readOnly ? 'Read-only' : 'Saved',
        bannerInfo: `Renamed project to "${updated.manifest.title}".`,
      });
    } catch (err) {
      set({ saveState: 'Save failed', bannerError: getErrorMessage(err) });
    }
  },

  async updateProjectMetadata(input) {
    set({ saveState: 'Saving', bannerError: null });
    try {
      const updated = await invokeCommand('project.updateMetadata', input);
      const recents = await invokeCommand('workspace.listRecents', {});
      set({
        activeProject: updated,
        recents,
        saveState: updated.readOnly ? 'Read-only' : 'Saved',
        bannerInfo: 'Project metadata saved durably to project.json and SQLite.',
      });
    } catch (err) {
      set({ saveState: 'Save failed', bannerError: getErrorMessage(err) });
    }
  },

  async duplicateProject(projectId, newTitle) {
    set({ loading: true, bannerError: null });
    try {
      const copy = await invokeCommand('project.duplicate', {
        projectId,
        ...(newTitle ? { newTitle } : {}),
      });
      const recents = await invokeCommand('workspace.listRecents', {});
      set({
        loading: false,
        recents,
        bannerInfo: `Duplicated project as "${copy.title}".`,
      });
    } catch (err) {
      set({ loading: false, bannerError: getErrorMessage(err) });
    }
  },

  async archiveProject(projectId, archived) {
    set({ saveState: 'Saving', bannerError: null });
    try {
      const updatedEntry = await invokeCommand('project.archive', { projectId, archived });
      const recents = await invokeCommand('workspace.listRecents', {});
      const active = get().activeProject;
      set({
        activeProject:
          active?.manifest.projectId === projectId
            ? { ...active, manifest: { ...active.manifest, archived } }
            : active,
        recents,
        saveState: active?.readOnly ? 'Read-only' : 'Saved',
        bannerInfo: archived
          ? `Archived "${updatedEntry.title}".`
          : `Unarchived "${updatedEntry.title}".`,
      });
    } catch (err) {
      set({ saveState: 'Save failed', bannerError: getErrorMessage(err) });
    }
  },

  async removeRecent(projectId) {
    try {
      await invokeCommand('workspace.removeRecent', { projectId });
      const recents = await invokeCommand('workspace.listRecents', {});
      set({
        recents,
        bannerInfo: 'Removed from Recents (project folder on disk was not deleted).',
      });
    } catch (err) {
      set({ bannerError: getErrorMessage(err) });
    }
  },

  async createDocument(input) {
    const active = get().activeProject;
    if (!active) return;
    set({ saveState: 'Saving', bannerError: null });
    try {
      const created = await invokeCommand('document.create', {
        projectId: active.manifest.projectId,
        ...input,
      });
      const docs = await invokeCommand('document.list', {
        projectId: active.manifest.projectId,
      });
      const recents = await invokeCommand('workspace.listRecents', {});
      const tabId = `doc:${created.id}`;
      const layout = get().layout;
      const openTabIds = appendTabCapped(layout.openTabIds, tabId);
      const seq = ++layoutRequestSeq;
      const persistedLayout = await invokeCommand('workspace.saveLayout', {
        openTabIds,
        activeTabId: tabId,
      });

      set({
        activeProject: { ...active, documents: docs },
        recents,
        layout: seq === layoutRequestSeq ? persistedLayout : get().layout,
        saveState: 'Saved',
      });
    } catch (err) {
      set({ saveState: 'Save failed', bannerError: getErrorMessage(err) });
    }
  },

  async renameDocument(documentId, title, language, wordGoal, extra) {
    const active = get().activeProject;
    if (!active) return;
    set({ saveState: 'Saving', bannerError: null });
    try {
      await invokeCommand('document.rename', {
        projectId: active.manifest.projectId,
        documentId,
        ...(title !== undefined ? { title } : {}),
        ...(language ? { language } : {}),
        ...(typeof wordGoal === 'number' ? { wordGoal } : {}),
        ...(extra?.documentType ? { documentType: extra.documentType } : {}),
        ...(extra?.status ? { status: extra.status } : {}),
        ...(extra?.synopsis !== undefined ? { synopsis: extra.synopsis } : {}),
        ...(typeof extra?.sortOrder === 'number' ? { sortOrder: extra.sortOrder } : {}),
      });
      const docs = await invokeCommand('document.list', {
        projectId: active.manifest.projectId,
      });
      set({
        activeProject: { ...active, documents: docs },
        saveState: 'Saved',
      });
    } catch (err) {
      set({ saveState: 'Save failed', bannerError: getErrorMessage(err) });
    }
  },

  async updateDocumentGoal(documentId, wordGoal) {
    const active = get().activeProject;
    if (!active || active.readOnly) return;
    set({ saveState: 'Saving', bannerError: null });
    try {
      await invokeCommand('document.rename', {
        projectId: active.manifest.projectId,
        documentId,
        wordGoal: Math.max(0, Math.round(wordGoal)),
      });
      const docs = await invokeCommand('document.list', {
        projectId: active.manifest.projectId,
      });
      set({
        activeProject: { ...active, documents: docs },
        saveState: 'Saved',
      });
    } catch (err) {
      set({ saveState: 'Save failed', bannerError: getErrorMessage(err) });
    }
  },

  async deleteDocument(documentId) {
    const active = get().activeProject;
    if (!active) return;
    set({ saveState: 'Saving', bannerError: null });
    try {
      await invokeCommand('document.delete', {
        projectId: active.manifest.projectId,
        documentId,
      });
      const docs = await invokeCommand('document.list', {
        projectId: active.manifest.projectId,
      });
      const recents = await invokeCommand('workspace.listRecents', {});
      const tabId = `doc:${documentId}`;
      const layout = get().layout;
      const openTabIds = layout.openTabIds.filter((t) => t !== tabId);
      const nextActive =
        layout.activeTabId === tabId
          ? (openTabIds[openTabIds.length - 1] ?? 'overview')
          : layout.activeTabId;
      const persistedLayout = await invokeCommand('workspace.saveLayout', {
        openTabIds: openTabIds.length > 0 ? openTabIds : ['overview'],
        activeTabId: nextActive,
      });

      set({
        activeProject: { ...active, documents: docs },
        recents,
        layout: persistedLayout,
        saveState: 'Saved',
      });
    } catch (err) {
      set({ saveState: 'Save failed', bannerError: getErrorMessage(err) });
    }
  },

  async reorderDocuments(orderedDocumentIds) {
    const active = get().activeProject;
    if (!active || active.readOnly) return;
    set({ saveState: 'Saving', bannerError: null });
    try {
      const docs = await invokeCommand('document.reorder', {
        projectId: active.manifest.projectId,
        orderedDocumentIds,
      });
      set({
        activeProject: { ...active, documents: docs },
        saveState: 'Saved',
      });
    } catch (err) {
      set({ saveState: 'Save failed', bannerError: getErrorMessage(err) });
    }
  },

  async loadWritingRituals() {
    try {
      const rituals = await invokeCommand('workspace.getWritingRituals', {});
      set({ writingRituals: rituals });
    } catch {
      // non-fatal
    }
  },

  async updateWritingRituals(patch) {
    try {
      const updated = await invokeCommand('workspace.updateWritingRituals', patch);
      set({ writingRituals: updated });
    } catch {
      // non-fatal
    }
  },

  addSessionWords(delta) {
    if (delta <= 0) return;
    set((s) => ({ sessionWordDelta: s.sessionWordDelta + delta }));
    void get().updateWritingRituals({ addWordsDelta: delta });
  },

  async createSection(documentId, title, kind) {
    const active = get().activeProject;
    if (!active) return;
    set({ saveState: 'Saving', bannerError: null });
    try {
      await invokeCommand('document.createSection', {
        projectId: active.manifest.projectId,
        documentId,
        title,
        kind,
      });
      const docs = await invokeCommand('document.list', {
        projectId: active.manifest.projectId,
      });
      set({
        activeProject: { ...active, documents: docs },
        saveState: 'Saved',
      });
    } catch (err) {
      set({ saveState: 'Save failed', bannerError: getErrorMessage(err) });
    }
  },

  async updateSection(documentId, sectionId, patch) {
    const active = get().activeProject;
    if (!active) return;
    set({ saveState: 'Saving', bannerError: null });
    try {
      await invokeCommand('document.updateSection', {
        projectId: active.manifest.projectId,
        documentId,
        sectionId,
        ...patch,
      });
      const docs = await invokeCommand('document.list', {
        projectId: active.manifest.projectId,
      });
      set({
        activeProject: { ...active, documents: docs },
        saveState: 'Saved',
      });
    } catch (err) {
      set({ saveState: 'Save failed', bannerError: getErrorMessage(err) });
    }
  },

  async deleteSection(documentId, sectionId) {
    const active = get().activeProject;
    if (!active) return;
    set({ saveState: 'Saving', bannerError: null });
    try {
      await invokeCommand('document.deleteSection', {
        projectId: active.manifest.projectId,
        documentId,
        sectionId,
      });
      const docs = await invokeCommand('document.list', {
        projectId: active.manifest.projectId,
      });
      set({
        activeProject: { ...active, documents: docs },
        saveState: 'Saved',
      });
    } catch (err) {
      set({ saveState: 'Save failed', bannerError: getErrorMessage(err) });
    }
  },

  async refreshActiveDocuments() {
    const active = get().activeProject;
    if (!active) return;
    try {
      const [docs, recents] = await Promise.all([
        invokeCommand('document.list', { projectId: active.manifest.projectId }),
        invokeCommand('workspace.listRecents', {}),
      ]);
      set({ activeProject: { ...active, documents: docs }, recents });
    } catch (err) {
      set({ bannerError: getErrorMessage(err) });
    }
  },

  async restoreArchive(archivePath, newTitle) {
    set({ loading: true, bannerError: null, bannerInfo: null });
    try {
      const previousActive = get().activeProject;
      const opened = await invokeCommand('backup.restoreArchive', {
        archivePath,
        ...(newTitle?.trim() ? { newTitle: newTitle.trim() } : {}),
      });
      if (previousActive && previousActive.manifest.projectId !== opened.manifest.projectId) {
        await invokeCommand('project.close', {
          projectId: previousActive.manifest.projectId,
        }).catch(() => {});
      }
      const recents = await invokeCommand('workspace.listRecents', {});
      const initialTab = opened.documents[0] ? `doc:${opened.documents[0].id}` : 'overview';
      const openTabIds = initialTab === 'overview' ? ['overview'] : ['overview', initialTab];
      const persistedLayout = await invokeCommand('workspace.saveLayout', {
        openTabIds,
        activeTabId: initialTab,
      });
      set({
        loading: false,
        activeProject: opened,
        recents,
        layout: persistedLayout,
        saveState: opened.readOnly ? 'Read-only' : 'Saved',
        bannerInfo: `Restored project "${opened.manifest.title}" from verified archive.`,
        view: 'workspace',
      });
    } catch (err) {
      set({ loading: false, bannerError: getErrorMessage(err) });
      throw err;
    }
  },

  setSaveState(saveState) {
    set({ saveState });
  },

  async openTab(tabId) {
    const layout = get().layout;
    const openTabIds = appendTabCapped(layout.openTabIds, tabId);
    await get().updateLayout({ openTabIds, activeTabId: tabId });
  },

  async closeTab(tabId) {
    const layout = get().layout;
    const remaining = layout.openTabIds.filter((t) => t !== tabId);
    const nextTabs = remaining.length > 0 ? remaining : ['overview'];
    const nextActive =
      layout.activeTabId === tabId
        ? (nextTabs[nextTabs.length - 1] ?? 'overview')
        : layout.activeTabId;
    await get().updateLayout({ openTabIds: nextTabs, activeTabId: nextActive });
  },

  setView(view) {
    const current = get().view;
    set({
      previousView: current !== 'preferences' ? current : get().previousView,
      view,
      bannerError: null,
    });
  },

  setCommandPaletteOpen(open) {
    set({ commandPaletteOpen: open });
  },

  setNewProjectOpen(open) {
    set({ newProjectOpen: open });
  },

  setTourOpen(open) {
    set({ tourOpen: open });
  },

  clearMessages() {
    set({ bannerError: null, bannerInfo: null });
  },
}));
