import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DocumentContentResult,
  DocumentSummary,
  EditionProfile,
  ManuscriptDocument,
  ManuscriptNode,
  ProjectManifest,
} from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import {
  TRIM_MM_PRESETS,
  computeBook3DGeometry,
  computeSlidingTextureWindow,
  extractNodeText,
  stripUnacceptedSuggestions,
} from '@ucs/domain';
import { Book, BookOpen, Camera, Film, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { invokeCommand } from '../ipc-client.js';

interface Preview3DViewProps {
  projectId: string;
  manifest: ProjectManifest;
  documents: DocumentSummary[];
  reducedMotion: boolean;
  darkMode: boolean;
  onReturnTo2DProof: () => void;
}

const CAMERA_OPEN_POSITION = new THREE.Vector3(0, 2.85, 3.55);
const CAMERA_CLOSED_POSITION = new THREE.Vector3(1.6, 1.15, 3.8);

type LightingPreset = 'daylight' | 'warm-editorial' | 'gallery-spot';
type PresentationMode = 'open-spread' | 'closed-standing';
type BindingType = 'hardcover' | 'paperback';
type MaterialFinish = 'matte' | 'gloss' | 'linen';
type CameraPreset = 'hero' | 'top-down' | 'spine-angle' | 'cover-straight';

function createLinenBumpTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 2) {
      for (let x = 0; x < 64; x += 2) {
        const warp = (x + y) % 4 === 0 ? 155 : 102;
        ctx.fillStyle = `rgb(${warp},${warp},${warp})`;
        ctx.fillRect(x, y, 1, 2);
        ctx.fillRect(x + 1, y + 1, 2, 1);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 24);
  return tex;
}

const FINISH_PARAMS: Record<
  MaterialFinish,
  { label: string; roughness: number; metalness: number }
> = {
  matte: { label: 'Matte Coated', roughness: 0.78, metalness: 0.03 },
  gloss: { label: 'Gloss Laminate', roughness: 0.16, metalness: 0.14 },
  linen: { label: 'Woven Linen Cloth', roughness: 0.88, metalness: 0.02 },
};

interface StyledBlock {
  kind: 'h1' | 'h2' | 'h3' | 'p' | 'quote' | 'hr' | 'list';
  text: string;
}

const LIGHTING_PRESETS: Record<
  LightingPreset,
  {
    label: string;
    bgHex: number;
    cssBg: string;
    coverHex: string;
    coverInk: string;
    ambientIntensity: number;
    keyHex: number;
    keyIntensity: number;
  }
> = {
  daylight: {
    label: 'Daylight Studio',
    bgHex: 0xebeef2,
    cssBg: 'radial-gradient(circle at 50% 35%, #f8fafc 0%, #e2e8f0 100%)',
    coverHex: '#1e293b',
    coverInk: '#f8fafc',
    ambientIntensity: 0.95,
    keyHex: 0xffffff,
    keyIntensity: 1.3,
  },
  'warm-editorial': {
    label: 'Warm Editorial',
    bgHex: 0xe6dfd3,
    cssBg: 'radial-gradient(circle at 40% 30%, #fef3c7 0%, #d6d3d1 100%)',
    coverHex: '#5c2808',
    coverInk: '#fef3c7',
    ambientIntensity: 0.85,
    keyHex: 0xffe4b5,
    keyIntensity: 1.45,
  },
  'gallery-spot': {
    label: 'Gallery Dark Spot',
    bgHex: 0x0d1015,
    cssBg: 'radial-gradient(circle at 50% 30%, #1f2937 0%, #0d1015 100%)',
    coverHex: '#2e2547',
    coverInk: '#f2f0ea',
    ambientIntensity: 0.6,
    keyHex: 0xfde68a,
    keyIntensity: 1.75,
  },
};

function collectStyledBlocks(doc: ManuscriptDocument | null, docTitle: string): StyledBlock[] {
  if (!doc || !doc.content || doc.content.length === 0) {
    return [
      { kind: 'h1', text: docTitle },
      { kind: 'p', text: '[Empty Manuscript]' },
    ];
  }
  const blocks: StyledBlock[] = [];
  const pushNode = (node: ManuscriptNode) => {
    switch (node.type) {
      case 'heading': {
        const level = Math.min(3, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
        const text = extractNodeText(node).trim();
        if (text) {
          blocks.push({ kind: level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3', text });
        }
        break;
      }
      case 'paragraph': {
        const text = extractNodeText(node).trim();
        if (text) {
          blocks.push({ kind: 'p', text });
        }
        break;
      }
      case 'blockquote': {
        const text = extractNodeText(node).trim();
        if (text) {
          blocks.push({ kind: 'quote', text });
        }
        break;
      }
      case 'horizontalRule': {
        blocks.push({ kind: 'hr', text: '⁂' });
        break;
      }
      case 'bulletList':
      case 'orderedList': {
        (node.content ?? []).forEach((item, idx) => {
          const text = extractNodeText(item).trim();
          if (text) {
            const prefix = node.type === 'orderedList' ? `${idx + 1}. ` : '• ';
            blocks.push({ kind: 'list', text: `${prefix}${text}` });
          }
        });
        break;
      }
      case 'image': {
        const caption =
          typeof node.attrs?.['caption'] === 'string' && node.attrs['caption'].trim()
            ? node.attrs['caption']
            : String(node.attrs?.['alt'] ?? 'Figure');
        blocks.push({ kind: 'quote', text: `[Illustration: ${caption}]` });
        break;
      }
      default: {
        const text = extractNodeText(node).trim();
        if (text) {
          blocks.push({ kind: 'p', text });
        }
      }
    }
  };

  for (const node of doc.content) {
    pushNode(node);
  }
  if (blocks.length === 0) {
    blocks.push({ kind: 'h1', text: docTitle }, { kind: 'p', text: '[Empty Manuscript]' });
  }
  return blocks;
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function paginateStyledBlocks(blocks: StyledBlock[]): StyledBlock[][] {
  const measureCanvas = document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d');
  const pages: StyledBlock[][] = [];
  const startY = 98;
  const maxY = 768 - 72;
  let current: StyledBlock[] = [];
  let y = startY;

  for (const block of blocks) {
    if (block.kind === 'hr' || !ctx) {
      const blockHeight = block.kind === 'hr' ? 36 : 28;
      if (y + blockHeight > maxY && current.length > 0) {
        pages.push(current);
        current = [];
        y = startY;
      }
      current.push(block);
      y += blockHeight;
      continue;
    }

    const font =
      block.kind === 'h1'
        ? 'bold 28px Georgia, serif'
        : block.kind === 'h2'
          ? 'bold 22px Georgia, serif'
          : block.kind === 'h3'
            ? 'italic 20px Georgia, serif'
            : block.kind === 'quote'
              ? 'italic 19px Georgia, serif'
              : '19px Georgia, serif';
    ctx.font = font;
    const lineHeight = block.kind === 'h1' ? 34 : block.kind === 'h2' ? 28 : 27;
    const maxWidth = block.kind === 'quote' ? 512 - 116 : 512 - 88;
    const lines = wrapTextLines(ctx, block.text, maxWidth);
    const spacing = block.kind.startsWith('h') ? 16 : 12;
    const blockHeight = lines.length * lineHeight + spacing;

    // For multi-line prose/quote blocks that exceed remaining page height, split cleanly at line boundaries
    const maxLinesPerPage = Math.max(1, Math.floor((maxY - startY - spacing) / lineHeight));
    if (!block.kind.startsWith('h') && lines.length > maxLinesPerPage) {
      let lineIdx = 0;
      while (lineIdx < lines.length) {
        let availLines = Math.floor((maxY - y - spacing) / lineHeight);
        if (availLines < 2 && current.length > 0) {
          pages.push(current);
          current = [];
          y = startY;
          availLines = maxLinesPerPage;
        }
        const take = Math.max(1, Math.min(availLines, lines.length - lineIdx));
        const chunkText = lines.slice(lineIdx, lineIdx + take).join(' ');
        current.push({ kind: block.kind, text: chunkText });
        y += take * lineHeight + spacing;
        lineIdx += take;
        if (lineIdx < lines.length) {
          pages.push(current);
          current = [];
          y = startY;
        }
      }
      continue;
    }

    if (y + blockHeight > maxY && current.length > 0) {
      pages.push(current);
      current = [];
      y = startY;
    }
    current.push(block);
    y += blockHeight;
  }

  if (current.length > 0 || pages.length === 0) {
    pages.push(current);
  }
  return pages;
}

function drawCoverCanvas(params: {
  title: string;
  subtitle?: string;
  author?: string;
  description?: string;
  editionName: string;
  bgColor: string;
  inkColor: string;
  coverImage?: HTMLImageElement | null;
  side?: 'front' | 'back' | 'spine';
}): HTMLCanvasElement {
  const side = params.side ?? 'front';
  const canvas = document.createElement('canvas');
  canvas.width = side === 'spine' ? 140 : 512;
  canvas.height = 768;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = params.bgColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (
    side === 'front' &&
    params.coverImage &&
    params.coverImage.complete &&
    params.coverImage.naturalWidth > 0
  ) {
    const imgW = params.coverImage.naturalWidth;
    const imgH = params.coverImage.naturalHeight;
    const scale = Math.max(canvas.width / imgW, canvas.height / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const dx = (canvas.width - drawW) / 2;
    const dy = (canvas.height - drawH) / 2;
    ctx.drawImage(params.coverImage, dx, dy, drawW, drawH);
    return canvas;
  }

  if (side === 'spine') {
    ctx.strokeStyle = params.inkColor;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 18, canvas.width - 20, canvas.height - 36);
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = params.inkColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 26px Georgia, serif';
    ctx.fillText(params.title.slice(0, 34), 0, -10);
    if (params.author) {
      ctx.globalAlpha = 0.8;
      ctx.font = '18px Georgia, serif';
      ctx.fillText(params.author.slice(0, 28), 0, 22);
    }
    ctx.restore();
    return canvas;
  }

  if (side === 'back') {
    ctx.strokeStyle = params.inkColor;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 3;
    ctx.strokeRect(32, 32, canvas.width - 64, canvas.height - 64);
    ctx.globalAlpha = 1;

    ctx.fillStyle = params.inkColor;
    ctx.font = 'bold 26px Georgia, serif';
    ctx.fillText(params.title.slice(0, 32), 54, 120);

    const blurb =
      params.description?.trim() ||
      params.subtitle?.trim() ||
      'Crafted offline in Universal Creative Studio for print and digital reading.';
    ctx.globalAlpha = 0.86;
    ctx.font = '19px Georgia, serif';
    const blurbLines = wrapTextLines(ctx, blurb, canvas.width - 108);
    let y = 180;
    for (const line of blurbLines.slice(0, 12)) {
      ctx.fillText(line, 54, y);
      y += 28;
    }
    ctx.globalAlpha = 0.7;
    ctx.font = '600 16px sans-serif';
    ctx.fillText(params.editionName.toUpperCase().slice(0, 34), 54, canvas.height - 64);
    return canvas;
  }

  ctx.strokeStyle = params.inkColor;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);
  ctx.globalAlpha = 1;

  ctx.fillStyle = params.inkColor;
  ctx.font = '600 18px sans-serif';
  ctx.fillText(params.editionName.toUpperCase().slice(0, 32), 54, 86);

  ctx.font = 'bold 40px Georgia, serif';
  const titleLines = wrapTextLines(ctx, params.title, canvas.width - 108);
  let y = 210;
  for (const line of titleLines) {
    ctx.fillText(line, 54, y);
    y += 48;
  }

  if (params.subtitle) {
    ctx.globalAlpha = 0.82;
    ctx.font = 'italic 22px Georgia, serif';
    const subLines = wrapTextLines(ctx, params.subtitle, canvas.width - 108);
    let sy = y + 12;
    for (const sl of subLines.slice(0, 3)) {
      ctx.fillText(sl, 54, sy);
      sy += 28;
    }
    ctx.globalAlpha = 1;
  }

  ctx.font = '600 24px Georgia, serif';
  ctx.fillText((params.author ?? 'Universal Creative Studio').slice(0, 36), 54, canvas.height - 74);
  return canvas;
}

function drawPageCanvas(params: {
  title: string;
  blocks: StyledBlock[];
  pageNumber: number;
}): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 768;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#faf8f4';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#dfd9ce';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

  ctx.fillStyle = '#78716c';
  ctx.font = '15px Georgia, serif';
  ctx.fillText(params.title.slice(0, 42), 44, 48);
  ctx.strokeStyle = '#e7e2d8';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(44, 60);
  ctx.lineTo(canvas.width - 44, 60);
  ctx.stroke();

  let y = 98;
  const maxY = canvas.height - 68;

  for (const block of params.blocks) {
    if (y > maxY) break;
    if (block.kind === 'hr') {
      ctx.fillStyle = '#78716c';
      ctx.font = '22px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('⁂', canvas.width / 2, y + 6);
      ctx.textAlign = 'left';
      y += 36;
      continue;
    }

    const isHeading = block.kind.startsWith('h');
    const isQuote = block.kind === 'quote';
    ctx.fillStyle = isHeading ? '#111827' : isQuote ? '#44403c' : '#1c1917';
    ctx.font =
      block.kind === 'h1'
        ? 'bold 28px Georgia, serif'
        : block.kind === 'h2'
          ? 'bold 22px Georgia, serif'
          : block.kind === 'h3'
            ? 'italic 20px Georgia, serif'
            : isQuote
              ? 'italic 19px Georgia, serif'
              : '19px Georgia, serif';

    const leftX = isQuote ? 64 : 44;
    const maxWidth = isQuote ? canvas.width - 116 : canvas.width - 88;
    const lineHeight = block.kind === 'h1' ? 34 : block.kind === 'h2' ? 28 : 27;
    const lines = wrapTextLines(ctx, block.text, maxWidth);

    if (isQuote && lines.length > 0) {
      ctx.fillStyle = '#c2822a';
      ctx.fillRect(48, y - 16, 3, lines.length * lineHeight);
      ctx.fillStyle = '#44403c';
    }

    for (const line of lines) {
      if (y > maxY) break;
      ctx.fillText(line, leftX, y);
      y += lineHeight;
    }
    y += isHeading ? 16 : 12;
  }

  ctx.fillStyle = '#78716c';
  ctx.font = '16px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${params.pageNumber}`, canvas.width / 2, canvas.height - 28);
  ctx.textAlign = 'left';
  return canvas;
}

function createCurvedPageGeometry(
  width: number,
  height: number,
  curveStrength = 0.08,
): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(width, height, 20, 1);
  const pos = geom.attributes['position'] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const norm = (x + width / 2) / width;
    const zOffset = Math.sin(norm * Math.PI) * curveStrength;
    pos.setZ(i, zOffset);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

export function Preview3DView({
  projectId,
  manifest,
  documents,
  reducedMotion,
  darkMode,
  onReturnTo2DProof,
}: Preview3DViewProps): React.ReactElement {
  const [selectedDocId, setSelectedDocId] = useState(
    documents.length > 1 ? '__ALL__' : (documents[0]?.id ?? ''),
  );
  const [profiles, setProfiles] = useState<EditionProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [docContent, setDocContent] = useState<DocumentContentResult | null>(null);
  const [coverDataUrl, setCoverDataUrl] = useState<string | null>(null);
  const [coverImageEl, setCoverImageEl] = useState<HTMLImageElement | null>(null);
  const coverImageRef = useRef<HTMLImageElement | null>(null);
  coverImageRef.current = coverImageEl;

  const [presentationMode, setPresentationMode] = useState<PresentationMode>('open-spread');
  const [bindingType, setBindingType] = useState<BindingType>('hardcover');
  const [materialFinish, setMaterialFinish] = useState<MaterialFinish>('matte');
  const [recordingTurntable, setRecordingTurntable] = useState(false);
  const [currentSpread, setCurrentSpread] = useState(0);
  const [lighting, setLighting] = useState<LightingPreset>('daylight');
  const [webglReady, setWebglReady] = useState(true);
  const [cachedCount, setCachedCount] = useState(0);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'info' | 'success' | 'danger';
    text: string;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const turningLeafRef = useRef<THREE.Mesh | null>(null);
  const turnAnimRef = useRef<{ active: boolean; progress: number; direction: 1 | -1 }>({
    active: false,
    progress: 0,
    direction: 1,
  });

  const leftMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const rightMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const turnMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const coverFrontMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const coverBackMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const coverSpineMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const bookGroupRef = useRef<THREE.Group | null>(null);
  const stageMeshRef = useRef<THREE.Mesh | null>(null);
  const contactMeshRef = useRef<THREE.Mesh | null>(null);
  const linenBumpRef = useRef<THREE.CanvasTexture | null>(null);
  const turntableRef = useRef<{ active: boolean; progress: number; startRotY: number }>({
    active: false,
    progress: 0,
    startRotY: -0.32,
  });
  const ambientLightRef = useRef<THREE.AmbientLight | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const materialFinishRef = useRef<MaterialFinish>(materialFinish);
  materialFinishRef.current = materialFinish;

  const textureCacheRef = useRef<
    Map<number, { left: THREE.CanvasTexture; right: THREE.CanvasTexture }>
  >(new Map());

  useEffect(() => {
    if (documents.length === 0) {
      setSelectedDocId('');
      return;
    }
    if (selectedDocId === '__ALL__' && documents.length > 1) return;
    if (!documents.some((d) => d.id === selectedDocId)) {
      setSelectedDocId(documents.length > 1 ? '__ALL__' : documents[0]!.id);
    }
  }, [documents, selectedDocId]);

  const loadData = useCallback(async () => {
    try {
      const profileList = await invokeCommand('edition.list', { projectId });
      setProfiles(profileList);
      setSelectedProfileId((prev) =>
        prev && profileList.some((p) => p.id === prev) ? prev : (profileList[0]?.id ?? ''),
      );

      if (selectedDocId === '__ALL__' && documents.length > 0) {
        const allContents = await Promise.all(
          documents.map((d) =>
            invokeCommand('document.getContent', { projectId, documentId: d.id }),
          ),
        );
        const first = allContents[0]!;
        const combinedDoc = stripUnacceptedSuggestions({
          ...first.document,
          content: allContents.flatMap((c) => c.document.content),
        });
        setDocContent({
          ...first,
          title: manifest.title,
          document: combinedDoc,
        });
      } else if (selectedDocId && selectedDocId !== '__ALL__') {
        const content = await invokeCommand('document.getContent', {
          projectId,
          documentId: selectedDocId,
        });
        setDocContent({
          ...content,
          document: stripUnacceptedSuggestions(content.document),
        });
      } else {
        setDocContent(null);
      }
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to load 3D preview source.',
      });
    }
  }, [projectId, selectedDocId, documents, manifest.title]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeProfile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;
  const effectiveCoverAssetId = activeProfile?.config.coverAssetId ?? manifest.coverAssetId ?? null;

  useEffect(() => {
    let cancelled = false;
    if (!effectiveCoverAssetId) {
      setCoverDataUrl(null);
      setCoverImageEl(null);
      return;
    }
    void invokeCommand('asset.readDataUrl', { projectId, assetId: effectiveCoverAssetId })
      .then((res) => {
        if (cancelled) return;
        setCoverDataUrl(res.dataUrl);
        const img = new window.Image();
        img.onload = () => {
          if (!cancelled) setCoverImageEl(img);
        };
        img.onerror = () => {
          if (!cancelled) setCoverImageEl(null);
        };
        img.src = res.dataUrl;
      })
      .catch(() => {
        if (!cancelled) {
          setCoverDataUrl(null);
          setCoverImageEl(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, effectiveCoverAssetId]);

  const trim = activeProfile
    ? TRIM_MM_PRESETS[activeProfile.config.trimSize]
    : TRIM_MM_PRESETS['6x9-trade'];

  const styledPages = useMemo(() => {
    const blocks = collectStyledBlocks(
      docContent?.document ?? null,
      docContent?.title ?? manifest.title,
    );
    return paginateStyledBlocks(blocks);
  }, [docContent, manifest.title]);

  const geometry = useMemo(
    () =>
      computeBook3DGeometry({
        widthMm: trim.widthMm,
        heightMm: trim.heightMm,
        pageCount: Math.max(8, styledPages.length),
      }),
    [trim.widthMm, trim.heightMm, styledPages.length],
  );

  // Bounded 6-spread GPU texture management with explicit Three.js .dispose()
  const syncSpreadTextures = useCallback(
    (spreadIdx: number) => {
      if (presentationMode !== 'open-spread') return;
      const win = computeSlidingTextureWindow(spreadIdx, geometry.totalSpreads, 6);
      const keepSet = new Set(win.keep);
      for (const [idx, pair] of textureCacheRef.current.entries()) {
        if (!keepSet.has(idx)) {
          pair.left.dispose();
          pair.right.dispose();
          textureCacheRef.current.delete(idx);
        }
      }

      for (const idx of win.keep) {
        if (!textureCacheRef.current.has(idx)) {
          const leftPageNum = idx * 2 + 1;
          const rightPageNum = idx * 2 + 2;
          const leftCanvas = drawPageCanvas({
            title: manifest.title,
            blocks: styledPages[leftPageNum - 1] ?? [],
            pageNumber: leftPageNum,
          });
          const rightCanvas = drawPageCanvas({
            title: docContent?.title ?? manifest.title,
            blocks: styledPages[rightPageNum - 1] ?? [],
            pageNumber: rightPageNum,
          });
          const leftTex = new THREE.CanvasTexture(leftCanvas);
          const rightTex = new THREE.CanvasTexture(rightCanvas);
          const anisotropy = 4;
          leftTex.colorSpace = THREE.SRGBColorSpace;
          rightTex.colorSpace = THREE.SRGBColorSpace;
          leftTex.anisotropy = anisotropy;
          rightTex.anisotropy = anisotropy;
          textureCacheRef.current.set(idx, { left: leftTex, right: rightTex });
        }
      }

      const activePair = textureCacheRef.current.get(spreadIdx);
      if (activePair && leftMatRef.current && rightMatRef.current) {
        leftMatRef.current.map = activePair.left;
        leftMatRef.current.needsUpdate = true;
        rightMatRef.current.map = activePair.right;
        rightMatRef.current.needsUpdate = true;
      }
      setCachedCount(textureCacheRef.current.size);
    },
    [presentationMode, geometry.totalSpreads, manifest.title, docContent?.title, styledPages],
  );

  // Initialize Three.js WebGL Scene, OrbitControls, Book Mesh, Animated Leaf & Disposal
  useEffect(() => {
    if (reducedMotion || !canvasRef.current) return;
    const canvas = canvasRef.current;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        preserveDrawingBuffer: true,
        alpha: true,
      });
    } catch {
      setWebglReady(false);
      return;
    }
    rendererRef.current = renderer;

    setWebglReady(true);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = darkMode ? 0.95 : 1.04;

    const width = canvas.clientWidth || 720;
    const height = canvas.clientHeight || 420;
    renderer.setSize(width, height, false);

    const preset = LIGHTING_PRESETS[lighting];
    const sceneBg = darkMode && lighting !== 'gallery-spot' ? 0x171a21 : preset.bgHex;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(sceneBg);
    scene.environmentIntensity = darkMode ? 0.32 : 0.3;
    sceneRef.current = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnvironment = new RoomEnvironment();
    const environmentTarget = pmrem.fromScene(roomEnvironment, 0.04);
    scene.environment = environmentTarget.texture;
    roomEnvironment.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    if (presentationMode === 'closed-standing') {
      camera.position.copy(CAMERA_CLOSED_POSITION);
    } else {
      camera.position.copy(CAMERA_OPEN_POSITION);
    }
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.minDistance = 2.0;
    controls.maxDistance = 9;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0, 0, 0);
    controlsRef.current = controls;

    const ambient = new THREE.AmbientLight(0xffffff, preset.ambientIntensity * 0.2);
    scene.add(ambient);
    ambientLightRef.current = ambient;

    const keyLight = new THREE.DirectionalLight(preset.keyHex, preset.keyIntensity * 0.72);
    keyLight.position.set(3.4, 5.6, 3.6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 14;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    keyLight.target.position.set(0, 0, 0);
    scene.add(keyLight);
    scene.add(keyLight.target);
    keyLightRef.current = keyLight;

    const pageW = geometry.pageBlockWidthMm / 100;
    const pageH = geometry.pageBlockHeightMm / 100;
    const spineW = geometry.spineWidthMm / 100;
    const blockThickness = Math.max(0.14, Math.min(0.45, spineW));

    const bookGroup = new THREE.Group();
    scene.add(bookGroup);
    bookGroupRef.current = bookGroup;

    const linenBump = createLinenBumpTexture();
    linenBumpRef.current = linenBump;
    const finishCfg = FINISH_PARAMS[materialFinishRef.current];
    const activeBump = materialFinishRef.current === 'linen' ? linenBump : null;

    const frontCanvas = drawCoverCanvas({
      title: manifest.title,
      subtitle: manifest.subtitle,
      author: manifest.author,
      description: manifest.description,
      editionName: activeProfile?.name ?? 'Edition',
      bgColor: preset.coverHex,
      inkColor: preset.coverInk,
      coverImage: coverImageRef.current,
      side: 'front',
    });
    const frontTex = new THREE.CanvasTexture(frontCanvas);
    frontTex.colorSpace = THREE.SRGBColorSpace;
    const frontMat = new THREE.MeshStandardMaterial({
      map: frontTex,
      roughness: finishCfg.roughness,
      metalness: finishCfg.metalness,
      bumpMap: activeBump,
      bumpScale: 0.025,
    });
    coverFrontMatRef.current = frontMat;

    const backCanvas = drawCoverCanvas({
      title: manifest.title,
      subtitle: manifest.subtitle,
      author: manifest.author,
      description: manifest.description,
      editionName: activeProfile?.name ?? 'Edition',
      bgColor: preset.coverHex,
      inkColor: preset.coverInk,
      side: 'back',
    });
    const backTex = new THREE.CanvasTexture(backCanvas);
    backTex.colorSpace = THREE.SRGBColorSpace;
    const backMat = new THREE.MeshStandardMaterial({
      map: backTex,
      roughness: finishCfg.roughness,
      metalness: finishCfg.metalness,
      bumpMap: activeBump,
      bumpScale: 0.025,
    });
    coverBackMatRef.current = backMat;

    const spineCanvas = drawCoverCanvas({
      title: manifest.title,
      subtitle: manifest.subtitle,
      author: manifest.author,
      editionName: activeProfile?.name ?? 'Edition',
      bgColor: preset.coverHex,
      inkColor: preset.coverInk,
      side: 'spine',
    });
    const spineTex = new THREE.CanvasTexture(spineCanvas);
    spineTex.colorSpace = THREE.SRGBColorSpace;
    const spineMat = new THREE.MeshStandardMaterial({
      map: spineTex,
      roughness: finishCfg.roughness,
      metalness: finishCfg.metalness,
      bumpMap: activeBump,
      bumpScale: 0.025,
    });
    coverSpineMatRef.current = spineMat;

    const disposables: Array<{ dispose: () => void }> = [
      environmentTarget,
      linenBump,
      frontTex,
      frontMat,
      backTex,
      backMat,
      spineTex,
      spineMat,
    ];

    for (const texture of [frontTex, backTex, spineTex]) {
      texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    }

    // Desk shadow plane
    const stageGeom = new THREE.PlaneGeometry(14, 14);
    const stageMat = new THREE.ShadowMaterial({ opacity: 0.08 });
    const stage = new THREE.Mesh(stageGeom, stageMat);
    stage.rotation.x = -Math.PI / 2;
    stage.position.y =
      presentationMode === 'closed-standing' ? -pageH / 2 - 0.04 : -blockThickness / 2 - 0.04;
    stage.receiveShadow = true;
    scene.add(stage);
    stageMeshRef.current = stage;
    disposables.push(stageGeom, stageMat);

    // Soft contact shadow so the book reads as resting on the desk
    const contactCanvas = document.createElement('canvas');
    contactCanvas.width = 256;
    contactCanvas.height = 256;
    const contactCtx = contactCanvas.getContext('2d');
    if (contactCtx) {
      const gradient = contactCtx.createRadialGradient(128, 128, 18, 128, 128, 126);
      gradient.addColorStop(0, 'rgba(15,23,42,0.28)');
      gradient.addColorStop(0.55, 'rgba(15,23,42,0.11)');
      gradient.addColorStop(1, 'rgba(15,23,42,0)');
      contactCtx.fillStyle = gradient;
      contactCtx.fillRect(0, 0, 256, 256);
    }
    const contactTex = new THREE.CanvasTexture(contactCanvas);
    contactTex.colorSpace = THREE.SRGBColorSpace;
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    const contactGeom = new THREE.PlaneGeometry(
      presentationMode === 'closed-standing' ? 2.0 : 3.9,
      presentationMode === 'closed-standing' ? 1.4 : 2.8,
    );
    const contact = new THREE.Mesh(contactGeom, contactMat);
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = stage.position.y + 0.002;
    contact.renderOrder = 1;
    scene.add(contact);
    contactMeshRef.current = contact;
    disposables.push(contactGeom, contactMat, contactTex);

    const paperMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.85 });
    disposables.push(paperMat);

    const isHardcover = bindingType === 'hardcover';
    const overhangW = isHardcover ? 0.07 : 0.004;
    const overhangH = isHardcover ? 0.085 : 0.004;
    const boardThick = isHardcover ? 0.036 : 0.014;

    if (presentationMode === 'closed-standing') {
      const coverW = pageW + overhangW;
      const coverH = pageH + overhangH;
      const totalDepth = blockThickness + boardThick * 2;

      const frontBoardGeom = new THREE.BoxGeometry(coverW, coverH, boardThick);
      const frontBoard = new THREE.Mesh(frontBoardGeom, [
        backMat,
        spineMat,
        backMat,
        backMat,
        frontMat,
        backMat,
      ]);
      frontBoard.position.set(isHardcover ? 0.018 : 0.002, 0, blockThickness / 2 + boardThick / 2);
      frontBoard.castShadow = true;
      bookGroup.add(frontBoard);

      const backBoardGeom = new THREE.BoxGeometry(coverW, coverH, boardThick);
      const backBoard = new THREE.Mesh(backBoardGeom, backMat);
      backBoard.position.set(isHardcover ? 0.018 : 0.002, 0, -blockThickness / 2 - boardThick / 2);
      backBoard.castShadow = true;
      bookGroup.add(backBoard);

      const spineBoardGeom = new THREE.BoxGeometry(boardThick, coverH, totalDepth);
      const spineBoard = new THREE.Mesh(spineBoardGeom, [
        backMat,
        spineMat,
        backMat,
        backMat,
        backMat,
        backMat,
      ]);
      spineBoard.position.set(-coverW / 2 + (isHardcover ? 0.018 : 0.002), 0, 0);
      spineBoard.castShadow = true;
      bookGroup.add(spineBoard);

      const blockGeom = new THREE.BoxGeometry(pageW - 0.01, pageH, blockThickness);
      const pageBlock = new THREE.Mesh(blockGeom, paperMat);
      pageBlock.position.set(0, 0, 0);
      pageBlock.castShadow = true;
      bookGroup.add(pageBlock);

      bookGroup.rotation.y = -0.32;
      disposables.push(frontBoardGeom, backBoardGeom, spineBoardGeom, blockGeom);
      leftMatRef.current = null;
      rightMatRef.current = null;
      turningLeafRef.current = null;
    } else {
      const coverBoardGeom = new THREE.BoxGeometry(
        pageW * 2 + spineW + overhangW,
        boardThick,
        pageH + overhangH,
      );
      const coverBoard = new THREE.Mesh(coverBoardGeom, backMat);
      coverBoard.position.y = -blockThickness / 2 - boardThick / 2;
      coverBoard.castShadow = true;
      bookGroup.add(coverBoard);

      const halfBlockGeom = new THREE.BoxGeometry(pageW, blockThickness, pageH);
      const leftBlock = new THREE.Mesh(halfBlockGeom, paperMat);
      leftBlock.position.set(-pageW / 2 - spineW * 0.25, 0, 0);
      leftBlock.castShadow = true;
      bookGroup.add(leftBlock);

      const rightBlock = new THREE.Mesh(halfBlockGeom, paperMat);
      rightBlock.position.set(pageW / 2 + spineW * 0.25, 0, 0);
      rightBlock.castShadow = true;
      bookGroup.add(rightBlock);

      const leafGeom = createCurvedPageGeometry(pageW, pageH, 0.07);
      const leftLeafMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.72,
        side: THREE.DoubleSide,
      });
      const rightLeafMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.72,
        side: THREE.DoubleSide,
      });
      leftMatRef.current = leftLeafMat;
      rightMatRef.current = rightLeafMat;

      const leftLeaf = new THREE.Mesh(leafGeom, leftLeafMat);
      leftLeaf.rotation.x = -Math.PI / 2;
      leftLeaf.position.set(-pageW / 2 - spineW * 0.25, blockThickness / 2 + 0.005, 0);
      bookGroup.add(leftLeaf);

      const rightLeaf = new THREE.Mesh(leafGeom, rightLeafMat);
      rightLeaf.rotation.x = -Math.PI / 2;
      rightLeaf.position.set(pageW / 2 + spineW * 0.25, blockThickness / 2 + 0.005, 0);
      bookGroup.add(rightLeaf);

      const turnGeom = createCurvedPageGeometry(pageW, pageH, 0.06);
      turnGeom.translate(pageW / 2, 0, 0);
      const turnMat = new THREE.MeshStandardMaterial({
        color: 0xfdfbf7,
        roughness: 0.82,
        metalness: 0,
        side: THREE.DoubleSide,
      });
      turnMatRef.current = turnMat;
      const turningLeaf = new THREE.Mesh(turnGeom, turnMat);
      turningLeaf.rotation.order = 'YXZ';
      turningLeaf.rotation.x = -Math.PI / 2;
      turningLeaf.position.set(0, blockThickness / 2 + 0.01, 0);
      turningLeaf.visible = false;
      bookGroup.add(turningLeaf);
      turningLeafRef.current = turningLeaf;

      disposables.push(
        coverBoardGeom,
        halfBlockGeom,
        leafGeom,
        leftLeafMat,
        rightLeafMat,
        turnGeom,
        turnMat,
      );
      syncSpreadTextures(currentSpread);
    }

    const gl = renderer.getContext();
    let rafId = 0;
    let lastFrameTime = performance.now();
    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      const anim = turnAnimRef.current;
      if (anim.active && turningLeafRef.current) {
        anim.progress = Math.min(1, anim.progress + dt * 2.4);
        turningLeafRef.current.visible = true;
        const angle =
          anim.direction === 1 ? -anim.progress * Math.PI : -(1 - anim.progress) * Math.PI;
        turningLeafRef.current.rotation.z = angle;
        if (anim.progress >= 1) {
          anim.active = false;
          turningLeafRef.current.visible = false;
        }
      }
      const turntable = turntableRef.current;
      if (turntable.active && bookGroupRef.current) {
        turntable.progress = Math.min(1, turntable.progress + dt / 2.2);
        bookGroupRef.current.rotation.y = turntable.startRotY + turntable.progress * Math.PI * 2;
        if (turntable.progress >= 1) {
          turntable.active = false;
          bookGroupRef.current.rotation.y = turntable.startRotY;
        }
      }
      controls.update();
      renderer.render(scene, camera);
      renderer.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      renderer.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    };
    rafId = requestAnimationFrame(animate);

    const onResize = () => {
      if (!canvasRef.current) return;
      const w = canvasRef.current.clientWidth || 720;
      const h = canvasRef.current.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    window.addEventListener('resize', onResize);

    const cacheMap = textureCacheRef.current;
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      for (const d of disposables) {
        d.dispose();
      }
      for (const pair of cacheMap.values()) {
        pair.left.dispose();
        pair.right.dispose();
      }
      cacheMap.clear();
      renderer.dispose();
      leftMatRef.current = null;
      rightMatRef.current = null;
      turnMatRef.current = null;
      coverFrontMatRef.current = null;
      coverBackMatRef.current = null;
      coverSpineMatRef.current = null;
      turningLeafRef.current = null;
      controlsRef.current = null;
      cameraRef.current = null;
      sceneRef.current = null;
      rendererRef.current = null;
      bookGroupRef.current = null;
      stageMeshRef.current = null;
      contactMeshRef.current = null;
      linenBumpRef.current = null;
    };
  }, [
    reducedMotion,
    darkMode,
    presentationMode,
    bindingType,
    geometry.pageBlockWidthMm,
    geometry.pageBlockHeightMm,
    geometry.spineWidthMm,
    manifest.title,
    manifest.subtitle,
    manifest.author,
    manifest.description,
    activeProfile?.name,
  ]);

  // Update lighting live without tearing down scene
  useEffect(() => {
    const preset = LIGHTING_PRESETS[lighting];
    if (sceneRef.current) {
      const sceneBg = darkMode && lighting !== 'gallery-spot' ? 0x171a21 : preset.bgHex;
      sceneRef.current.background = new THREE.Color(sceneBg);
      sceneRef.current.environmentIntensity = darkMode ? 0.32 : 0.3;
    }
    if (ambientLightRef.current) {
      ambientLightRef.current.intensity = preset.ambientIntensity * 0.2;
    }
    if (keyLightRef.current) {
      keyLightRef.current.color = new THREE.Color(preset.keyHex);
      keyLightRef.current.intensity = preset.keyIntensity * 0.72;
    }
    if (coverFrontMatRef.current) {
      const nextFront = drawCoverCanvas({
        title: manifest.title,
        subtitle: manifest.subtitle,
        author: manifest.author,
        description: manifest.description,
        editionName: activeProfile?.name ?? 'Edition',
        bgColor: preset.coverHex,
        inkColor: preset.coverInk,
        coverImage: coverImageEl,
        side: 'front',
      });
      const oldTex = coverFrontMatRef.current.map;
      const nextTex = new THREE.CanvasTexture(nextFront);
      nextTex.colorSpace = THREE.SRGBColorSpace;
      nextTex.anisotropy = 8;
      coverFrontMatRef.current.map = nextTex;
      coverFrontMatRef.current.needsUpdate = true;
      oldTex?.dispose();
    }
    if (coverBackMatRef.current) {
      const nextBack = drawCoverCanvas({
        title: manifest.title,
        subtitle: manifest.subtitle,
        author: manifest.author,
        description: manifest.description,
        editionName: activeProfile?.name ?? 'Edition',
        bgColor: preset.coverHex,
        inkColor: preset.coverInk,
        side: 'back',
      });
      const oldTex = coverBackMatRef.current.map;
      const nextTex = new THREE.CanvasTexture(nextBack);
      nextTex.colorSpace = THREE.SRGBColorSpace;
      nextTex.anisotropy = 8;
      coverBackMatRef.current.map = nextTex;
      coverBackMatRef.current.needsUpdate = true;
      oldTex?.dispose();
    }
    if (coverSpineMatRef.current) {
      const nextSpine = drawCoverCanvas({
        title: manifest.title,
        subtitle: manifest.subtitle,
        author: manifest.author,
        editionName: activeProfile?.name ?? 'Edition',
        bgColor: preset.coverHex,
        inkColor: preset.coverInk,
        side: 'spine',
      });
      const oldTex = coverSpineMatRef.current.map;
      const nextTex = new THREE.CanvasTexture(nextSpine);
      nextTex.colorSpace = THREE.SRGBColorSpace;
      nextTex.anisotropy = 8;
      coverSpineMatRef.current.map = nextTex;
      coverSpineMatRef.current.needsUpdate = true;
      oldTex?.dispose();
    }
  }, [
    lighting,
    darkMode,
    manifest.title,
    manifest.subtitle,
    manifest.author,
    manifest.description,
    activeProfile?.name,
    coverImageEl,
  ]);

  // Update cover material finish (Matte / Gloss / Linen) live
  useEffect(() => {
    const cfg = FINISH_PARAMS[materialFinish];
    const bump = materialFinish === 'linen' ? linenBumpRef.current : null;
    for (const mat of [
      coverFrontMatRef.current,
      coverBackMatRef.current,
      coverSpineMatRef.current,
    ]) {
      if (!mat) continue;
      mat.roughness = cfg.roughness;
      mat.metalness = cfg.metalness;
      mat.bumpMap = bump;
      mat.bumpScale = 0.025;
      mat.needsUpdate = true;
    }
  }, [materialFinish]);

  // Invalidate cached spread textures when the manuscript content changes
  useEffect(() => {
    for (const pair of textureCacheRef.current.values()) {
      pair.left.dispose();
      pair.right.dispose();
    }
    textureCacheRef.current.clear();
    for (const material of [leftMatRef.current, rightMatRef.current, turnMatRef.current]) {
      if (material) {
        material.map = null;
        material.needsUpdate = true;
      }
    }
  }, [styledPages, manifest.title]);

  // Sync bounded spread textures whenever spread/content changes
  useEffect(() => {
    syncSpreadTextures(currentSpread);
  }, [currentSpread, syncSpreadTextures]);

  const handleTurnSpread = (direction: -1 | 1) => {
    const next = Math.max(0, Math.min(geometry.totalSpreads - 1, currentSpread + direction));
    if (next === currentSpread) return;
    if (!reducedMotion) {
      const currentPair = textureCacheRef.current.get(currentSpread);
      if (currentPair && turnMatRef.current) {
        turnMatRef.current.map = direction === 1 ? currentPair.right : currentPair.left;
        turnMatRef.current.needsUpdate = true;
      }
      turnAnimRef.current = { active: true, progress: 0, direction };
    }
    setCurrentSpread(next);
  };

  const applyCameraPreset = (presetKey: CameraPreset) => {
    const cam = cameraRef.current;
    const ctrls = controlsRef.current;
    if (!cam || !ctrls) return;
    if (presetKey === 'hero') {
      if (presentationMode === 'closed-standing') {
        cam.position.set(1.65, 1.15, 3.65);
      } else {
        cam.position.set(0.75, 2.65, 3.45);
      }
    } else if (presetKey === 'top-down') {
      cam.position.set(0, 4.4, 0.25);
    } else if (presetKey === 'spine-angle') {
      cam.position.set(-2.5, 1.1, 2.5);
    } else if (presetKey === 'cover-straight') {
      cam.position.set(0, 0.25, 3.9);
    }
    ctrls.target.set(0, 0, 0);
    ctrls.update();
  };

  const handleExportMockupPng = async (transparent = false) => {
    setStatusMsg(null);
    let dataUrl: string;
    if (!reducedMotion && webglReady && canvasRef.current) {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      if (transparent && renderer && scene && camera) {
        const prevBg = scene.background;
        const prevStageVis = stageMeshRef.current?.visible ?? true;
        const prevContactVis = contactMeshRef.current?.visible ?? true;
        scene.background = null;
        if (stageMeshRef.current) stageMeshRef.current.visible = false;
        if (contactMeshRef.current) contactMeshRef.current.visible = false;
        renderer.setClearColor(0x000000, 0);
        renderer.clear();
        renderer.render(scene, camera);
        dataUrl = canvasRef.current.toDataURL('image/png');
        scene.background = prevBg;
        if (stageMeshRef.current) stageMeshRef.current.visible = prevStageVis;
        if (contactMeshRef.current) contactMeshRef.current.visible = prevContactVis;
        renderer.render(scene, camera);
      } else {
        dataUrl = canvasRef.current.toDataURL('image/png');
      }
    } else {
      const fallback = drawCoverCanvas({
        title: manifest.title,
        subtitle: manifest.subtitle,
        author: manifest.author,
        description: manifest.description,
        editionName: activeProfile?.name ?? 'Edition',
        bgColor: LIGHTING_PRESETS[lighting].coverHex,
        inkColor: LIGHTING_PRESETS[lighting].coverInk,
        coverImage: coverImageEl,
        side: 'front',
      });
      if (transparent) {
        const framed = document.createElement('canvas');
        framed.width = 760;
        framed.height = 960;
        const fctx = framed.getContext('2d');
        if (fctx) {
          fctx.clearRect(0, 0, framed.width, framed.height);
          fctx.drawImage(fallback, 80, 48, 600, 864);
        }
        dataUrl = framed.toDataURL('image/png');
      } else {
        dataUrl = fallback.toDataURL('image/png');
      }
    }

    try {
      const res = await invokeCommand('preview3d.saveMockup', {
        projectId,
        pngDataUrl: dataUrl,
      });
      setStatusMsg({
        tone: 'success',
        text: `Exported ${transparent ? 'transparent ' : ''}3D promotional PNG (${res.byteSize} bytes) to ${res.outputPath}.`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to export 3D PNG mockup.',
      });
    }
  };

  const handleExportTurntableWebm = async () => {
    if (recordingTurntable) return;
    setStatusMsg(null);
    if (
      reducedMotion ||
      !webglReady ||
      !canvasRef.current ||
      typeof MediaRecorder === 'undefined' ||
      typeof canvasRef.current.captureStream !== 'function'
    ) {
      setStatusMsg({
        tone: 'info',
        text: '360° turntable WebM recording requires active WebGL and MediaRecorder support.',
      });
      return;
    }

    const canvas = canvasRef.current;
    const bookGroup = bookGroupRef.current;
    const startRotY = bookGroup?.rotation.y ?? -0.32;
    const stream = canvas.captureStream(30);
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    setRecordingTurntable(true);
    turntableRef.current = { active: true, progress: 0, startRotY };

    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      recorder.start(100);
      setTimeout(() => {
        turntableRef.current.active = false;
        if (bookGroupRef.current) bookGroupRef.current.rotation.y = startRotY;
        if (recorder.state !== 'inactive') recorder.stop();
      }, 2250);
    });

    try {
      const blob = new Blob(chunks, { type: 'video/webm' });
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Failed to encode WebM turntable stream.'));
        reader.readAsDataURL(blob);
      });
      const res = await invokeCommand('preview3d.saveVideo', {
        projectId,
        videoDataUrl: dataUrl,
      });
      setStatusMsg({
        tone: 'success',
        text: `Exported 360° 3D turntable WebM (${res.byteSize} bytes) to ${res.outputPath}.`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to export 360° turntable WebM.',
      });
    } finally {
      setRecordingTurntable(false);
    }
  };

  const preset = LIGHTING_PRESETS[lighting];

  return (
    <div className="studio-stack" data-testid="preview3d-studio-view">
      <div className="studio-row preview3d-header">
        <div className="preview3d-header__intro">
          <h1 className="studio-hero__title">3D Book Presentation</h1>
          <p className="studio-hero__lead">
            Interactive 3D proof driven by your trim, spine depth, cover artwork, and page turns.
          </p>
        </div>
        <div className="studio-row preview3d-header__actions">
          <Button
            size="sm"
            onClick={() => void handleExportMockupPng(false)}
            data-testid="preview3d-export-png-btn"
          >
            <Camera size={13} strokeWidth={1.75} style={{ marginRight: 4 }} />
            Export 3D PNG
          </Button>
          <Button
            size="sm"
            onClick={() => void handleExportMockupPng(true)}
            data-testid="preview3d-export-transparent-btn"
          >
            <Camera size={13} strokeWidth={1.75} style={{ marginRight: 4 }} />
            Transparent PNG
          </Button>
          <Button
            size="sm"
            onClick={() => void handleExportTurntableWebm()}
            disabled={recordingTurntable}
            data-testid="preview3d-export-turntable-btn"
          >
            <Film size={13} strokeWidth={1.75} style={{ marginRight: 4 }} />
            {recordingTurntable ? 'Recording 360°…' : '360° WebM'}
          </Button>
          <Button size="sm" onClick={onReturnTo2DProof} data-testid="preview3d-return-2d-btn">
            Return to 2D Proof
          </Button>
        </div>
      </div>

      {statusMsg ? (
        <Banner tone={statusMsg.tone} data-testid="preview3d-status-banner">
          {statusMsg.text}
        </Banner>
      ) : null}

      {documents.length === 0 ? (
        <EmptyState
          title="No document available for 3D preview"
          description="Create a manuscript document first to inspect a 3D edition proof."
        />
      ) : (
        <>
          <div className="studio-toolbar preview3d-toolbar">
            <div className="studio-toolbar__group">
              <Button
                size="sm"
                variant={presentationMode === 'open-spread' ? 'primary' : 'ghost'}
                onClick={() => setPresentationMode('open-spread')}
                data-testid="preview3d-mode-open"
              >
                <BookOpen size={13} style={{ marginRight: 4 }} />
                Open Spread
              </Button>
              <Button
                size="sm"
                variant={presentationMode === 'closed-standing' ? 'primary' : 'ghost'}
                onClick={() => setPresentationMode('closed-standing')}
                data-testid="preview3d-mode-closed"
              >
                <Book size={13} style={{ marginRight: 4 }} />
                Closed Book
              </Button>

              <span className="studio-toolbar__divider" aria-hidden="true" />

              <select
                aria-label="Document for 3D preview"
                className="ucs-select"
                value={selectedDocId}
                onChange={(e) => {
                  setSelectedDocId(e.target.value);
                  setCurrentSpread(0);
                }}
              >
                {documents.length > 1 ? (
                  <option value="__ALL__">All Chapters ({documents.length} docs)</option>
                ) : null}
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

              <select
                aria-label="Binding type"
                className="ucs-select"
                value={bindingType}
                onChange={(e) => setBindingType(e.target.value as BindingType)}
                data-testid="preview3d-binding-select"
              >
                <option value="hardcover">Binding: Hardcover Overhang</option>
                <option value="paperback">Binding: Paperback Flush</option>
              </select>

              <select
                aria-label="Material finish"
                className="ucs-select"
                value={materialFinish}
                onChange={(e) => setMaterialFinish(e.target.value as MaterialFinish)}
                data-testid="preview3d-finish-select"
              >
                {(Object.keys(FINISH_PARAMS) as MaterialFinish[]).map((key) => (
                  <option key={key} value={key}>
                    Finish: {FINISH_PARAMS[key].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="studio-toolbar__group">
              {effectiveCoverAssetId ? <Badge tone="success">Cover Art Attached</Badge> : null}
              <Badge tone="neutral">
                {geometry.coverWidthMm}×{geometry.coverHeightMm}mm · Spine {geometry.spineWidthMm}mm
              </Badge>
              {presentationMode === 'open-spread' ? (
                <Badge tone="neutral">GPU Spreads: {cachedCount}/6</Badge>
              ) : null}
            </div>
          </div>

          <div
            className="preview3d-stage"
            data-testid="preview3d-stage"
            style={{
              background:
                darkMode && lighting !== 'gallery-spot'
                  ? 'radial-gradient(circle at 50% 30%, #232833 0%, #14171d 100%)'
                  : preset.cssBg,
            }}
          >
            {reducedMotion || !webglReady ? (
              <div
                className="studio-row"
                style={{ gap: '14px' }}
                data-testid="preview3d-reduced-motion"
              >
                {coverDataUrl ? (
                  <img
                    src={coverDataUrl}
                    alt={`${manifest.title} Cover`}
                    style={{
                      width: '210px',
                      height: '315px',
                      objectFit: 'cover',
                      borderRadius: '6px',
                      boxShadow: 'var(--ucs-shadow-lg)',
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: '210px',
                      height: '310px',
                      background: preset.coverHex,
                      color: preset.coverInk,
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
                )}
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                data-testid="preview3d-webgl-canvas"
                style={{ width: '100%', height: '100%', display: 'block', cursor: 'grab' }}
              />
            )}
          </div>

          <div className="studio-toolbar preview3d-toolbar">
            <div className="studio-toolbar__group">
              {presentationMode === 'open-spread' ? (
                <>
                  <Button
                    size="sm"
                    disabled={currentSpread <= 0}
                    onClick={() => handleTurnSpread(-1)}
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
                    onClick={() => handleTurnSpread(1)}
                    data-testid="preview3d-next-spread-btn"
                  >
                    Next Spread →
                  </Button>
                </>
              ) : (
                <span data-testid="preview3d-spread-indicator" style={{ fontSize: '0.875rem' }}>
                  Drag to orbit front cover, spine &amp; back cover
                </span>
              )}
            </div>

            <div className="studio-toolbar__group">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => applyCameraPreset('hero')}
                data-testid="preview3d-camera-hero"
              >
                Hero 3/4
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => applyCameraPreset('top-down')}
                data-testid="preview3d-camera-top"
              >
                Top-Down
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => applyCameraPreset('spine-angle')}
                data-testid="preview3d-camera-spine"
              >
                Spine
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => applyCameraPreset('cover-straight')}
                data-testid="preview3d-camera-front"
              >
                Front
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (cameraRef.current && controlsRef.current) {
                    if (presentationMode === 'closed-standing') {
                      cameraRef.current.position.copy(CAMERA_CLOSED_POSITION);
                    } else {
                      cameraRef.current.position.copy(CAMERA_OPEN_POSITION);
                    }
                    controlsRef.current.target.set(0, 0, 0);
                    controlsRef.current.update();
                  }
                }}
              >
                <RotateCcw size={13} style={{ marginRight: 4 }} />
                Reset Camera
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
