import React, { useEffect, useRef, useState } from 'react';
import {
  baseKeymap,
  chainCommands,
  exitCode,
  setBlockType,
  toggleMark,
  wrapIn,
} from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState } from 'prosemirror-state';
import {
  addColumnAfter,
  addRowAfter,
  deleteColumn,
  deleteRow,
  deleteTable,
  goToNextCell,
  tableEditing,
} from 'prosemirror-tables';
import { EditorView } from 'prosemirror-view';
import type { AssetRecord, ManuscriptDocument } from '@ucs/contracts';
import { Banner, Button, Dialog } from '@ucs/design-system';
import { sanitizeLinkHref } from '@ucs/domain';
import { invokeCommand } from '../../ipc-client.js';
import { manuscriptSchema, manuscriptToPmDoc, pmDocToManuscript } from './manuscript-schema.js';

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
          keymap({
            'Mod-z': undo,
            'Mod-y': redo,
            'Shift-Mod-z': redo,
            'Mod-b': toggleMark(manuscriptSchema.marks['strong']!),
            'Mod-i': toggleMark(manuscriptSchema.marks['em']!),
            'Mod-u': toggleMark(manuscriptSchema.marks['underline']!),
            'Mod-`': toggleMark(manuscriptSchema.marks['code']!),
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

  const runCommand = (cmd: (state: EditorState, dispatch?: EditorView['dispatch']) => boolean) => {
    const view = viewRef.current;
    if (!view || readOnly) return;
    cmd(view.state, view.dispatch);
    view.focus();
    syncToolbarState(view.state);
  };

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
            >
              P
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 1 }))
              }
              title="Heading 1"
            >
              H1
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 2 }))
              }
              title="Heading 2"
            >
              H2
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                runCommand(setBlockType(manuscriptSchema.nodes['heading']!, { level: 3 }))
              }
              title="Heading 3"
            >
              H3
            </Button>
          </div>

          <div className="ucs-editor-toolbar__group">
            <Button
              size="sm"
              variant={activeMarks['strong'] ? 'primary' : 'ghost'}
              onClick={() => runCommand(toggleMark(manuscriptSchema.marks['strong']!))}
              title="Bold (Cmd/Ctrl+B)"
              data-testid="toolbar-bold-btn"
            >
              <strong>B</strong>
            </Button>
            <Button
              size="sm"
              variant={activeMarks['em'] ? 'primary' : 'ghost'}
              onClick={() => runCommand(toggleMark(manuscriptSchema.marks['em']!))}
              title="Italic (Cmd/Ctrl+I)"
              data-testid="toolbar-italic-btn"
            >
              <em>I</em>
            </Button>
            <Button
              size="sm"
              variant={activeMarks['underline'] ? 'primary' : 'ghost'}
              onClick={() => runCommand(toggleMark(manuscriptSchema.marks['underline']!))}
              title="Underline (Cmd/Ctrl+U)"
            >
              <u>U</u>
            </Button>
            <Button
              size="sm"
              variant={activeMarks['strike'] ? 'primary' : 'ghost'}
              onClick={() => runCommand(toggleMark(manuscriptSchema.marks['strike']!))}
              title="Strikethrough"
            >
              <s>S</s>
            </Button>
            <Button
              size="sm"
              variant={activeMarks['code'] ? 'primary' : 'ghost'}
              onClick={() => runCommand(toggleMark(manuscriptSchema.marks['code']!))}
              title="Inline Code"
            >
              {'</>'}
            </Button>
            <Button
              size="sm"
              variant={activeMarks['link'] ? 'primary' : 'ghost'}
              onClick={() => {
                setLinkHref('https://');
                setLinkError(null);
                setLinkDialogOpen(true);
              }}
              title="Link"
            >
              Link
            </Button>
          </div>

          <div className="ucs-editor-toolbar__group">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(wrapInList(manuscriptSchema.nodes['bullet_list']!))}
              title="Bullet List"
            >
              • List
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(wrapInList(manuscriptSchema.nodes['ordered_list']!))}
              title="Numbered List"
            >
              1. List
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(wrapIn(manuscriptSchema.nodes['blockquote']!))}
              title="Blockquote"
            >
              “Quote”
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(setBlockType(manuscriptSchema.nodes['code_block']!))}
              title="Code Block"
            >
              Code Block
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
              title="Horizontal Rule"
            >
              ―
            </Button>
          </div>

          <div className="ucs-editor-toolbar__group">
            <Button
              size="sm"
              variant="ghost"
              onClick={handleInsertTable}
              title="Insert Table"
              data-testid="toolbar-insert-table-btn"
            >
              + Table
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void openImagePicker()}
              title="Insert Image from Project Assets"
              data-testid="toolbar-insert-image-btn"
            >
              + Image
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
              variant="ghost"
              onClick={() => runCommand(undo)}
              title="Undo (Cmd/Ctrl+Z)"
              data-testid="toolbar-undo-btn"
            >
              Undo
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runCommand(redo)}
              title="Redo (Cmd/Ctrl+Shift+Z)"
              data-testid="toolbar-redo-btn"
            >
              Redo
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void handleManualCheckpoint()}
              data-testid="toolbar-save-revision-btn"
            >
              Save Revision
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
