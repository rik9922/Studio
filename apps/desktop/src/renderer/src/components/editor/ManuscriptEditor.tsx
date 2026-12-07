import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  BookmarkCheck,
  BookOpen,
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
  MessageSquarePlus,
  Minus,
  MoreHorizontal,
  PenLine,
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
import type { AssetRecord, ManuscriptDocument, ResearchSource } from '@ucs/contracts';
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
const paraFocusPluginKey = new PluginKey<boolean>('ucs-paragraph-focus');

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

function createParagraphFocusPlugin(): Plugin<boolean> {
  return new Plugin<boolean>({
    key: paraFocusPluginKey,
    state: {
      init: () => false,
      apply(tr, prev) {
        const meta = tr.getMeta(paraFocusPluginKey);
        return typeof meta === 'boolean' ? meta : prev;
      },
    },
    props: {
      decorations(state) {
        const enabled = paraFocusPluginKey.getState(state);
        if (!enabled) return DecorationSet.empty;
        const { $from } = state.selection;
        if ($from.depth < 1) return DecorationSet.empty;
        const start = $from.before(1);
        const end = $from.after(1);
        return DecorationSet.create(state.doc, [
          Decoration.node(start, end, { class: 'ucs-active-block' }),
        ]);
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

interface SlashCommandItem {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  run: () => void;
}

interface ManuscriptEditorProps {
  projectId: string;
  documentId: string;
  initialDocument: ManuscriptDocument;
  readOnly: boolean;
  researchSources?: ResearchSource[];
  suggestingMode?: boolean;
  onToggleSuggestingMode?: () => void;
  onInlineReviewMutated?: () => void;
  jumpToThreadId?: string | null;
  onJumpHandled?: () => void;
  scrollToBlockIndex?: number | null;
  typewriterScroll?: boolean;
  paragraphFocus?: boolean;
  compositionMode?: boolean;
  onToggleTypewriterScroll?: () => void;
  onToggleParagraphFocus?: () => void;
  onScrollHandled?: () => void;
  onSaveContent: (
    targetProjectId: string,
    targetDocumentId: string,
    doc: ManuscriptDocument,
    createRevision?: boolean,
  ) => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
}

function formatCitationTag(source: ResearchSource): string {
  const firstAuthor = source.authors[0]?.trim() || '';
  const lastName = firstAuthor ? firstAuthor.split(/\s+/).pop() || firstAuthor : '';
  const year = source.publicationDate?.match(/\d{4}/)?.[0] ?? '';
  if (lastName && year) return `(${lastName}, ${year})`;
  if (lastName) return `(${lastName})`;
  const shortTitle = source.title.length > 28 ? `${source.title.slice(0, 26)}…` : source.title;
  return `(${shortTitle}${year ? `, ${year}` : ''})`;
}

export function ManuscriptEditor({
  projectId,
  documentId,
  initialDocument,
  readOnly,
  researchSources = [],
  suggestingMode: controlledSuggesting,
  onToggleSuggestingMode,
  onInlineReviewMutated,
  jumpToThreadId,
  onJumpHandled,
  scrollToBlockIndex,
  typewriterScroll = false,
  paragraphFocus = false,
  compositionMode = false,
  onToggleTypewriterScroll,
  onToggleParagraphFocus,
  onScrollHandled,
  onSaveContent,
  onDirtyChange,
}: ManuscriptEditorProps): React.ReactElement {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSaveRef = useRef(onSaveContent);
  const onDirtyRef = useRef(onDirtyChange);
  const typewriterRef = useRef(typewriterScroll);
  const slashOpenRef = useRef(false);
  const citationOpenRef = useRef(false);
  const [internalSuggesting, setInternalSuggesting] = useState(false);
  const suggestingMode = controlledSuggesting ?? internalSuggesting;
  const toggleSuggesting = useCallback(() => {
    if (onToggleSuggestingMode) {
      onToggleSuggestingMode();
    } else {
      setInternalSuggesting((v) => !v);
    }
    viewRef.current?.focus();
  }, [onToggleSuggestingMode]);
  const suggestingRef = useRef(suggestingMode);
  const readOnlyRef = useRef(readOnly);
  onSaveRef.current = onSaveContent;
  onDirtyRef.current = onDirtyChange;
  typewriterRef.current = typewriterScroll;
  suggestingRef.current = suggestingMode;
  readOnlyRef.current = readOnly;

  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkHref, setLinkHref] = useState('https://');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [imageDialogOpen, setImageDialogOpen] = useState(false);
  const [projectAssets, setProjectAssets] = useState<AssetRecord[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState('');
  const [imageCaption, setImageCaption] = useState('');
  const [activeMarks, setActiveMarks] = useState<Record<string, boolean>>({});
  const [activeBlock, setActiveBlock] = useState<string>('paragraph');
  const [inTable, setInTable] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [findStatus, setFindStatus] = useState('');
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const [selectionBubble, setSelectionBubble] = useState<{
    left: number;
    top: number;
  } | null>(null);

  const [slashMenu, setSlashMenu] = useState<{
    from: number;
    to: number;
    query: string;
    left: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  slashOpenRef.current = Boolean(slashMenu);

  const [citationMenu, setCitationMenu] = useState<{
    from: number;
    to: number;
    query: string;
    left: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const [citationIndex, setCitationIndex] = useState(0);
  citationOpenRef.current = Boolean(citationMenu);

  const [inlineCommentDialog, setInlineCommentDialog] = useState<{
    from: number;
    to: number;
    quote: string;
    body: string;
  } | null>(null);
  const [inlineSuggestDialog, setInlineSuggestDialog] = useState<{
    from: number;
    to: number;
    originalText: string;
    proposedText: string;
  } | null>(null);

  const syncTypewriterPosition = useCallback((view: EditorView) => {
    if (!typewriterRef.current) return;
    try {
      const coords = view.coordsAtPos(view.state.selection.head);
      let scroller: HTMLElement | null = view.dom.parentElement;
      while (scroller) {
        const style = getComputedStyle(scroller);
        if (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          scroller.scrollHeight > scroller.clientHeight + 4
        ) {
          break;
        }
        scroller = scroller.parentElement;
      }
      if (!scroller) return;
      const scrollerRect = scroller.getBoundingClientRect();
      const targetY = scrollerRect.top + scrollerRect.height * 0.45;
      const delta = coords.top - targetY;
      if (Math.abs(delta) > 16) {
        scroller.scrollBy({ top: delta, behavior: 'smooth' });
      }
    } catch {
      // ignore invalid coords during layout transitions
    }
  }, []);

  const syncSelectionOverlays = useCallback(
    (view: EditorView) => {
      const shell = shellRef.current;
      if (!shell || readOnly) {
        setSelectionBubble(null);
        setSlashMenu(null);
        return;
      }

      const { state } = view;
      const { selection } = state;

      // Detect '/' slash command or '@' citation lookup at start of paragraph or after whitespace
      if (selection.empty && selection.$from.parent.isTextblock) {
        const parentStart = selection.$from.start();
        const textBefore = state.doc.textBetween(parentStart, selection.from, '\n', '\0');
        const slashMatch = /(?:^|\s)\/([a-zA-Z0-9-]{0,20})$/.exec(textBefore);
        if (slashMatch) {
          const slashOffset = slashMatch[0].startsWith('/') ? 0 : 1;
          const from = selection.from - (slashMatch[0].length - slashOffset);
          const to = selection.from;
          try {
            const coords = view.coordsAtPos(selection.from);
            const shellRect = shell.getBoundingClientRect();
            const menuMaxH = 260;
            const spaceBelow = window.innerHeight - 16 - (coords.bottom + 6);
            const spaceAbove = coords.top - 6 - 52;
            const flipUp = spaceBelow < menuMaxH && spaceAbove > spaceBelow;
            setSlashMenu({
              from,
              to,
              query: slashMatch[1] ?? '',
              left: Math.max(
                8,
                Math.min(Math.max(8, shellRect.width - 244), coords.left - shellRect.left),
              ),
              ...(flipUp
                ? {
                    bottom: Math.max(8, shellRect.bottom - coords.top + 6),
                    maxHeight: Math.max(120, Math.min(menuMaxH, spaceAbove)),
                  }
                : {
                    top: Math.max(44, coords.bottom - shellRect.top + 6),
                    maxHeight: Math.max(120, Math.min(menuMaxH, spaceBelow)),
                  }),
            });
            setCitationMenu(null);
            setSelectionBubble(null);
            return;
          } catch {
            setSlashMenu(null);
          }
        } else {
          setSlashMenu(null);
        }

        const citeMatch = /(?:^|\s)@([a-zA-Z0-9._-]{0,30})$/.exec(textBefore);
        if (citeMatch) {
          const atOffset = citeMatch[0].startsWith('@') ? 0 : 1;
          const from = selection.from - (citeMatch[0].length - atOffset);
          const to = selection.from;
          try {
            const coords = view.coordsAtPos(selection.from);
            const shellRect = shell.getBoundingClientRect();
            const menuMaxH = 260;
            const spaceBelow = window.innerHeight - 16 - (coords.bottom + 6);
            const spaceAbove = coords.top - 6 - 52;
            const flipUp = spaceBelow < menuMaxH && spaceAbove > spaceBelow;
            setCitationMenu({
              from,
              to,
              query: citeMatch[1] ?? '',
              left: Math.max(
                8,
                Math.min(Math.max(8, shellRect.width - 284), coords.left - shellRect.left),
              ),
              ...(flipUp
                ? {
                    bottom: Math.max(8, shellRect.bottom - coords.top + 6),
                    maxHeight: Math.max(120, Math.min(menuMaxH, spaceAbove)),
                  }
                : {
                    top: Math.max(44, coords.bottom - shellRect.top + 6),
                    maxHeight: Math.max(120, Math.min(menuMaxH, spaceBelow)),
                  }),
            });
            setSelectionBubble(null);
            return;
          } catch {
            setCitationMenu(null);
          }
        } else {
          setCitationMenu(null);
        }
      } else {
        setSlashMenu(null);
        setCitationMenu(null);
      }

      // Floating Selection Bubble on non-empty text selection
      if (!selection.empty && selection instanceof TextSelection) {
        try {
          const fromCoords = view.coordsAtPos(selection.from);
          const toCoords = view.coordsAtPos(selection.to);
          const shellRect = shell.getBoundingClientRect();
          const centerX = (fromCoords.left + toCoords.left) / 2 - shellRect.left;
          const topY = Math.min(fromCoords.top, toCoords.top) - shellRect.top - 44;
          setSelectionBubble({
            left: Math.max(12, Math.min(shellRect.width - 280, centerX - 120)),
            top: Math.max(8, topY),
          });
        } catch {
          setSelectionBubble(null);
        }
      } else {
        setSelectionBubble(null);
      }
    },
    [readOnly],
  );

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

    const parent = $from.parent;
    if (parent.type.name === 'heading') {
      setActiveBlock(`h${parent.attrs['level'] ?? 1}`);
    } else if (parent.type.name === 'code_block') {
      setActiveBlock('code');
    } else {
      setActiveBlock('paragraph');
    }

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
          createParagraphFocusPlugin(),
          new Plugin({
            props: {
              handleTextInput(view, from, to, text) {
                if (!suggestingRef.current || readOnlyRef.current) return false;
                const insertMarkType = manuscriptSchema.marks['suggestionInsert']!;
                const deleteMarkType = manuscriptSchema.marks['suggestionDelete']!;
                const tr = view.state.tr;

                let sugId = '';
                if (from === to) {
                  const $pos = view.state.doc.resolve(from);
                  const before = $pos.nodeBefore;
                  const existingMark = before?.marks?.find((m) => m.type === insertMarkType);
                  if (existingMark?.attrs['suggestionId']) {
                    sugId = String(existingMark.attrs['suggestionId']);
                  }
                }
                if (!sugId) {
                  sugId =
                    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                      ? `sug-${crypto.randomUUID().slice(0, 12)}`
                      : `sug-${Date.now().toString(36)}`;
                }

                if (from < to) {
                  const hasOwnInsert = view.state.doc.rangeHasMark(from, to, insertMarkType);
                  if (hasOwnInsert) {
                    tr.insertText(text, from, to);
                    tr.addMark(
                      from,
                      from + text.length,
                      insertMarkType.create({ suggestionId: sugId, authorName: 'Author' }),
                    );
                  } else {
                    tr.addMark(
                      from,
                      to,
                      deleteMarkType.create({ suggestionId: sugId, authorName: 'Author' }),
                    );
                    tr.insertText(text, to, to);
                    tr.addMark(
                      to,
                      to + text.length,
                      insertMarkType.create({ suggestionId: sugId, authorName: 'Author' }),
                    );
                    tr.setSelection(TextSelection.create(tr.doc, to + text.length));
                  }
                } else {
                  tr.insertText(text, from, from);
                  tr.addMark(
                    from,
                    from + text.length,
                    insertMarkType.create({ suggestionId: sugId, authorName: 'Author' }),
                  );
                }
                view.dispatch(tr.scrollIntoView());
                return true;
              },
              handleKeyDown(view, event) {
                if (!suggestingRef.current || readOnlyRef.current) return false;
                if (event.key !== 'Backspace' && event.key !== 'Delete') return false;
                const { selection, doc } = view.state;
                const insertMarkType = manuscriptSchema.marks['suggestionInsert']!;
                const deleteMarkType = manuscriptSchema.marks['suggestionDelete']!;

                let from = selection.from;
                let to = selection.to;
                if (selection.empty) {
                  if (!selection.$from.parent.isTextblock) return false;
                  if (event.key === 'Backspace') {
                    if (selection.$from.parentOffset === 0) return false;
                    from = selection.from - 1;
                    to = selection.from;
                  } else {
                    if (selection.$from.parentOffset >= selection.$from.parent.content.size) {
                      return false;
                    }
                    from = selection.from;
                    to = selection.from + 1;
                  }
                }
                if (from >= to) return false;
                if (doc.rangeHasMark(from, to, insertMarkType)) {
                  return false;
                }
                let sugId = '';
                const neighborPos = event.key === 'Backspace' ? to : from;
                const $neighbor = doc.resolve(Math.min(doc.content.size, Math.max(0, neighborPos)));
                const neighborMark =
                  $neighbor.nodeAfter?.marks?.find((m) => m.type === deleteMarkType) ??
                  $neighbor.nodeBefore?.marks?.find((m) => m.type === deleteMarkType);
                if (neighborMark?.attrs['suggestionId']) {
                  sugId = String(neighborMark.attrs['suggestionId']);
                }
                if (!sugId) {
                  sugId =
                    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                      ? `sug-${crypto.randomUUID().slice(0, 12)}`
                      : `sug-${Date.now().toString(36)}`;
                }
                const tr = view.state.tr.addMark(
                  from,
                  to,
                  deleteMarkType.create({ suggestionId: sugId, authorName: 'Author' }),
                );
                const nextPos = event.key === 'Backspace' ? from : to;
                tr.setSelection(TextSelection.create(tr.doc, nextPos));
                view.dispatch(tr);
                return true;
              },
              handlePaste(view, event) {
                if (!suggestingRef.current || readOnlyRef.current) return false;
                const text = event.clipboardData?.getData('text/plain');
                if (!text) return false;
                const { from, to } = view.state.selection;
                const insertMarkType = manuscriptSchema.marks['suggestionInsert']!;
                const deleteMarkType = manuscriptSchema.marks['suggestionDelete']!;
                const sugId =
                  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                    ? `sug-${crypto.randomUUID().slice(0, 12)}`
                    : `sug-${Date.now().toString(36)}`;
                const tr = view.state.tr;
                if (from < to) {
                  if (view.state.doc.rangeHasMark(from, to, insertMarkType)) {
                    tr.insertText(text, from, to);
                    tr.addMark(
                      from,
                      from + text.length,
                      insertMarkType.create({ suggestionId: sugId, authorName: 'Author' }),
                    );
                  } else {
                    tr.addMark(
                      from,
                      to,
                      deleteMarkType.create({ suggestionId: sugId, authorName: 'Author' }),
                    );
                    tr.insertText(text, to, to);
                    tr.addMark(
                      to,
                      to + text.length,
                      insertMarkType.create({ suggestionId: sugId, authorName: 'Author' }),
                    );
                    tr.setSelection(TextSelection.create(tr.doc, to + text.length));
                  }
                } else {
                  tr.insertText(text, from, from);
                  tr.addMark(
                    from,
                    from + text.length,
                    insertMarkType.create({ suggestionId: sugId, authorName: 'Author' }),
                  );
                }
                view.dispatch(tr.scrollIntoView());
                return true;
              },
            },
          }),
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
            Escape: () => {
              if (slashOpenRef.current) {
                setSlashMenu(null);
                return true;
              }
              if (citationOpenRef.current) {
                setCitationMenu(null);
                return true;
              }
              return false;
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
          syncSelectionOverlays(view);
          if (tr.docChanged || tr.selectionSet) {
            syncTypewriterPosition(view);
          }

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
      if (paragraphFocus) {
        view.dispatch(view.state.tr.setMeta(paraFocusPluginKey, true));
      }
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

  // Sync paragraph focus plugin state
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch(view.state.tr.setMeta(paraFocusPluginKey, paragraphFocus));
  }, [paragraphFocus]);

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

  // Jump to anchored review thread when clicked in Right Inspector
  useEffect(() => {
    if (!jumpToThreadId) return;
    const view = viewRef.current;
    if (!view) return;
    const escaped = jumpToThreadId.replace(/"/g, '\\"');
    const anchorEl = view.dom.querySelector(`[data-thread-id="${escaped}"]`) as HTMLElement | null;
    if (anchorEl) {
      anchorEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      anchorEl.classList.add('ucs-pm-comment-anchor--flash');
      setTimeout(() => anchorEl.classList.remove('ucs-pm-comment-anchor--flash'), 1200);
    }
    onJumpHandled?.();
  }, [jumpToThreadId, onJumpHandled]);

  const runCommand = useCallback(
    (cmd: (state: EditorState, dispatch?: EditorView['dispatch']) => boolean) => {
      const view = viewRef.current;
      if (!view || readOnly) return;
      cmd(view.state, view.dispatch);
      view.focus();
      syncToolbarState(view.state);
      syncSelectionOverlays(view);
    },
    [readOnly, syncSelectionOverlays],
  );

  const handleManualCheckpoint = useCallback(async () => {
    const view = viewRef.current;
    if (!view || readOnly) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const canonical = pmDocToManuscript(view.state.doc);
    await onSaveRef.current(projectId, documentId, canonical, true);
    onDirtyRef.current?.(false);
  }, [projectId, documentId, readOnly]);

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

  // Listen for native Format/Edit menu bar actions, Cmd/Ctrl+F, & Save Revision flush
  useEffect(() => {
    const onEditorAction = (e: Event) => {
      const action = (e as CustomEvent<string>).detail;
      if (action === 'find') {
        setFindOpen(true);
        setTimeout(() => findInputRef.current?.focus(), 0);
      } else if (action === 'save-revision') {
        void handleManualCheckpoint();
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
  }, [runCommand, handleManualCheckpoint]);

  // Close overflow menu on outside click
  useEffect(() => {
    if (!overflowOpen) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-testid="toolbar-overflow-wrap"]')) {
        setOverflowOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [overflowOpen]);

  const handleInsertTable = useCallback(() => {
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
  }, [readOnly]);

  const handleInsertSceneBreak = useCallback(() => {
    const view = viewRef.current;
    if (!view || readOnly) return;
    view.dispatch(
      view.state.tr
        .replaceSelectionWith(manuscriptSchema.nodes['horizontal_rule']!.create())
        .scrollIntoView(),
    );
    view.focus();
  }, [readOnly]);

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

  const openImagePicker = useCallback(async () => {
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
  }, [projectId]);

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

  const slashItems = useMemo<SlashCommandItem[]>(
    () => [
      {
        id: 'h1',
        label: 'Heading 1',
        hint: '# Chapter title',
        keywords: 'h1 heading chapter title',
        run: () => runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 1 })),
      },
      {
        id: 'h2',
        label: 'Heading 2',
        hint: '## Section heading',
        keywords: 'h2 heading section',
        run: () => runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 2 })),
      },
      {
        id: 'h3',
        label: 'Heading 3',
        hint: '### Subheading',
        keywords: 'h3 heading sub',
        run: () => runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 3 })),
      },
      {
        id: 'paragraph',
        label: 'Paragraph',
        hint: 'Plain body prose',
        keywords: 'p paragraph text body',
        run: () => runCommand(setBlockType(manuscriptSchema.nodes['paragraph']!)),
      },
      {
        id: 'quote',
        label: 'Blockquote',
        hint: '> Quoted passage',
        keywords: 'blockquote quote epigraph',
        run: () => runCommand(wrapIn(manuscriptSchema.nodes['blockquote']!)),
      },
      {
        id: 'bullet',
        label: 'Bullet List',
        hint: '- Unordered items',
        keywords: 'bullet list ul',
        run: () => runCommand(wrapInList(manuscriptSchema.nodes['bullet_list']!)),
      },
      {
        id: 'ordered',
        label: 'Numbered List',
        hint: '1. Ordered steps',
        keywords: 'ordered numbered list ol',
        run: () => runCommand(wrapInList(manuscriptSchema.nodes['ordered_list']!)),
      },
      {
        id: 'break',
        label: 'Scene Break',
        hint: '--- Ornament break',
        keywords: 'scene break hr rule divider',
        run: handleInsertSceneBreak,
      },
      {
        id: 'table',
        label: 'Table',
        hint: '3×2 editorial grid',
        keywords: 'table grid rows columns',
        run: handleInsertTable,
      },
      {
        id: 'image',
        label: 'Image Plate',
        hint: 'From Project Assets',
        keywords: 'image figure plate photo',
        run: () => void openImagePicker(),
      },
      {
        id: 'code',
        label: 'Code Block',
        hint: '``` Monospace block',
        keywords: 'code block pre',
        run: () => runCommand(setBlockType(manuscriptSchema.nodes['code_block']!)),
      },
    ],
    [runCommand, handleInsertSceneBreak, handleInsertTable, openImagePicker],
  );

  const filteredSlashItems = useMemo(() => {
    if (!slashMenu) return [];
    const q = slashMenu.query.trim().toLowerCase();
    if (!q) return slashItems;
    return slashItems.filter(
      (item) => item.label.toLowerCase().includes(q) || item.keywords.includes(q),
    );
  }, [slashItems, slashMenu]);

  useEffect(() => {
    setSlashIndex(0);
  }, [slashMenu?.query]);

  const executeSlashItem = useCallback(
    (item: SlashCommandItem | undefined) => {
      const view = viewRef.current;
      if (!view || !slashMenu || !item) return;
      view.dispatch(view.state.tr.delete(slashMenu.from, slashMenu.to));
      setSlashMenu(null);
      item.run();
    },
    [slashMenu],
  );

  const filteredCitationSources = useMemo(() => {
    if (!citationMenu) return [];
    const q = citationMenu.query.trim().toLowerCase();
    if (!q) return researchSources.slice(0, 8);
    return researchSources
      .filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.authors.some((a) => a.toLowerCase().includes(q)) ||
          (s.identifier && s.identifier.toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [citationMenu, researchSources]);

  useEffect(() => {
    setCitationIndex(0);
  }, [citationMenu?.query]);

  const executeCitationItem = useCallback(
    (source: ResearchSource | undefined) => {
      const view = viewRef.current;
      if (!view || !citationMenu || !source) return;
      const tag = formatCitationTag(source);
      const citeMark = manuscriptSchema.marks['citation']!.create({
        sourceId: source.id,
        label: `${source.title}${source.authors[0] ? ` — ${source.authors[0]}` : ''}`,
      });
      const tr = view.state.tr.replaceWith(citationMenu.from, citationMenu.to, [
        manuscriptSchema.text(tag, [citeMark]),
        manuscriptSchema.text(' '),
      ]);
      view.dispatch(tr.scrollIntoView());
      setCitationMenu(null);
      view.focus();
    },
    [citationMenu],
  );

  const openInlineCommentFromSelection = () => {
    const view = viewRef.current;
    if (!view || readOnly) return;
    const { from, to } = view.state.selection;
    if (from >= to) return;
    const quote = view.state.doc.textBetween(from, to, ' ').trim();
    if (!quote) return;
    setInlineCommentDialog({ from, to, quote, body: '' });
  };

  const handleSubmitInlineComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const view = viewRef.current;
    if (!view || !inlineCommentDialog || !inlineCommentDialog.body.trim()) return;
    const thread = await invokeCommand('review.createThread', {
      projectId,
      documentId,
      anchorQuote: inlineCommentDialog.quote.slice(0, 1000),
      authorName: 'Author',
      body: inlineCommentDialog.body.trim(),
    });
    const mark = manuscriptSchema.marks['commentAnchor']!.create({ threadId: thread.id });
    view.dispatch(view.state.tr.addMark(inlineCommentDialog.from, inlineCommentDialog.to, mark));
    setInlineCommentDialog(null);
    onInlineReviewMutated?.();
    view.focus();
  };

  const openInlineSuggestFromSelection = () => {
    const view = viewRef.current;
    if (!view || readOnly) return;
    const { from, to } = view.state.selection;
    if (from >= to) return;
    const originalText = view.state.doc.textBetween(from, to, ' ').trim();
    if (!originalText) return;
    setInlineSuggestDialog({ from, to, originalText, proposedText: originalText });
  };

  const handleSubmitInlineSuggestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const view = viewRef.current;
    if (!view || !inlineSuggestDialog) return;
    const created = await invokeCommand('review.createSuggestion', {
      projectId,
      documentId,
      originalText: inlineSuggestDialog.originalText.slice(0, 4000),
      proposedText: inlineSuggestDialog.proposedText.slice(0, 4000),
      authorName: 'Author',
    });
    const delMark = manuscriptSchema.marks['suggestionDelete']!.create({
      suggestionId: created.id,
      authorName: created.authorName,
    });
    const insMark = manuscriptSchema.marks['suggestionInsert']!.create({
      suggestionId: created.id,
      authorName: created.authorName,
    });
    const tr = view.state.tr.addMark(inlineSuggestDialog.from, inlineSuggestDialog.to, delMark);
    if (inlineSuggestDialog.proposedText.length > 0) {
      tr.insertText(
        inlineSuggestDialog.proposedText,
        inlineSuggestDialog.to,
        inlineSuggestDialog.to,
      );
      tr.addMark(
        inlineSuggestDialog.to,
        inlineSuggestDialog.to + inlineSuggestDialog.proposedText.length,
        insMark,
      );
    }
    view.dispatch(tr);
    setInlineSuggestDialog(null);
    onInlineReviewMutated?.();
    view.focus();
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

  const handleBlockSelect = (value: string) => {
    if (value === 'paragraph') {
      runCommand(setBlockType(manuscriptSchema.nodes['paragraph']!));
    } else if (value === 'h1') {
      runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 1 }));
    } else if (value === 'h2') {
      runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 2 }));
    } else if (value === 'h3') {
      runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 3 }));
    } else if (value === 'code') {
      runCommand(setBlockType(manuscriptSchema.nodes['code_block']!));
    }
  };

  return (
    <div
      ref={shellRef}
      className={`ucs-editor-shell${compositionMode ? ' ucs-editor-shell--composition' : ''}${
        paragraphFocus ? ' ucs-editor-shell--para-focus' : ''
      }`}
      data-testid="manuscript-editor-shell"
      onKeyDownCapture={(e) => {
        if (citationMenu) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setCitationIndex((i) =>
              filteredCitationSources.length === 0 ? 0 : (i + 1) % filteredCitationSources.length,
            );
            return;
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setCitationIndex((i) =>
              filteredCitationSources.length === 0
                ? 0
                : (i - 1 + filteredCitationSources.length) % filteredCitationSources.length,
            );
            return;
          } else if (e.key === 'Enter' && filteredCitationSources.length > 0) {
            e.preventDefault();
            executeCitationItem(filteredCitationSources[citationIndex]);
            return;
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setCitationMenu(null);
            return;
          }
        }
        if (!slashMenu) return;
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSlashIndex((i) =>
            filteredSlashItems.length === 0 ? 0 : (i + 1) % filteredSlashItems.length,
          );
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSlashIndex((i) =>
            filteredSlashItems.length === 0
              ? 0
              : (i - 1 + filteredSlashItems.length) % filteredSlashItems.length,
          );
        } else if (e.key === 'Enter' && filteredSlashItems.length > 0) {
          e.preventDefault();
          executeSlashItem(filteredSlashItems[slashIndex]);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setSlashMenu(null);
        }
      }}
    >
      {!readOnly && !compositionMode ? (
        <div
          className="ucs-editor-toolbar"
          role="toolbar"
          aria-label="Manuscript Formatting Toolbar"
          data-testid="manuscript-toolbar"
        >
          <div className="ucs-editor-toolbar__group">
            <select
              aria-label="Block style"
              data-testid="toolbar-block-select"
              className="ucs-select ucs-editor-toolbar__block-select"
              value={activeBlock}
              onChange={(e) => handleBlockSelect(e.target.value)}
            >
              <option value="paragraph">Body</option>
              <option value="h1">Heading 1</option>
              <option value="h2">Heading 2</option>
              <option value="h3">Heading 3</option>
              <option value="code">Code Block</option>
            </select>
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
              <List size={14} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(wrapInList(manuscriptSchema.nodes['ordered_list']!))}
              title="Numbered List (1. )"
              aria-label="Numbered List"
            >
              <ListOrdered size={14} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="ucs-toolbar-secondary-item"
              onClick={() => runCommand(wrapIn(manuscriptSchema.nodes['blockquote']!))}
              title="Blockquote (> )"
              aria-label="Blockquote"
            >
              <Quote size={14} strokeWidth={1.9} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="ucs-toolbar-secondary-item"
              onClick={handleInsertSceneBreak}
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
          </div>

          <div
            className="ucs-editor-toolbar__group ucs-editor-toolbar__group--end"
            style={{ marginLeft: 'auto' }}
          >
            <Button
              size="sm"
              variant={suggestingMode ? 'primary' : 'ghost'}
              onClick={toggleSuggesting}
              title="Toggle Suggesting Mode (track insertions & deletions)"
              aria-label="Toggle Suggesting Mode"
              aria-pressed={suggestingMode}
              data-testid="toolbar-suggesting-btn"
            >
              <PenLine size={14} strokeWidth={2} aria-hidden="true" />
              <span style={{ marginLeft: '4px', fontSize: '0.75rem' }}>
                {suggestingMode ? 'Suggesting' : 'Suggest'}
              </span>
            </Button>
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
            <div className="ucs-toolbar-overflow-wrap" data-testid="toolbar-overflow-wrap">
              <Button
                size="sm"
                variant={overflowOpen ? 'primary' : 'ghost'}
                onClick={() => setOverflowOpen((v) => !v)}
                title="More formatting & writing tools"
                aria-label="More formatting tools"
                aria-expanded={overflowOpen}
                data-testid="toolbar-overflow-btn"
              >
                <MoreHorizontal size={14} strokeWidth={2} aria-hidden="true" />
              </Button>
              {overflowOpen ? (
                <div className="ucs-popover-menu" role="menu" data-testid="toolbar-overflow-menu">
                  <button
                    type="button"
                    role="menuitem"
                    className={`ucs-popover-menu__item ${activeMarks['underline'] ? 'is-active' : ''}`}
                    onClick={() => {
                      runCommand(toggleMark(manuscriptSchema.marks['underline']!));
                      setOverflowOpen(false);
                    }}
                  >
                    <Underline size={14} aria-hidden="true" />
                    <span>Underline</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={`ucs-popover-menu__item ${activeMarks['strike'] ? 'is-active' : ''}`}
                    onClick={() => {
                      runCommand(toggleMark(manuscriptSchema.marks['strike']!));
                      setOverflowOpen(false);
                    }}
                  >
                    <Strikethrough size={14} aria-hidden="true" />
                    <span>Strikethrough</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={`ucs-popover-menu__item ${activeMarks['code'] ? 'is-active' : ''}`}
                    onClick={() => {
                      runCommand(toggleMark(manuscriptSchema.marks['code']!));
                      setOverflowOpen(false);
                    }}
                  >
                    <Code size={14} aria-hidden="true" />
                    <span>Inline Code</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ucs-popover-menu__item"
                    onClick={() => {
                      runCommand(setBlockType(manuscriptSchema.nodes['code_block']!));
                      setOverflowOpen(false);
                    }}
                  >
                    <FileCode size={14} aria-hidden="true" />
                    <span>Code Block</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ucs-popover-menu__item"
                    onClick={() => {
                      runCommand(wrapIn(manuscriptSchema.nodes['blockquote']!));
                      setOverflowOpen(false);
                    }}
                  >
                    <Quote size={14} aria-hidden="true" />
                    <span>Blockquote</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ucs-popover-menu__item"
                    onClick={() => {
                      handleInsertSceneBreak();
                      setOverflowOpen(false);
                    }}
                  >
                    <Minus size={14} aria-hidden="true" />
                    <span>Scene Break</span>
                  </button>
                  {onToggleTypewriterScroll ? (
                    <button
                      type="button"
                      role="menuitem"
                      className={`ucs-popover-menu__item ${typewriterScroll ? 'is-active' : ''}`}
                      onClick={() => {
                        onToggleTypewriterScroll();
                        setOverflowOpen(false);
                      }}
                    >
                      <Pilcrow size={14} aria-hidden="true" />
                      <span>
                        {typewriterScroll ? 'Disable Typewriter Scroll' : 'Typewriter Scroll'}
                      </span>
                    </button>
                  ) : null}
                  {onToggleParagraphFocus ? (
                    <button
                      type="button"
                      role="menuitem"
                      className={`ucs-popover-menu__item ${paragraphFocus ? 'is-active' : ''}`}
                      onClick={() => {
                        onToggleParagraphFocus();
                        setOverflowOpen(false);
                      }}
                    >
                      <Heading1 size={14} aria-hidden="true" />
                      <span>{paragraphFocus ? 'Disable Paragraph Focus' : 'Paragraph Focus'}</span>
                    </button>
                  ) : null}
                  <div className="ucs-popover-menu__divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className="ucs-popover-menu__item"
                    data-testid="overflow-save-revision-btn"
                    onClick={() => {
                      setOverflowOpen(false);
                      void handleManualCheckpoint();
                    }}
                  >
                    <BookmarkCheck size={14} aria-hidden="true" />
                    <span>Save Revision Snapshot</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {inTable && !readOnly && !compositionMode ? (
        <div className="ucs-table-context-bar" data-testid="editor-table-context-bar">
          <span>Table</span>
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

      {selectionBubble && !readOnly ? (
        <div
          className="ucs-selection-bubble"
          data-testid="editor-selection-bubble"
          style={{ left: `${selectionBubble.left}px`, top: `${selectionBubble.top}px` }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className={`ucs-selection-bubble__btn ${activeMarks['strong'] ? 'is-active' : ''}`}
            onClick={() => runCommand(toggleMark(manuscriptSchema.marks['strong']!))}
            aria-label="Bubble Bold"
            title="Bold"
          >
            <Bold size={13} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            className={`ucs-selection-bubble__btn ${activeMarks['em'] ? 'is-active' : ''}`}
            onClick={() => runCommand(toggleMark(manuscriptSchema.marks['em']!))}
            aria-label="Bubble Italic"
            title="Italic"
          >
            <Italic size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className={`ucs-selection-bubble__btn ${activeMarks['underline'] ? 'is-active' : ''}`}
            onClick={() => runCommand(toggleMark(manuscriptSchema.marks['underline']!))}
            aria-label="Bubble Underline"
            title="Underline"
          >
            <Underline size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className={`ucs-selection-bubble__btn ${activeMarks['strike'] ? 'is-active' : ''}`}
            onClick={() => runCommand(toggleMark(manuscriptSchema.marks['strike']!))}
            aria-label="Bubble Strikethrough"
            title="Strikethrough"
          >
            <Strikethrough size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className={`ucs-selection-bubble__btn ${activeMarks['code'] ? 'is-active' : ''}`}
            onClick={() => runCommand(toggleMark(manuscriptSchema.marks['code']!))}
            aria-label="Bubble Inline Code"
            title="Inline Code"
          >
            <Code size={13} strokeWidth={2} />
          </button>
          <span className="ucs-selection-bubble__sep" />
          <button
            type="button"
            className={`ucs-selection-bubble__btn ${activeBlock === 'h1' ? 'is-active' : ''}`}
            onClick={() =>
              runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 1 }))
            }
            aria-label="Bubble Heading 1"
            title="Heading 1"
          >
            <Heading1 size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className={`ucs-selection-bubble__btn ${activeBlock === 'h2' ? 'is-active' : ''}`}
            onClick={() =>
              runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 2 }))
            }
            aria-label="Bubble Heading 2"
            title="Heading 2"
          >
            <Heading2 size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className={`ucs-selection-bubble__btn ${activeBlock === 'h3' ? 'is-active' : ''}`}
            onClick={() =>
              runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 3 }))
            }
            aria-label="Bubble Heading 3"
            title="Heading 3"
          >
            <Heading3 size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className={`ucs-selection-bubble__btn ${activeMarks['link'] ? 'is-active' : ''}`}
            onClick={() => {
              setLinkHref('https://');
              setLinkError(null);
              setLinkDialogOpen(true);
            }}
            aria-label="Bubble Link"
            title="Link"
          >
            <Link2 size={13} strokeWidth={2} />
          </button>
          <span className="ucs-selection-bubble__sep" />
          <button
            type="button"
            className="ucs-selection-bubble__btn"
            onClick={openInlineCommentFromSelection}
            aria-label="Anchor Comment"
            title="Add anchored comment"
            data-testid="bubble-comment-btn"
          >
            <MessageSquarePlus size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="ucs-selection-bubble__btn"
            onClick={openInlineSuggestFromSelection}
            aria-label="Suggest Change"
            title="Propose replacement suggestion"
            data-testid="bubble-suggest-btn"
          >
            <PenLine size={13} strokeWidth={2} />
          </button>
        </div>
      ) : null}

      {slashMenu && !readOnly ? (
        <div
          className="ucs-slash-menu"
          role="listbox"
          aria-label="Insert Block Menu"
          data-testid="editor-slash-menu"
          style={{
            left: `${slashMenu.left}px`,
            ...(slashMenu.top !== undefined ? { top: `${slashMenu.top}px` } : {}),
            ...(slashMenu.bottom !== undefined ? { bottom: `${slashMenu.bottom}px` } : {}),
            maxHeight: `${slashMenu.maxHeight}px`,
          }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {filteredSlashItems.length === 0 ? (
            <div className="ucs-slash-menu__empty">No matching blocks</div>
          ) : (
            filteredSlashItems.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === slashIndex}
                data-testid={`slash-item-${item.id}`}
                className={`ucs-slash-menu__item ${idx === slashIndex ? 'is-selected' : ''}`}
                onClick={() => executeSlashItem(item)}
              >
                <span className="ucs-slash-menu__label">{item.label}</span>
                <span className="ucs-slash-menu__hint">{item.hint}</span>
              </button>
            ))
          )}
        </div>
      ) : null}

      {citationMenu && !readOnly ? (
        <div
          className="ucs-slash-menu ucs-citation-menu"
          role="listbox"
          aria-label="Insert Citation Menu"
          data-testid="editor-citation-menu"
          style={{
            left: `${citationMenu.left}px`,
            ...(citationMenu.top !== undefined ? { top: `${citationMenu.top}px` } : {}),
            ...(citationMenu.bottom !== undefined ? { bottom: `${citationMenu.bottom}px` } : {}),
            maxHeight: `${citationMenu.maxHeight}px`,
          }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {filteredCitationSources.length === 0 ? (
            <div className="ucs-slash-menu__empty">
              {researchSources.length === 0
                ? 'No sources in Research Studio yet'
                : 'No matching research sources'}
            </div>
          ) : (
            filteredCitationSources.map((src, idx) => (
              <button
                key={src.id}
                type="button"
                role="option"
                aria-selected={idx === citationIndex}
                data-testid={`citation-item-${idx}`}
                className={`ucs-slash-menu__item ${idx === citationIndex ? 'is-selected' : ''}`}
                onClick={() => executeCitationItem(src)}
              >
                <span className="ucs-slash-menu__label">
                  <BookOpen size={12} style={{ marginRight: 5, verticalAlign: 'text-bottom' }} />
                  {src.title}
                </span>
                <span className="ucs-slash-menu__hint">{formatCitationTag(src)}</span>
              </button>
            ))
          )}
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

      <Dialog
        open={Boolean(inlineCommentDialog)}
        title="Anchor Review Comment"
        onClose={() => setInlineCommentDialog(null)}
      >
        <form onSubmit={(e) => void handleSubmitInlineComment(e)} className="studio-stack">
          <p className="ucs-field__hint">Passage: &ldquo;{inlineCommentDialog?.quote}&rdquo;</p>
          <div className="ucs-field">
            <label htmlFor="editor-inline-comment-body" className="ucs-field__label">
              Comment
            </label>
            <textarea
              id="editor-inline-comment-body"
              data-testid="editor-inline-comment-input"
              className="ucs-textarea"
              rows={3}
              value={inlineCommentDialog?.body ?? ''}
              onChange={(e) =>
                setInlineCommentDialog((prev) => (prev ? { ...prev, body: e.target.value } : null))
              }
              required
            />
          </div>
          <div className="ucs-dialog__footer">
            <Button variant="ghost" onClick={() => setInlineCommentDialog(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" data-testid="editor-inline-comment-submit">
              Anchor Comment
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(inlineSuggestDialog)}
        title="Propose Tracked Suggestion"
        onClose={() => setInlineSuggestDialog(null)}
      >
        <form onSubmit={(e) => void handleSubmitInlineSuggestion(e)} className="studio-stack">
          <p className="ucs-field__hint">
            Original: <del>{inlineSuggestDialog?.originalText}</del>
          </p>
          <div className="ucs-field">
            <label htmlFor="editor-inline-suggest-proposed" className="ucs-field__label">
              Proposed Replacement
            </label>
            <textarea
              id="editor-inline-suggest-proposed"
              data-testid="editor-inline-suggest-input"
              className="ucs-textarea"
              rows={3}
              value={inlineSuggestDialog?.proposedText ?? ''}
              onChange={(e) =>
                setInlineSuggestDialog((prev) =>
                  prev ? { ...prev, proposedText: e.target.value } : null,
                )
              }
            />
          </div>
          <div className="ucs-dialog__footer">
            <Button variant="ghost" onClick={() => setInlineSuggestDialog(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" data-testid="editor-inline-suggest-submit">
              Track Suggestion
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
