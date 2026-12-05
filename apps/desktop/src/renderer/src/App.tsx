import React, { useEffect } from 'react';
import {
  applyAccessibilityToDocument,
  applyThemeToDocument,
  Banner,
  Button,
  writeCachedAccessibility,
  writeCachedTheme,
} from '@ucs/design-system';
import { CommandPalette } from './components/CommandPalette.js';
import { HomeView } from './components/HomeView.js';
import { NewProjectDialog } from './components/NewProjectDialog.js';
import { PreferencesView } from './components/PreferencesView.js';
import { TourDialog } from './components/TourDialog.js';
import { WelcomeView } from './components/WelcomeView.js';
import { WorkspaceView } from './components/WorkspaceView.js';
import { useStudioStore } from './store/useStudioStore.js';

export function App(): React.ReactElement {
  const initialized = useStudioStore((s) => s.initialized);
  const view = useStudioStore((s) => s.view);
  const preferences = useStudioStore((s) => s.preferences);
  const layout = useStudioStore((s) => s.layout);
  const activeProject = useStudioStore((s) => s.activeProject);
  const bannerError = useStudioStore((s) => s.bannerError);
  const bannerInfo = useStudioStore((s) => s.bannerInfo);
  const tourOpen = useStudioStore((s) => s.tourOpen);
  const bootstrap = useStudioStore((s) => s.bootstrap);
  const clearMessages = useStudioStore((s) => s.clearMessages);
  const setCommandPaletteOpen = useStudioStore((s) => s.setCommandPaletteOpen);
  const setNewProjectOpen = useStudioStore((s) => s.setNewProjectOpen);
  const setView = useStudioStore((s) => s.setView);
  const updateLayout = useStudioStore((s) => s.updateLayout);
  const closeTab = useStudioStore((s) => s.closeTab);
  const setTourOpen = useStudioStore((s) => s.setTourOpen);
  const updatePreferences = useStudioStore((s) => s.updatePreferences);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Apply centralized theme & accessibility attributes to root document (§34.1, §34.5, UCS-SHELL-009)
  useEffect(() => {
    if (!preferences) return;
    applyThemeToDocument(preferences.theme);
    writeCachedTheme(preferences.theme);
  }, [preferences?.theme]);

  useEffect(() => {
    if (!preferences) return;
    const a11y = {
      highContrast: preferences.highContrast,
      reducedMotion: preferences.reducedMotion,
    };
    applyAccessibilityToDocument(a11y);
    writeCachedAccessibility(a11y);
  }, [preferences?.highContrast, preferences?.reducedMotion]);

  // Global keyboard shortcuts (UCS-SHELL-006)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      const target = e.target;
      const inRichEditor =
        target instanceof HTMLElement &&
        Boolean(target.closest('.ProseMirror, [contenteditable="true"]'));

      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if (key === 'n' && !e.shiftKey && preferences?.setupComplete) {
        e.preventDefault();
        setNewProjectOpen(true);
      } else if (key === ',') {
        e.preventDefault();
        setView('preferences');
      } else if (key === 'b' && activeProject && !e.defaultPrevented && !inRichEditor) {
        e.preventDefault();
        void updateLayout({ focusMode: false, leftPanelOpen: !layout.leftPanelOpen });
      } else if (key === 'i' && activeProject && !e.defaultPrevented && !inRichEditor) {
        e.preventDefault();
        void updateLayout({ focusMode: false, rightPanelOpen: !layout.rightPanelOpen });
      } else if (key === 'f' && e.shiftKey && activeProject) {
        e.preventDefault();
        void updateLayout({ focusMode: !layout.focusMode });
      } else if (
        key === 'w' &&
        activeProject &&
        layout.activeTabId &&
        layout.openTabIds.length > 1
      ) {
        e.preventDefault();
        void closeTab(layout.activeTabId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeProject,
    layout,
    preferences?.setupComplete,
    setCommandPaletteOpen,
    setNewProjectOpen,
    setView,
    updateLayout,
    closeTab,
  ]);

  if (!initialized) {
    return (
      <div className="studio-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <p>Initializing Universal Creative Studio…</p>
      </div>
    );
  }

  return (
    <div className="studio-shell">
      {bannerError ? (
        <div className="studio-banner-wrap">
          <Banner
            tone="danger"
            action={
              <Button size="sm" variant="ghost" onClick={clearMessages}>
                Dismiss
              </Button>
            }
          >
            {bannerError}
          </Banner>
        </div>
      ) : null}

      {bannerInfo ? (
        <div className="studio-banner-wrap">
          <Banner
            tone="info"
            action={
              <Button size="sm" variant="ghost" onClick={clearMessages}>
                Dismiss
              </Button>
            }
          >
            {bannerInfo}
          </Banner>
        </div>
      ) : null}

      {view === 'welcome' ? <WelcomeView /> : null}
      {view === 'home' ? <HomeView /> : null}
      {view === 'workspace' ? <WorkspaceView /> : null}
      {view === 'preferences' ? <PreferencesView /> : null}

      <NewProjectDialog />
      <CommandPalette />
      <TourDialog
        open={tourOpen}
        onClose={(completed) => {
          setTourOpen(false);
          if (completed) {
            void updatePreferences({ tourCompleted: true });
          }
        }}
      />
    </div>
  );
}
