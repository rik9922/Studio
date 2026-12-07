import type {
  CompositionFrame,
  CompositionMasterPage,
  CompositionPage,
  CompositionPreflightIssue,
  CompositionPreflightReport,
} from '@ucs/contracts';

export const BUILTIN_COMPOSITION_MASTERS: ReadonlyArray<CompositionMasterPage> = [
  {
    id: 'master:standard',
    name: 'standard',
    description: 'Single-column body text frame inside safe margins',
    builtIn: true,
    widthMm: 152.4,
    heightMm: 228.6,
    marginTopMm: 20,
    marginBottomMm: 20,
    marginInsideMm: 22,
    marginOutsideMm: 18,
    bleedMm: 3,
    frames: [
      {
        frameType: 'text',
        xMm: 22,
        yMm: 20,
        widthMm: 112.4,
        heightMm: 188.6,
        zIndex: 0,
        columns: 1,
        textContent: 'Body text frame ready for manuscript prose.',
        assetId: null,
        fillColor: null,
        strokeColor: null,
        fontSizePt: 11,
        fontFamily: 'serif',
        textAlign: 'justify',
        opacity: 1,
        rotationDeg: 0,
        imageFit: 'cover',
      },
    ],
  },
  {
    id: 'master:title',
    name: 'title',
    description: 'Centered title block with subtitle rule and author imprint',
    builtIn: true,
    widthMm: 152.4,
    heightMm: 228.6,
    marginTopMm: 20,
    marginBottomMm: 20,
    marginInsideMm: 22,
    marginOutsideMm: 18,
    bleedMm: 3,
    frames: [
      {
        frameType: 'text',
        xMm: 22,
        yMm: 48,
        widthMm: 112.4,
        heightMm: 36,
        zIndex: 0,
        columns: 1,
        textContent: 'Book Title & Edition Subtitle',
        assetId: null,
        fillColor: null,
        strokeColor: null,
        fontSizePt: 24,
        fontFamily: 'serif',
        textAlign: 'center',
        opacity: 1,
        rotationDeg: 0,
        imageFit: 'cover',
      },
      {
        frameType: 'shape',
        xMm: 52,
        yMm: 90,
        widthMm: 48,
        heightMm: 1.5,
        zIndex: 1,
        columns: 1,
        textContent: null,
        assetId: null,
        fillColor: '#C2822A',
        strokeColor: null,
        fontSizePt: 11,
        fontFamily: 'serif',
        textAlign: 'left',
        opacity: 0.85,
        rotationDeg: 0,
        imageFit: 'cover',
      },
      {
        frameType: 'caption',
        xMm: 22,
        yMm: 175,
        widthMm: 112.4,
        heightMm: 18,
        zIndex: 2,
        columns: 1,
        textContent: 'Author Name · Universal Press',
        assetId: null,
        fillColor: null,
        strokeColor: null,
        fontSizePt: 11,
        fontFamily: 'sans',
        textAlign: 'center',
        opacity: 0.85,
        rotationDeg: 0,
        imageFit: 'cover',
      },
    ],
  },
  {
    id: 'master:two-column',
    name: 'two-column',
    description: 'Editorial two-column spread layout with header banner',
    builtIn: true,
    widthMm: 152.4,
    heightMm: 228.6,
    marginTopMm: 20,
    marginBottomMm: 20,
    marginInsideMm: 22,
    marginOutsideMm: 18,
    bleedMm: 3,
    frames: [
      {
        frameType: 'text',
        xMm: 22,
        yMm: 20,
        widthMm: 112.4,
        heightMm: 188.6,
        zIndex: 0,
        columns: 2,
        textContent: 'Two-column composition spread ready for structured editorial text blocks.',
        assetId: null,
        fillColor: null,
        strokeColor: null,
        fontSizePt: 10.5,
        fontFamily: 'serif',
        textAlign: 'justify',
        opacity: 1,
        rotationDeg: 0,
        imageFit: 'cover',
      },
    ],
  },
  {
    id: 'master:chapter-opener',
    name: 'chapter-opener',
    description: 'Chapter drop-title, decorative rule, and opening body frame',
    builtIn: true,
    widthMm: 152.4,
    heightMm: 228.6,
    marginTopMm: 20,
    marginBottomMm: 20,
    marginInsideMm: 22,
    marginOutsideMm: 18,
    bleedMm: 3,
    frames: [
      {
        frameType: 'text',
        xMm: 22,
        yMm: 34,
        widthMm: 112.4,
        heightMm: 26,
        zIndex: 0,
        columns: 1,
        textContent: 'CHAPTER ONE\nThe Opening Passage',
        assetId: null,
        fillColor: null,
        strokeColor: null,
        fontSizePt: 18,
        fontFamily: 'serif',
        textAlign: 'center',
        opacity: 1,
        rotationDeg: 0,
        imageFit: 'cover',
      },
      {
        frameType: 'shape',
        xMm: 62,
        yMm: 66,
        widthMm: 28,
        heightMm: 1,
        zIndex: 1,
        columns: 1,
        textContent: null,
        assetId: null,
        fillColor: '#94A3B8',
        strokeColor: null,
        fontSizePt: 11,
        fontFamily: 'serif',
        textAlign: 'left',
        opacity: 0.7,
        rotationDeg: 0,
        imageFit: 'cover',
      },
      {
        frameType: 'text',
        xMm: 22,
        yMm: 78,
        widthMm: 112.4,
        heightMm: 130,
        zIndex: 2,
        columns: 1,
        textContent: 'Opening chapter prose begins cleanly below the drop-title.',
        assetId: null,
        fillColor: null,
        strokeColor: null,
        fontSizePt: 11,
        fontFamily: 'serif',
        textAlign: 'justify',
        opacity: 1,
        rotationDeg: 0,
        imageFit: 'cover',
      },
    ],
  },
  {
    id: 'master:full-bleed',
    name: 'full-bleed',
    description: 'Edge-to-edge full-bleed image plate with caption bar',
    builtIn: true,
    widthMm: 152.4,
    heightMm: 228.6,
    marginTopMm: 20,
    marginBottomMm: 20,
    marginInsideMm: 22,
    marginOutsideMm: 18,
    bleedMm: 3,
    frames: [
      {
        frameType: 'image',
        xMm: -3,
        yMm: -3,
        widthMm: 158.4,
        heightMm: 234.6,
        zIndex: 0,
        columns: 1,
        textContent: null,
        assetId: null,
        fillColor: '#E5E7EB',
        strokeColor: null,
        fontSizePt: 11,
        fontFamily: 'sans',
        textAlign: 'left',
        opacity: 1,
        rotationDeg: 0,
        imageFit: 'cover',
      },
    ],
  },
];

/**
 * Pure domain helpers for Composition Studio (M6 / ADR-008):
 * Grid snapping, geometric overlap collision, margin/bleed bounds checking, and text-overflow estimation.
 */
export interface SmartSnapGuide {
  orientation: 'vertical' | 'horizontal';
  positionMm: number;
}

export function snapMmToGrid(valueMm: number, gridStepMm: number): number {
  if (!Number.isFinite(gridStepMm) || gridStepMm <= 0) {
    return Math.round(valueMm * 100) / 100;
  }
  const snapped = Math.round(valueMm / gridStepMm) * gridStepMm;
  return Math.round(snapped * 100) / 100;
}

export function computeSmartSnapGuides(
  moving: { xMm: number; yMm: number; widthMm: number; heightMm: number },
  siblings: ReadonlyArray<{
    id: string;
    xMm: number;
    yMm: number;
    widthMm: number;
    heightMm: number;
  }>,
  pageWidthMm: number,
  pageHeightMm: number,
  thresholdMm = 2.5,
): { xMm: number; yMm: number; guides: SmartSnapGuide[] } {
  const xTargets: number[] = [pageWidthMm / 2];
  const yTargets: number[] = [pageHeightMm / 2];
  for (const sib of siblings) {
    xTargets.push(sib.xMm, sib.xMm + sib.widthMm / 2, sib.xMm + sib.widthMm);
    yTargets.push(sib.yMm, sib.yMm + sib.heightMm / 2, sib.yMm + sib.heightMm);
  }

  let bestX = moving.xMm;
  let bestXDist = thresholdMm + 0.001;
  let snappedXLine: number | null = null;
  const movingXEdges = [
    { offset: 0, val: moving.xMm },
    { offset: moving.widthMm / 2, val: moving.xMm + moving.widthMm / 2 },
    { offset: moving.widthMm, val: moving.xMm + moving.widthMm },
  ];
  for (const edge of movingXEdges) {
    for (const target of xTargets) {
      const dist = Math.abs(edge.val - target);
      if (dist < bestXDist) {
        bestXDist = dist;
        bestX = Math.round((target - edge.offset) * 100) / 100;
        snappedXLine = target;
      }
    }
  }

  let bestY = moving.yMm;
  let bestYDist = thresholdMm + 0.001;
  let snappedYLine: number | null = null;
  const movingYEdges = [
    { offset: 0, val: moving.yMm },
    { offset: moving.heightMm / 2, val: moving.yMm + moving.heightMm / 2 },
    { offset: moving.heightMm, val: moving.yMm + moving.heightMm },
  ];
  for (const edge of movingYEdges) {
    for (const target of yTargets) {
      const dist = Math.abs(edge.val - target);
      if (dist < bestYDist) {
        bestYDist = dist;
        bestY = Math.round((target - edge.offset) * 100) / 100;
        snappedYLine = target;
      }
    }
  }

  const guides: SmartSnapGuide[] = [];
  if (snappedXLine !== null) {
    guides.push({ orientation: 'vertical', positionMm: Math.round(snappedXLine * 100) / 100 });
  }
  if (snappedYLine !== null) {
    guides.push({ orientation: 'horizontal', positionMm: Math.round(snappedYLine * 100) / 100 });
  }
  return { xMm: bestX, yMm: bestY, guides };
}

function framesOverlap(a: CompositionFrame, b: CompositionFrame): boolean {
  const ax2 = a.xMm + a.widthMm;
  const ay2 = a.yMm + a.heightMm;
  const bx2 = b.xMm + b.widthMm;
  const by2 = b.yMm + b.heightMm;
  return a.xMm < bx2 && ax2 > b.xMm && a.yMm < by2 && ay2 > b.yMm;
}

export function estimateTextCapacityChars(frame: CompositionFrame): number {
  const fontPt = frame.fontSizePt > 0 ? frame.fontSizePt : 11;
  // Approximate conversion: 1 pt = 0.3528 mm; avg char width ~0.55 em; line height ~1.35 em
  const charWidthMm = Math.max(1.2, fontPt * 0.3528 * 0.55);
  const lineHeightMm = Math.max(2.5, fontPt * 0.3528 * 1.35);
  const cols = Math.max(1, frame.columns || 1);
  const effectiveWidthMm = Math.max(4, frame.widthMm - (cols - 1) * 4);
  const charsPerLine = Math.max(4, Math.floor(effectiveWidthMm / charWidthMm));
  const lines = Math.max(1, Math.floor(frame.heightMm / lineHeightMm));
  return charsPerLine * lines;
}

export interface LinkedTextFlowResult {
  displayedTextByFrameId: Map<string, string>;
  overflowingFrameIds: Set<string>;
  incomingLinkFromId: Map<string, string>;
}

/**
 * Computes text distribution across linked composition text frames (`linkedNextFrameId`),
 * flowing excess text from predecessor frames into successors without altering underlying model data.
 */
export function computeLinkedTextFlows(pages: readonly CompositionPage[]): LinkedTextFlowResult {
  const allFrames = new Map<string, CompositionFrame>();
  const incomingLinkFromId = new Map<string, string>();
  for (const page of pages) {
    for (const frame of page.frames) {
      allFrames.set(frame.id, frame);
    }
  }
  for (const frame of allFrames.values()) {
    if (
      (frame.frameType === 'text' || frame.frameType === 'caption') &&
      frame.linkedNextFrameId &&
      allFrames.has(frame.linkedNextFrameId) &&
      frame.linkedNextFrameId !== frame.id
    ) {
      incomingLinkFromId.set(frame.linkedNextFrameId, frame.id);
    }
  }

  const displayedTextByFrameId = new Map<string, string>();
  const overflowingFrameIds = new Set<string>();
  const visited = new Set<string>();

  for (const frame of allFrames.values()) {
    if (frame.frameType !== 'text' && frame.frameType !== 'caption') continue;
    // Start only from head frames of a chain (or standalone frames)
    if (incomingLinkFromId.has(frame.id) || visited.has(frame.id)) continue;

    let remainingText = frame.textContent ?? '';
    let current: CompositionFrame | undefined = frame;
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      const nextId: string | null = current.linkedNextFrameId ?? null;
      const nextFrame: CompositionFrame | undefined =
        nextId && nextId !== current.id ? allFrames.get(nextId) : undefined;
      const cap = estimateTextCapacityChars(current);

      if (!nextFrame) {
        displayedTextByFrameId.set(current.id, remainingText);
        if (remainingText.length > cap) {
          overflowingFrameIds.add(current.id);
        }
        break;
      }

      if (remainingText.length <= cap) {
        displayedTextByFrameId.set(current.id, remainingText);
        remainingText = '';
      } else {
        // Split cleanly near a whitespace boundary where available
        let splitAt = cap;
        const lastSpace = remainingText.lastIndexOf(' ', cap);
        if (lastSpace > cap * 0.55) {
          splitAt = lastSpace + 1;
        }
        displayedTextByFrameId.set(current.id, remainingText.slice(0, splitAt));
        remainingText = remainingText.slice(splitAt).trimStart();
      }

      // If successor already had its own text when linked, append it once
      if (nextFrame.textContent && nextFrame.textContent.trim().length > 0 && !remainingText) {
        remainingText = nextFrame.textContent;
      }
      current = nextFrame;
    }
  }

  // Fallback for any disconnected/cyclic frames
  for (const frame of allFrames.values()) {
    if (
      (frame.frameType === 'text' || frame.frameType === 'caption') &&
      !displayedTextByFrameId.has(frame.id)
    ) {
      const txt = frame.textContent ?? '';
      displayedTextByFrameId.set(frame.id, txt);
      if (txt.length > estimateTextCapacityChars(frame)) {
        overflowingFrameIds.add(frame.id);
      }
    }
  }

  return { displayedTextByFrameId, overflowingFrameIds, incomingLinkFromId };
}

export function evaluateCompositionPreflight(
  pages: readonly CompositionPage[],
  validAssetIds: ReadonlySet<string>,
  nowIso: string = new Date().toISOString(),
): CompositionPreflightReport {
  const issues: CompositionPreflightIssue[] = [];
  let frameCount = 0;
  const flows = computeLinkedTextFlows(pages);

  for (const page of pages) {
    const visibleFrames = page.frames.filter((f) => f.visible);
    frameCount += page.frames.length;

    const minX = -page.bleedMm;
    const minY = -page.bleedMm;
    const maxX = page.widthMm + page.bleedMm;
    const maxY = page.heightMm + page.bleedMm;

    const safeLeft = page.pageNumber % 2 === 1 ? page.marginInsideMm : page.marginOutsideMm;
    const safeRight =
      page.widthMm - (page.pageNumber % 2 === 1 ? page.marginOutsideMm : page.marginInsideMm);
    const safeTop = page.marginTopMm;
    const safeBottom = page.heightMm - page.marginBottomMm;

    const isFullBleedPage = page.masterName === 'full-bleed';

    for (const frame of visibleFrames) {
      const fx2 = frame.xMm + frame.widthMm;
      const fy2 = frame.yMm + frame.heightMm;
      const isFullBleedFrame =
        isFullBleedPage ||
        (frame.frameType === 'image' &&
          frame.xMm <= 0 &&
          frame.yMm <= 0 &&
          fx2 >= page.widthMm &&
          fy2 >= page.heightMm);

      if (frame.xMm < minX || frame.yMm < minY || fx2 > maxX || fy2 > maxY) {
        issues.push({
          severity: 'error',
          code: 'OUT_OF_BOUNDS',
          pageId: page.id,
          pageNumber: page.pageNumber,
          frameId: frame.id,
          message: `Page ${page.pageNumber}: ${frame.frameType} frame extends outside trim + bleed area.`,
        });
      } else if (
        frame.frameType !== 'shape' &&
        !isFullBleedFrame &&
        (frame.xMm < safeLeft - 0.1 ||
          frame.yMm < safeTop - 0.1 ||
          fx2 > safeRight + 0.1 ||
          fy2 > safeBottom + 0.1)
      ) {
        issues.push({
          severity: 'warning',
          code: 'OUTSIDE_MARGINS',
          pageId: page.id,
          pageNumber: page.pageNumber,
          frameId: frame.id,
          message: `Page ${page.pageNumber}: ${frame.frameType} frame crosses the safe margin guides.`,
        });
      }

      if (frame.frameType === 'image' && (!frame.assetId || !validAssetIds.has(frame.assetId))) {
        issues.push({
          severity: 'error',
          code: 'ASSET_MISSING',
          pageId: page.id,
          pageNumber: page.pageNumber,
          frameId: frame.id,
          message: `Page ${page.pageNumber}: image frame is missing or references an unavailable asset.`,
        });
      }

      if (
        (frame.frameType === 'text' || frame.frameType === 'caption') &&
        flows.overflowingFrameIds.has(frame.id)
      ) {
        const overflowLen = (flows.displayedTextByFrameId.get(frame.id) ?? frame.textContent ?? '')
          .length;
        issues.push({
          severity: 'warning',
          code: 'TEXT_OVERFLOW',
          pageId: page.id,
          pageNumber: page.pageNumber,
          frameId: frame.id,
          message: `Page ${page.pageNumber}: ${frame.frameType} frame text (${overflowLen} chars) overflows its frame box${frame.linkedNextFrameId ? '' : ' (link a next frame or resize)'}.`,
        });
      }
    }

    // Check overlaps among non-shape content frames
    const contentFrames = visibleFrames.filter((f) => f.frameType !== 'shape');
    for (let i = 0; i < contentFrames.length; i += 1) {
      for (let j = i + 1; j < contentFrames.length; j += 1) {
        const a = contentFrames[i]!;
        const b = contentFrames[j]!;
        if (framesOverlap(a, b)) {
          issues.push({
            severity: 'warning',
            code: 'FRAME_OVERLAP',
            pageId: page.id,
            pageNumber: page.pageNumber,
            frameId: a.id,
            message: `Page ${page.pageNumber}: ${a.frameType} frame overlaps another ${b.frameType} frame.`,
          });
        }
      }
    }
  }

  return {
    checkedAt: nowIso,
    ok: !issues.some((i) => i.severity === 'error'),
    pageCount: pages.length,
    frameCount,
    issues,
  };
}
