import React, { useCallback, useEffect, useState } from 'react';
import type {
  AssetRecord,
  DocumentOutlineItem,
  DocumentSummary,
  EditionProfile,
  EditionTarget,
  ExportJobRecord,
  ManuscriptDocument,
  ManuscriptNode,
  PreflightReport,
  ProjectManifest,
  TrimSizePreset,
} from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import { extractNodeText, extractOutline, sanitizeLinkHref } from '@ucs/domain';
import { BookOpen, Columns2, Smartphone, Tablet } from 'lucide-react';
import { invokeCommand } from '../ipc-client.js';

interface PublishStudioViewProps {
  projectId: string;
  manifest: ProjectManifest;
  documents: DocumentSummary[];
  readOnly: boolean;
}

const TRIM_LABELS: Record<TrimSizePreset, string> = {
  '6x9-trade': '6 × 9 in (Trade)',
  '5.5x8.5-digest': '5.5 × 8.5 in (Digest)',
  '8.5x11-letter': '8.5 × 11 in (Letter)',
  a5: 'A5 (148 × 210 mm)',
  a4: 'A4 (210 × 297 mm)',
};

function renderPreviewNode(
  node: ManuscriptNode,
  key: string,
  assetDataUrls: Record<string, string>,
  sceneBreakOrnament: 'asterism' | 'fleuron' | 'rule' | 'dots' = 'asterism',
): React.ReactNode {
  switch (node.type) {
    case 'text': {
      let el: React.ReactNode = node.text ?? '';
      for (const mark of node.marks ?? []) {
        if (mark.type === 'strong') el = <strong>{el}</strong>;
        else if (mark.type === 'em') el = <em>{el}</em>;
        else if (mark.type === 'code') el = <code>{el}</code>;
        else if (mark.type === 'underline') el = <u>{el}</u>;
        else if (mark.type === 'strike') el = <s>{el}</s>;
        else if (mark.type === 'link') {
          const safeHref = sanitizeLinkHref(mark.href);
          if (safeHref) {
            el = (
              <a
                href={safeHref}
                rel="noopener noreferrer"
                onClick={(e) => {
                  e.preventDefault();
                }}
              >
                {el}
              </a>
            );
          }
        }
      }
      return <React.Fragment key={key}>{el}</React.Fragment>;
    }
    case 'hardBreak':
      return <br key={key} />;
    case 'horizontalRule': {
      if (sceneBreakOrnament === 'rule') return <hr key={key} className="ucs-preview-scene-rule" />;
      const glyph =
        sceneBreakOrnament === 'fleuron' ? '❦' : sceneBreakOrnament === 'dots' ? '• • •' : '⁂';
      return (
        <div
          key={key}
          role="separator"
          style={{ textAlign: 'center', margin: '18px 0', letterSpacing: '0.2em', opacity: 0.75 }}
        >
          {glyph}
        </div>
      );
    }
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
      const children = (node.content ?? []).map((c, i) =>
        renderPreviewNode(c, `${key}-${i}`, assetDataUrls, sceneBreakOrnament),
      );
      if (level === 1) return <h1 key={key}>{children}</h1>;
      if (level === 2) return <h2 key={key}>{children}</h2>;
      if (level === 3) return <h3 key={key}>{children}</h3>;
      return <h4 key={key}>{children}</h4>;
    }
    case 'paragraph':
      return (
        <p key={key}>
          {(node.content ?? []).map((c, i) =>
            renderPreviewNode(c, `${key}-${i}`, assetDataUrls, sceneBreakOrnament),
          )}
        </p>
      );
    case 'blockquote':
      return (
        <blockquote key={key}>
          {(node.content ?? []).map((c, i) =>
            renderPreviewNode(c, `${key}-${i}`, assetDataUrls, sceneBreakOrnament),
          )}
        </blockquote>
      );
    case 'bulletList':
      return (
        <ul key={key}>
          {(node.content ?? []).map((c, i) =>
            renderPreviewNode(c, `${key}-${i}`, assetDataUrls, sceneBreakOrnament),
          )}
        </ul>
      );
    case 'orderedList':
      return (
        <ol key={key}>
          {(node.content ?? []).map((c, i) =>
            renderPreviewNode(c, `${key}-${i}`, assetDataUrls, sceneBreakOrnament),
          )}
        </ol>
      );
    case 'listItem':
      return (
        <li key={key}>
          {(node.content ?? []).map((c, i) =>
            renderPreviewNode(c, `${key}-${i}`, assetDataUrls, sceneBreakOrnament),
          )}
        </li>
      );
    case 'codeBlock':
      return (
        <pre key={key}>
          <code>{(node.content ?? []).map((c) => c.text ?? '').join('')}</code>
        </pre>
      );
    case 'table':
      return (
        <table key={key}>
          <tbody>
            {(node.content ?? []).map((c, i) =>
              renderPreviewNode(c, `${key}-${i}`, assetDataUrls, sceneBreakOrnament),
            )}
          </tbody>
        </table>
      );
    case 'tableRow':
      return (
        <tr key={key}>
          {(node.content ?? []).map((c, i) =>
            renderPreviewNode(c, `${key}-${i}`, assetDataUrls, sceneBreakOrnament),
          )}
        </tr>
      );
    case 'tableHeader':
      return (
        <th key={key}>
          {(node.content ?? []).map((c, i) =>
            renderPreviewNode(c, `${key}-${i}`, assetDataUrls, sceneBreakOrnament),
          )}
        </th>
      );
    case 'tableCell':
      return (
        <td key={key}>
          {(node.content ?? []).map((c, i) =>
            renderPreviewNode(c, `${key}-${i}`, assetDataUrls, sceneBreakOrnament),
          )}
        </td>
      );
    case 'image': {
      const assetId = typeof node.attrs?.['assetId'] === 'string' ? node.attrs['assetId'] : '';
      const src = assetId ? assetDataUrls[assetId] : undefined;
      const alt = String(node.attrs?.['alt'] ?? '');
      const caption = typeof node.attrs?.['caption'] === 'string' ? node.attrs['caption'] : '';
      return (
        <figure key={key} className="ucs-preview-figure">
          {src ? <img src={src} alt={alt} /> : <div>[Missing image: {alt || assetId}]</div>}
          {caption ? <figcaption>{caption}</figcaption> : null}
        </figure>
      );
    }
    default:
      return null;
  }
}

type PreviewSheet =
  | { kind: 'cover'; pageNumber: number }
  | { kind: 'title'; pageNumber: number }
  | { kind: 'toc'; pageNumber: number; tocPagesById: Record<string, number> }
  | { kind: 'body'; pageNumber: number; nodes: ManuscriptNode[] };

function estimateNodeUnits(node: ManuscriptNode, charsPerLine: number): number {
  const text = extractNodeText(node);
  if (node.type === 'heading') {
    const level = Math.min(4, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
    const lines = Math.max(1, Math.ceil(text.length / Math.max(18, charsPerLine * 0.65)));
    return (level === 1 ? 2.4 : 1.7) * lines + 1.5;
  }
  if (node.type === 'horizontalRule') return 2.5;
  if (node.type === 'image') return 14;
  if (node.type === 'table') return Math.max(4, (node.content?.length ?? 2) * 2.2);
  if (node.type === 'bulletList' || node.type === 'orderedList') {
    const items = node.content ?? [];
    return items.reduce(
      (sum, item) =>
        sum + Math.max(1.2, Math.ceil(extractNodeText(item).length / charsPerLine) * 1.15),
      1,
    );
  }
  const lines = Math.max(1, Math.ceil(Math.max(1, text.length) / charsPerLine));
  return lines + 0.75;
}

function paginatePreviewSheets(params: {
  doc: ManuscriptDocument;
  outline: DocumentOutlineItem[];
  trimSize: TrimSizePreset;
  fontSizePt: number;
  lineHeight: number;
  hasCover: boolean;
  includeTitlePage: boolean;
  includeToc: boolean;
  device: 'print' | 'kindle' | 'tablet' | 'phone';
}): { sheets: PreviewSheet[]; tocPagesById: Record<string, number> } {
  const {
    doc,
    outline,
    trimSize,
    fontSizePt,
    lineHeight,
    hasCover,
    includeTitlePage,
    includeToc,
    device,
  } = params;

  const widthFactor =
    device === 'phone'
      ? 0.62
      : device === 'kindle'
        ? 0.84
        : trimSize === '8.5x11-letter' || trimSize === 'a4'
          ? 1.28
          : trimSize === '5.5x8.5-digest' || trimSize === 'a5'
            ? 0.88
            : 1;
  const heightFactor =
    device === 'phone'
      ? 0.72
      : device === 'kindle'
        ? 0.88
        : trimSize === '8.5x11-letter' || trimSize === 'a4'
          ? 1.24
          : trimSize === '5.5x8.5-digest' || trimSize === 'a5'
            ? 0.9
            : 1;

  const charsPerLine = Math.max(30, Math.round((62 * widthFactor * 11) / Math.max(8, fontSizePt)));
  const maxUnitsPerPage = Math.max(
    14,
    Math.round((34 * heightFactor * 11 * 1.5) / (Math.max(8, fontSizePt) * lineHeight)),
  );

  let nextPage = 1;
  const sheets: PreviewSheet[] = [];
  if (hasCover) {
    sheets.push({ kind: 'cover', pageNumber: nextPage++ });
  }
  if (includeTitlePage) {
    sheets.push({ kind: 'title', pageNumber: nextPage++ });
  }
  const tocIndex = includeToc && outline.length > 0 ? sheets.length : -1;
  if (tocIndex >= 0) {
    sheets.push({ kind: 'toc', pageNumber: nextPage++, tocPagesById: {} });
  }

  const tocPagesById: Record<string, number> = {};
  const headingIdByBlockIdx = new Map<number, string>();
  for (const item of outline) {
    headingIdByBlockIdx.set(item.blockIndex, item.id);
  }

  let currentNodes: ManuscriptNode[] = [];
  let usedUnits = 0;

  doc.content.forEach((node, idx) => {
    const isChapterBreak = node.type === 'heading' && Boolean(node.attrs?.['chapterBreak']);
    const units = estimateNodeUnits(node, charsPerLine);
    if (currentNodes.length > 0 && (isChapterBreak || usedUnits + units > maxUnitsPerPage)) {
      sheets.push({ kind: 'body', pageNumber: nextPage++, nodes: currentNodes });
      currentNodes = [];
      usedUnits = 0;
    }
    const hId = headingIdByBlockIdx.get(idx);
    if (hId) {
      tocPagesById[hId] = nextPage;
    }
    currentNodes.push(node);
    usedUnits += units;
  });

  if (currentNodes.length > 0 || sheets.length === 0) {
    sheets.push({ kind: 'body', pageNumber: nextPage++, nodes: currentNodes });
  }

  if (tocIndex >= 0) {
    const tocSheet = sheets[tocIndex];
    if (tocSheet && tocSheet.kind === 'toc') {
      tocSheet.tocPagesById = tocPagesById;
    }
  }

  return { sheets, tocPagesById };
}

export function PublishStudioView({
  projectId,
  manifest,
  documents,
  readOnly,
}: PublishStudioViewProps): React.ReactElement {
  const [profiles, setProfiles] = useState<EditionProfile[]>([]);
  const [imageAssets, setImageAssets] = useState<AssetRecord[]>([]);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [selectedDocId, setSelectedDocId] = useState(
    documents.find((d) => d.documentType !== 'notes')?.id ?? documents[0]?.id ?? '',
  );
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [jobs, setJobs] = useState<ExportJobRecord[]>([]);
  const [preflight, setPreflight] = useState<PreflightReport | null>(null);
  const [previewCompiledDoc, setPreviewCompiledDoc] = useState<ManuscriptDocument | null>(null);
  const [previewOutline, setPreviewOutline] = useState<DocumentOutlineItem[]>([]);
  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [previewAssets, setPreviewAssets] = useState<Record<string, string>>({});
  const [previewPageIndex, setPreviewPageIndex] = useState<number>(0);
  const [showAllSheets, setShowAllSheets] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'print' | 'kindle' | 'tablet' | 'phone'>(
    'print',
  );
  const [printSpreadMode, setPrintSpreadMode] = useState(false);
  const [bookStyle, setBookStyle] = useState<'classic' | 'modern' | 'editorial'>('classic');
  const [dropCaps, setDropCaps] = useState(true);
  const [sceneBreakOrnament, setSceneBreakOrnament] = useState<
    'asterism' | 'fleuron' | 'rule' | 'dots'
  >('asterism');
  const [compileAll, setCompileAll] = useState(
    documents.filter((d) => d.documentType !== 'notes').length > 1,
  );
  const [zoom, setZoom] = useState<'75' | '100' | '115'>('100');
  const [status, setStatus] = useState<{
    tone: 'success' | 'warning' | 'danger';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  // Editable profile form state
  const [profileName, setProfileName] = useState('');
  const [profileTarget, setProfileTarget] = useState<EditionTarget>('both');
  const [trimSize, setTrimSize] = useState<TrimSizePreset>('6x9-trade');
  const [fontFamily, setFontFamily] = useState<'serif' | 'sans' | 'mono'>('serif');
  const [fontSizePt, setFontSizePt] = useState(11);
  const [includeTitlePage, setIncludeTitlePage] = useState(true);
  const [includeToc, setIncludeToc] = useState(true);
  const [runningHeader, setRunningHeader] = useState(true);
  const [pageNumbers, setPageNumbers] = useState(true);
  const [coverAssetId, setCoverAssetId] = useState<string>('');

  const loadData = useCallback(async () => {
    try {
      const [profileList, jobList, assetList] = await Promise.all([
        invokeCommand('edition.list', { projectId }),
        invokeCommand('publish.listJobs', { projectId }),
        invokeCommand('asset.list', { projectId }),
      ]);
      setProfiles(profileList);
      setJobs(jobList);
      setImageAssets(assetList.filter((a) => a.mimeType.startsWith('image/')));
      setSelectedProfileId((prev) =>
        prev && profileList.some((p) => p.id === prev) ? prev : (profileList[0]?.id ?? ''),
      );
    } catch {
      // ignore initial error
    }
  }, [projectId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (documents.length > 0 && !documents.some((d) => d.id === selectedDocId)) {
      setSelectedDocId(documents.find((d) => d.documentType !== 'notes')?.id ?? documents[0]!.id);
    }
  }, [documents, selectedDocId]);

  const activeProfile = profiles.find((p) => p.id === selectedProfileId) ?? null;

  useEffect(() => {
    if (!activeProfile) return;
    setProfileName(activeProfile.name);
    setProfileTarget(activeProfile.target);
    setTrimSize(activeProfile.config.trimSize);
    setFontFamily(activeProfile.config.fontFamily);
    setFontSizePt(activeProfile.config.fontSizePt);
    setIncludeTitlePage(activeProfile.config.includeTitlePage);
    setIncludeToc(activeProfile.config.includeToc);
    setRunningHeader(activeProfile.config.runningHeader);
    setPageNumbers(activeProfile.config.pageNumbers);
    setBookStyle(activeProfile.config.bookStyle ?? 'classic');
    setDropCaps(activeProfile.config.dropCaps ?? true);
    setSceneBreakOrnament(activeProfile.config.sceneBreakOrnament ?? 'asterism');
    setCoverAssetId(activeProfile.config.coverAssetId ?? '');
  }, [activeProfile]);

  const effectiveCoverAssetId = coverAssetId || manifest.coverAssetId || null;

  useEffect(() => {
    let cancelled = false;
    if (!effectiveCoverAssetId) {
      setCoverPreviewUrl(null);
      return;
    }
    void invokeCommand('asset.readDataUrl', { projectId, assetId: effectiveCoverAssetId })
      .then((res) => {
        if (!cancelled) setCoverPreviewUrl(res.dataUrl);
      })
      .catch(() => {
        if (!cancelled) setCoverPreviewUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, effectiveCoverAssetId]);

  const persistStyle = async (patch: {
    bookStyle?: 'classic' | 'modern' | 'editorial';
    dropCaps?: boolean;
    sceneBreakOrnament?: 'asterism' | 'fleuron' | 'rule' | 'dots';
    coverAssetId?: string | null;
    trimSize?: TrimSizePreset;
    fontFamily?: 'serif' | 'sans' | 'mono';
    fontSizePt?: number;
    includeTitlePage?: boolean;
    includeToc?: boolean;
    runningHeader?: boolean;
    pageNumbers?: boolean;
  }) => {
    if (!activeProfile || readOnly) return;
    try {
      await invokeCommand('edition.update', {
        projectId,
        profileId: activeProfile.id,
        config: patch,
      });
      await loadData();
    } catch (err) {
      setStatus({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to save book style.',
      });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile || readOnly) return;
    setBusy(true);
    setStatus(null);
    try {
      await invokeCommand('edition.update', {
        projectId,
        profileId: activeProfile.id,
        name: profileName.trim() || activeProfile.name,
        target: profileTarget,
        config: {
          trimSize,
          fontFamily,
          fontSizePt,
          includeTitlePage,
          includeToc,
          runningHeader,
          pageNumbers,
          bookStyle,
          dropCaps,
          sceneBreakOrnament,
          coverAssetId: coverAssetId || null,
        },
      });
      await loadData();
      setStatus({ tone: 'success', text: 'Edition profile saved.' });
    } catch (err) {
      setStatus({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to save edition profile.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProfile = async () => {
    if (readOnly) return;
    setBusy(true);
    try {
      const created = await invokeCommand('edition.create', {
        projectId,
        name: `Edition ${profiles.length + 1}`,
        target: 'both',
        config: { trimSize: '5.5x8.5-digest' },
      });
      await loadData();
      setSelectedProfileId(created.id);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProfile = async () => {
    if (readOnly || !activeProfile) return;
    setBusy(true);
    setStatus(null);
    try {
      const deletedName = activeProfile.name;
      await invokeCommand('edition.delete', {
        projectId,
        profileId: activeProfile.id,
      });
      setSelectedProfileId('');
      await loadData();
      setStatus({ tone: 'success', text: `Deleted edition profile "${deletedName}".` });
    } catch (err) {
      setStatus({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to delete edition profile.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePreflight = async () => {
    if (!selectedDocId || !selectedProfileId) return;
    setBusy(true);
    setStatus(null);
    try {
      const report = await invokeCommand('publish.preflight', {
        projectId,
        documentId: selectedDocId,
        editionProfileId: selectedProfileId,
        compileAllDocuments: compileAll,
      });
      setPreflight(report);
    } catch (err) {
      setStatus({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Preflight failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleGeneratePreview = useCallback(async () => {
    if (!selectedDocId || !selectedProfileId) return;
    setBusy(true);
    setStatus(null);
    try {
      const [previewRes, assets] = await Promise.all([
        invokeCommand('publish.preview', {
          projectId,
          documentId: selectedDocId,
          editionProfileId: selectedProfileId,
          compileAllDocuments: compileAll,
        }),
        invokeCommand('asset.list', { projectId }),
      ]);
      const dataUrlMap: Record<string, string> = {};
      for (const a of assets) {
        if (a.mimeType.startsWith('image/')) {
          try {
            const res = await invokeCommand('asset.readDataUrl', { projectId, assetId: a.id });
            dataUrlMap[a.id] = res.dataUrl;
          } catch {
            // missing asset handled in preview
          }
        }
      }
      const doc = previewRes.compiledDocument ?? {
        schemaVersion: 1,
        type: 'doc' as const,
        content: [{ type: 'paragraph' as const, content: [] }],
      };
      const outline = previewRes.compiledOutline ?? extractOutline(doc);
      setPreviewAssets(dataUrlMap);
      setPreviewHtml(previewRes.html);
      setPreviewCompiledDoc(doc);
      setPreviewOutline(outline);
    } catch (err) {
      setStatus({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to generate preview.',
      });
    } finally {
      setBusy(false);
    }
  }, [projectId, selectedDocId, selectedProfileId, compileAll]);

  // Permanent live Vellum-style preview: auto-refresh whenever document, profile, or compile target changes
  useEffect(() => {
    if (!selectedDocId || !selectedProfileId) return;
    void handleGeneratePreview();
  }, [selectedDocId, selectedProfileId, compileAll, handleGeneratePreview]);

  const handleExport = async (format: 'pdf' | 'epub' | 'html' | 'markdown' | 'docx') => {
    if (!selectedDocId || !selectedProfileId) return;
    setBusy(true);
    setStatus(null);
    const commandMap = {
      pdf: 'publish.exportPdf',
      epub: 'publish.exportEpub',
      html: 'publish.exportHtml',
      markdown: 'publish.exportMarkdown',
      docx: 'publish.exportDocx',
    } as const;
    try {
      const job = await invokeCommand(commandMap[format], {
        projectId,
        documentId: selectedDocId,
        editionProfileId: selectedProfileId,
        compileAllDocuments: compileAll,
      });
      await loadData();
      setStatus({
        tone: job.report?.valid ? 'success' : 'warning',
        text: `${format.toUpperCase()} exported to ${job.outputPath} (${job.report?.byteSize ?? 0} bytes, validation: ${job.report?.valid ? 'PASSED' : 'WARNINGS'}).`,
      });
    } catch (err) {
      setStatus({
        tone: 'danger',
        text: err instanceof Error ? err.message : `${format.toUpperCase()} export failed.`,
      });
    } finally {
      setBusy(false);
    }
  };

  const renderPreviewSheet = (
    sheet: PreviewSheet,
    profile: EditionProfile,
    outline: DocumentOutlineItem[],
    sheetIdx: number,
    isActive: boolean,
  ) => {
    return (
      <div
        id={`ucs-preview-sheet-${sheetIdx}`}
        key={`sheet-${sheet.kind}-${sheet.pageNumber}`}
        className={`ucs-preview-sheet ucs-preview-sheet--${fontFamily} ucs-preview-sheet--zoom-${zoom} ${
          dropCaps ? 'ucs-preview-sheet--dropcaps' : ''
        } ${isActive ? 'ucs-preview-sheet--active' : ''}`}
        style={{ fontSize: `${fontSizePt}pt` }}
        data-rendered-bytes={previewHtml.length}
      >
        {runningHeader && sheet.kind === 'body' ? (
          <div className="ucs-preview-running-header">{manifest.title}</div>
        ) : null}

        {sheet.kind === 'cover' && coverPreviewUrl ? (
          <div
            style={{
              textAlign: 'center',
              padding: '12px 0',
            }}
          >
            <img
              src={coverPreviewUrl}
              alt={`${manifest.title} Cover`}
              style={{
                maxWidth: 'min(100%, 280px)',
                maxHeight: '420px',
                height: 'auto',
                borderRadius: '4px',
                boxShadow: 'var(--ucs-shadow-md)',
              }}
            />
          </div>
        ) : null}

        {sheet.kind === 'title' ? (
          <div className="ucs-preview-titlepage">
            <h1>{manifest.title}</h1>
            {manifest.subtitle ? <p className="ucs-preview-subtitle">{manifest.subtitle}</p> : null}
            {manifest.author ? <p className="ucs-preview-author">{manifest.author}</p> : null}
            <span className="ucs-preview-edition-label">{profile.name}</span>
          </div>
        ) : null}

        {sheet.kind === 'toc' ? (
          <div className="ucs-preview-toc">
            <h2>Contents</h2>
            <ol className="ucs-preview-toc__list">
              {outline.map((item) => (
                <li key={item.id} className="ucs-preview-toc__row">
                  <span>{item.text}</span>
                  <span className="ucs-preview-toc__leader" aria-hidden="true" />
                  <span className="ucs-preview-toc__page">
                    {sheet.tocPagesById[item.id] ?? sheet.pageNumber + 1}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {sheet.kind === 'body' ? (
          <div className="ucs-preview-body">
            {sheet.nodes.map((node, idx) =>
              renderPreviewNode(
                node,
                `blk-${sheet.pageNumber}-${idx}`,
                previewAssets,
                sceneBreakOrnament,
              ),
            )}
          </div>
        ) : null}

        {pageNumbers && sheet.kind === 'body' ? (
          <div className="ucs-preview-footer">{sheet.pageNumber}</div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="studio-stack" data-testid="publish-studio-view">
      {documents.length === 0 ? (
        <EmptyState
          title="No documents to publish"
          description="Create or import a manuscript document before composing an edition."
        />
      ) : (
        <div className="ucs-publish-vellum-grid">
          {/* Compact 320px Vellum Configuration & Export Sidebar */}
          <aside className="ucs-publish-sidebar studio-stack" data-testid="publish-sidebar">
            <div className="studio-card studio-stack" style={{ padding: '14px', gap: '10px' }}>
              <div className="studio-row studio-row--between">
                <strong style={{ fontSize: '0.95rem' }}>Edition &amp; Export</strong>
                <div className="studio-row" style={{ gap: '4px' }}>
                  {!readOnly ? (
                    <>
                      <Button
                        size="sm"
                        onClick={() => void handleCreateProfile()}
                        disabled={busy}
                        data-testid="publish-create-profile-btn"
                      >
                        + Profile
                      </Button>
                      {activeProfile ? (
                        <Button
                          size="sm"
                          variant="danger"
                          className="publish-delete-btn"
                          onClick={() => void handleDeleteProfile()}
                          disabled={busy}
                          data-testid="publish-delete-profile-btn"
                        >
                          Delete
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>

              <div className="ucs-field">
                <label htmlFor="publish-profile-select" className="ucs-field__label">
                  Edition Profile
                </label>
                <select
                  id="publish-profile-select"
                  className="ucs-select"
                  value={selectedProfileId}
                  onChange={(e) => setSelectedProfileId(e.target.value)}
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({TRIM_LABELS[p.config.trimSize]})
                    </option>
                  ))}
                </select>
              </div>

              <div className="ucs-field">
                <label htmlFor="publish-doc-select" className="ucs-field__label">
                  Target Document
                </label>
                <select
                  id="publish-doc-select"
                  className="ucs-select"
                  value={selectedDocId}
                  onChange={(e) => setSelectedDocId(e.target.value)}
                >
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.title}
                    </option>
                  ))}
                </select>
              </div>

              <label className="studio-row" style={{ gap: '6px', fontSize: '0.8rem' }}>
                <input
                  type="checkbox"
                  checked={compileAll}
                  onChange={(e) => setCompileAll(e.target.checked)}
                  data-testid="publish-compile-all-check"
                />
                <span>
                  Compile manuscript ({documents.filter((d) => d.documentType !== 'notes').length}{' '}
                  docs, notes excluded)
                </span>
              </label>

              {activeProfile ? (
                <form onSubmit={handleSaveProfile} className="studio-stack" style={{ gap: '8px' }}>
                  <div className="ucs-field">
                    <label htmlFor="profile-name" className="ucs-field__label">
                      Profile Name
                    </label>
                    <input
                      id="profile-name"
                      className="ucs-input"
                      value={profileName}
                      disabled={readOnly}
                      onChange={(e) => setProfileName(e.target.value)}
                    />
                  </div>
                  <div className="studio-grid-2" style={{ gap: '8px' }}>
                    <div className="ucs-field">
                      <label htmlFor="profile-trim" className="ucs-field__label">
                        Trim Size
                      </label>
                      <select
                        id="profile-trim"
                        className="ucs-select"
                        value={trimSize}
                        disabled={readOnly}
                        onChange={(e) => {
                          const next = e.target.value as TrimSizePreset;
                          setTrimSize(next);
                          void persistStyle({ trimSize: next });
                        }}
                      >
                        {(Object.keys(TRIM_LABELS) as TrimSizePreset[]).map((key) => (
                          <option key={key} value={key}>
                            {TRIM_LABELS[key]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="ucs-field">
                      <label htmlFor="profile-font" className="ucs-field__label">
                        Font
                      </label>
                      <select
                        id="profile-font"
                        className="ucs-select"
                        value={fontFamily}
                        disabled={readOnly}
                        onChange={(e) => {
                          const next = e.target.value as 'serif' | 'sans' | 'mono';
                          setFontFamily(next);
                          void persistStyle({ fontFamily: next });
                        }}
                      >
                        <option value="serif">Book Serif</option>
                        <option value="sans">Clean Sans</option>
                        <option value="mono">Monospace</option>
                      </select>
                    </div>
                  </div>

                  <div className="studio-grid-2" style={{ gap: '8px' }}>
                    <div className="ucs-field">
                      <label htmlFor="profile-size" className="ucs-field__label">
                        Font Size (pt)
                      </label>
                      <input
                        id="profile-size"
                        type="number"
                        min={8}
                        max={18}
                        className="ucs-input"
                        value={fontSizePt}
                        disabled={readOnly}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed) && parsed > 0) {
                            setFontSizePt(Math.min(18, Math.max(8, parsed)));
                          }
                        }}
                        onBlur={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed) && parsed > 0) {
                            void persistStyle({ fontSizePt: Math.min(18, Math.max(8, parsed)) });
                          }
                        }}
                      />
                    </div>
                    <div className="ucs-field">
                      <label htmlFor="publish-ornament" className="ucs-field__label">
                        Scene Break
                      </label>
                      <select
                        id="publish-ornament"
                        className="ucs-select"
                        value={sceneBreakOrnament}
                        disabled={readOnly}
                        onChange={(e) => {
                          const next = e.target.value as 'asterism' | 'fleuron' | 'rule' | 'dots';
                          setSceneBreakOrnament(next);
                          void persistStyle({ sceneBreakOrnament: next });
                        }}
                        data-testid="publish-ornament-select"
                      >
                        <option value="asterism">⁂ Asterism</option>
                        <option value="fleuron">❦ Fleuron</option>
                        <option value="rule">— Rule</option>
                        <option value="dots">• • • Dots</option>
                      </select>
                    </div>
                  </div>

                  <div className="ucs-publish-checks">
                    <label>
                      <input
                        type="checkbox"
                        checked={includeTitlePage}
                        disabled={readOnly}
                        onChange={(e) => {
                          setIncludeTitlePage(e.target.checked);
                          void persistStyle({ includeTitlePage: e.target.checked });
                        }}
                      />
                      <span>Title Page</span>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={includeToc}
                        disabled={readOnly}
                        onChange={(e) => {
                          setIncludeToc(e.target.checked);
                          void persistStyle({ includeToc: e.target.checked });
                        }}
                      />
                      <span>Table of Contents</span>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={runningHeader}
                        disabled={readOnly}
                        onChange={(e) => {
                          setRunningHeader(e.target.checked);
                          void persistStyle({ runningHeader: e.target.checked });
                        }}
                      />
                      <span>Running Header</span>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={pageNumbers}
                        disabled={readOnly}
                        onChange={(e) => {
                          setPageNumbers(e.target.checked);
                          void persistStyle({ pageNumbers: e.target.checked });
                        }}
                      />
                      <span>Page Numbers</span>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={dropCaps}
                        disabled={readOnly}
                        onChange={(e) => {
                          setDropCaps(e.target.checked);
                          void persistStyle({ dropCaps: e.target.checked });
                        }}
                        data-testid="publish-dropcaps-check"
                      />
                      <span>Drop Caps</span>
                    </label>
                  </div>

                  <div className="ucs-field">
                    <label htmlFor="publish-cover-select" className="ucs-field__label">
                      Cover Artwork
                    </label>
                    <div className="studio-row" style={{ gap: '6px' }}>
                      <select
                        id="publish-cover-select"
                        className="ucs-select"
                        style={{ flex: 1 }}
                        value={coverAssetId}
                        disabled={readOnly}
                        onChange={(e) => {
                          const next = e.target.value;
                          setCoverAssetId(next);
                          void persistStyle({ coverAssetId: next || null });
                        }}
                        data-testid="publish-cover-select"
                      >
                        <option value="">
                          {manifest.coverAssetId ? 'Project Default Cover' : 'Typography Cover'}
                        </option>
                        {imageAssets.map((asset) => (
                          <option key={asset.id} value={asset.id}>
                            {asset.originalName}
                          </option>
                        ))}
                      </select>
                      {coverPreviewUrl ? (
                        <img
                          src={coverPreviewUrl}
                          alt="Selected cover preview"
                          data-testid="publish-cover-thumb"
                          style={{
                            width: '26px',
                            height: '36px',
                            objectFit: 'cover',
                            borderRadius: '3px',
                            border: '1px solid var(--ucs-color-border)',
                          }}
                        />
                      ) : null}
                    </div>
                  </div>

                  <div className="ucs-publish-actions-grid">
                    {!readOnly ? (
                      <Button type="submit" size="sm" disabled={busy}>
                        Save Profile
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      onClick={() => void handlePreflight()}
                      disabled={busy}
                      data-testid="publish-preflight-btn"
                    >
                      Run Preflight
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void handleGeneratePreview()}
                      disabled={busy}
                      data-testid="publish-preview-btn"
                    >
                      Refresh Preview
                    </Button>
                  </div>

                  <div className="ucs-publish-export-row">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => void handleExport('pdf')}
                      disabled={busy}
                      data-testid="publish-export-pdf-btn"
                    >
                      Export PDF
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => void handleExport('epub')}
                      disabled={busy}
                      data-testid="publish-export-epub-btn"
                    >
                      Export EPUB 3
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void handleExport('docx')}
                      disabled={busy}
                      data-testid="publish-export-docx-btn"
                    >
                      DOCX
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void handleExport('html')}
                      disabled={busy}
                      data-testid="publish-export-html-btn"
                    >
                      HTML
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void handleExport('markdown')}
                      disabled={busy}
                      data-testid="publish-export-markdown-btn"
                    >
                      MD
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>

            {status ? <Banner tone={status.tone}>{status.text}</Banner> : null}

            {preflight ? (
              <div
                className="studio-card studio-stack"
                style={{ padding: '12px' }}
                data-testid="preflight-report"
              >
                <div className="studio-row studio-row--between">
                  <strong>Preflight</strong>
                  <Badge tone={preflight.ok ? 'success' : 'danger'}>
                    {preflight.ok ? 'Ready to Publish' : 'Blocking Errors'}
                  </Badge>
                </div>
                <div className="studio-row" style={{ fontSize: '0.75rem' }}>
                  <span>{preflight.wordCount} words</span>
                  <span>·</span>
                  <span>~{preflight.estimatedPages} pages</span>
                </div>
                {preflight.issues.length === 0 ? (
                  <p className="ucs-field__hint" style={{ margin: 0 }}>
                    Zero structural or asset issues.
                  </p>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '0.78rem' }}>
                    {preflight.issues.map((issue, idx) => (
                      <li key={idx}>
                        <strong>[{issue.severity.toUpperCase()}]</strong> {issue.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}

            <section className="studio-card studio-stack" style={{ padding: '12px' }}>
              <strong style={{ fontSize: '0.85rem' }}>Export History ({jobs.length})</strong>
              {jobs.length === 0 ? (
                <p className="ucs-field__hint" style={{ margin: 0 }}>
                  No exports generated yet.
                </p>
              ) : (
                <div className="studio-stack" style={{ gap: '8px' }} data-testid="export-jobs-list">
                  {jobs.slice(0, 6).map((job) => (
                    <div
                      key={job.id}
                      style={{
                        padding: '8px',
                        border: '1px solid var(--ucs-color-border)',
                        borderRadius: 'var(--ucs-radius-sm)',
                        fontSize: '0.75rem',
                      }}
                    >
                      <div className="studio-row studio-row--between">
                        <Badge tone="info">{job.targetFormat.toUpperCase()}</Badge>
                        <Badge tone={job.report?.valid ? 'success' : 'danger'}>
                          {job.report?.valid ? 'Validated' : 'Failed'}
                        </Badge>
                      </div>
                      {job.outputPath ? (
                        <div className="recent-item__path" style={{ marginTop: '4px' }}>
                          {job.outputPath}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </aside>

          {/* Permanent Live Paginated Previewer (~70% width) */}
          <section
            className="ucs-publish-preview-pane studio-card studio-stack"
            data-testid="page-preview-panel"
          >
            {(() => {
              const pagination =
                previewCompiledDoc && activeProfile
                  ? paginatePreviewSheets({
                      doc: previewCompiledDoc,
                      outline: previewOutline,
                      trimSize,
                      fontSizePt,
                      lineHeight: activeProfile.config.lineHeight,
                      hasCover: Boolean(coverPreviewUrl),
                      includeTitlePage,
                      includeToc,
                      device: previewDevice,
                    })
                  : null;
              const sheets = pagination?.sheets ?? [];
              const pageSliceCount = Math.max(1, sheets.length);
              const safePageIdx = Math.min(previewPageIndex, pageSliceCount - 1);
              const showTwoUp = previewDevice === 'print' && printSpreadMode;
              const rightPageIdx = safePageIdx + 1;
              const visibleLimit = showAllSheets ? sheets.length : 60;
              const visibleSheets = sheets.slice(0, visibleLimit);
              const spreadPairs: Array<[number, number | null]> = [];
              for (let i = 0; i < visibleSheets.length; i += 2) {
                spreadPairs.push([i, i + 1 < visibleSheets.length ? i + 1 : null]);
              }
              const jumpToSheet = (targetIdx: number) => {
                setPreviewPageIndex(targetIdx);
                document
                  .getElementById(`ucs-preview-sheet-${targetIdx}`)
                  ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              };
              return (
                <>
                  <div className="studio-toolbar">
                    <div className="studio-toolbar__group">
                      <strong>Live Previewer</strong>
                      {activeProfile ? (
                        <Badge tone="info">{TRIM_LABELS[activeProfile.config.trimSize]}</Badge>
                      ) : null}
                      <Badge tone="neutral">{sheets.length || 1} pages</Badge>
                    </div>

                    <div className="studio-toolbar__group" data-testid="publish-device-switcher">
                      <Button
                        size="sm"
                        variant={previewDevice === 'print' ? 'primary' : 'ghost'}
                        onClick={() => setPreviewDevice('print')}
                        data-testid="device-print-btn"
                      >
                        <BookOpen size={13} aria-hidden="true" />
                        <span>Print</span>
                      </Button>
                      {previewDevice === 'print' ? (
                        <Button
                          size="sm"
                          variant={printSpreadMode ? 'primary' : 'ghost'}
                          onClick={() => setPrintSpreadMode((v) => !v)}
                          data-testid="publish-spread-toggle"
                        >
                          <Columns2 size={13} aria-hidden="true" />
                          <span>2-Page Spread</span>
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant={previewDevice === 'kindle' ? 'primary' : 'ghost'}
                        onClick={() => {
                          setPreviewDevice('kindle');
                          setPrintSpreadMode(false);
                        }}
                        data-testid="device-kindle-btn"
                      >
                        <Tablet size={13} aria-hidden="true" />
                        <span>Kindle</span>
                      </Button>
                      <Button
                        size="sm"
                        variant={previewDevice === 'tablet' ? 'primary' : 'ghost'}
                        onClick={() => {
                          setPreviewDevice('tablet');
                          setPrintSpreadMode(false);
                        }}
                      >
                        Tablet
                      </Button>
                      <Button
                        size="sm"
                        variant={previewDevice === 'phone' ? 'primary' : 'ghost'}
                        onClick={() => {
                          setPreviewDevice('phone');
                          setPrintSpreadMode(false);
                        }}
                        data-testid="device-phone-btn"
                      >
                        <Smartphone size={13} aria-hidden="true" />
                        <span>Phone</span>
                      </Button>

                      <span className="studio-toolbar__divider" aria-hidden="true" />

                      <select
                        aria-label="Book Style Preset"
                        className="ucs-select publish-inline-select"
                        value={bookStyle}
                        onChange={(e) => {
                          const next = e.target.value as 'classic' | 'modern' | 'editorial';
                          setBookStyle(next);
                          void persistStyle({ bookStyle: next });
                        }}
                        data-testid="publish-style-select"
                      >
                        <option value="classic">Style: Classic</option>
                        <option value="modern">Style: Modern</option>
                        <option value="editorial">Style: Editorial</option>
                      </select>

                      <Button
                        size="sm"
                        variant={zoom === '75' ? 'primary' : 'ghost'}
                        onClick={() => setZoom('75')}
                      >
                        75%
                      </Button>
                      <Button
                        size="sm"
                        variant={zoom === '100' ? 'primary' : 'ghost'}
                        onClick={() => setZoom('100')}
                      >
                        100%
                      </Button>
                      <Button
                        size="sm"
                        variant={zoom === '115' ? 'primary' : 'ghost'}
                        onClick={() => setZoom('115')}
                      >
                        115%
                      </Button>
                    </div>
                  </div>

                  {pagination && activeProfile && sheets.length > 0 ? (
                    <div className="ucs-preview-stage ucs-preview-stage--vellum">
                      <div
                        className={`ucs-device-frame ucs-device-frame--${previewDevice} ucs-book-style--${bookStyle} ${
                          showTwoUp ? 'ucs-device-frame--spread' : ''
                        }`}
                        data-testid="publish-device-frame"
                      >
                        {showTwoUp ? (
                          <div
                            className="ucs-preview-sheets-stack"
                            data-testid="publish-spread-view"
                          >
                            {spreadPairs.map(([leftIdx, rightIdx]) => (
                              <div key={`spread-${leftIdx}`} className="ucs-preview-spread-row">
                                {renderPreviewSheet(
                                  visibleSheets[leftIdx]!,
                                  activeProfile,
                                  previewOutline,
                                  leftIdx,
                                  leftIdx === safePageIdx,
                                )}
                                {rightIdx !== null ? (
                                  renderPreviewSheet(
                                    visibleSheets[rightIdx]!,
                                    activeProfile,
                                    previewOutline,
                                    rightIdx,
                                    rightIdx === safePageIdx || rightIdx === rightPageIdx,
                                  )
                                ) : (
                                  <div className="ucs-preview-sheet ucs-preview-sheet--blank">
                                    <span className="ucs-field__hint">End of Book</span>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="ucs-preview-sheets-stack">
                            {visibleSheets.map((sheet, idx) =>
                              renderPreviewSheet(
                                sheet,
                                activeProfile,
                                previewOutline,
                                idx,
                                idx === safePageIdx,
                              ),
                            )}
                          </div>
                        )}
                      </div>

                      {sheets.length > visibleLimit ? (
                        <div
                          className="studio-row"
                          style={{ justifyContent: 'center', marginTop: '10px' }}
                        >
                          <Button size="sm" onClick={() => setShowAllSheets(true)}>
                            Show all {sheets.length} pages
                          </Button>
                        </div>
                      ) : null}

                      {pageSliceCount > 1 ? (
                        <div
                          className="studio-row"
                          style={{ justifyContent: 'center', marginTop: '12px' }}
                        >
                          <Button
                            size="sm"
                            disabled={safePageIdx <= 0}
                            onClick={() =>
                              jumpToSheet(Math.max(0, safePageIdx - (showTwoUp ? 2 : 1)))
                            }
                          >
                            ← Prev {showTwoUp ? 'Spread' : 'Sheet'}
                          </Button>
                          <span style={{ fontSize: '0.8125rem' }}>
                            {showTwoUp && rightPageIdx < pageSliceCount
                              ? `Pages ${safePageIdx + 1}–${rightPageIdx + 1} / ${pageSliceCount}`
                              : `Page ${safePageIdx + 1} / ${pageSliceCount}`}
                          </span>
                          <Button
                            size="sm"
                            disabled={safePageIdx >= pageSliceCount - (showTwoUp ? 2 : 1)}
                            onClick={() =>
                              jumpToSheet(
                                Math.min(pageSliceCount - 1, safePageIdx + (showTwoUp ? 2 : 1)),
                              )
                            }
                          >
                            Next {showTwoUp ? 'Spread' : 'Sheet'} →
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="ucs-preview-stage ucs-preview-stage--vellum">
                      <p
                        className="ucs-field__hint"
                        style={{ textAlign: 'center', margin: '48px 0' }}
                      >
                        Rendering paginated book preview…
                      </p>
                    </div>
                  )}
                </>
              );
            })()}
          </section>
        </div>
      )}
    </div>
  );
}
