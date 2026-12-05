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
import { Camera, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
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

function drawCoverCanvas(params: {
  title: string;
  subtitle?: string;
  author?: string;
  editionName: string;
  bgColor: string;
  inkColor: string;
}): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 768;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = params.bgColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = params.inkColor;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);
  ctx.globalAlpha = 1;

  ctx.fillStyle = params.inkColor;
  ctx.font = '600 18px sans-serif';
  ctx.fillText(params.editionName.toUpperCase().slice(0, 32), 54, 86);

  ctx.font = 'bold 40px Georgia, serif';
  const words = params.title.split(/\s+/);
  let line = '';
  let y = 210;
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width > canvas.width - 108 && line) {
      ctx.fillText(line, 54, y);
      y += 48;
      line = w;
    } else {
      line = candidate;
    }
  }
  if (line) ctx.fillText(line, 54, y);

  if (params.subtitle) {
    ctx.globalAlpha = 0.82;
    ctx.font = 'italic 22px Georgia, serif';
    ctx.fillText(params.subtitle.slice(0, 44), 54, y + 44);
    ctx.globalAlpha = 1;
  }

  ctx.font = '600 24px Georgia, serif';
  ctx.fillText((params.author ?? 'Universal Creative Studio').slice(0, 36), 54, canvas.height - 74);
  return canvas;
}

function drawPageCanvas(params: {
  title: string;
  bodyText: string;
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

  ctx.fillStyle = '#6b7280';
  ctx.font = '18px Georgia, serif';
  ctx.fillText(params.title.slice(0, 38), 44, 52);

  ctx.fillStyle = '#1c1917';
  ctx.font = '21px Georgia, serif';
  const words = params.bodyText.split(/\s+/);
  let line = '';
  let y = 104;
  const maxWidth = canvas.width - 88;
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      ctx.fillText(line, 44, y);
      y += 30;
      line = word;
      if (y > canvas.height - 72) break;
    } else {
      line = candidate;
    }
  }
  if (line && y <= canvas.height - 72) {
    ctx.fillText(line, 44, y);
  }

  ctx.fillStyle = '#78716c';
  ctx.font = '18px Georgia, serif';
  ctx.fillText(`p. ${params.pageNumber}`, canvas.width / 2 - 22, canvas.height - 32);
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
    const norm = (x + width / 2) / width; // 0 at left -> 1 at right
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
  onReturnTo2DProof,
}: Preview3DViewProps): React.ReactElement {
  const [selectedDocId, setSelectedDocId] = useState(documents[0]?.id ?? '');
  const [profiles, setProfiles] = useState<EditionProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [docContent, setDocContent] = useState<DocumentContentResult | null>(null);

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
  const coverMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const ambientLightRef = useRef<THREE.AmbientLight | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);

  const textureCacheRef = useRef<
    Map<number, { left: THREE.CanvasTexture; right: THREE.CanvasTexture }>
  >(new Map());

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
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to load 3D preview source.',
      });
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

  // Bounded 6-spread GPU texture management with explicit Three.js .dispose()
  const syncSpreadTextures = useCallback(
    (spreadIdx: number) => {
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
            bodyText: textPages[leftPageNum - 1] ?? '',
            pageNumber: leftPageNum,
          });
          const rightCanvas = drawPageCanvas({
            title: docContent?.title ?? manifest.title,
            bodyText: textPages[rightPageNum - 1] ?? '',
            pageNumber: rightPageNum,
          });
          const leftTex = new THREE.CanvasTexture(leftCanvas);
          const rightTex = new THREE.CanvasTexture(rightCanvas);
          leftTex.colorSpace = THREE.SRGBColorSpace;
          rightTex.colorSpace = THREE.SRGBColorSpace;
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
    [geometry.totalSpreads, manifest.title, docContent?.title, textPages],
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
      });
    } catch {
      setWebglReady(false);
      return;
    }

    setWebglReady(true);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;

    const width = canvas.clientWidth || 720;
    const height = canvas.clientHeight || 420;
    renderer.setSize(width, height, false);

    const preset = LIGHTING_PRESETS[lighting];
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(preset.bgHex);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 2.2, 4.6);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.minDistance = 2.2;
    controls.maxDistance = 9;
    controls.maxPolarAngle = Math.PI * 0.48;
    controlsRef.current = controls;

    const ambient = new THREE.AmbientLight(0xffffff, preset.ambientIntensity);
    scene.add(ambient);
    ambientLightRef.current = ambient;

    const keyLight = new THREE.DirectionalLight(preset.keyHex, preset.keyIntensity);
    keyLight.position.set(3.2, 5.4, 3.8);
    keyLight.castShadow = true;
    scene.add(keyLight);
    keyLightRef.current = keyLight;

    const pageW = geometry.pageBlockWidthMm / 100;
    const pageH = geometry.pageBlockHeightMm / 100;
    const spineW = geometry.spineWidthMm / 100;
    const blockThickness = Math.max(0.08, Math.min(0.45, spineW));

    const bookGroup = new THREE.Group();
    scene.add(bookGroup);

    // Desk shadow plane
    const stageGeom = new THREE.PlaneGeometry(14, 14);
    const stageMat = new THREE.ShadowMaterial({ opacity: 0.18 });
    const stage = new THREE.Mesh(stageGeom, stageMat);
    stage.rotation.x = -Math.PI / 2;
    stage.position.y = -blockThickness / 2 - 0.04;
    stage.receiveShadow = true;
    scene.add(stage);

    // Hardcover backing board & spine
    const coverCanvas = drawCoverCanvas({
      title: manifest.title,
      subtitle: manifest.subtitle,
      author: manifest.author,
      editionName: activeProfile?.name ?? 'Edition',
      bgColor: preset.coverHex,
      inkColor: preset.coverInk,
    });
    const coverTex = new THREE.CanvasTexture(coverCanvas);
    coverTex.colorSpace = THREE.SRGBColorSpace;
    const coverMat = new THREE.MeshStandardMaterial({
      map: coverTex,
      roughness: 0.55,
      metalness: 0.08,
    });
    coverMatRef.current = coverMat;

    const coverBoardGeom = new THREE.BoxGeometry(pageW * 2 + spineW + 0.08, 0.03, pageH + 0.08);
    const coverBoard = new THREE.Mesh(coverBoardGeom, coverMat);
    coverBoard.position.y = -blockThickness / 2 - 0.015;
    coverBoard.castShadow = true;
    bookGroup.add(coverBoard);

    // Solid page blocks (left + right half)
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.85 });
    const halfBlockGeom = new THREE.BoxGeometry(pageW, blockThickness, pageH);
    const leftBlock = new THREE.Mesh(halfBlockGeom, paperMat);
    leftBlock.position.set(-pageW / 2 - spineW * 0.25, 0, 0);
    leftBlock.castShadow = true;
    bookGroup.add(leftBlock);

    const rightBlock = new THREE.Mesh(halfBlockGeom, paperMat);
    rightBlock.position.set(pageW / 2 + spineW * 0.25, 0, 0);
    rightBlock.castShadow = true;
    bookGroup.add(rightBlock);

    // Open curved spread leaves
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

    // Animated turning page pivoted at spine X=0
    const turnGeom = createCurvedPageGeometry(pageW, pageH, 0.06);
    turnGeom.translate(pageW / 2, 0, 0);
    const turnMat = new THREE.MeshStandardMaterial({
      color: 0xfdfbf7,
      roughness: 0.75,
      side: THREE.DoubleSide,
    });
    const turningLeaf = new THREE.Mesh(turnGeom, turnMat);
    turningLeaf.rotation.order = 'YXZ';
    turningLeaf.rotation.x = -Math.PI / 2;
    turningLeaf.position.set(0, blockThickness / 2 + 0.01, 0);
    turningLeaf.visible = false;
    bookGroup.add(turningLeaf);
    turningLeafRef.current = turningLeaf;

    syncSpreadTextures(currentSpread);

    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = clock.getDelta();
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
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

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
      stageGeom.dispose();
      stageMat.dispose();
      coverBoardGeom.dispose();
      coverTex.dispose();
      coverMat.dispose();
      halfBlockGeom.dispose();
      paperMat.dispose();
      leafGeom.dispose();
      leftLeafMat.dispose();
      rightLeafMat.dispose();
      turnGeom.dispose();
      turnMat.dispose();
      for (const pair of cacheMap.values()) {
        pair.left.dispose();
        pair.right.dispose();
      }
      cacheMap.clear();
      renderer.dispose();
      leftMatRef.current = null;
      rightMatRef.current = null;
      coverMatRef.current = null;
      turningLeafRef.current = null;
      controlsRef.current = null;
      cameraRef.current = null;
      sceneRef.current = null;
    };
  }, [
    reducedMotion,
    geometry.pageBlockWidthMm,
    geometry.pageBlockHeightMm,
    geometry.spineWidthMm,
    manifest.title,
    manifest.subtitle,
    manifest.author,
    activeProfile?.name,
  ]);

  // Update lighting live without tearing down scene
  useEffect(() => {
    const preset = LIGHTING_PRESETS[lighting];
    if (sceneRef.current) {
      sceneRef.current.background = new THREE.Color(preset.bgHex);
    }
    if (ambientLightRef.current) {
      ambientLightRef.current.intensity = preset.ambientIntensity;
    }
    if (keyLightRef.current) {
      keyLightRef.current.color = new THREE.Color(preset.keyHex);
      keyLightRef.current.intensity = preset.keyIntensity;
    }
    if (coverMatRef.current) {
      const nextCanvas = drawCoverCanvas({
        title: manifest.title,
        subtitle: manifest.subtitle,
        author: manifest.author,
        editionName: activeProfile?.name ?? 'Edition',
        bgColor: preset.coverHex,
        inkColor: preset.coverInk,
      });
      const oldTex = coverMatRef.current.map;
      const nextTex = new THREE.CanvasTexture(nextCanvas);
      nextTex.colorSpace = THREE.SRGBColorSpace;
      coverMatRef.current.map = nextTex;
      coverMatRef.current.needsUpdate = true;
      oldTex?.dispose();
    }
  }, [lighting, manifest.title, manifest.subtitle, manifest.author, activeProfile?.name]);

  // Sync bounded spread textures whenever spread/content changes
  useEffect(() => {
    syncSpreadTextures(currentSpread);
  }, [currentSpread, syncSpreadTextures]);

  const handleTurnSpread = (direction: -1 | 1) => {
    const next = Math.max(0, Math.min(geometry.totalSpreads - 1, currentSpread + direction));
    if (next === currentSpread) return;
    if (!reducedMotion) {
      turnAnimRef.current = { active: true, progress: 0, direction };
    }
    setCurrentSpread(next);
  };

  const handleExportMockupPng = async () => {
    setStatusMsg(null);
    let dataUrl: string;
    if (!reducedMotion && webglReady && canvasRef.current) {
      dataUrl = canvasRef.current.toDataURL('image/png');
    } else {
      const fallback = drawCoverCanvas({
        title: manifest.title,
        subtitle: manifest.subtitle,
        author: manifest.author,
        editionName: activeProfile?.name ?? 'Edition',
        bgColor: LIGHTING_PRESETS[lighting].coverHex,
        inkColor: LIGHTING_PRESETS[lighting].coverInk,
      });
      dataUrl = fallback.toDataURL('image/png');
    }

    try {
      const res = await invokeCommand('preview3d.saveMockup', {
        projectId,
        pngDataUrl: dataUrl,
      });
      setStatusMsg({
        tone: 'success',
        text: `Exported 3D promotional PNG (${res.byteSize} bytes) to ${res.outputPath}.`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to export 3D PNG mockup.',
      });
    }
  };

  const preset = LIGHTING_PRESETS[lighting];

  return (
    <div className="studio-stack" data-testid="preview3d-studio-view">
      <div className="studio-row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 className="studio-hero__title">3D Book Presentation (WebGL)</h1>
          <p className="studio-hero__lead">
            Hardware-accelerated Three.js physical book stage driven by edition trim, spine depth,
            curled page-turn animation, bounded GPU textures, and promotional PNG capture.
          </p>
        </div>
        <div className="studio-row">
          <Button
            onClick={() => void handleExportMockupPng()}
            data-testid="preview3d-export-png-btn"
          >
            <Camera size={14} strokeWidth={1.75} style={{ marginRight: 4 }} />
            Export 3D PNG
          </Button>
          <Button onClick={onReturnTo2DProof} data-testid="preview3d-return-2d-btn">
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
          <div className="studio-toolbar">
            <div className="studio-toolbar__group">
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

            <div className="studio-toolbar__group">
              <Badge tone="neutral">
                {geometry.coverWidthMm}×{geometry.coverHeightMm}mm · Spine {geometry.spineWidthMm}mm
              </Badge>
              <Badge tone="neutral">GPU Spreads: {cachedCount}/6</Badge>
            </div>
          </div>

          <div
            data-testid="preview3d-stage"
            style={{
              height: '440px',
              borderRadius: '12px',
              background: preset.cssBg,
              border: '1px solid var(--ucs-color-border)',
              overflow: 'hidden',
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {reducedMotion || !webglReady ? (
              <div
                className="studio-row"
                style={{ gap: '14px' }}
                data-testid="preview3d-reduced-motion"
              >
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
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                data-testid="preview3d-webgl-canvas"
                style={{ width: '100%', height: '100%', display: 'block', cursor: 'grab' }}
              />
            )}
          </div>

          <div className="studio-toolbar">
            <div className="studio-toolbar__group">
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
            </div>

            <div className="studio-toolbar__group">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (cameraRef.current && controlsRef.current) {
                    cameraRef.current.position.set(0, 2.2, 4.6);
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
