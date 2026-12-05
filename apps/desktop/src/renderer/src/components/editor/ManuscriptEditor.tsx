import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bold,
  BookmarkCheck,
  ChevronDown,
  ChevronUp,
  Code,
  FileCode,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Redo2,
  Search,
  Strikethrough,
  Table,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import {
  baseKeymap,
  chainCommands,
  exitCode,
  setBlockType,
  toggleMark,
  wrapIn,
} from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import {
  ellipsis,
  emDash,
  InputRule,
  inputRules,
  smartQuotes,
  textblockTypeInputRule,
  wrappingInputRule,
} from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState, Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import {
  addColumnAfter,
  addRowAfter,
  deleteColumn,
  deleteRow,
  deleteTable,
  goToNextCell,
  tableEditing,
} from 'prosemirror-tables';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import type { AssetRecord, ManuscriptDocument } from '@ucs/contracts';
import { Banner, Button, Dialog } from '@ucs/design-system';
import { sanitizeLinkHref } from '@ucs/domain';
import { invokeCommand } from '../../ipc-client.js';
import { manuscriptSchema, manuscriptToPmDoc, pmDocToManuscript } from './manuscript-schema.js';

interface FindPluginState {
  query: string;
  caseSensitive: boolean;
  activeIndex: number;
  matches: Array<{ from: number; to: number }>;
  decorations: DecorationSet;
}

const findPluginKey = new PluginKey<FindPluginState>('ucs-find-replace');

function computeFindMatches(
  doc: EditorState['doc'],
  query: string,
  caseSensitive: boolean,
): Array<{ from: number; to: number }> {
  const needle = query;
  if (!needle) return [];
  const compareNeedle = caseSensitive ? needle : needle.toLowerCase();
  const matches: Array<{ from: number; to: number }> = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    const haystack = caseSensitive ? node.text : node.text.toLowerCase();
    let idx = haystack.indexOf(compareNeedle);
    while (idx !== -1) {
      matches.push({ from: pos + idx, to: pos + idx + needle.length });
      idx = haystack.indexOf(compareNeedle, idx + Math.max(1, needle.length));
    }
  });
  return matches;
}

function buildFindDecorations(
  doc: EditorState['doc'],
  matches: Array<{ from: number; to: number }>,
  activeIndex: number,
): DecorationSet {
  if (matches.length === 0) return DecorationSet.empty;
  const decos = matches.map((m, i) =>
    Decoration.inline(m.from, m.to, {
      class: i === activeIndex ? 'ucs-find-match ucs-find-match--active' : 'ucs-find-match',
    }),
  );
  return DecorationSet.create(doc, decos);
}

function createFindPlugin(): Plugin<FindPluginState> {
  return new Plugin<FindPluginState>({
    key: findPluginKey,
    state: {
      init(): FindPluginState {
        return {
          query: '',
          caseSensitive: false,
          activeIndex: -1,
          matches: [],
          decorations: DecorationSet.empty,
        };
      },
      apply(tr, prev, _oldState, newState): FindPluginState {
        const meta = tr.getMeta(findPluginKey) as
          Partial<Pick<FindPluginState, 'query' | 'caseSensitive' | 'activeIndex'>> | undefined;
        if (!meta && !tr.docChanged) {
          return prev;
        }
        const query = meta?.query !== undefined ? meta.query : prev.query;
        const caseSensitive =
          meta?.caseSensitive !== undefined ? meta.caseSensitive : prev.caseSensitive;
        const matches = computeFindMatches(newState.doc, query, caseSensitive);
        let activeIndex = meta?.activeIndex !== undefined ? meta.activeIndex : prev.activeIndex;
        if (matches.length === 0) {
          activeIndex = -1;
        } else if (activeIndex < 0 || activeIndex >= matches.length) {
          activeIndex = 0;
        }
        return {
          query,
          caseSensitive,
          activeIndex,
          matches,
          decorations: buildFindDecorations(newState.doc, matches, activeIndex),
        };
      },
    },
    props: {
      decorations(state) {
        return findPluginKey.getState(state)?.decorations ?? DecorationSet.empty;
      },
    },
  });
}

function buildManuscriptInputRules() {
  const rules: InputRule[] = [
    ...smartQuotes,
    emDash,
    ellipsis,
    textblockTypeInputRule(/^(#{1,6})\s$/, manuscriptSchema.nodes['heading']!, (match) => ({
      level: match[1]!.length,
    })),
    wrappingInputRule(/^\s*>\s$/, manuscriptSchema.nodes['blockquote']!),
    wrappingInputRule(/^\s*([-+*])\s$/, manuscriptSchema.nodes['bullet_list']!),
    wrappingInputRule(
      /^(\d+)\.\s$/,
      manuscriptSchema.nodes['ordered_list']!,
      (match) => ({ order: Number(match[1]) }),
      (match, node) => node.childCount + (node.attrs['order'] as number) === Number(match[1]),
    ),
    textblockTypeInputRule(/^```$/, manuscriptSchema.nodes['code_block']!),
    new InputRule(/^(?:---|___|\*\*\*)\s$/, (state, _match, start, end) => {
      const hr = manuscriptSchema.nodes['horizontal_rule']!.create();
      const para = manuscriptSchema.nodes['paragraph']!.create();
      const $start = state.doc.resolve(start);
      if ($start.parent.type.name !== 'paragraph') return null;
      const from = $start.before($start.depth);
      const to = Math.min(state.doc.content.size, end + 1);
      const tr = state.tr.replaceWith(from, to, [hr, para]);
      tr.setSelection(TextSelection.near(tr.doc.resolve(from + 2)));
      return tr;
    }),
  ];
  return inputRules({ rules });
}

interface ManuscriptEditorProps {
  projectId: string;
  documentId: string;
  initialDocument: ManuscriptDocument;
  readOnly: boolean;
  scrollToBlockIndex?: number | null;
  onScrollHandled?: () => void;
  onSaveContent: (
    targetProjectId: string,
    targetDocumentId: string,
    doc: ManuscriptDocument,
    createRevision?: boolean,
  ) => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
}

export function ManuscriptEditor({
  projectId,
  documentId,
  initialDocument,
  readOnly,
  scrollToBlockIndex,
  onScrollHandled,
  onSaveContent,
  onDirtyChange,
}: ManuscriptEditorProps): React.ReactElement {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSaveRef = useRef(onSaveContent);
  const onDirtyRef = useRef(onDirtyChange);
  onSaveRef.current = onSaveContent;
  onDirtyRef.current = onDirtyChange;

  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkHref, setLinkHref] = useState('https://');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [imageDialogOpen, setImageDialogOpen] = useState(false);
  const [projectAssets, setProjectAssets] = useState<AssetRecord[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState('');
  const [imageCaption, setImageCaption] = useState('');
  const [activeMarks, setActiveMarks] = useState<Record<string, boolean>>({});
  const [inTable, setInTable] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [findStatus, setFindStatus] = useState('');
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const syncToolbarState = (state: EditorState) => {
    const { from, $from, to, empty } = state.selection;
    const isMarkActive = (markName: string): boolean => {
      const markType = manuscriptSchema.marks[markName];
      if (!markType) return false;
      if (empty) {
        return Boolean(markType.isInSet(state.storedMarks || $from.marks()));
      }
      return state.doc.rangeHasMark(from, to, markType);
    };

    setActiveMarks({
      strong: isMarkActive('strong'),
      em: isMarkActive('em'),
      code: isMarkActive('code'),
      underline: isMarkActive('underline'),
      strike: isMarkActive('strike'),
      link: isMarkActive('link'),
    });

    let insideTable = false;
    for (let d = $from.depth; d > 0; d -= 1) {
      if ($from.node(d).type.name === 'table') {
        insideTable = true;
        break;
      }
    }
    setInTable(insideTable);
  };

  useEffect(() => {
    let cancelled = false;
    const mountEl = mountRef.current;
    if (!mountEl) return;

    const initEditor = async () => {
      // Pre-resolve any image asset data URLs referenced in the document
      const assetDataUrls = new Map<string, string>();
      const referencedIds = new Set<string>();
      const collectIds = (nodes: ManuscriptDocument['content']) => {
        for (const n of nodes) {
          if (
            n.type === 'image' &&
            typeof n.attrs?.['assetId'] === 'string' &&
            n.attrs['assetId']
          ) {
            referencedIds.add(n.attrs['assetId']);
          }
          if (n.content) collectIds(n.content);
        }
      };
      collectIds(initialDocument.content);

      for (const assetId of referencedIds) {
        try {
          const res = await invokeCommand('asset.readDataUrl', { projectId, assetId });
          assetDataUrls.set(assetId, res.dataUrl);
        } catch {
          // Missing asset will render explicit placeholder
        }
      }

      if (cancelled || !mountRef.current) return;

      const pmDoc = manuscriptToPmDoc(initialDocument, assetDataUrls);

      const state = EditorState.create({
        doc: pmDoc,
        plugins: [
          history(),
          tableEditing(),
          buildManuscriptInputRules(),
          createFindPlugin(),
          keymap({
            'Mod-z': undo,
            'Mod-y': redo,
            'Shift-Mod-z': redo,
            'Mod-b': toggleMark(manuscriptSchema.marks['strong']!),
            'Mod-i': toggleMark(manuscriptSchema.marks['em']!),
            'Mod-u': toggleMark(manuscriptSchema.marks['underline']!),
            'Mod-`': toggleMark(manuscriptSchema.marks['code']!),
            'Mod-f': () => {
              setFindOpen(true);
              setTimeout(() => findInputRef.current?.focus(), 0);
              return true;
            },
            'Mod-s': () => {
              if (!readOnly && viewRef.current) {
                if (saveTimerRef.current) {
                  clearTimeout(saveTimerRef.current);
                  saveTimerRef.current = null;
                }
                const canonical = pmDocToManuscript(viewRef.current.state.doc);
                void onSaveRef.current(projectId, documentId, canonical, false);
                onDirtyRef.current?.(false);
              }
              return true;
            },
            Enter: splitListItem(manuscriptSchema.nodes['list_item']!),
            'Shift-Enter': chainCommands(exitCode, (st, dispatch) => {
              dispatch?.(
                st.tr
                  .replaceSelectionWith(manuscriptSchema.nodes['hard_break']!.create())
                  .scrollIntoView(),
              );
              return true;
            }),
            Tab: chainCommands(goToNextCell(1), sinkListItem(manuscriptSchema.nodes['list_item']!)),
            'Shift-Tab': chainCommands(
              goToNextCell(-1),
              liftListItem(manuscriptSchema.nodes['list_item']!),
            ),
          }),
          keymap(baseKeymap),
        ],
      });

      const view = new EditorView(mountRef.current, {
        state,
        editable: () => !readOnly,
        attributes: {
          class: 'ucs-prosemirror',
          'data-testid': 'manuscript-prosemirror-editor',
          'aria-label': 'Manuscript Editor',
          role: 'textbox',
          'aria-multiline': 'true',
        },
        dispatchTransaction(tr) {
          const nextState = view.state.apply(tr);
          view.updateState(nextState);
          syncToolbarState(nextState);

          if (tr.docChanged && !readOnly) {
            onDirtyRef.current?.(true);
            if (saveTimerRef.current) {
              clearTimeout(saveTimerRef.current);
            }
            saveTimerRef.current = setTimeout(() => {
              saveTimerRef.current = null;
              const canonical = pmDocToManuscript(view.state.doc);
              void onSaveRef.current(projectId, documentId, canonical, false).then(() => {
                onDirtyRef.current?.(false);
              });
            }, 600);
          }
        },
      });

      viewRef.current = view;
      syncToolbarState(state);
    };

    void initEditor();

    return () => {
      cancelled = true;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        if (viewRef.current && !readOnly) {
          const canonical = pmDocToManuscript(viewRef.current.state.doc);
          void onSaveRef.current(projectId, documentId, canonical, false);
        }
      }
      viewRef.current?.destroy();
      viewRef.current = null;
    };
    // Re-initialize cleanly when switching documents or after a revision restore
  }, [projectId, documentId, initialDocument, readOnly]);

  // Jump to heading when clicked in Live Outline
  useEffect(() => {
    if (scrollToBlockIndex === null || scrollToBlockIndex === undefined) return;
    const view = viewRef.current;
    if (!view) return;
    const domChildren = view.dom.children;
    const target = domChildren[scrollToBlockIndex] as HTMLElement | undefined;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    onScrollHandled?.();
  }, [scrollToBlockIndex, onScrollHandled]);

  const runCommand = useCallback(
    (cmd: (state: EditorState, dispatch?: EditorView['dispatch']) => boolean) => {
      const view = viewRef.current;
      if (!view || readOnly) return;
      cmd(view.state, view.dispatch);
      view.focus();
      syncToolbarState(view.state);
    },
    [readOnly],
  );

  // Sync live inline Find & Replace decorations whenever query or case sensitivity changes
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const effectiveQuery = findOpen ? findQuery : '';
    const tr = view.state.tr.setMeta(findPluginKey, {
      query: effectiveQuery,
      caseSensitive,
    });
    view.dispatch(tr);
    const pluginState = findPluginKey.getState(view.state);
    if (!effectiveQuery) {
      setFindStatus('');
    } else if (!pluginState || pluginState.matches.length === 0) {
      setFindStatus('0 matches');
    } else {
      setFindStatus(`${pluginState.activeIndex + 1} / ${pluginState.matches.length}`);
    }
  }, [findOpen, findQuery, caseSensitive]);

  // Listen for native Format/Edit menu bar actions & Cmd/Ctrl+F
  useEffect(() => {
    const onEditorAction = (e: Event) => {
      const action = (e as CustomEvent<string>).detail;
      if (action === 'find') {
        setFindOpen(true);
        setTimeout(() => findInputRef.current?.focus(), 0);
      } else if (action === 'format-bold') {
        runCommand(toggleMark(manuscriptSchema.marks['strong']!));
      } else if (action === 'format-italic') {
        runCommand(toggleMark(manuscriptSchema.marks['em']!));
      } else if (action === 'format-code') {
        runCommand(toggleMark(manuscriptSchema.marks['code']!));
      } else if (action === 'format-h1') {
        runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 1 }));
      } else if (action === 'format-h2') {
        runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 2 }));
      } else if (action === 'format-paragraph') {
        runCommand(setBlockType(manuscriptSchema.nodes['paragraph']!));
      } else if (action === 'format-bullet') {
        runCommand(wrapInList(manuscriptSchema.nodes['bullet_list']!));
      } else if (action === 'format-ordered') {
        runCommand(wrapInList(manuscriptSchema.nodes['ordered_list']!));
      } else if (action === 'format-quote') {
        runCommand(wrapIn(manuscriptSchema.nodes['blockquote']!));
      }
    };
    window.addEventListener('ucs:editor-action', onEditorAction);
    return () => window.removeEventListener('ucs:editor-action', onEditorAction);
  }, [runCommand]);

  const handleInsertTable = () => {
    const view = viewRef.current;
    if (!view || readOnly) return;
    const { table, table_row, table_header, table_cell, paragraph } = manuscriptSchema.nodes;
    const headerRow = table_row!.create(null, [
      table_header!.create(null, paragraph!.create(null, manuscriptSchema.text('Column 1'))),
      table_header!.create(null, paragraph!.create(null, manuscriptSchema.text('Column 2'))),
      table_header!.create(null, paragraph!.create(null, manuscriptSchema.text('Column 3'))),
    ]);
    const bodyRow = table_row!.create(null, [
      table_cell!.create(null, paragraph!.create()),
      table_cell!.create(null, paragraph!.create()),
      table_cell!.create(null, paragraph!.create()),
    ]);
    const tableNode = table!.create(null, [headerRow, bodyRow]);
    view.dispatch(view.state.tr.replaceSelectionWith(tableNode).scrollIntoView());
    view.focus();
  };

  const handleApplyLink = (e: React.FormEvent) => {
    e.preventDefault();
    const view = viewRef.current;
    if (!view || readOnly) return;
    const safeHref = sanitizeLinkHref(linkHref);
    if (!safeHref) {
      setLinkError('Only https://, http://, mailto:, and #anchor links are allowed.');
      return;
    }
    setLinkError(null);
    toggleMark(manuscriptSchema.marks['link']!, { href: safeHref })(view.state, view.dispatch);
    setLinkDialogOpen(false);
    view.focus();
  };

  const openImagePicker = async () => {
    try {
      const assets = await invokeCommand('asset.list', { projectId });
      const images = assets.filter((a) => a.mimeType.startsWith('image/'));
      setProjectAssets(images);
      setSelectedAssetId(images[0]?.id ?? '');
      setImageCaption('');
      setImageDialogOpen(true);
    } catch {
      setProjectAssets([]);
      setImageDialogOpen(true);
    }
  };

  const handleInsertImage = async (e: React.FormEvent) => {
    e.preventDefault();
    const view = viewRef.current;
    if (!view || readOnly || !selectedAssetId) return;
    const chosen = projectAssets.find((a) => a.id === selectedAssetId);
    if (!chosen) return;
    let dataUrl = '';
    try {
      const res = await invokeCommand('asset.readDataUrl', { projectId, assetId: chosen.id });
      dataUrl = res.dataUrl;
    } catch {
      // fallback to placeholder
    }
    const imageNode = manuscriptSchema.nodes['image']!.create({
      assetId: chosen.id,
      src: dataUrl,
      alt: chosen.originalName,
      caption: imageCaption.trim(),
    });
    view.dispatch(view.state.tr.replaceSelectionWith(imageNode).scrollIntoView());
    setImageDialogOpen(false);
    view.focus();
  };

  const handleManualCheckpoint = async () => {
    const view = viewRef.current;
    if (!view || readOnly) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const canonical = pmDocToManuscript(view.state.doc);
    await onSaveRef.current(projectId, documentId, canonical, true);
    onDirtyRef.current?.(false);
  };

  const navigateFindMatch = (delta: 1 | -1) => {
    const view = viewRef.current;
    if (!view || !findQuery) return;
    const matches = computeFindMatches(view.state.doc, findQuery, caseSensitive);
    if (matches.length === 0) {
      setFindStatus('0 matches');
      return;
    }
    const prevState = findPluginKey.getState(view.state);
    let nextIdx: number;
    if (prevState && prevState.activeIndex >= 0 && prevState.activeIndex < matches.length) {
      nextIdx = (prevState.activeIndex + delta + matches.length) % matches.length;
    } else if (delta === 1) {
      const foundIdx = matches.findIndex((m) => m.from >= view.state.selection.to);
      nextIdx = foundIdx >= 0 ? foundIdx : 0;
    } else {
      nextIdx = matches.length - 1;
    }
    const target = matches[nextIdx]!;
    view.dispatch(
      view.state.tr
        .setSelection(TextSelection.create(view.state.doc, target.from, target.to))
        .setMeta(findPluginKey, { query: findQuery, caseSensitive, activeIndex: nextIdx })
        .scrollIntoView(),
    );
    view.focus();
    setFindStatus(`${nextIdx + 1} / ${matches.length}`);
  };

  const handleFindNext = () => navigateFindMatch(1);
  const handleFindPrev = () => navigateFindMatch(-1);

  const handleReplaceCurrent = async () => {
    const view = viewRef.current;
    if (!view || readOnly || !findQuery) return;
    const matches = computeFindMatches(view.state.doc, findQuery, caseSensitive);
    if (matches.length === 0) {
      setFindStatus('0 matches');
      return;
    }
    const pluginState = findPluginKey.getState(view.state);
    const activeIdx =
      pluginState && pluginState.activeIndex >= 0 && pluginState.activeIndex < matches.length
        ? pluginState.activeIndex
        : 0;
    const current = matches[activeIdx]!;
    const tr = view.state.tr;
    if (replaceText) {
      tr.replaceWith(current.from, current.to, manuscriptSchema.text(replaceText));
    } else {
      tr.delete(current.from, current.to);
    }
    tr.setMeta(findPluginKey, { query: findQuery, caseSensitive, activeIndex: activeIdx });
    view.dispatch(tr);
    view.focus();
    const remaining = computeFindMatches(view.state.doc, findQuery, caseSensitive);
    setFindStatus(
      remaining.length === 0
        ? 'Replaced (0 remaining)'
        : `${Math.min(activeIdx + 1, remaining.length)} / ${remaining.length}`,
    );
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const canonical = pmDocToManuscript(view.state.doc);
    await onSaveRef.current(projectId, documentId, canonical, false);
    onDirtyRef.current?.(false);
  };

  const handleReplaceAll = async () => {
    const view = viewRef.current;
    const needle = findQuery;
    if (!view || readOnly || !needle) return;
    const matches = computeFindMatches(view.state.doc, needle, caseSensitive);
    if (matches.length === 0) {
      setFindStatus('0 matches replaced');
      return;
    }
    const tr = view.state.tr;
    for (let i = matches.length - 1; i >= 0; i -= 1) {
      const m = matches[i]!;
      if (replaceText) {
        tr.replaceWith(m.from, m.to, manuscriptSchema.text(replaceText));
      } else {
        tr.delete(m.from, m.to);
      }
    }
    tr.setMeta(findPluginKey, { query: needle, caseSensitive, activeIndex: -1 });
    view.dispatch(tr);
    view.focus();
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const canonical = pmDocToManuscript(view.state.doc);
    await onSaveRef.current(projectId, documentId, canonical, false);
    onDirtyRef.current?.(false);
    setFindStatus(`Replaced ${matches.length} match${matches.length === 1 ? '' : 'es'}`);
  };

  return (
    <div className="ucs-editor-shell" data-testid="manuscript-editor-shell">
      {!readOnly ? (
        <div
          className="ucs-editor-toolbar"
          role="toolbar"
          aria-label="Manuscript Formatting Toolbar"
          data-testid="manuscript-toolbar"
        >
          <div className="ucs-editor-toolbar__group">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(setBlockType(manuscriptSchema.nodes['paragraph']!))}
              title="Paragraph"
              aria-label="Paragraph"
            >
              <Pilcrow size={14} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 1 }))
              }
              title="Heading 1 (# )"
              aria-label="Heading 1"
            >
              <Heading1 size={15} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 2 }))
              }
              title="Heading 2 (## )"
              aria-label="Heading 2"
            >
              <Heading2 size={15} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 3 }))
              }
              title="Heading 3 (### )"
              aria-label="Heading 3"
            >
              <Heading3 size={15} strokeWidth={1.9} aria-hidden="true" />
            </Button>
          </div>

          <div className="ucs-editor-toolbar__group">
            <Button
              size="sm"
              variant={activeMarks['strong'] ? 'primary' : 'ghost'}
              onClick={() => runCommand(toggleMark(manuscriptSchema.marks['strong']!))}
              title="Bold (Cmd/Ctrl+B)"
              aria-label="Bold"
              data-testid="toolbar-bold-btn"
            >
              <Bold size={14} strokeWidth={2.2} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant={activeMarks['em'] ? 'primary' : 'ghost'}
              onClick={() => runCommand(toggleMark(manuscriptSchema.marks['em']!))}
              title="Italic (Cmd/Ctrl+I)"
              aria-label="Italic"
              data-testid="toolbar-italic-btn"
            >
              <Italic size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant={activeMarks['underline'] ? 'primary' : 'ghost'}
              onClick={() => runCommand(toggleMark(manuscriptSchema.marks['underline']!))}
              title="Underline (Cmd/Ctrl+U)"
              aria-label="Underline"
            >
              <Underline size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant={activeMarks['strike'] ? 'primary' : 'ghost'}
              onClick={() => runCommand(toggleMark(manuscriptSchema.marks['strike']!))}
              title="Strikethrough"
              aria-label="Strikethrough"
            >
              <Strikethrough size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant={activeMarks['code'] ? 'primary' : 'ghost'}
              onClick={() => runCommand(toggleMark(manuscriptSchema.marks['code']!))}
              title="Inline Code"
              aria-label="Inline Code"
            >
              <Code size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant={activeMarks['link'] ? 'primary' : 'ghost'}
              onClick={() => {
                setLinkHref('https://');
                setLinkError(null);
                setLinkDialogOpen(true);
              }}
              title="Insert Link"
              aria-label="Insert Link"
            >
              <Link2 size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>

          <div className="ucs-editor-toolbar__group">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(wrapInList(manuscriptSchema.nodes['bullet_list']!))}
              title="Bullet List (- )"
              aria-label="Bullet List"
            >
              <List size={15} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(wrapInList(manuscriptSchema.nodes['ordered_list']!))}
              title="Numbered List (1. )"
              aria-label="Numbered List"
            >
              <ListOrdered size={15} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(wrapIn(manuscriptSchema.nodes['blockquote']!))}
              title="Blockquote (> )"
              aria-label="Blockquote"
            >
              <Quote size={14} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(setBlockType(manuscriptSchema.nodes['code_block']!))}
              title="Code Block"
              aria-label="Code Block"
            >
              <FileCode size={14} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const view = viewRef.current;
                if (!view) return;
                view.dispatch(
                  view.state.tr
                    .replaceSelectionWith(manuscriptSchema.nodes['horizontal_rule']!.create())
                    .scrollIntoView(),
                );
                view.focus();
              }}
              title="Scene Break / Horizontal Rule (---)"
              aria-label="Horizontal Rule"
            >
              <Minus size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>

          <div className="ucs-editor-toolbar__group">
            <Button
              size="sm"
              variant="ghost"
              onClick={handleInsertTable}
              title="Insert Table"
              aria-label="Insert Table"
              data-testid="toolbar-insert-table-btn"
            >
              <Table size={14} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void openImagePicker()}
              title="Insert Image from Project Assets"
              aria-label="Insert Image"
              data-testid="toolbar-insert-image-btn"
            >
              <ImagePlus size={14} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            {inTable ? (
              <>
                <Button size="sm" variant="ghost" onClick={() => runCommand(addRowAfter)}>
                  +Row
                </Button>
                <Button size="sm" variant="ghost" onClick={() => runCommand(addColumnAfter)}>
                  +Col
                </Button>
                <Button size="sm" variant="ghost" onClick={() => runCommand(deleteRow)}>
                  -Row
                </Button>
                <Button size="sm" variant="ghost" onClick={() => runCommand(deleteColumn)}>
                  -Col
                </Button>
                <Button size="sm" variant="danger" onClick={() => runCommand(deleteTable)}>
                  Del Table
                </Button>
              </>
            ) : null}
          </div>

          <div className="ucs-editor-toolbar__group" style={{ marginLeft: 'auto' }}>
            <Button
              size="sm"
              variant={findOpen ? 'primary' : 'ghost'}
              onClick={() => {
                setFindOpen((prev) => {
                  const next = !prev;
                  if (next) setTimeout(() => findInputRef.current?.focus(), 0);
                  return next;
                });
              }}
              title="Find & Replace (Cmd/Ctrl+F)"
              aria-label="Find and Replace"
              data-testid="toolbar-find-btn"
            >
              <Search size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(undo)}
              title="Undo (Cmd/Ctrl+Z)"
              aria-label="Undo"
              data-testid="toolbar-undo-btn"
            >
              <Undo2 size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(redo)}
              title="Redo (Cmd/Ctrl+Shift+Z)"
              aria-label="Redo"
              data-testid="toolbar-redo-btn"
            >
              <Redo2 size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void handleManualCheckpoint()}
              title="Save Revision Snapshot"
              data-testid="toolbar-save-revision-btn"
            >
              <BookmarkCheck size={14} strokeWidth={2} aria-hidden="true" />
              <span>Save Revision</span>
            </Button>
          </div>
        </div>
      ) : null}

      {findOpen ? (
        <div
          className="studio-toolbar"
          data-testid="editor-find-bar"
          style={{ marginBottom: '8px' }}
        >
          <div className="studio-toolbar__group">
            <input
              ref={findInputRef}
              aria-label="Find text in manuscript"
              data-testid="editor-find-input"
              className="ucs-input"
              placeholder="Find…"
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.shiftKey) handleFindPrev();
                  else handleFindNext();
                } else if (e.key === 'Escape') {
                  setFindOpen(false);
                }
              }}
            />
            <Button
              size="sm"
              variant={caseSensitive ? 'primary' : 'ghost'}
              onClick={() => setCaseSensitive((prev) => !prev)}
              title="Match Case"
              aria-pressed={caseSensitive}
              data-testid="editor-find-case-btn"
            >
              Aa
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleFindPrev}
              title="Previous Match (Shift+Enter)"
              aria-label="Previous Match"
              data-testid="editor-find-prev-btn"
            >
              <ChevronUp size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              onClick={handleFindNext}
              title="Next Match (Enter)"
              aria-label="Find Next"
              data-testid="editor-find-next-btn"
            >
              <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
            {!readOnly ? (
              <>
                <input
                  aria-label="Replace text in manuscript"
                  data-testid="editor-replace-input"
                  className="ucs-input"
                  placeholder="Replace with…"
                  value={replaceText}
                  onChange={(e) => setReplaceText(e.target.value)}
                />
                <Button
                  size="sm"
                  onClick={() => void handleReplaceCurrent()}
                  data-testid="editor-replace-one-btn"
                >
                  Replace
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => void handleReplaceAll()}
                  data-testid="editor-replace-all-btn"
                >
                  Replace All
                </Button>
              </>
            ) : null}
          </div>
          <div className="studio-toolbar__group">
            {findStatus ? (
              <span
                data-testid="editor-find-status"
                style={{ fontSize: '0.78rem', color: 'var(--ucs-color-text-secondary)' }}
              >
                {findStatus}
              </span>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setFindOpen(false)}
              title="Close Find Bar (Esc)"
              aria-label="Close Find Bar"
            >
              <X size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : null}

      <div ref={mountRef} className="ucs-editor-surface" />

      <Dialog
        open={linkDialogOpen}
        title="Insert / Toggle Link"
        onClose={() => setLinkDialogOpen(false)}
      >
        <form onSubmit={handleApplyLink} className="studio-stack">
          <div className="ucs-field">
            <label htmlFor="editor-link-href" className="ucs-field__label">
              URL
            </label>
            <input
              id="editor-link-href"
              className="ucs-input"
              value={linkHref}
              onChange={(e) => {
                setLinkHref(e.target.value);
                if (linkError) setLinkError(null);
              }}
              required
            />
          </div>
          {linkError ? <Banner tone="danger">{linkError}</Banner> : null}
          <div className="ucs-dialog__footer">
            <Button variant="ghost" onClick={() => setLinkDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Apply Link
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={imageDialogOpen}
        title="Insert Image from Project Assets"
        onClose={() => setImageDialogOpen(false)}
      >
        <form onSubmit={handleInsertImage} className="studio-stack">
          {projectAssets.length === 0 ? (
            <p className="ucs-field__hint">
              No image assets imported yet. Open the <strong>Assets</strong> tab to import PNG,
              JPEG, WebP, GIF, or SVG images into your project first.
            </p>
          ) : (
            <>
              <div className="ucs-field">
                <label htmlFor="editor-asset-select" className="ucs-field__label">
                  Choose Project Image Asset
                </label>
                <select
                  id="editor-asset-select"
                  className="ucs-select"
                  value={selectedAssetId}
                  onChange={(e) => setSelectedAssetId(e.target.value)}
                >
                  {projectAssets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.originalName} (
                      {a.width && a.height ? `${a.width}×${a.height}` : a.mimeType})
                    </option>
                  ))}
                </select>
              </div>
              <div className="ucs-field">
                <label htmlFor="editor-image-caption" className="ucs-field__label">
                  Caption (Optional)
                </label>
                <input
                  id="editor-image-caption"
                  className="ucs-input"
                  value={imageCaption}
                  onChange={(e) => setImageCaption(e.target.value)}
                  placeholder="Figure 1: ..."
                />
              </div>
            </>
          )}
          <div className="ucs-dialog__footer">
            <Button variant="ghost" onClick={() => setImageDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!selectedAssetId}>
              Insert Image
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
