import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DocumentContentResult,
  DocumentSummary,
  EditionProfile,
  ProjectManifest,
} from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import {
  TRIM_MM_PRESETS,
  computeBook3DGeometry,
  computeSlidingTextureWindow,
  extractPlainText,
} from '@ucs/domain';
import { invokeCommand } from '../ipc-client.js';

interface Preview3DViewProps {
  projectId: string;
  manifest: ProjectManifest;
  documents: DocumentSummary[];
  reducedMotion: boolean;
  onReturnTo2DProof: () => void;
}

type LightingPreset = 'daylight' | 'warm-editorial' | 'gallery-spot';

const LIGHTING_PRESETS: Record<
  LightingPreset,
  { label: string; bg: string; coverBg: string; coverInk: string }
> = {
  daylight: {
    label: 'Daylight Studio',
    bg: 'radial-gradient(circle at 50% 35%, #f8fafc 0%, #e2e8f0 100%)',
    coverBg: 'linear-gradient(135deg, #1e293b 0%, #334155 100%)',
    coverInk: '#f8fafc',
  },
  'warm-editorial': {
    label: 'Warm Editorial',
    bg: 'radial-gradient(circle at 40% 30%, #fef3c7 0%, #d6d3d1 100%)',
    coverBg: 'linear-gradient(135deg, #78350f 0%, #451a03 100%)',
    coverInk: '#fef3c7',
  },
  'gallery-spot': {
    label: 'Gallery Dark Spot',
    bg: 'radial-gradient(circle at 50% 30%, #1f2937 0%, #0d1015 100%)',
    coverBg: 'linear-gradient(135deg, #2e2547 0%, #111318 100%)',
    coverInk: '#f2f0ea',
  },
};

function paginatePlainText(text: string, charsPerPage = 700): string[] {
  const clean = text.trim();
  if (!clean) return ['[Empty Manuscript]'];
  const pages: string[] = [];
  let cursor = 0;
  while (cursor < clean.length) {
    pages.push(clean.slice(cursor, cursor + charsPerPage));
    cursor += charsPerPage;
  }
  return pages;
}

function renderPageCanvasDataUrl(params: {
  title: string;
  bodyText: string;
  pageNumber: number;
  widthPx: number;
  heightPx: number;
}): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = params.widthPx;
  canvas.height = params.heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#faf8f4';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#e5e0d5';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, canvas.width - 2, canvas.height - 2);

  ctx.fillStyle = '#6b7280';
  ctx.font = '11px Georgia, serif';
  ctx.fillText(params.title.slice(0, 38), 22, 26);

  ctx.fillStyle = '#1c1917';
  ctx.font = '12px Georgia, serif';
  const words = params.bodyText.split(/\s+/);
  let line = '';
  let y = 52;
  const maxWidth = canvas.width - 44;
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      ctx.fillText(line, 22, y);
      y += 17;
      line = word;
      if (y > canvas.height - 34) break;
    } else {
      line = candidate;
    }
  }
  if (line && y <= canvas.height - 34) {
    ctx.fillText(line, 22, y);
  }

  ctx.fillStyle = '#78716c';
  ctx.font = '11px Georgia, serif';
  ctx.fillText(`p. ${params.pageNumber}`, canvas.width / 2 - 12, canvas.height - 16);

  const url = canvas.toDataURL('image/png');
  // Explicit cleanup of canvas backing memory
  canvas.width = 0;
  canvas.height = 0;
  return url;
}

export function Preview3DView({
  projectId,
  manifest,
  documents,
  reducedMotion,
  onReturnTo2DProof,
}: Preview3DViewProps): React.ReactElement {
  const [selectedDocId, setSelectedDocId] = useState(documents[0]?.id ?? '');
  const [profiles, setProfiles] = useState<EditionProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [docContent, setDocContent] = useState<DocumentContentResult | null>(null);

  const [yawDeg, setYawDeg] = useState(-22);
  const [pitchDeg, setPitchDeg] = useState(14);
  const [zoom, setZoom] = useState(1);
  const [currentSpread, setCurrentSpread] = useState(0);
  const [lighting, setLighting] = useState<LightingPreset>('daylight');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const textureCacheRef = useRef<Map<number, { left: string; right: string }>>(new Map());
  const [, setTextureVersion] = useState(0);

  const dragRef = useRef<{
    startX: number;
    startY: number;
    startYaw: number;
    startPitch: number;
  } | null>(null);

  useEffect(() => {
    if (documents.length > 0 && !documents.some((d) => d.id === selectedDocId)) {
      setSelectedDocId(documents[0]!.id);
    }
  }, [documents, selectedDocId]);

  const loadData = useCallback(async () => {
    try {
      const profileList = await invokeCommand('edition.list', { projectId });
      setProfiles(profileList);
      const nextProfile =
        selectedProfileId && profileList.some((p) => p.id === selectedProfileId)
          ? selectedProfileId
          : (profileList[0]?.id ?? '');
      setSelectedProfileId(nextProfile);

      if (selectedDocId) {
        const content = await invokeCommand('document.getContent', {
          projectId,
          documentId: selectedDocId,
        });
        setDocContent(content);
      } else {
        setDocContent(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load 3D preview source.');
    }
  }, [projectId, selectedDocId, selectedProfileId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeProfile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;
  const trim = activeProfile
    ? TRIM_MM_PRESETS[activeProfile.config.trimSize]
    : TRIM_MM_PRESETS['6x9-trade'];

  const textPages = useMemo(() => {
    const plain = docContent ? extractPlainText(docContent.document) : '';
    return paginatePlainText(plain);
  }, [docContent]);

  const geometry = useMemo(
    () =>
      computeBook3DGeometry({
        widthMm: trim.widthMm,
        heightMm: trim.heightMm,
        pageCount: Math.max(8, textPages.length),
      }),
    [trim.widthMm, trim.heightMm, textPages.length],
  );

  // Bounded sliding-window texture synthesis & explicit eviction
  useEffect(() => {
    const win = computeSlidingTextureWindow(currentSpread, geometry.totalSpreads, 6);
    const keepSet = new Set(win.keep);
    for (const key of textureCacheRef.current.keys()) {
      if (!keepSet.has(key)) {
        textureCacheRef.current.delete(key);
      }
    }

    for (const spreadIdx of win.keep) {
      if (!textureCacheRef.current.has(spreadIdx)) {
        const leftPageNum = spreadIdx * 2 + 1;
        const rightPageNum = spreadIdx * 2 + 2;
        const leftUrl = renderPageCanvasDataUrl({
          title: manifest.title,
          bodyText: textPages[leftPageNum - 1] ?? '',
          pageNumber: leftPageNum,
          widthPx: 260,
          heightPx: 380,
        });
        const rightUrl = renderPageCanvasDataUrl({
          title: docContent?.title ?? manifest.title,
          bodyText: textPages[rightPageNum - 1] ?? '',
          pageNumber: rightPageNum,
          widthPx: 260,
          heightPx: 380,
        });
        textureCacheRef.current.set(spreadIdx, { left: leftUrl, right: rightUrl });
      }
    }
    setTextureVersion((v) => v + 1);
  }, [currentSpread, geometry.totalSpreads, textPages, manifest.title, docContent?.title]);

  useEffect(() => {
    const cache = textureCacheRef.current;
    return () => {
      cache.clear();
    };
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || reducedMotion) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      setYawDeg(Math.max(-75, Math.min(75, drag.startYaw + dx * 0.45)));
      setPitchDeg(Math.max(-45, Math.min(45, drag.startPitch - dy * 0.35)));
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [reducedMotion]);

  const currentTextures = textureCacheRef.current.get(currentSpread);
  const lightTheme = LIGHTING_PRESETS[lighting];
  const cardWidthPx = Math.round(geometry.coverWidthMm * 1.45 * zoom);
  const cardHeightPx = Math.round(geometry.coverHeightMm * 1.45 * zoom);
  const spinePx = Math.round(geometry.spineWidthMm * 1.8 * zoom);

  return (
    <div className="studio-stack" data-testid="preview3d-studio-view">
      <div className="studio-row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 className="studio-hero__title">3D Book Presentation</h1>
          <p className="studio-hero__lead">
            Inspect physical cover dimensions, spine thickness, lighting presets, and paginated book
            spreads using bounded texture memory.
          </p>
        </div>
        <Button onClick={onReturnTo2DProof} data-testid="preview3d-return-2d-btn">
          Return to 2D Proof
        </Button>
      </div>

      {errorMsg ? <Banner tone="danger">{errorMsg}</Banner> : null}

      {documents.length === 0 ? (
        <EmptyState
          title="No document available for 3D preview"
          description="Create a manuscript document first to inspect a 3D edition proof."
        />
      ) : (
        <>
          <div
            className="studio-card studio-row"
            style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}
          >
            <div className="studio-row" style={{ flexWrap: 'wrap' }}>
              <select
                aria-label="Document for 3D preview"
                className="ucs-select"
                value={selectedDocId}
                onChange={(e) => {
                  setSelectedDocId(e.target.value);
                  setCurrentSpread(0);
                }}
              >
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>

              <select
                aria-label="Edition profile for 3D preview"
                className="ucs-select"
                value={selectedProfileId}
                onChange={(e) => setSelectedProfileId(e.target.value)}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Lighting preset"
                className="ucs-select"
                value={lighting}
                onChange={(e) => setLighting(e.target.value as LightingPreset)}
                data-testid="preview3d-lighting-select"
              >
                {(Object.keys(LIGHTING_PRESETS) as LightingPreset[]).map((key) => (
                  <option key={key} value={key}>
                    Lighting: {LIGHTING_PRESETS[key].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="studio-row">
              <Badge tone="neutral">
                {geometry.coverWidthMm}×{geometry.coverHeightMm}mm · Spine {geometry.spineWidthMm}mm
              </Badge>
              <Badge tone="neutral">Cached Spreads: {textureCacheRef.current.size}/6</Badge>
            </div>
          </div>

          <div
            data-testid="preview3d-stage"
            onPointerDown={(e) => {
              if (reducedMotion) return;
              dragRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                startYaw: yawDeg,
                startPitch: pitchDeg,
              };
            }}
            style={{
              minHeight: '420px',
              borderRadius: '12px',
              background: lightTheme.bg,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '28px',
              perspective: '1100px',
              cursor: reducedMotion ? 'default' : 'grab',
              border: '1px solid var(--ucs-color-border)',
              overflow: 'hidden',
            }}
          >
            {reducedMotion ? (
              <div
                className="studio-row"
                style={{ gap: '12px' }}
                data-testid="preview3d-reduced-motion"
              >
                <div
                  style={{
                    width: `${cardWidthPx}px`,
                    height: `${cardHeightPx}px`,
                    background: lightTheme.coverBg,
                    color: lightTheme.coverInk,
                    padding: '20px',
                    borderRadius: '6px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  <strong>{manifest.title}</strong>
                  <span>{manifest.author ?? 'Edition Preview'}</span>
                </div>
                {currentTextures?.left ? (
                  <img
                    src={currentTextures.left}
                    alt="Left page proof"
                    style={{
                      width: `${cardWidthPx}px`,
                      height: `${cardHeightPx}px`,
                      borderRadius: '4px',
                    }}
                  />
                ) : null}
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  transformStyle: 'preserve-3d',
                  transform: `rotateX(${pitchDeg}deg) rotateY(${yawDeg}deg)`,
                  transition: 'transform 120ms ease-out',
                }}
              >
                {/* Cover Face */}
                <div
                  style={{
                    width: `${cardWidthPx}px`,
                    height: `${cardHeightPx}px`,
                    background: lightTheme.coverBg,
                    color: lightTheme.coverInk,
                    padding: '22px',
                    boxSizing: 'border-box',
                    borderRadius: '4px 0 0 4px',
                    boxShadow: '-12px 18px 36px rgba(0,0,0,0.35)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    borderRight: `${Math.max(4, spinePx)}px solid rgba(0,0,0,0.35)`,
                  }}
                >
                  <div>
                    <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', opacity: 0.75 }}>
                      {activeProfile?.name ?? 'Edition'}
                    </div>
                    <h2 style={{ margin: '10px 0 6px 0', fontSize: '1.1rem' }}>{manifest.title}</h2>
                    {manifest.subtitle ? (
                      <div style={{ fontSize: '0.8rem', opacity: 0.85 }}>{manifest.subtitle}</div>
                    ) : null}
                  </div>
                  <div style={{ fontSize: '0.8rem', opacity: 0.9 }}>
                    {manifest.author ?? manifest.language.toUpperCase()}
                  </div>
                </div>

                {/* Active Spread Pages */}
                <div style={{ display: 'flex', boxShadow: '12px 18px 36px rgba(0,0,0,0.28)' }}>
                  {currentTextures?.left ? (
                    <img
                      src={currentTextures.left}
                      alt={`Page ${currentSpread * 2 + 1}`}
                      draggable={false}
                      style={{
                        width: `${Math.round(cardWidthPx * 0.95)}px`,
                        height: `${cardHeightPx}px`,
                        display: 'block',
                      }}
                    />
                  ) : null}
                  {currentTextures?.right ? (
                    <img
                      src={currentTextures.right}
                      alt={`Page ${currentSpread * 2 + 2}`}
                      draggable={false}
                      style={{
                        width: `${Math.round(cardWidthPx * 0.95)}px`,
                        height: `${cardHeightPx}px`,
                        display: 'block',
                      }}
                    />
                  ) : null}
                </div>
              </div>
            )}
          </div>

          <div className="studio-card studio-row" style={{ justifyContent: 'space-between' }}>
            <div className="studio-row">
              <Button
                size="sm"
                disabled={currentSpread <= 0}
                onClick={() => setCurrentSpread((s) => Math.max(0, s - 1))}
                data-testid="preview3d-prev-spread-btn"
              >
                ← Prev Spread
              </Button>
              <span data-testid="preview3d-spread-indicator" style={{ fontSize: '0.875rem' }}>
                Spread {currentSpread + 1} / {geometry.totalSpreads}
              </span>
              <Button
                size="sm"
                disabled={currentSpread >= geometry.totalSpreads - 1}
                onClick={() => setCurrentSpread((s) => Math.min(geometry.totalSpreads - 1, s + 1))}
                data-testid="preview3d-next-spread-btn"
              >
                Next Spread →
              </Button>
            </div>

            <div className="studio-row">
              <Button
                size="sm"
                onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
              >
                Zoom -
              </Button>
              <Button
                size="sm"
                onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.15).toFixed(2))))}
              >
                Zoom +
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setYawDeg(-22);
                  setPitchDeg(14);
                  setZoom(1);
                }}
              >
                Reset Angle
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
