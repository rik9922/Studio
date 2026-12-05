import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AssetRecord,
  CompositionFrame,
  CompositionFrameType,
  CompositionPage,
  CompositionPreflightReport,
} from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import { computeSmartSnapGuides, snapMmToGrid, type SmartSnapGuide } from '@ucs/domain';
import {
  AlignCenterHorizontal,
  AlignStartHorizontal,
  AlignEndHorizontal,
  AlignStartVertical,
  Copy,
  FileDown,
  Layers,
  Plus,
  Redo2,
  ShieldCheck,
  Trash2,
  Undo2,
} from 'lucide-react';
import { invokeCommand } from '../ipc-client.js';

interface CompositionStudioViewProps {
  projectId: string;
  readOnly: boolean;
}

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const MM_TO_PX = 2.6;
const GRID_STEP_MM = 5;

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
      strokeColor: '#9CA3AF',
      fontSizePt: 9,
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
    strokeColor: '#3B82F6',
    fontSizePt: 11,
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
}: CompositionStudioViewProps): React.ReactElement {
  const [pages, setPages] = useState<CompositionPage[]>([]);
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
  const [zoom, setZoom] = useState<0.75 | 1 | 1.25>(1);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'info' | 'success' | 'danger';
    text: string;
  } | null>(null);

  const dragStateRef = useRef<{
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
  } | null>(null);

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
      const [pageList, assetList] = await Promise.all([
        invokeCommand('composition.listPages', { projectId }),
        invokeCommand('asset.list', { projectId }),
      ]);
      setPages(pageList);
      setAssets(assetList);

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
      setSelectedFrameIds((prev) => {
        const kept = prev.filter((id) => activePage.frames.some((f) => f.id === id));
        if (kept.length > 0) return kept;
        return activePage.frames[0] ? [activePage.frames[0].id] : [];
      });
      setEditingTextFrameId(null);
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

  const selectedFrame = useMemo(
    () => framesDraft.find((f) => f.id === primarySelectedId) ?? null,
    [framesDraft, primarySelectedId],
  );

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || !activePage) return;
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
      if (drag && drag.moved) {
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

  // Keyboard shortcuts: Undo/Redo, Duplicate, Delete, Arrow-key Nudge
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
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
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedFrameIds,
    readOnly,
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

  const handleApplyMaster = async (masterName: 'title' | 'two-column' | 'full-bleed') => {
    if (readOnly || !activePage) return;
    let nextFrames: CompositionFrame[];
    if (masterName === 'title') {
      nextFrames = [
        {
          ...createTempFrame(activePage.id, 'text', 0),
          xMm: activePage.marginInsideMm,
          yMm: 45,
          widthMm: activePage.widthMm - activePage.marginInsideMm - activePage.marginOutsideMm,
          heightMm: 40,
          fontSizePt: 22,
          textContent: 'Book Title & Edition Subtitle',
        },
      ];
    } else if (masterName === 'two-column') {
      nextFrames = [
        {
          ...createTempFrame(activePage.id, 'text', 0),
          xMm: activePage.marginInsideMm,
          yMm: activePage.marginTopMm,
          widthMm: activePage.widthMm - activePage.marginInsideMm - activePage.marginOutsideMm,
          heightMm: activePage.heightMm - activePage.marginTopMm - activePage.marginBottomMm,
          columns: 2,
          fontSizePt: 10.5,
          textContent: 'Two-column composition spread ready for structured editorial text blocks.',
        },
      ];
    } else {
      nextFrames = [
        {
          ...createTempFrame(activePage.id, 'image', 0),
          xMm: -activePage.bleedMm,
          yMm: -activePage.bleedMm,
          widthMm: activePage.widthMm + activePage.bleedMm * 2,
          heightMm: activePage.heightMm + activePage.bleedMm * 2,
          assetId: assets[0]?.id ?? null,
        },
      ];
    }

    setBusy(true);
    try {
      await invokeCommand('composition.updatePage', {
        projectId,
        pageId: activePage.id,
        masterName,
      });
      const updated = await invokeCommand('composition.saveFrames', {
        projectId,
        pageId: activePage.id,
        frames: nextFrames.map((f) => ({
          id: f.id,
          frameType: f.frameType,
          xMm: f.xMm,
          yMm: f.yMm,
          widthMm: f.widthMm,
          heightMm: f.heightMm,
          zIndex: f.zIndex,
          locked: f.locked,
          visible: f.visible,
          columns: f.columns,
          textContent: f.textContent,
          assetId: f.assetId,
          fillColor: f.fillColor,
          strokeColor: f.strokeColor,
          fontSizePt: f.fontSizePt,
        })),
      });
      setFramesDraft(updated.frames);
      setHistoryPast([]);
      setHistoryFuture([]);
      setDirty(false);
      await loadPagesAndAssets();
      setStatusMsg({ tone: 'success', text: `Applied "${masterName}" master layout.` });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to apply master layout.',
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

  return (
    <div className="studio-stack" data-testid="composition-studio-view">
      <div className="studio-row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 className="studio-hero__title">Composition Studio</h1>
          <p className="studio-hero__lead">
            Spatial DTP page canvas with millimeter rulers, 8-handle transforms, smart alignment
            guides, undo/redo, facing spreads, and composed PDF export.
          </p>
        </div>

        <div className="studio-row">
          {!readOnly ? (
            <Button
              variant="primary"
              onClick={() => void handleCreatePage()}
              disabled={busy}
              data-testid="comp-create-page-btn"
            >
              <Plus size={14} strokeWidth={2} style={{ marginRight: 4 }} />
              Add Page
            </Button>
          ) : null}
          <Button
            onClick={() => void handleRunPreflight()}
            disabled={busy || pages.length === 0}
            data-testid="comp-preflight-btn"
          >
            <ShieldCheck size={14} strokeWidth={1.75} style={{ marginRight: 4 }} />
            Preflight
          </Button>
          <Button
            onClick={() => void handleExportComposedPdf()}
            disabled={busy || pages.length === 0}
            data-testid="comp-export-pdf-btn"
          >
            <FileDown size={14} strokeWidth={1.75} style={{ marginRight: 4 }} />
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
                  <Button size="sm" onClick={() => void handleApplyMaster('two-column')}>
                    <Layers size={13} style={{ marginRight: 4 }} />
                    2-Col
                  </Button>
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
              <label className="studio-row" style={{ gap: '4px', fontSize: '0.8125rem' }}>
                <input
                  type="checkbox"
                  checked={spreadView}
                  onChange={(e) => setSpreadView(e.target.checked)}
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
              {([0.75, 1, 1.25] as const).map((z) => (
                <Button
                  key={z}
                  size="sm"
                  variant={zoom === z ? 'primary' : 'ghost'}
                  onClick={() => setZoom(z)}
                >
                  {Math.round(z * 100)}%
                </Button>
              ))}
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

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(420px, 1fr) 300px',
              gap: '16px',
              alignItems: 'start',
            }}
          >
            {/* Hybrid DOM + SVG Spatial Page Canvas w/ Millimeter Rulers & Facing Spread */}
            <div
              className="studio-card"
              style={{
                overflow: 'auto',
                padding: '20px',
                background: 'var(--ucs-color-surface-subtle)',
                display: 'flex',
                justifyContent: 'center',
                gap: '16px',
              }}
              onClick={() => {
                setSelectedFrameIds([]);
                setEditingTextFrameId(null);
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
                      boxShadow: '0 8px 28px rgba(0,0,0,0.18)',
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
                            border: isSelected
                              ? '2px solid #E8A33D'
                              : `1px solid ${frame.strokeColor ?? '#64748B'}`,
                            background: frame.fillColor ?? 'rgba(255,255,255,0.85)',
                            padding: '4px',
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
                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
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
                                fontFamily: 'inherit',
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
                                columnCount: frame.columns,
                                columnGap: '10px',
                                whiteSpace: 'pre-wrap',
                              }}
                            >
                              {frame.textContent ?? ''}
                            </div>
                          )}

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
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedPageId(facingPage.id);
                  }}
                  title="Click to edit facing page"
                  style={{
                    marginTop: '18px',
                    position: 'relative',
                    width: `${facingPage.widthMm * scale * 0.72}px`,
                    height: `${facingPage.heightMm * scale * 0.72}px`,
                    background: '#ffffff',
                    color: '#111827',
                    boxShadow: '0 6px 20px rgba(0,0,0,0.14)',
                    opacity: 0.85,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      top: 6,
                      right: 8,
                      fontSize: '0.7rem',
                      color: '#6B7280',
                    }}
                  >
                    Page {facingPage.pageNumber} (Click to Edit)
                  </div>
                  {facingPage.frames
                    .filter((f) => f.visible)
                    .map((ff) => (
                      <div
                        key={ff.id}
                        style={{
                          position: 'absolute',
                          left: `${ff.xMm * scale * 0.72}px`,
                          top: `${ff.yMm * scale * 0.72}px`,
                          width: `${ff.widthMm * scale * 0.72}px`,
                          height: `${ff.heightMm * scale * 0.72}px`,
                          border: '1px solid #CBD5E1',
                          fontSize: '9px',
                          overflow: 'hidden',
                          padding: 2,
                        }}
                      >
                        {ff.textContent ?? ''}
                      </div>
                    ))}
                </div>
              ) : null}
            </div>

            {/* Right Sidebar: Layers & Selected Frame Inspector */}
            <div className="studio-stack" style={{ gap: '12px' }}>
              <div
                className="studio-card studio-stack"
                style={{ gap: '8px' }}
                data-testid="comp-layers-panel"
              >
                <strong>Layers ({framesDraft.length})</strong>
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
                                prev.map((f) =>
                                  f.id === frame.id ? { ...f, locked: !f.locked } : f,
                                ),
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

                  {selectedFrame.frameType === 'image' ? (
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
                  ) : null}

                  {selectedFrame.frameType === 'text' || selectedFrame.frameType === 'caption' ? (
                    <>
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
                        <label htmlFor="cf-text" className="ucs-field__label">
                          Frame Text
                        </label>
                        <textarea
                          id="cf-text"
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
          </div>
        </>
      ) : null}
    </div>
  );
}
