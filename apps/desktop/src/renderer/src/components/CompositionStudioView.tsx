import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  AssetRecord,
  CompositionFrame,
  CompositionFrameFontFamily,
  CompositionFrameImageFit,
  CompositionFrameTextAlign,
  CompositionFrameType,
  CompositionMasterPage,
  CompositionPage,
  CompositionPreflightReport,
} from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import {
  computeLinkedTextFlows,
  computeSmartSnapGuides,
  snapMmToGrid,
  type SmartSnapGuide,
} from '@ucs/domain';
import {
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignStartHorizontal,
  AlignStartVertical,
  BookmarkPlus,
  Copy,
  FileDown,
  Hand,
  Layers,
  Maximize2,
  Plus,
  Redo2,
  ShieldCheck,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { invokeCommand } from '../ipc-client.js';

interface CompositionStudioViewProps {
  projectId: string;
  readOnly: boolean;
  inspectorPortalTarget?: HTMLElement | null;
}

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const MM_TO_PX = 2.6;
const GRID_STEP_MM = 5;

function fontFamilyCss(family: CompositionFrameFontFamily | undefined): string {
  switch (family) {
    case 'sans':
      return "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    case 'mono':
      return "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
    case 'serif':
    default:
      return "'Georgia', 'Iowan Old Style', 'Palatino Linotype', serif";
  }
}

function createTempFrame(
  pageId: string,
  frameType: CompositionFrameType,
  zIndex: number,
): CompositionFrame {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `frame-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  if (frameType === 'image') {
    return {
      id,
      pageId,
      frameType,
      xMm: 24,
      yMm: 30,
      widthMm: 90,
      heightMm: 65,
      zIndex,
      locked: false,
      visible: true,
      columns: 1,
      textContent: null,
      assetId: null,
      fillColor: '#E5E7EB',
      strokeColor: '#4B5563',
      fontSizePt: 11,
      fontFamily: 'sans',
      textAlign: 'left',
      opacity: 1,
      rotationDeg: 0,
      imageFit: 'cover',
      linkedNextFrameId: null,
    };
  }

  if (frameType === 'shape') {
    return {
      id,
      pageId,
      frameType,
      xMm: 20,
      yMm: 20,
      widthMm: 110,
      heightMm: 12,
      zIndex,
      locked: false,
      visible: true,
      columns: 1,
      textContent: null,
      assetId: null,
      fillColor: '#F3E8D2',
      strokeColor: '#C2822A',
      fontSizePt: 11,
      fontFamily: 'serif',
      textAlign: 'left',
      opacity: 1,
      rotationDeg: 0,
      imageFit: 'cover',
      linkedNextFrameId: null,
    };
  }

  if (frameType === 'caption') {
    return {
      id,
      pageId,
      frameType,
      xMm: 24,
      yMm: 100,
      widthMm: 90,
      heightMm: 18,
      zIndex,
      locked: false,
      visible: true,
      columns: 1,
      textContent: 'Plate 1. Archival frontispiece.',
      assetId: null,
      fillColor: null,
      strokeColor: null,
      fontSizePt: 9,
      fontFamily: 'sans',
      textAlign: 'left',
      opacity: 1,
      rotationDeg: 0,
      imageFit: 'cover',
      linkedNextFrameId: null,
    };
  }

  return {
    id,
    pageId,
    frameType: 'text',
    xMm: 24,
    yMm: 25,
    widthMm: 105,
    heightMm: 160,
    zIndex,
    locked: false,
    visible: true,
    columns: 1,
    textContent:
      'Chapter body frame. Double-click directly on canvas or use the inspector to edit.',
    assetId: null,
    fillColor: null,
    strokeColor: null,
    fontSizePt: 11,
    fontFamily: 'serif',
    textAlign: 'left',
    opacity: 1,
    rotationDeg: 0,
    imageFit: 'cover',
    linkedNextFrameId: null,
  };
}

const HANDLE_STYLES: Record<ResizeHandle, React.CSSProperties> = {
  nw: { left: -5, top: -5, cursor: 'nwse-resize' },
  n: { left: '50%', top: -5, marginLeft: -5, cursor: 'ns-resize' },
  ne: { right: -5, top: -5, cursor: 'nesw-resize' },
  e: { right: -5, top: '50%', marginTop: -5, cursor: 'ew-resize' },
  se: { right: -5, bottom: -5, cursor: 'nwse-resize' },
  s: { left: '50%', bottom: -5, marginLeft: -5, cursor: 'ns-resize' },
  sw: { left: -5, bottom: -5, cursor: 'nesw-resize' },
  w: { left: -5, top: '50%', marginTop: -5, cursor: 'ew-resize' },
};

export function CompositionStudioView({
  projectId,
  readOnly,
  inspectorPortalTarget,
}: CompositionStudioViewProps): React.ReactElement {
  const [pages, setPages] = useState<CompositionPage[]>([]);
  const [masterPages, setMasterPages] = useState<CompositionMasterPage[]>([]);
  const [selectedMasterId, setSelectedMasterId] = useState<string>('master:two-column');
  const [newMasterName, setNewMasterName] = useState('');
  const [saveMasterOpen, setSaveMasterOpen] = useState(false);

  const [selectedPageId, setSelectedPageId] = useState<string>('');
  const [framesDraft, setFramesDraft] = useState<CompositionFrame[]>([]);
  const [historyPast, setHistoryPast] = useState<CompositionFrame[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<CompositionFrame[][]>([]);
  const [selectedFrameIds, setSelectedFrameIds] = useState<string[]>([]);
  const [editingTextFrameId, setEditingTextFrameId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const [preflight, setPreflight] = useState<CompositionPreflightReport | null>(null);
  const [activeGuides, setActiveGuides] = useState<SmartSnapGuide[]>([]);

  const [snapEnabled, setSnapEnabled] = useState(true);
  const [showGuides, setShowGuides] = useState(true);
  const [spreadView, setSpreadView] = useState(false);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [panToolActive, setPanToolActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'info' | 'success' | 'danger';
    text: string;
  } | null>(null);

  const pasteboardRef = useRef<HTMLDivElement | null>(null);
  const pendingSelectFrameRef = useRef<{ frameId: string; editText?: boolean } | null>(null);
  const dragStateRef = useRef<
    | {
        mode: 'move' | 'resize';
        handle?: ResizeHandle;
        frameId: string;
        startClientX: number;
        startClientY: number;
        originXMm: number;
        originYMm: number;
        originWidthMm: number;
        originHeightMm: number;
        snapshotBefore: CompositionFrame[];
        moved: boolean;
      }
    | {
        mode: 'pan';
        startClientX: number;
        startClientY: number;
        originPanX: number;
        originPanY: number;
      }
    | null
  >(null);

  const scale = MM_TO_PX * zoom;
  const primarySelectedId = selectedFrameIds[0] ?? null;

  const commitFramesDraft = useCallback(
    (
      updater: CompositionFrame[] | ((prev: CompositionFrame[]) => CompositionFrame[]),
      record = true,
    ) => {
      setFramesDraft((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        if (record) {
          setHistoryPast((past) => [...past.slice(-39), prev]);
          setHistoryFuture([]);
        }
        return next;
      });
      setDirty(true);
    },
    [],
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1]!;
      setFramesDraft((curr) => {
        setHistoryFuture((fut) => [curr, ...fut.slice(0, 39)]);
        return previous;
      });
      setDirty(true);
      return past.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryFuture((fut) => {
      if (fut.length === 0) return fut;
      const [next, ...rest] = fut;
      setFramesDraft((curr) => {
        setHistoryPast((past) => [...past.slice(-39), curr]);
        return next!;
      });
      setDirty(true);
      return rest;
    });
  }, []);

  const loadPagesAndAssets = useCallback(async () => {
    try {
      const [pageList, assetList, masterList] = await Promise.all([
        invokeCommand('composition.listPages', { projectId }),
        invokeCommand('asset.list', { projectId }),
        invokeCommand('composition.listMasters', { projectId }),
      ]);
      setPages(pageList);
      setAssets(assetList);
      setMasterPages(masterList);
      setSelectedMasterId((prev) => {
        if (prev && masterList.some((m) => m.id === prev)) return prev;
        return masterList[0]?.id ?? '';
      });

      const urlMap: Record<string, string> = {};
      for (const a of assetList) {
        if (a.mimeType.startsWith('image/')) {
          try {
            const data = await invokeCommand('asset.readDataUrl', { projectId, assetId: a.id });
            urlMap[a.id] = data.dataUrl;
          } catch {
            // missing asset surfaced by preflight
          }
        }
      }
      setAssetUrls(urlMap);

      setSelectedPageId((prev) => {
        if (prev && pageList.some((p) => p.id === prev)) return prev;
        return pageList[0]?.id ?? '';
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to load composition pages.',
      });
    }
  }, [projectId]);

  useEffect(() => {
    void loadPagesAndAssets();
  }, [loadPagesAndAssets]);

  const activePage = useMemo(
    () => pages.find((p) => p.id === selectedPageId) ?? null,
    [pages, selectedPageId],
  );

  // Non-passive wheel listener on pasteboard: Ctrl/Cmd+Wheel (and trackpad pinch) zooms; plain wheel/trackpad pans
  useEffect(() => {
    const el = pasteboardRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = -e.deltaY * 0.0015;
        setZoom((prev) => Math.max(0.4, Math.min(2.4, Math.round((prev + delta) * 100) / 100)));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [activePage?.id]);

  const facingPage = useMemo(() => {
    if (!spreadView || !activePage) return null;
    const idx = pages.findIndex((p) => p.id === activePage.id);
    if (idx >= 0 && idx + 1 < pages.length) return pages[idx + 1]!;
    return null;
  }, [spreadView, pages, activePage]);

  useEffect(() => {
    if (activePage) {
      setFramesDraft(activePage.frames);
      setHistoryPast([]);
      setHistoryFuture([]);
      const pending = pendingSelectFrameRef.current;
      pendingSelectFrameRef.current = null;
      if (pending && activePage.frames.some((f) => f.id === pending.frameId)) {
        setSelectedFrameIds([pending.frameId]);
        setEditingTextFrameId(pending.editText ? pending.frameId : null);
      } else {
        setSelectedFrameIds((prev) => {
          const kept = prev.filter((id) => activePage.frames.some((f) => f.id === id));
          if (kept.length > 0) return kept;
          return activePage.frames[0] ? [activePage.frames[0].id] : [];
        });
        setEditingTextFrameId(null);
      }
      setDirty(false);
    } else {
      setFramesDraft([]);
      setHistoryPast([]);
      setHistoryFuture([]);
      setSelectedFrameIds([]);
      setEditingTextFrameId(null);
      setDirty(false);
    }
  }, [activePage]);

  const livePagesWithDraft = useMemo(
    () =>
      pages.map((p) => (activePage && p.id === activePage.id ? { ...p, frames: framesDraft } : p)),
    [pages, activePage, framesDraft],
  );
  const linkedFlows = useMemo(
    () => computeLinkedTextFlows(livePagesWithDraft),
    [livePagesWithDraft],
  );
  const allTextFrameTargets = useMemo(() => {
    const opts: Array<{ id: string; label: string }> = [];
    for (const p of livePagesWithDraft) {
      p.frames.forEach((f, idx) => {
        if ((f.frameType === 'text' || f.frameType === 'caption') && f.id !== primarySelectedId) {
          opts.push({
            id: f.id,
            label: `Page ${p.pageNumber} · Frame ${idx + 1} (${f.frameType})`,
          });
        }
      });
    }
    return opts;
  }, [livePagesWithDraft, primarySelectedId]);

  const selectedFrame = useMemo(
    () => framesDraft.find((f) => f.id === primarySelectedId) ?? null,
    [framesDraft, primarySelectedId],
  );

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      if (drag.mode === 'pan') {
        setPan({
          x: Math.round(drag.originPanX + (e.clientX - drag.startClientX)),
          y: Math.round(drag.originPanY + (e.clientY - drag.startClientY)),
        });
        return;
      }
      if (!activePage) return;

      const dxMm = (e.clientX - drag.startClientX) / scale;
      const dyMm = (e.clientY - drag.startClientY) / scale;
      if (Math.abs(dxMm) > 0.2 || Math.abs(dyMm) > 0.2) {
        drag.moved = true;
      }

      const snapVal = (val: number) =>
        snapEnabled ? snapMmToGrid(val, GRID_STEP_MM) : Math.round(val * 10) / 10;

      setFramesDraft((prev) =>
        prev.map((frame) => {
          if (frame.id !== drag.frameId) return frame;
          if (drag.mode === 'move') {
            const rawX = snapVal(drag.originXMm + dxMm);
            const rawY = snapVal(drag.originYMm + dyMm);
            const siblings = prev.filter((s) => s.id !== frame.id);
            const smart = computeSmartSnapGuides(
              { xMm: rawX, yMm: rawY, widthMm: frame.widthMm, heightMm: frame.heightMm },
              siblings,
              activePage.widthMm,
              activePage.heightMm,
              2.5,
            );
            setActiveGuides(smart.guides);
            return {
              ...frame,
              xMm: Math.max(-15, Math.min(450, smart.xMm)),
              yMm: Math.max(-15, Math.min(450, smart.yMm)),
            };
          }

          let xMm = drag.originXMm;
          let yMm = drag.originYMm;
          let widthMm = drag.originWidthMm;
          let heightMm = drag.originHeightMm;
          const h = drag.handle ?? 'se';

          if (h.includes('e')) widthMm = Math.max(8, snapVal(drag.originWidthMm + dxMm));
          if (h.includes('s')) heightMm = Math.max(8, snapVal(drag.originHeightMm + dyMm));
          if (h.includes('w')) {
            const nextW = Math.max(8, snapVal(drag.originWidthMm - dxMm));
            xMm = Math.round((drag.originXMm + (drag.originWidthMm - nextW)) * 100) / 100;
            widthMm = nextW;
          }
          if (h.includes('n')) {
            const nextH = Math.max(8, snapVal(drag.originHeightMm - dyMm));
            yMm = Math.round((drag.originYMm + (drag.originHeightMm - nextH)) * 100) / 100;
            heightMm = nextH;
          }
          return { ...frame, xMm, yMm, widthMm, heightMm };
        }),
      );
      setDirty(true);
    };

    const onPointerUp = () => {
      const drag = dragStateRef.current;
      if (drag && drag.mode !== 'pan' && drag.moved) {
        setHistoryPast((past) => [...past.slice(-39), drag.snapshotBefore]);
        setHistoryFuture([]);
      }
      dragStateRef.current = null;
      setActiveGuides([]);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [scale, snapEnabled, activePage]);

  const handleDuplicateSelected = useCallback(() => {
    if (readOnly || selectedFrameIds.length === 0) return;
    commitFramesDraft((prev) => {
      const copies: CompositionFrame[] = [];
      let nextZ = prev.reduce((m, f) => Math.max(m, f.zIndex), -1) + 1;
      for (const id of selectedFrameIds) {
        const orig = prev.find((f) => f.id === id);
        if (!orig) continue;
        copies.push({
          ...orig,
          id:
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `frame-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          xMm: Math.min(420, orig.xMm + 8),
          yMm: Math.min(420, orig.yMm + 8),
          zIndex: nextZ++,
        });
      }
      if (copies.length > 0) {
        setSelectedFrameIds(copies.map((c) => c.id));
      }
      return [...prev, ...copies];
    });
  }, [readOnly, selectedFrameIds, commitFramesDraft]);

  const handleDeleteSelected = useCallback(() => {
    if (readOnly || selectedFrameIds.length === 0) return;
    const toRemove = new Set(selectedFrameIds);
    commitFramesDraft((prev) => prev.filter((f) => !toRemove.has(f.id)));
    setSelectedFrameIds([]);
  }, [readOnly, selectedFrameIds, commitFramesDraft]);

  // Keyboard shortcuts: Space pan, Undo/Redo, Duplicate, Delete, Arrow-key Nudge
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' && !editingTextFrameId) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedFrameIds.length > 0 &&
        !readOnly
      ) {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }
      if (
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) &&
        selectedFrameIds.length > 0 &&
        !readOnly
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 5 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const selectedSet = new Set(selectedFrameIds);
        commitFramesDraft((prev) =>
          prev.map((f) =>
            selectedSet.has(f.id) && !f.locked ? { ...f, xMm: f.xMm + dx, yMm: f.yMm + dy } : f,
          ),
        );
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    selectedFrameIds,
    readOnly,
    editingTextFrameId,
    handleUndo,
    handleRedo,
    handleDuplicateSelected,
    handleDeleteSelected,
    commitFramesDraft,
  ]);

  const handleAlign = (mode: 'left' | 'center-h' | 'right' | 'top') => {
    if (readOnly || !activePage || selectedFrameIds.length === 0) return;
    const selectedSet = new Set(selectedFrameIds);
    commitFramesDraft((prev) =>
      prev.map((f) => {
        if (!selectedSet.has(f.id) || f.locked) return f;
        if (mode === 'left') return { ...f, xMm: activePage.marginInsideMm };
        if (mode === 'center-h')
          return { ...f, xMm: Math.round(((activePage.widthMm - f.widthMm) / 2) * 10) / 10 };
        if (mode === 'right')
          return {
            ...f,
            xMm:
              Math.round((activePage.widthMm - activePage.marginOutsideMm - f.widthMm) * 10) / 10,
          };
        return { ...f, yMm: activePage.marginTopMm };
      }),
    );
  };

  const handleCreatePage = async () => {
    if (readOnly) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const created = await invokeCommand('composition.createPage', {
        projectId,
        masterName: pages.length === 0 ? 'title' : 'standard',
        widthMm: 152.4,
        heightMm: 228.6,
        marginTopMm: 20,
        marginBottomMm: 20,
        marginInsideMm: 22,
        marginOutsideMm: 18,
        bleedMm: 3,
      });
      await loadPagesAndAssets();
      setSelectedPageId(created.id);
      setStatusMsg({ tone: 'success', text: `Created page ${created.pageNumber}.` });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to create page.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePage = async () => {
    if (readOnly || !activePage) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await invokeCommand('composition.deletePage', { projectId, pageId: activePage.id });
      setSelectedPageId('');
      await loadPagesAndAssets();
      setStatusMsg({ tone: 'info', text: `Deleted page ${activePage.pageNumber}.` });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to delete page.',
      });
    } finally {
      setBusy(false);
    }
  };

  const applyMasterToPage = async (masterId: string, applyDimensions = false) => {
    if (readOnly || !activePage) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const updated = await invokeCommand('composition.applyMaster', {
        projectId,
        pageId: activePage.id,
        masterId,
        applyDimensions,
      });
      setFramesDraft(updated.frames);
      setHistoryPast([]);
      setHistoryFuture([]);
      setDirty(false);
      await loadPagesAndAssets();
      setStatusMsg({ tone: 'success', text: `Applied "${updated.masterName}" master layout.` });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to apply master layout.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCurrentAsMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !activePage || !newMasterName.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      if (dirty) {
        await handleSaveFrames();
      }
      const saved = await invokeCommand('composition.saveMaster', {
        projectId,
        sourcePageId: activePage.id,
        name: newMasterName.trim(),
      });
      setNewMasterName('');
      setSaveMasterOpen(false);
      await loadPagesAndAssets();
      setSelectedMasterId(saved.id);
      setStatusMsg({ tone: 'success', text: `Saved reusable master "${saved.name}".` });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to save master page.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSelectedMaster = async () => {
    if (readOnly) return;
    const target = masterPages.find((m) => m.id === selectedMasterId);
    if (!target || target.builtIn) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await invokeCommand('composition.deleteMaster', { projectId, masterId: target.id });
      setSelectedMasterId(masterPages.find((m) => m.builtIn)?.id ?? '');
      await loadPagesAndAssets();
      setStatusMsg({ tone: 'info', text: `Deleted custom master "${target.name}".` });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to delete custom master.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddFrame = (frameType: CompositionFrameType) => {
    if (readOnly || !activePage) return;
    const maxZ = framesDraft.reduce((max, f) => Math.max(max, f.zIndex), -1);
    const frame = createTempFrame(activePage.id, frameType, maxZ + 1);
    commitFramesDraft((prev) => [...prev, frame]);
    setSelectedFrameIds([frame.id]);
  };

  const handleSaveFrames = async () => {
    if (readOnly || !activePage) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const updated = await invokeCommand('composition.saveFrames', {
        projectId,
        pageId: activePage.id,
        frames: framesDraft.map((f, idx) => ({
          id: f.id,
          frameType: f.frameType,
          xMm: f.xMm,
          yMm: f.yMm,
          widthMm: f.widthMm,
          heightMm: f.heightMm,
          zIndex: idx,
          locked: f.locked,
          visible: f.visible,
          columns: f.columns,
          textContent: f.textContent,
          assetId: f.assetId,
          fillColor: f.fillColor,
          strokeColor: f.strokeColor,
          fontSizePt: f.fontSizePt,
          fontFamily: f.fontFamily ?? 'serif',
          textAlign: f.textAlign ?? 'left',
          opacity: typeof f.opacity === 'number' ? f.opacity : 1,
          rotationDeg: typeof f.rotationDeg === 'number' ? f.rotationDeg : 0,
          imageFit: f.imageFit ?? 'cover',
          linkedNextFrameId: f.linkedNextFrameId ?? null,
        })),
      });
      setFramesDraft(updated.frames);
      setDirty(false);
      await loadPagesAndAssets();
      setStatusMsg({ tone: 'success', text: `Saved ${updated.frames.length} layout frame(s).` });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to save frames.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRunPreflight = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      if (dirty && activePage && !readOnly) {
        await handleSaveFrames();
      }
      const report = await invokeCommand('composition.preflight', { projectId });
      setPreflight(report);
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Composition preflight failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportComposedPdf = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      if (dirty && activePage && !readOnly) {
        await handleSaveFrames();
      }
      const job = await invokeCommand('composition.exportPdf', { projectId });
      setStatusMsg({
        tone: job.report?.valid ? 'success' : 'danger',
        text: `Exported Composed PDF (${job.report?.byteSize ?? 0} bytes) to ${job.outputPath}.`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Composed PDF export failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const updateSelectedFrame = (patch: Partial<CompositionFrame>) => {
    if (!primarySelectedId) return;
    commitFramesDraft((prev) =>
      prev.map((f) => (f.id === primarySelectedId ? { ...f, ...patch } : f)),
    );
  };

  const moveLayer = (frameId: string, direction: -1 | 1) => {
    commitFramesDraft((prev) => {
      const idx = prev.findIndex((f) => f.id === frameId);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item!);
      return copy.map((f, i) => ({ ...f, zIndex: i }));
    });
  };

  const deleteFrame = (frameId: string) => {
    commitFramesDraft((prev) => prev.filter((f) => f.id !== frameId));
    setSelectedFrameIds((prev) => prev.filter((id) => id !== frameId));
  };

  const renderRulerTicks = (lengthMm: number, vertical: boolean) => {
    const ticks: number[] = [];
    for (let mm = 0; mm <= lengthMm; mm += 20) ticks.push(mm);
    return ticks.map((mm) => (
      <span
        key={mm}
        style={
          vertical
            ? {
                position: 'absolute',
                top: `${mm * scale}px`,
                left: 1,
                fontSize: '8px',
                lineHeight: 1,
              }
            : {
                position: 'absolute',
                left: `${mm * scale}px`,
                top: 2,
                fontSize: '8px',
                lineHeight: 1,
              }
        }
      >
        {mm}
      </span>
    ));
  };

  const isPanningMode = spacePressed || panToolActive;

  const activateFacingFrame = async (targetPageId: string, frameId: string, editText = false) => {
    if (dirty && activePage && !readOnly) {
      await handleSaveFrames();
    }
    pendingSelectFrameRef.current = { frameId, editText };
    setSelectedPageId(targetPageId);
  };

  const inspectorPanelNode = activePage ? (
    <div className="studio-stack" style={{ gap: '12px' }}>
      <div
        className="studio-card studio-stack"
        style={{ gap: '8px' }}
        data-testid="comp-layers-panel"
      >
        <strong>
          Page {activePage.pageNumber} Layers ({framesDraft.length})
        </strong>
        {framesDraft.length === 0 ? (
          <span style={{ fontSize: '0.8125rem', color: 'var(--ucs-color-text-secondary)' }}>
            No frames on this page yet.
          </span>
        ) : (
          framesDraft.map((frame, idx) => (
            <div
              key={frame.id}
              className="studio-row"
              style={{
                justifyContent: 'space-between',
                padding: '4px 6px',
                borderRadius: '6px',
                background: selectedFrameIds.includes(frame.id)
                  ? 'var(--ucs-color-accent-primary-soft)'
                  : undefined,
              }}
            >
              <button
                type="button"
                onClick={() => setSelectedFrameIds([frame.id])}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontSize: '0.8125rem',
                  fontWeight: selectedFrameIds.includes(frame.id) ? 700 : 500,
                }}
              >
                {idx + 1}. {frame.frameType.toUpperCase()}
                {frame.linkedNextFrameId ? ' ↳' : ''}
              </button>
              {!readOnly ? (
                <div className="studio-row" style={{ gap: '4px' }}>
                  <Button size="sm" variant="ghost" onClick={() => moveLayer(frame.id, -1)}>
                    ↑
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => moveLayer(frame.id, 1)}>
                    ↓
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      commitFramesDraft((prev) =>
                        prev.map((f) => (f.id === frame.id ? { ...f, locked: !f.locked } : f)),
                      )
                    }
                  >
                    {frame.locked ? 'Unlock' : 'Lock'}
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => deleteFrame(frame.id)}>
                    ×
                  </Button>
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>

      {selectedFrame ? (
        <div
          className="studio-card studio-stack"
          style={{ gap: '8px' }}
          data-testid="comp-frame-inspector"
        >
          <strong>Frame Properties ({selectedFrame.frameType})</strong>
          <div className="studio-grid-2">
            <div className="ucs-field">
              <label htmlFor="cf-x" className="ucs-field__label">
                X (mm)
              </label>
              <input
                id="cf-x"
                type="number"
                step="0.5"
                className="ucs-input"
                value={selectedFrame.xMm}
                disabled={readOnly || selectedFrame.locked}
                onChange={(e) => updateSelectedFrame({ xMm: Number(e.target.value) })}
              />
            </div>
            <div className="ucs-field">
              <label htmlFor="cf-y" className="ucs-field__label">
                Y (mm)
              </label>
              <input
                id="cf-y"
                type="number"
                step="0.5"
                className="ucs-input"
                value={selectedFrame.yMm}
                disabled={readOnly || selectedFrame.locked}
                onChange={(e) => updateSelectedFrame({ yMm: Number(e.target.value) })}
              />
            </div>
            <div className="ucs-field">
              <label htmlFor="cf-w" className="ucs-field__label">
                W (mm)
              </label>
              <input
                id="cf-w"
                type="number"
                min={5}
                step="0.5"
                className="ucs-input"
                value={selectedFrame.widthMm}
                disabled={readOnly || selectedFrame.locked}
                onChange={(e) => updateSelectedFrame({ widthMm: Number(e.target.value) })}
              />
            </div>
            <div className="ucs-field">
              <label htmlFor="cf-h" className="ucs-field__label">
                H (mm)
              </label>
              <input
                id="cf-h"
                type="number"
                min={5}
                step="0.5"
                className="ucs-input"
                value={selectedFrame.heightMm}
                disabled={readOnly || selectedFrame.locked}
                onChange={(e) => updateSelectedFrame({ heightMm: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="studio-grid-2">
            <div className="ucs-field">
              <label htmlFor="cf-opacity" className="ucs-field__label">
                Opacity ({Math.round((selectedFrame.opacity ?? 1) * 100)}%)
              </label>
              <input
                id="cf-opacity"
                data-testid="comp-inspector-opacity"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={selectedFrame.opacity ?? 1}
                disabled={readOnly}
                onChange={(e) =>
                  updateSelectedFrame({
                    opacity: Math.max(0, Math.min(1, Number(e.target.value))),
                  })
                }
              />
            </div>
            <div className="ucs-field">
              <label htmlFor="cf-rot" className="ucs-field__label">
                Rotation (°)
              </label>
              <input
                id="cf-rot"
                data-testid="comp-inspector-rotation"
                type="number"
                min={-180}
                max={180}
                step={1}
                className="ucs-input"
                value={selectedFrame.rotationDeg ?? 0}
                disabled={readOnly}
                onChange={(e) =>
                  updateSelectedFrame({
                    rotationDeg: Math.max(-180, Math.min(180, Number(e.target.value) || 0)),
                  })
                }
              />
            </div>
          </div>

          <div className="studio-grid-2">
            <div className="ucs-field">
              <label htmlFor="cf-fill" className="ucs-field__label">
                Fill
              </label>
              <div className="studio-row" style={{ gap: '4px' }}>
                <input
                  id="cf-fill"
                  className="ucs-input"
                  style={{ flex: 1 }}
                  placeholder="None"
                  value={selectedFrame.fillColor ?? ''}
                  disabled={readOnly}
                  onChange={(e) =>
                    updateSelectedFrame({ fillColor: e.target.value.trim() || null })
                  }
                />
                {selectedFrame.fillColor && !readOnly ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => updateSelectedFrame({ fillColor: null })}
                  >
                    ×
                  </Button>
                ) : null}
              </div>
            </div>
            <div className="ucs-field">
              <label htmlFor="cf-stroke" className="ucs-field__label">
                Border
              </label>
              <div className="studio-row" style={{ gap: '4px' }}>
                <input
                  id="cf-stroke"
                  data-testid="comp-inspector-stroke"
                  className="ucs-input"
                  style={{ flex: 1 }}
                  placeholder="None"
                  value={selectedFrame.strokeColor ?? ''}
                  disabled={readOnly}
                  onChange={(e) =>
                    updateSelectedFrame({ strokeColor: e.target.value.trim() || null })
                  }
                />
                {selectedFrame.strokeColor && !readOnly ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => updateSelectedFrame({ strokeColor: null })}
                  >
                    ×
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          {selectedFrame.frameType === 'image' ? (
            <>
              <div className="ucs-field">
                <label htmlFor="cf-asset" className="ucs-field__label">
                  Linked Asset
                </label>
                <select
                  id="cf-asset"
                  className="ucs-select"
                  value={selectedFrame.assetId ?? ''}
                  disabled={readOnly}
                  onChange={(e) => updateSelectedFrame({ assetId: e.target.value || null })}
                >
                  <option value="">None (placeholder)</option>
                  {assets.map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.originalName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ucs-field">
                <label htmlFor="cf-fit" className="ucs-field__label">
                  Image Fit
                </label>
                <select
                  id="cf-fit"
                  data-testid="comp-inspector-image-fit"
                  className="ucs-select"
                  value={selectedFrame.imageFit ?? 'cover'}
                  disabled={readOnly}
                  onChange={(e) =>
                    updateSelectedFrame({
                      imageFit: e.target.value as CompositionFrameImageFit,
                    })
                  }
                >
                  <option value="cover">Cover (Fill Frame)</option>
                  <option value="contain">Contain (Show Full Image)</option>
                  <option value="fill">Stretch to Fill</option>
                </select>
              </div>
            </>
          ) : null}

          {selectedFrame.frameType === 'text' || selectedFrame.frameType === 'caption' ? (
            <>
              <div className="studio-grid-2">
                <div className="ucs-field">
                  <label htmlFor="cf-font-family" className="ucs-field__label">
                    Font Family
                  </label>
                  <select
                    id="cf-font-family"
                    data-testid="comp-inspector-font-family"
                    className="ucs-select"
                    value={selectedFrame.fontFamily ?? 'serif'}
                    disabled={readOnly}
                    onChange={(e) =>
                      updateSelectedFrame({
                        fontFamily: e.target.value as CompositionFrameFontFamily,
                      })
                    }
                  >
                    <option value="serif">Book Serif</option>
                    <option value="sans">Clean Sans</option>
                    <option value="mono">Monospace</option>
                  </select>
                </div>
                <div className="ucs-field">
                  <label htmlFor="cf-text-align" className="ucs-field__label">
                    Alignment
                  </label>
                  <select
                    id="cf-text-align"
                    data-testid="comp-inspector-text-align"
                    className="ucs-select"
                    value={selectedFrame.textAlign ?? 'left'}
                    disabled={readOnly}
                    onChange={(e) =>
                      updateSelectedFrame({
                        textAlign: e.target.value as CompositionFrameTextAlign,
                      })
                    }
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                    <option value="justify">Justify</option>
                  </select>
                </div>
              </div>
              <div className="studio-grid-2">
                <div className="ucs-field">
                  <label htmlFor="cf-cols" className="ucs-field__label">
                    Columns
                  </label>
                  <input
                    id="cf-cols"
                    type="number"
                    min={1}
                    max={6}
                    className="ucs-input"
                    value={selectedFrame.columns}
                    disabled={readOnly}
                    onChange={(e) =>
                      updateSelectedFrame({
                        columns: Math.max(1, Math.min(6, Number(e.target.value) || 1)),
                      })
                    }
                  />
                </div>
                <div className="ucs-field">
                  <label htmlFor="cf-pt" className="ucs-field__label">
                    Font (pt)
                  </label>
                  <input
                    id="cf-pt"
                    type="number"
                    min={6}
                    max={96}
                    className="ucs-input"
                    value={selectedFrame.fontSizePt}
                    disabled={readOnly}
                    onChange={(e) =>
                      updateSelectedFrame({
                        fontSizePt: Math.max(6, Math.min(96, Number(e.target.value) || 11)),
                      })
                    }
                  />
                </div>
              </div>
              <div className="ucs-field">
                <label htmlFor="cf-link-next" className="ucs-field__label">
                  Flow Overflow To Frame (Thread)
                </label>
                <select
                  id="cf-link-next"
                  data-testid="comp-inspector-link-next"
                  className="ucs-select"
                  value={selectedFrame.linkedNextFrameId ?? ''}
                  disabled={readOnly}
                  onChange={(e) =>
                    updateSelectedFrame({ linkedNextFrameId: e.target.value || null })
                  }
                >
                  <option value="">None (unlinked)</option>
                  {allTextFrameTargets.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ucs-field">
                <label htmlFor="cf-text" className="ucs-field__label">
                  Frame Text
                </label>
                <textarea
                  id="cf-text"
                  data-testid="comp-inspector-text-input"
                  className="ucs-textarea"
                  rows={4}
                  value={selectedFrame.textContent ?? ''}
                  disabled={readOnly}
                  onChange={(e) => updateSelectedFrame({ textContent: e.target.value })}
                />
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  ) : (
    <div
      className="studio-card studio-stack"
      style={{ gap: '6px' }}
      data-testid="comp-layers-panel"
    >
      <strong>Layout Inspector</strong>
      <span style={{ fontSize: '0.8125rem', color: 'var(--ucs-color-text-secondary)' }}>
        Add or select a composition page to inspect layers, threading, and frame geometry.
      </span>
    </div>
  );

  return (
    <div className="studio-stack comp-studio-root" data-testid="composition-studio-view">
      <div className="studio-row comp-header-bar" style={{ justifyContent: 'space-between' }}>
        <div className="studio-row" style={{ gap: '8px' }}>
          <strong style={{ fontSize: '1rem' }}>Layout Studio</strong>
          <Badge tone="neutral">{pages.length} pages</Badge>
        </div>

        <div className="studio-row" style={{ gap: '6px' }}>
          {!readOnly ? (
            <Button
              size="sm"
              variant="primary"
              onClick={() => void handleCreatePage()}
              disabled={busy}
              data-testid="comp-create-page-btn"
            >
              <Plus size={13} strokeWidth={2} style={{ marginRight: 4 }} />
              Add Page
            </Button>
          ) : null}
          <Button
            size="sm"
            onClick={() => void handleRunPreflight()}
            disabled={busy || pages.length === 0}
            data-testid="comp-preflight-btn"
          >
            <ShieldCheck size={13} strokeWidth={1.75} style={{ marginRight: 4 }} />
            Preflight
          </Button>
          <Button
            size="sm"
            onClick={() => void handleExportComposedPdf()}
            disabled={busy || pages.length === 0}
            data-testid="comp-export-pdf-btn"
          >
            <FileDown size={13} strokeWidth={1.75} style={{ marginRight: 4 }} />
            Export Composed PDF
          </Button>
        </div>
      </div>

      {statusMsg ? (
        <Banner tone={statusMsg.tone} data-testid="comp-status-banner">
          {statusMsg.text}
        </Banner>
      ) : null}

      {preflight ? (
        <div className="studio-card studio-stack" data-testid="composition-preflight-panel">
          <div className="studio-row studio-row--between">
            <strong>Composition Preflight Report</strong>
            <div className="studio-row">
              <Badge tone={preflight.ok ? 'success' : 'danger'}>
                {preflight.ok ? 'Geometry Valid' : 'Blocking Errors'}
              </Badge>
              <Badge tone="neutral">{preflight.pageCount} pages</Badge>
              <Badge tone="neutral">{preflight.frameCount} frames</Badge>
            </div>
          </div>
          {preflight.issues.length === 0 ? (
            <span style={{ fontSize: '0.875rem', color: 'var(--ucs-color-text-secondary)' }}>
              Zero margin, bleed, overlap, overflow, or missing-asset issues detected.
            </span>
          ) : (
            <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '0.875rem' }}>
              {preflight.issues.map((issue, idx) => (
                <li key={idx}>
                  <strong>[{issue.code}]</strong> {issue.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {pages.length === 0 ? (
        <EmptyState
          title="No composed pages yet"
          description="Add a composition page to arrange custom text, image, caption, and shape frames with print guides."
          action={
            !readOnly ? (
              <Button variant="primary" onClick={() => void handleCreatePage()}>
                Create First Page
              </Button>
            ) : undefined
          }
        />
      ) : activePage ? (
        <>
          <div className="studio-toolbar">
            <div className="studio-toolbar__group">
              <select
                aria-label="Active Composition Page"
                className="ucs-select"
                value={selectedPageId}
                onChange={(e) => setSelectedPageId(e.target.value)}
                data-testid="comp-page-select"
              >
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    Page {p.pageNumber} ({p.masterName} · {p.widthMm}×{p.heightMm}mm)
                  </option>
                ))}
              </select>

              {!readOnly ? (
                <>
                  <Button
                    size="sm"
                    onClick={() => handleAddFrame('text')}
                    data-testid="comp-add-text-btn"
                  >
                    + Text
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleAddFrame('image')}
                    data-testid="comp-add-image-btn"
                  >
                    + Image
                  </Button>
                  <Button size="sm" onClick={() => handleAddFrame('caption')}>
                    + Caption
                  </Button>
                  <Button size="sm" onClick={() => handleAddFrame('shape')}>
                    + Shape
                  </Button>
                  <span className="studio-toolbar__divider" aria-hidden="true" />
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={historyPast.length === 0}
                    onClick={handleUndo}
                    title="Undo Canvas Change (Cmd/Ctrl+Z)"
                    data-testid="comp-undo-btn"
                  >
                    <Undo2 size={14} />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={historyFuture.length === 0}
                    onClick={handleRedo}
                    title="Redo Canvas Change (Cmd/Ctrl+Shift+Z)"
                    data-testid="comp-redo-btn"
                  >
                    <Redo2 size={14} />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={selectedFrameIds.length === 0}
                    onClick={handleDuplicateSelected}
                    title="Duplicate Selected Frame (Cmd/Ctrl+D)"
                    data-testid="comp-duplicate-btn"
                  >
                    <Copy size={14} />
                  </Button>
                  <span className="studio-toolbar__divider" aria-hidden="true" />
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={selectedFrameIds.length === 0}
                    onClick={() => handleAlign('left')}
                    title="Align Inside Margin"
                  >
                    <AlignStartHorizontal size={14} />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={selectedFrameIds.length === 0}
                    onClick={() => handleAlign('center-h')}
                    title="Center Horizontally"
                  >
                    <AlignCenterHorizontal size={14} />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={selectedFrameIds.length === 0}
                    onClick={() => handleAlign('right')}
                    title="Align Outside Margin"
                  >
                    <AlignEndHorizontal size={14} />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={selectedFrameIds.length === 0}
                    onClick={() => handleAlign('top')}
                    title="Align Top Margin"
                  >
                    <AlignStartVertical size={14} />
                  </Button>
                </>
              ) : null}
            </div>

            <div className="studio-toolbar__group">
              {!readOnly ? (
                <>
                  <select
                    aria-label="Master Page Layout"
                    className="ucs-select"
                    value={selectedMasterId}
                    onChange={(e) => setSelectedMasterId(e.target.value)}
                    data-testid="comp-master-select"
                  >
                    {masterPages.map((m) => (
                      <option key={m.id} value={m.id}>
                        Master: {m.name} {m.builtIn ? '' : '(Custom)'}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    onClick={() => void applyMasterToPage(selectedMasterId, false)}
                    disabled={busy}
                    data-testid="comp-apply-master-btn"
                  >
                    <Layers size={13} style={{ marginRight: 4 }} />
                    Apply Master
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSaveMasterOpen((v) => !v)}
                    title="Save current page as reusable Master Page"
                    data-testid="comp-toggle-save-master-btn"
                  >
                    <BookmarkPlus size={14} />
                  </Button>
                  {masterPages.some((m) => m.id === selectedMasterId && !m.builtIn) ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleDeleteSelectedMaster()}
                      disabled={busy}
                      title="Delete selected custom master"
                      data-testid="comp-delete-master-btn"
                    >
                      × Master
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => void handleDeletePage()}
                    disabled={busy}
                  >
                    <Trash2 size={13} />
                  </Button>
                </>
              ) : null}

              <span className="studio-toolbar__divider" aria-hidden="true" />

              <label className="studio-row" style={{ gap: '4px', fontSize: '0.8125rem' }}>
                <input
                  type="checkbox"
                  checked={spreadView}
                  onChange={(e) => setSpreadView(e.target.checked)}
                  data-testid="comp-spread-toggle"
                />
                Spread
              </label>
              <label className="studio-row" style={{ gap: '4px', fontSize: '0.8125rem' }}>
                <input
                  type="checkbox"
                  checked={snapEnabled}
                  onChange={(e) => setSnapEnabled(e.target.checked)}
                />
                Snap
              </label>
              <label className="studio-row" style={{ gap: '4px', fontSize: '0.8125rem' }}>
                <input
                  type="checkbox"
                  checked={showGuides}
                  onChange={(e) => setShowGuides(e.target.checked)}
                />
                Guides
              </label>

              <span className="studio-toolbar__divider" aria-hidden="true" />

              <Button
                size="sm"
                variant={panToolActive ? 'primary' : 'ghost'}
                onClick={() => setPanToolActive((p) => !p)}
                title="Pan Pasteboard (or hold Space + Drag)"
                data-testid="comp-pan-toggle-btn"
              >
                <Hand size={13} />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setZoom((z) => Math.max(0.4, Math.round((z - 0.15) * 100) / 100))}
                title="Zoom Out"
                data-testid="comp-zoom-out-btn"
              >
                <ZoomOut size={13} />
              </Button>
              <span
                data-testid="comp-zoom-readout"
                style={{ fontSize: '0.78rem', minWidth: '40px', textAlign: 'center' }}
              >
                {Math.round(zoom * 100)}%
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setZoom((z) => Math.min(2.4, Math.round((z + 0.15) * 100) / 100))}
                title="Zoom In"
                data-testid="comp-zoom-in-btn"
              >
                <ZoomIn size={13} />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                title="Reset Zoom & Pan"
                data-testid="comp-reset-view-btn"
              >
                <Maximize2 size={13} />
              </Button>

              {!readOnly ? (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy || !dirty}
                  onClick={() => void handleSaveFrames()}
                  data-testid="comp-save-frames-btn"
                >
                  {dirty ? 'Save Layout*' : 'Saved'}
                </Button>
              ) : null}
            </div>
          </div>

          {saveMasterOpen && !readOnly ? (
            <form
              onSubmit={handleSaveCurrentAsMaster}
              className="studio-toolbar"
              data-testid="comp-save-master-form"
            >
              <div className="studio-row" style={{ width: '100%' }}>
                <input
                  className="ucs-input"
                  style={{ flex: 1 }}
                  placeholder="New reusable master name (e.g., Illustrated Opener)…"
                  value={newMasterName}
                  onChange={(e) => setNewMasterName(e.target.value)}
                  data-testid="comp-save-master-name-input"
                  required
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  disabled={busy || !newMasterName.trim()}
                  data-testid="comp-save-master-submit-btn"
                >
                  Save Master
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSaveMasterOpen(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : null}

          <div
            className={
              inspectorPortalTarget !== undefined ? 'comp-workspace-unified' : 'comp-workspace-grid'
            }
          >
            {/* Full-Bleed DTP Pasteboard Viewport with Overflow Panning & Ctrl/Cmd+Wheel Zoom */}
            <div
              ref={pasteboardRef}
              className="studio-card comp-pasteboard"
              data-testid="comp-pasteboard-viewport"
              style={{
                cursor: isPanningMode ? 'grab' : 'default',
              }}
              onPointerDown={(e) => {
                if (isPanningMode || e.button === 1) {
                  e.preventDefault();
                  dragStateRef.current = {
                    mode: 'pan',
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    originPanX: pan.x,
                    originPanY: pan.y,
                  };
                }
              }}
              onClick={() => {
                if (!isPanningMode) {
                  setSelectedFrameIds([]);
                  setEditingTextFrameId(null);
                }
              }}
            >
              <div
                style={{
                  display: 'flex',
                  gap: '18px',
                  margin: '0 auto',
                  transform: `translate(${pan.x}px, ${pan.y}px)`,
                  transformOrigin: 'top center',
                  pointerEvents: isPanningMode ? 'none' : 'auto',
                }}
              >
                <div>
                  <div
                    className="comp-ruler-top"
                    style={{ width: `${activePage.widthMm * scale}px` }}
                  >
                    {renderRulerTicks(activePage.widthMm, false)}
                  </div>
                  <div style={{ display: 'flex' }}>
                    <div
                      className="comp-ruler-left"
                      style={{ height: `${activePage.heightMm * scale}px` }}
                    >
                      {renderRulerTicks(activePage.heightMm, true)}
                    </div>

                    <div
                      data-testid="comp-canvas-sheet"
                      style={{
                        position: 'relative',
                        width: `${activePage.widthMm * scale}px`,
                        height: `${activePage.heightMm * scale}px`,
                        background: '#ffffff',
                        color: '#111827',
                        boxShadow: '0 10px 30px rgba(0,0,0,0.2)',
                        userSelect: 'none',
                        flexShrink: 0,
                      }}
                    >
                      <svg
                        width={activePage.widthMm * scale}
                        height={activePage.heightMm * scale}
                        style={{
                          position: 'absolute',
                          inset: 0,
                          pointerEvents: 'none',
                          zIndex: 999,
                        }}
                      >
                        {showGuides ? (
                          <>
                            <defs>
                              <pattern
                                id="comp-grid-pattern"
                                width={GRID_STEP_MM * scale}
                                height={GRID_STEP_MM * scale}
                                patternUnits="userSpaceOnUse"
                              >
                                <path
                                  d={`M ${GRID_STEP_MM * scale} 0 L 0 0 0 ${GRID_STEP_MM * scale}`}
                                  fill="none"
                                  stroke="rgba(148,163,184,0.22)"
                                  strokeWidth="1"
                                />
                              </pattern>
                            </defs>
                            <rect width="100%" height="100%" fill="url(#comp-grid-pattern)" />
                            <rect
                              x={
                                (activePage.pageNumber % 2 === 1
                                  ? activePage.marginInsideMm
                                  : activePage.marginOutsideMm) * scale
                              }
                              y={activePage.marginTopMm * scale}
                              width={
                                Math.max(
                                  10,
                                  activePage.widthMm -
                                    activePage.marginInsideMm -
                                    activePage.marginOutsideMm,
                                ) * scale
                              }
                              height={
                                Math.max(
                                  10,
                                  activePage.heightMm -
                                    activePage.marginTopMm -
                                    activePage.marginBottomMm,
                                ) * scale
                              }
                              fill="none"
                              stroke="#EC4899"
                              strokeDasharray="4 4"
                              strokeWidth="1"
                            />
                          </>
                        ) : null}

                        {activeGuides.map((g, gi) =>
                          g.orientation === 'vertical' ? (
                            <line
                              key={gi}
                              x1={g.positionMm * scale}
                              y1={0}
                              x2={g.positionMm * scale}
                              y2={activePage.heightMm * scale}
                              stroke="#E8A33D"
                              strokeWidth="1.5"
                              strokeDasharray="3 3"
                            />
                          ) : (
                            <line
                              key={gi}
                              x1={0}
                              y1={g.positionMm * scale}
                              x2={activePage.widthMm * scale}
                              y2={g.positionMm * scale}
                              stroke="#E8A33D"
                              strokeWidth="1.5"
                              strokeDasharray="3 3"
                            />
                          ),
                        )}
                      </svg>

                      {framesDraft.map((frame, idx) => {
                        if (!frame.visible) return null;
                        const isSelected = selectedFrameIds.includes(frame.id);
                        const isPrimary = frame.id === primarySelectedId;
                        const isEditingText = editingTextFrameId === frame.id;
                        const assetUrl = frame.assetId ? assetUrls[frame.assetId] : undefined;
                        const opacity = typeof frame.opacity === 'number' ? frame.opacity : 1;
                        const rotationDeg =
                          typeof frame.rotationDeg === 'number' ? frame.rotationDeg : 0;
                        const defaultGuideBorder = showGuides
                          ? '1px dashed rgba(148,163,184,0.65)'
                          : 'none';
                        return (
                          <div
                            key={frame.id}
                            data-testid={`comp-frame-${idx}`}
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              if (
                                !readOnly &&
                                !frame.locked &&
                                (frame.frameType === 'text' || frame.frameType === 'caption')
                              ) {
                                setEditingTextFrameId(frame.id);
                              }
                            }}
                            onPointerDown={(e) => {
                              if (isPanningMode) return;
                              e.stopPropagation();
                              if (e.shiftKey) {
                                setSelectedFrameIds((prev) =>
                                  prev.includes(frame.id)
                                    ? prev.filter((id) => id !== frame.id)
                                    : [frame.id, ...prev],
                                );
                                return;
                              }
                              setSelectedFrameIds([frame.id]);
                              if (editingTextFrameId && editingTextFrameId !== frame.id) {
                                setEditingTextFrameId(null);
                              }
                              if (readOnly || frame.locked || isEditingText) return;
                              dragStateRef.current = {
                                mode: 'move',
                                frameId: frame.id,
                                startClientX: e.clientX,
                                startClientY: e.clientY,
                                originXMm: frame.xMm,
                                originYMm: frame.yMm,
                                originWidthMm: frame.widthMm,
                                originHeightMm: frame.heightMm,
                                snapshotBefore: framesDraft,
                                moved: false,
                              };
                            }}
                            style={{
                              position: 'absolute',
                              left: `${frame.xMm * scale}px`,
                              top: `${frame.yMm * scale}px`,
                              width: `${frame.widthMm * scale}px`,
                              height: `${frame.heightMm * scale}px`,
                              zIndex: frame.zIndex + 2,
                              opacity,
                              transform:
                                rotationDeg !== 0 ? `rotate(${rotationDeg}deg)` : undefined,
                              transformOrigin: 'center center',
                              border: isSelected
                                ? '2px solid #E8A33D'
                                : frame.strokeColor
                                  ? `1px solid ${frame.strokeColor}`
                                  : defaultGuideBorder,
                              background: frame.fillColor ?? 'rgba(255,255,255,0.85)',
                              padding:
                                frame.frameType === 'image' || frame.frameType === 'shape'
                                  ? '0px'
                                  : '4px',
                              boxSizing: 'border-box',
                              overflow: isSelected ? 'visible' : 'hidden',
                              cursor: readOnly || frame.locked ? 'default' : 'move',
                            }}
                          >
                            {frame.frameType === 'image' ? (
                              assetUrl ? (
                                <img
                                  src={assetUrl}
                                  alt=""
                                  style={{
                                    width: '100%',
                                    height: '100%',
                                    objectFit: frame.imageFit ?? 'cover',
                                    display: 'block',
                                  }}
                                  draggable={false}
                                />
                              ) : (
                                <div
                                  style={{
                                    width: '100%',
                                    height: '100%',
                                    display: 'grid',
                                    placeItems: 'center',
                                    fontSize: '0.75rem',
                                    color: '#6B7280',
                                  }}
                                >
                                  Image Frame
                                </div>
                              )
                            ) : frame.frameType === 'shape' ? null : isEditingText ? (
                              <textarea
                                autoFocus
                                value={frame.textContent ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  commitFramesDraft(
                                    (prev) =>
                                      prev.map((f) =>
                                        f.id === frame.id ? { ...f, textContent: val } : f,
                                      ),
                                    false,
                                  );
                                }}
                                onBlur={() => setEditingTextFrameId(null)}
                                style={{
                                  width: '100%',
                                  height: '100%',
                                  border: 'none',
                                  outline: 'none',
                                  resize: 'none',
                                  background: 'transparent',
                                  fontSize: `${(frame.fontSizePt * zoom * 0.95).toFixed(1)}px`,
                                  lineHeight: 1.35,
                                  fontFamily: fontFamilyCss(frame.fontFamily),
                                  textAlign: frame.textAlign ?? 'left',
                                }}
                              />
                            ) : (
                              <div
                                style={{
                                  width: '100%',
                                  height: '100%',
                                  overflow: 'hidden',
                                  fontSize: `${(frame.fontSizePt * zoom * 0.95).toFixed(1)}px`,
                                  lineHeight: 1.35,
                                  fontFamily: fontFamilyCss(frame.fontFamily),
                                  textAlign: frame.textAlign ?? 'left',
                                  hyphens: frame.textAlign === 'justify' ? 'auto' : undefined,
                                  columnCount: frame.columns,
                                  columnGap: '10px',
                                  whiteSpace: 'pre-wrap',
                                }}
                              >
                                {linkedFlows.displayedTextByFrameId.get(frame.id) ??
                                  frame.textContent ??
                                  ''}
                              </div>
                            )}

                            {frame.linkedNextFrameId ? (
                              <span
                                data-testid={`comp-frame-linked-${idx}`}
                                title="Linked to next text frame"
                                style={{
                                  position: 'absolute',
                                  right: 3,
                                  top: 2,
                                  fontSize: '0.6875rem',
                                  padding: '0 4px',
                                  borderRadius: '4px',
                                  background: 'var(--ucs-color-accent-primary)',
                                  color: '#ffffff',
                                  pointerEvents: 'none',
                                }}
                              >
                                ↳
                              </span>
                            ) : null}

                            {linkedFlows.overflowingFrameIds.has(frame.id) ? (
                              <span
                                data-testid={`comp-frame-overflow-${idx}`}
                                title="Text overflows frame — link another frame or resize"
                                style={{
                                  position: 'absolute',
                                  right: 3,
                                  bottom: 2,
                                  fontSize: '0.6875rem',
                                  fontWeight: 700,
                                  padding: '0 4px',
                                  borderRadius: '4px',
                                  background: 'var(--ucs-color-danger)',
                                  color: '#ffffff',
                                  pointerEvents: 'none',
                                }}
                              >
                                +
                              </span>
                            ) : null}

                            {isPrimary && !readOnly && !frame.locked && !isEditingText
                              ? (Object.keys(HANDLE_STYLES) as ResizeHandle[]).map((handle) => (
                                  <div
                                    key={handle}
                                    data-testid={
                                      handle === 'se'
                                        ? `comp-resize-${idx}`
                                        : `comp-handle-${handle}-${idx}`
                                    }
                                    onPointerDown={(e) => {
                                      e.stopPropagation();
                                      dragStateRef.current = {
                                        mode: 'resize',
                                        handle,
                                        frameId: frame.id,
                                        startClientX: e.clientX,
                                        startClientY: e.clientY,
                                        originXMm: frame.xMm,
                                        originYMm: frame.yMm,
                                        originWidthMm: frame.widthMm,
                                        originHeightMm: frame.heightMm,
                                        snapshotBefore: framesDraft,
                                        moved: false,
                                      };
                                    }}
                                    style={{
                                      position: 'absolute',
                                      width: '9px',
                                      height: '9px',
                                      background: '#ffffff',
                                      border: '2px solid #E8A33D',
                                      borderRadius: '2px',
                                      ...HANDLE_STYLES[handle],
                                    }}
                                  />
                                ))
                              : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {facingPage ? (
                  <div
                    data-testid="comp-facing-sheet"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (facingPage.frames[0]) {
                        void activateFacingFrame(facingPage.id, facingPage.frames[0].id);
                      } else {
                        setSelectedPageId(facingPage.id);
                      }
                    }}
                    title={`Page ${facingPage.pageNumber} — 1:1 Editable Facing Spread`}
                    style={{
                      marginTop: '18px',
                      position: 'relative',
                      width: `${facingPage.widthMm * scale}px`,
                      height: `${facingPage.heightMm * scale}px`,
                      background: '#ffffff',
                      color: '#111827',
                      boxShadow: '0 10px 30px rgba(0,0,0,0.18)',
                      cursor: 'pointer',
                      flexShrink: 0,
                      borderLeft: '1px solid #E2E8F0',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        top: 6,
                        right: 8,
                        fontSize: '0.7rem',
                        color: '#6B7280',
                        zIndex: 5,
                      }}
                    >
                      Page {facingPage.pageNumber} (1:1 Facing)
                    </div>
                    {facingPage.frames
                      .filter((f) => f.visible)
                      .sort((a, b) => a.zIndex - b.zIndex)
                      .map((ff, ffIdx) => {
                        const facingAssetUrl = ff.assetId ? assetUrls[ff.assetId] : undefined;
                        const ffOpacity = typeof ff.opacity === 'number' ? ff.opacity : 1;
                        const ffRot = typeof ff.rotationDeg === 'number' ? ff.rotationDeg : 0;
                        const ffFlowedText =
                          linkedFlows.displayedTextByFrameId.get(ff.id) ?? ff.textContent ?? '';
                        return (
                          <div
                            key={ff.id}
                            data-testid={`comp-facing-frame-${ffIdx}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void activateFacingFrame(facingPage.id, ff.id, false);
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              if (
                                !readOnly &&
                                !ff.locked &&
                                (ff.frameType === 'text' || ff.frameType === 'caption')
                              ) {
                                void activateFacingFrame(facingPage.id, ff.id, true);
                              }
                            }}
                            style={{
                              position: 'absolute',
                              left: `${ff.xMm * scale}px`,
                              top: `${ff.yMm * scale}px`,
                              width: `${ff.widthMm * scale}px`,
                              height: `${ff.heightMm * scale}px`,
                              zIndex: ff.zIndex + 2,
                              opacity: ffOpacity,
                              transform: ffRot !== 0 ? `rotate(${ffRot}deg)` : undefined,
                              transformOrigin: 'center center',
                              background: ff.fillColor ?? 'rgba(255,255,255,0.85)',
                              border: ff.strokeColor
                                ? `1px solid ${ff.strokeColor}`
                                : '1px dashed rgba(148,163,184,0.65)',
                              fontSize: `${(ff.fontSizePt * zoom * 0.95).toFixed(1)}px`,
                              lineHeight: 1.35,
                              fontFamily: fontFamilyCss(ff.fontFamily),
                              textAlign: ff.textAlign ?? 'left',
                              hyphens: ff.textAlign === 'justify' ? 'auto' : undefined,
                              columnCount: ff.columns,
                              columnGap: '10px',
                              whiteSpace: 'pre-wrap',
                              overflow: 'hidden',
                              boxSizing: 'border-box',
                              padding: ff.frameType === 'image' || ff.frameType === 'shape' ? 0 : 4,
                            }}
                          >
                            {ff.frameType === 'image' && facingAssetUrl ? (
                              <img
                                src={facingAssetUrl}
                                alt=""
                                style={{
                                  width: '100%',
                                  height: '100%',
                                  objectFit: ff.imageFit ?? 'cover',
                                  display: 'block',
                                }}
                                draggable={false}
                              />
                            ) : ff.frameType === 'shape' ? null : (
                              ffFlowedText
                            )}
                          </div>
                        );
                      })}
                  </div>
                ) : null}
              </div>
            </div>

            {inspectorPortalTarget === undefined ? inspectorPanelNode : null}
          </div>
        </>
      ) : null}
      {inspectorPortalTarget ? createPortal(inspectorPanelNode, inspectorPortalTarget) : null}
    </div>
  );
}
