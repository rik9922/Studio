import type { TrimSizePreset } from '@ucs/contracts';

/**
 * Pure domain math for M9 3D Book Presentation (ADR-009):
 * Derives physical cover/spine/page-block dimensions from trim & page count,
 * and computes a strictly bounded sliding texture window for GPU memory hygiene.
 */
export const TRIM_MM_PRESETS: Record<TrimSizePreset, { widthMm: number; heightMm: number }> = {
  '6x9-trade': { widthMm: 152.4, heightMm: 228.6 },
  '5.5x8.5-digest': { widthMm: 139.7, heightMm: 215.9 },
  '8.5x11-letter': { widthMm: 215.9, heightMm: 279.4 },
  a5: { widthMm: 148, heightMm: 210 },
  a4: { widthMm: 210, heightMm: 297 },
};
export interface Book3DGeometryInput {
  widthMm: number;
  heightMm: number;
  pageCount: number;
  paperThicknessMm?: number;
}

export interface Book3DGeometry {
  coverWidthMm: number;
  coverHeightMm: number;
  spineWidthMm: number;
  pageBlockWidthMm: number;
  pageBlockHeightMm: number;
  aspectRatio: number;
  totalSpreads: number;
}

export function computeBook3DGeometry(input: Book3DGeometryInput): Book3DGeometry {
  const safeWidth = Math.max(50, Math.min(600, input.widthMm));
  const safeHeight = Math.max(50, Math.min(600, input.heightMm));
  const safePages = Math.max(2, Math.floor(input.pageCount));
  const sheetThickness = Math.max(0.05, Math.min(0.4, input.paperThicknessMm ?? 0.11));
  const leaves = Math.ceil(safePages / 2);
  const spineWidthMm = Math.round(Math.max(4, leaves * sheetThickness + 1.5) * 100) / 100;
  const overhangMm = 3;
  const coverWidthMm = Math.round((safeWidth + overhangMm) * 100) / 100;
  const coverHeightMm = Math.round((safeHeight + overhangMm * 2) * 100) / 100;

  return {
    coverWidthMm,
    coverHeightMm,
    spineWidthMm,
    pageBlockWidthMm: safeWidth,
    pageBlockHeightMm: safeHeight,
    aspectRatio: Math.round((safeWidth / safeHeight) * 1000) / 1000,
    totalSpreads: Math.max(1, Math.ceil(safePages / 2)),
  };
}

export function computeSlidingTextureWindow(
  currentSpread: number,
  totalSpreads: number,
  maxCached = 6,
): { keep: number[]; evict: number[] } {
  const safeTotal = Math.max(1, totalSpreads);
  const safeMax = Math.max(1, maxCached);
  const clampedCurrent = Math.max(0, Math.min(safeTotal - 1, currentSpread));
  const half = Math.floor(safeMax / 2);

  let start = Math.max(0, clampedCurrent - half);
  const end = Math.min(safeTotal - 1, start + safeMax - 1);
  if (end - start + 1 < safeMax) {
    start = Math.max(0, end - safeMax + 1);
  }

  const keepSet = new Set<number>();
  for (let i = start; i <= end; i += 1) {
    keepSet.add(i);
  }

  const evict: number[] = [];
  for (let i = 0; i < safeTotal; i += 1) {
    if (!keepSet.has(i)) evict.push(i);
  }

  return {
    keep: Array.from(keepSet).sort((a, b) => a - b),
    evict,
  };
}
