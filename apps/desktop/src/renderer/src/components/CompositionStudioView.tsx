import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AssetRecord,
  CompositionFrame,
  CompositionFrameType,
  CompositionPage,
  CompositionPreflightReport,
} from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import { snapMmToGrid } from '@ucs/domain';
import { invokeCommand } from '../ipc-client.js';

interface CompositionStudioViewProps {
  projectId: string;
  readOnly: boolean;
}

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
      'Chapter body frame. Double-click or edit text in the Frame Inspector on the right.',
    assetId: null,
    fillColor: null,
    strokeColor: '#3B82F6',
    fontSizePt: 11,
  };
}

export function CompositionStudioView({
  projectId,
  readOnly,
}: CompositionStudioViewProps): React.ReactElement {
  const [pages, setPages] = useState<CompositionPage[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string>('');
  const [framesDraft, setFramesDraft] = useState<CompositionFrame[]>([]);
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const [preflight, setPreflight] = useState<CompositionPreflightReport | null>(null);

  const [snapEnabled, setSnapEnabled] = useState(true);
  const [showGuides, setShowGuides] = useState(true);
  const [zoom, setZoom] = useState<0.75 | 1 | 1.25>(1);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'info' | 'success' | 'danger';
    text: string;
  } | null>(null);

  const dragStateRef = useRef<{
    mode: 'move' | 'resize';
    frameId: string;
    startClientX: number;
    startClientY: number;
    originXMm: number;
    originYMm: number;
    originWidthMm: number;
    originHeightMm: number;
  } | null>(null);

  const scale = MM_TO_PX * zoom;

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
            // missing asset surfaced by composition preflight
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

  useEffect(() => {
    if (activePage) {
      setFramesDraft(activePage.frames);
      setSelectedFrameId((prev) =>
        prev && activePage.frames.some((f) => f.id === prev)
          ? prev
          : (activePage.frames[0]?.id ?? null),
      );
      setDirty(false);
    } else {
      setFramesDraft([]);
      setSelectedFrameId(null);
      setDirty(false);
    }
  }, [activePage]);

  const selectedFrame = useMemo(
    () => framesDraft.find((f) => f.id === selectedFrameId) ?? null,
    [framesDraft, selectedFrameId],
  );

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const dxMm = (e.clientX - drag.startClientX) / scale;
      const dyMm = (e.clientY - drag.startClientY) / scale;
      const snap = (val: number) =>
        snapEnabled ? snapMmToGrid(val, GRID_STEP_MM) : Math.round(val * 10) / 10;

      setFramesDraft((prev) =>
        prev.map((frame) => {
          if (frame.id !== drag.frameId) return frame;
          if (drag.mode === 'move') {
            return {
              ...frame,
              xMm: Math.max(-15, Math.min(450, snap(drag.originXMm + dxMm))),
              yMm: Math.max(-15, Math.min(450, snap(drag.originYMm + dyMm))),
            };
          }
          return {
            ...frame,
            widthMm: Math.max(8, Math.min(450, snap(drag.originWidthMm + dxMm))),
            heightMm: Math.max(8, Math.min(450, snap(drag.originHeightMm + dyMm))),
          };
        }),
      );
      setDirty(true);
    };

    const onPointerUp = () => {
      dragStateRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [scale, snapEnabled]);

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
    setFramesDraft((prev) => [...prev, frame]);
    setSelectedFrameId(frame.id);
    setDirty(true);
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

  const updateSelectedFrame = (patch: Partial<CompositionFrame>) => {
    if (!selectedFrameId) return;
    setFramesDraft((prev) => prev.map((f) => (f.id === selectedFrameId ? { ...f, ...patch } : f)));
    setDirty(true);
  };

  const moveLayer = (frameId: string, direction: -1 | 1) => {
    setFramesDraft((prev) => {
      const idx = prev.findIndex((f) => f.id === frameId);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item!);
      return copy.map((f, i) => ({ ...f, zIndex: i }));
    });
    setDirty(true);
  };

  const deleteFrame = (frameId: string) => {
    setFramesDraft((prev) => prev.filter((f) => f.id !== frameId));
    if (selectedFrameId === frameId) setSelectedFrameId(null);
    setDirty(true);
  };

  return (
    <div className="studio-stack" data-testid="composition-studio-view">
      <div className="studio-row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 className="studio-hero__title">Composition Studio</h1>
          <p className="studio-hero__lead">
            Spatial page spread canvas with millimeter rulers, snap-to-grid frames, margin/bleed
            guides, layered z-order controls, and geometric preflight verification.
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
              + Add Page
            </Button>
          ) : null}
          <Button
            onClick={() => void handleRunPreflight()}
            disabled={busy || pages.length === 0}
            data-testid="comp-preflight-btn"
          >
            Composition Preflight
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
          <div
            className="studio-card studio-row"
            style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}
          >
            <div className="studio-row" style={{ flexWrap: 'wrap' }}>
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
                    + Text Frame
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleAddFrame('image')}
                    data-testid="comp-add-image-btn"
                  >
                    + Image Frame
                  </Button>
                  <Button size="sm" onClick={() => handleAddFrame('caption')}>
                    + Caption
                  </Button>
                  <Button size="sm" onClick={() => handleAddFrame('shape')}>
                    + Shape
                  </Button>
                  <Button size="sm" onClick={() => void handleApplyMaster('two-column')}>
                    Master: 2-Col
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => void handleDeletePage()}
                    disabled={busy}
                  >
                    Delete Page
                  </Button>
                </>
              ) : null}
            </div>

            <div className="studio-row">
              <label className="studio-row" style={{ gap: '4px', fontSize: '0.8125rem' }}>
                <input
                  type="checkbox"
                  checked={snapEnabled}
                  onChange={(e) => setSnapEnabled(e.target.checked)}
                />
                Snap ({GRID_STEP_MM}mm)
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
                  {dirty ? 'Save Layout*' : 'Layout Saved'}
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
            {/* Hybrid DOM + SVG Spatial Page Canvas */}
            <div
              className="studio-card"
              style={{
                overflow: 'auto',
                padding: '28px',
                background: 'var(--ucs-color-surface-subtle)',
                display: 'flex',
                justifyContent: 'center',
              }}
            >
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
                {/* SVG Rulers, Grid & Margin/Bleed Vector Guides */}
                <svg
                  width={activePage.widthMm * scale}
                  height={activePage.heightMm * scale}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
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
                </svg>

                {/* Interactive Frames Layer */}
                {framesDraft.map((frame, idx) => {
                  if (!frame.visible) return null;
                  const isSelected = frame.id === selectedFrameId;
                  const assetUrl = frame.assetId ? assetUrls[frame.assetId] : undefined;
                  return (
                    <div
                      key={frame.id}
                      data-testid={`comp-frame-${idx}`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedFrameId(frame.id);
                        if (readOnly || frame.locked) return;
                        dragStateRef.current = {
                          mode: 'move',
                          frameId: frame.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          originXMm: frame.xMm,
                          originYMm: frame.yMm,
                          originWidthMm: frame.widthMm,
                          originHeightMm: frame.heightMm,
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
                        overflow: 'hidden',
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
                            Image Frame (No Asset Selected)
                          </div>
                        )
                      ) : frame.frameType === 'shape' ? null : (
                        <div
                          style={{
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

                      {isSelected && !readOnly && !frame.locked ? (
                        <div
                          data-testid={`comp-resize-${idx}`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            dragStateRef.current = {
                              mode: 'resize',
                              frameId: frame.id,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              originXMm: frame.xMm,
                              originYMm: frame.yMm,
                              originWidthMm: frame.widthMm,
                              originHeightMm: frame.heightMm,
                            };
                          }}
                          style={{
                            position: 'absolute',
                            right: 0,
                            bottom: 0,
                            width: '10px',
                            height: '10px',
                            background: '#E8A33D',
                            cursor: 'nwse-resize',
                          }}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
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
                        background:
                          frame.id === selectedFrameId
                            ? 'var(--ucs-color-accent-primary-soft)'
                            : undefined,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedFrameId(frame.id)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'inherit',
                          cursor: 'pointer',
                          textAlign: 'left',
                          fontSize: '0.8125rem',
                          fontWeight: frame.id === selectedFrameId ? 700 : 500,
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
                              setFramesDraft((prev) =>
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
