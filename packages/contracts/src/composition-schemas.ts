import { z } from 'zod';

// ============================================================================
// Composition Studio Contracts (M6 / ADR-008 / Hybrid DOM/SVG Canvas)
// ============================================================================

export const CompositionFrameTypeSchema = z.enum(['text', 'image', 'shape', 'caption']);
export type CompositionFrameType = z.infer<typeof CompositionFrameTypeSchema>;

export const CompositionFrameFontFamilySchema = z.enum(['serif', 'sans', 'mono']);
export type CompositionFrameFontFamily = z.infer<typeof CompositionFrameFontFamilySchema>;

export const CompositionFrameTextAlignSchema = z.enum(['left', 'center', 'right', 'justify']);
export type CompositionFrameTextAlign = z.infer<typeof CompositionFrameTextAlignSchema>;

export const CompositionFrameImageFitSchema = z.enum(['cover', 'contain', 'fill']);
export type CompositionFrameImageFit = z.infer<typeof CompositionFrameImageFitSchema>;

export const CompositionFrameSchema = z.object({
  id: z.string().min(1),
  pageId: z.string().min(1),
  frameType: CompositionFrameTypeSchema,
  xMm: z.number().min(-20).max(500),
  yMm: z.number().min(-20).max(500),
  widthMm: z.number().min(5).max(500),
  heightMm: z.number().min(5).max(500),
  zIndex: z.number().int().min(0).max(10000),
  locked: z.boolean().default(false),
  visible: z.boolean().default(true),
  columns: z.number().int().min(1).max(6).default(1),
  textContent: z.string().max(12000).nullable(),
  assetId: z.string().max(128).nullable(),
  fillColor: z.string().max(64).nullable(),
  strokeColor: z.string().max(64).nullable(),
  fontSizePt: z.number().min(6).max(96).default(11),
  fontFamily: CompositionFrameFontFamilySchema.default('serif'),
  textAlign: CompositionFrameTextAlignSchema.default('left'),
  opacity: z.number().min(0).max(1).default(1),
  rotationDeg: z.number().min(-180).max(180).default(0),
  imageFit: CompositionFrameImageFitSchema.default('cover'),
  linkedNextFrameId: z.string().max(128).nullable().default(null),
});
export type CompositionFrame = z.infer<typeof CompositionFrameSchema>;

export const CompositionPageSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  editionProfileId: z.string().max(128).nullable(),
  pageNumber: z.number().int().positive(),
  masterName: z.string().min(1).max(80),
  widthMm: z.number().min(50).max(600),
  heightMm: z.number().min(50).max(600),
  marginTopMm: z.number().min(0).max(100),
  marginBottomMm: z.number().min(0).max(100),
  marginInsideMm: z.number().min(0).max(100),
  marginOutsideMm: z.number().min(0).max(100),
  bleedMm: z.number().min(0).max(20).default(3),
  frames: z.array(CompositionFrameSchema),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CompositionPage = z.infer<typeof CompositionPageSchema>;

export const CompositionPreflightIssueSchema = z.object({
  severity: z.enum(['error', 'warning']),
  code: z.enum([
    'OUT_OF_BOUNDS',
    'OUTSIDE_MARGINS',
    'FRAME_OVERLAP',
    'TEXT_OVERFLOW',
    'ASSET_MISSING',
  ]),
  pageId: z.string(),
  pageNumber: z.number().int().positive(),
  frameId: z.string().optional(),
  message: z.string(),
});
export type CompositionPreflightIssue = z.infer<typeof CompositionPreflightIssueSchema>;

export const CompositionPreflightReportSchema = z.object({
  checkedAt: z.string().datetime(),
  ok: z.boolean(),
  pageCount: z.number().int().nonnegative(),
  frameCount: z.number().int().nonnegative(),
  issues: z.array(CompositionPreflightIssueSchema),
});
export type CompositionPreflightReport = z.infer<typeof CompositionPreflightReportSchema>;

export const CompositionFrameInputSchema = z
  .object({
    id: z.string().min(1).max(128).optional(),
    frameType: CompositionFrameTypeSchema,
    xMm: z.number().min(-20).max(500),
    yMm: z.number().min(-20).max(500),
    widthMm: z.number().min(5).max(500),
    heightMm: z.number().min(5).max(500),
    zIndex: z.number().int().min(0).max(10000).default(0),
    locked: z.boolean().default(false),
    visible: z.boolean().default(true),
    columns: z.number().int().min(1).max(6).default(1),
    textContent: z.string().max(12000).nullable().optional(),
    assetId: z.string().trim().max(128).nullable().optional(),
    fillColor: z.string().trim().max(64).nullable().optional(),
    strokeColor: z.string().trim().max(64).nullable().optional(),
    fontSizePt: z.number().min(6).max(96).default(11),
    fontFamily: CompositionFrameFontFamilySchema.default('serif'),
    textAlign: CompositionFrameTextAlignSchema.default('left'),
    opacity: z.number().min(0).max(1).default(1),
    rotationDeg: z.number().min(-180).max(180).default(0),
    imageFit: CompositionFrameImageFitSchema.default('cover'),
    linkedNextFrameId: z.string().trim().max(128).nullable().optional(),
  })
  .strict();

export const CompositionMasterFrameSchema = z.object({
  frameType: CompositionFrameTypeSchema,
  xMm: z.number().min(-20).max(500),
  yMm: z.number().min(-20).max(500),
  widthMm: z.number().min(5).max(500),
  heightMm: z.number().min(5).max(500),
  zIndex: z.number().int().min(0).max(10000).default(0),
  columns: z.number().int().min(1).max(6).default(1),
  textContent: z.string().max(12000).nullable().optional(),
  assetId: z.string().max(128).nullable().optional(),
  fillColor: z.string().max(64).nullable().optional(),
  strokeColor: z.string().max(64).nullable().optional(),
  fontSizePt: z.number().min(6).max(96).default(11),
  fontFamily: CompositionFrameFontFamilySchema.default('serif'),
  textAlign: CompositionFrameTextAlignSchema.default('left'),
  opacity: z.number().min(0).max(1).default(1),
  rotationDeg: z.number().min(-180).max(180).default(0),
  imageFit: CompositionFrameImageFitSchema.default('cover'),
  linkedNextFrameId: z.string().max(128).nullable().optional(),
});
export type CompositionMasterFrame = z.infer<typeof CompositionMasterFrameSchema>;

export const CompositionMasterPageSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(80),
  description: z.string().max(300).default(''),
  builtIn: z.boolean().default(false),
  widthMm: z.number().min(50).max(600),
  heightMm: z.number().min(50).max(600),
  marginTopMm: z.number().min(0).max(100),
  marginBottomMm: z.number().min(0).max(100),
  marginInsideMm: z.number().min(0).max(100),
  marginOutsideMm: z.number().min(0).max(100),
  bleedMm: z.number().min(0).max(20).default(3),
  frames: z.array(CompositionMasterFrameSchema),
});
export type CompositionMasterPage = z.infer<typeof CompositionMasterPageSchema>;

export const CompositionListPagesPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const CompositionCreatePagePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    editionProfileId: z.string().trim().max(128).nullable().optional(),
    masterName: z.string().trim().min(1).max(80).default('standard'),
    widthMm: z.number().min(50).max(600).default(152.4),
    heightMm: z.number().min(50).max(600).default(228.6),
    marginTopMm: z.number().min(0).max(100).default(20),
    marginBottomMm: z.number().min(0).max(100).default(20),
    marginInsideMm: z.number().min(0).max(100).default(22),
    marginOutsideMm: z.number().min(0).max(100).default(18),
    bleedMm: z.number().min(0).max(20).default(3),
  })
  .strict();

export const CompositionUpdatePagePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    pageId: z.string().min(1).max(128),
    masterName: z.string().trim().min(1).max(80).optional(),
    pageNumber: z.number().int().positive().optional(),
    widthMm: z.number().min(50).max(600).optional(),
    heightMm: z.number().min(50).max(600).optional(),
    marginTopMm: z.number().min(0).max(100).optional(),
    marginBottomMm: z.number().min(0).max(100).optional(),
    marginInsideMm: z.number().min(0).max(100).optional(),
    marginOutsideMm: z.number().min(0).max(100).optional(),
    bleedMm: z.number().min(0).max(20).optional(),
  })
  .strict();

export const CompositionDeletePagePayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    pageId: z.string().min(1).max(128),
  })
  .strict();

export const CompositionSaveFramesPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    pageId: z.string().min(1).max(128),
    frames: z.array(CompositionFrameInputSchema).max(200),
  })
  .strict();

export const CompositionPreflightPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const CompositionExportPdfPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    outputPath: z.string().min(1).max(2048).optional(),
  })
  .strict();

export const CompositionListMastersPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
  })
  .strict();

export const CompositionSaveMasterPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    sourcePageId: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(300).optional(),
  })
  .strict();

export const CompositionApplyMasterPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    pageId: z.string().min(1).max(128),
    masterId: z.string().min(1).max(128),
    applyDimensions: z.boolean().default(false),
  })
  .strict();

export const CompositionDeleteMasterPayloadSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    masterId: z.string().min(1).max(128),
  })
  .strict();
