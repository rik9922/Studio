import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getNextQuickToggleTheme, resolveTheme } from '@ucs/design-system';
import { useSystemTheme } from '../hooks/useSystemTheme.js';
import { useStudioStore } from '../store/useStudioStore.js';

interface PaletteAction {
  id: string;
  label: string;
  shortcut?: string;
  run: () => void;
}

export function CommandPalette(): React.ReactElement | null {
  const open = useStudioStore((s) => s.commandPaletteOpen);
  const setOpen = useStudioStore((s) => s.setCommandPaletteOpen);
  const preferences = useStudioStore((s) => s.preferences);
  const activeProject = useStudioStore((s) => s.activeProject);
  const layout = useStudioStore((s) => s.layout);
  const setNewProjectOpen = useStudioStore((s) => s.setNewProjectOpen);
  const closeActiveProject = useStudioStore((s) => s.closeActiveProject);
  const setView = useStudioStore((s) => s.setView);
  const updateLayout = useStudioStore((s) => s.updateLayout);
  const resetLayout = useStudioStore((s) => s.resetLayout);
  const openTab = useStudioStore((s) => s.openTab);
  const closeTab = useStudioStore((s) => s.closeTab);
  const setTourOpen = useStudioStore((s) => s.setTourOpen);
  const updatePreferences = useStudioStore((s) => s.updatePreferences);
  const systemTheme = useSystemTheme();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const isMac =
    typeof window !== 'undefined' && window.studioApi?.getRuntimeInfo().platform === 'darwin';
  const mod = isMac ? '⌘' : 'Ctrl+';
  const shiftMod = isMac ? '⌘⇧' : 'Ctrl+Shift+';

  const actions = useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = [
      ...(preferences?.setupComplete
        ? [
            {
              id: 'new-project',
              label: 'New Portable Project…',
              shortcut: `${mod}N`,
              run: () => setNewProjectOpen(true),
            },
          ]
        : []),
      {
        id: 'preferences',
        label: 'Open Preferences',
        shortcut: `${mod},`,
        run: () => setView('preferences'),
      },
      {
        id: 'toggle-theme',
        label:
          resolveTheme(preferences?.theme ?? 'dark', systemTheme) === 'dark'
            ? 'Switch to Light Theme (Daylight Studio)'
            : 'Switch to Dark Theme',
        run: () =>
          void updatePreferences({
            theme: getNextQuickToggleTheme(preferences?.theme ?? 'dark', systemTheme),
          }),
      },
      {
        id: 'theme-light',
        label: 'Theme: Light (Daylight Studio Default)',
        run: () => void updatePreferences({ theme: 'light' }),
      },
      {
        id: 'theme-dark',
        label: 'Theme: Dark',
        run: () => void updatePreferences({ theme: 'dark' }),
      },
      {
        id: 'theme-system',
        label: 'Theme: Follow System Appearance',
        run: () => void updatePreferences({ theme: 'system' }),
      },
      {
        id: 'guided-tour',
        label: 'Replay Studio Guided Tour',
        run: () => setTourOpen(true),
      },
    ];

    if (activeProject) {
      list.push(
        {
          id: 'close-project',
          label: 'Return to Projects Dashboard (Close Project)',
          run: () => void closeActiveProject(),
        },
        {
          id: 'toggle-left',
          label: layout.leftPanelOpen ? 'Hide Left Navigator' : 'Show Left Navigator',
          shortcut: `${mod}B`,
          run: () => void updateLayout({ focusMode: false, leftPanelOpen: !layout.leftPanelOpen }),
        },
        {
          id: 'toggle-right',
          label: layout.rightPanelOpen ? 'Hide Right Inspector' : 'Show Right Inspector',
          shortcut: `${mod}I`,
          run: () =>
            void updateLayout({ focusMode: false, rightPanelOpen: !layout.rightPanelOpen }),
        },
        {
          id: 'toggle-focus',
          label: layout.focusMode ? 'Show Panels' : 'Hide Panels',
          shortcut: `${shiftMod}F`,
          run: () => void updateLayout({ focusMode: !layout.focusMode }),
        },
        {
          id: 'toggle-composition',
          label: 'Toggle Composition Mode (Distraction-Free)',
          shortcut: `${shiftMod}C`,
          run: () =>
            window.dispatchEvent(
              new CustomEvent('ucs:studio-action', { detail: 'toggle-composition-mode' }),
            ),
        },
        {
          id: 'reset-layout',
          label: 'Reset Workspace Layout to Defaults',
          run: () => void resetLayout(),
        },
        {
          id: 'open-overview',
          label: 'Switch to Project Overview',
          run: () => void openTab('overview'),
        },
        {
          id: 'open-search',
          label: 'Switch to Full-Text Search',
          run: () => void openTab('search'),
        },
        {
          id: 'open-assets',
          label: 'Switch to Project Assets Manager',
          run: () => void openTab('assets'),
        },
        {
          id: 'open-research',
          label: 'Switch to Research Studio & Citations',
          run: () => void openTab('research'),
        },
        {
          id: 'open-review',
          label: 'Switch to Editorial Review & Release Gates',
          run: () => void openTab('review'),
        },
        {
          id: 'open-import',
          label: 'Switch to Import Studio (Markdown / DOCX)',
          run: () => void openTab('import'),
        },
        {
          id: 'open-composition',
          label: 'Switch to Composition Studio (Spatial Page Canvas)',
          run: () => void openTab('composition'),
        },
        {
          id: 'open-publish',
          label: 'Switch to Edition Composition & Publishing (PDF / EPUB 3 / HTML / MD / DOCX)',
          run: () => void openTab('publish'),
        },
        {
          id: 'open-preview3d',
          label: 'Switch to 3D Book Presentation',
          run: () => void openTab('preview3d'),
        },
        {
          id: 'open-extensions',
          label: 'Switch to Extension Manager & Plugin API',
          run: () => void openTab('extensions'),
        },
        {
          id: 'open-sync',
          label: 'Switch to Optional Sync & Collaboration Conflicts',
          run: () => void openTab('sync'),
        },
        {
          id: 'open-package',
          label: 'Switch to Package, Backup & Settings',
          run: () => void openTab('package'),
        },
      );

      if (layout.activeTabId && layout.openTabIds.length > 1) {
        const currentTab = layout.activeTabId;
        list.push({
          id: 'close-active-tab',
          label: 'Close Active Tab',
          shortcut: `${mod}W`,
          run: () => void closeTab(currentTab),
        });
      }

      for (const doc of activeProject.documents) {
        list.push({
          id: `doc-${doc.id}`,
          label: `Open Document: ${doc.title}`,
          run: () => void openTab(`doc:${doc.id}`),
        });
      }
    }

    return list;
  }, [
    preferences?.setupComplete,
    preferences?.theme,
    systemTheme,
    activeProject,
    layout,
    mod,
    shiftMod,
    setNewProjectOpen,
    setView,
    setTourOpen,
    updatePreferences,
    closeActiveProject,
    updateLayout,
    resetLayout,
    openTab,
    closeTab,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) => a.label.toLowerCase().includes(q));
  }, [actions, query]);

  if (!open) return null;

  const execute = (action: PaletteAction | undefined) => {
    if (!action) return;
    setOpen(false);
    action.run();
  };

  return (
    <div
      className="palette-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        className="palette-box"
        role="dialog"
        aria-modal="true"
        aria-label="Command Search"
        data-testid="command-palette"
      >
        <input
          ref={inputRef}
          className="palette-input"
          data-testid="command-palette-input"
          aria-label="Search commands and project documents"
          placeholder="Type a command or document name…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSelectedIndex((i) =>
                filtered.length === 0 ? 0 : Math.min(filtered.length - 1, i + 1),
              );
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSelectedIndex((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              execute(filtered[selectedIndex]);
            }
          }}
        />
        <div className="palette-list" role="listbox">
          {filtered.length === 0 ? (
            <div style={{ padding: '12px', color: 'var(--ucs-color-text-secondary)' }}>
              No matching commands.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === selectedIndex}
                className={`palette-item ${idx === selectedIndex ? 'palette-item--selected' : ''}`}
                onClick={() => execute(item)}
              >
                <span>{item.label}</span>
                {item.shortcut ? <span className="palette-shortcut">{item.shortcut}</span> : null}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
