import React, { useCallback, useEffect, useState } from 'react';
import type {
  AssetRecord,
  DocumentContentResult,
  DocumentSummary,
  EditionProfile,
  EditionTarget,
  ExportJobRecord,
  ManuscriptNode,
  PreflightReport,
  ProjectManifest,
  TrimSizePreset,
} from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import { extractOutline, sanitizeLinkHref } from '@ucs/domain';
import { BookOpen, Smartphone, Tablet } from 'lucide-react';
import { invokeCommand } from '../ipc-client.js';

interface PublishStudioViewProps {
  projectId: string;
  manifest: ProjectManifest;
  documents: DocumentSummary[];
  readOnly: boolean;
}

const TRIM_LABELS: Record<TrimSizePreset, string> = {
  '6x9-trade': '6 × 9 in (Trade Paperback)',
  '5.5x8.5-digest': '5.5 × 8.5 in (Digest)',
  '8.5x11-letter': '8.5 × 11 in (US Letter)',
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

export function PublishStudioView({
  projectId,
  manifest,
  documents,
  readOnly,
}: PublishStudioViewProps): React.ReactElement {
  const [profiles, setProfiles] = useState<EditionProfile[]>([]);
  const [imageAssets, setImageAssets] = useState<AssetRecord[]>([]);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [selectedDocId, setSelectedDocId] = useState(documents[0]?.id ?? '');
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [jobs, setJobs] = useState<ExportJobRecord[]>([]);
  const [preflight, setPreflight] = useState<PreflightReport | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentContentResult | null>(null);
  const [previewAssets, setPreviewAssets] = useState<Record<string, string>>({});
  const [previewPages, setPreviewPages] = useState<number>(1);
  const [previewPageIndex, setPreviewPageIndex] = useState<number>(0);
  const [previewDevice, setPreviewDevice] = useState<'print' | 'kindle' | 'tablet' | 'phone'>(
    'print',
  );
  const [bookStyle, setBookStyle] = useState<'classic' | 'modern' | 'editorial'>('classic');
  const [dropCaps, setDropCaps] = useState(true);
  const [sceneBreakOrnament, setSceneBreakOrnament] = useState<
    'asterism' | 'fleuron' | 'rule' | 'dots'
  >('asterism');
  const [compileAll, setCompileAll] = useState(documents.length > 1);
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
      setSelectedDocId(documents[0]!.id);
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

  const handleGeneratePreview = async () => {
    if (!selectedDocId || !selectedProfileId) return;
    setBusy(true);
    setStatus(null);
    try {
      const docIdsToShow = compileAll ? documents.map((d) => d.id) : [selectedDocId];
      const [previewRes, ...contentResults] = await Promise.all([
        invokeCommand('publish.preview', {
          projectId,
          documentId: selectedDocId,
          editionProfileId: selectedProfileId,
          compileAllDocuments: compileAll,
        }),
        ...docIdsToShow.map((documentId) =>
          invokeCommand('document.getContent', { projectId, documentId }),
        ),
      ]);
      const firstContent = contentResults[0]!;
      const compiledDocument =
        contentResults.length > 1
          ? {
              ...firstContent.document,
              content: contentResults.flatMap((r) => r.document.content),
            }
          : firstContent.document;
      const contentRes: DocumentContentResult =
        contentResults.length > 1
          ? {
              ...firstContent,
              document: compiledDocument,
              outline: extractOutline(compiledDocument),
            }
          : firstContent;
      const dataUrlMap: Record<string, string> = {};
      const assets = await invokeCommand('asset.list', { projectId });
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
      setPreviewAssets(dataUrlMap);
      setPreviewDoc(contentRes);
      setPreviewPages(previewRes.estimatedPages);
    } catch (err) {
      setStatus({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to generate preview.',
      });
    } finally {
      setBusy(false);
    }
  };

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

  return (
    <div className="studio-stack" data-testid="publish-studio-view">
      <div>
        <h1 className="studio-hero__title">Edition Composition & Publishing Studio</h1>
        <p className="studio-hero__lead">
          Configure print & ebook edition profiles, run preflight validation, preview paginated book
          sheets, and export validated PDF and EPUB 3 with automatic revision snapshots.
        </p>
      </div>

      {documents.length === 0 ? (
        <EmptyState
          title="No documents to publish"
          description="Create or import a manuscript document before composing an edition."
        />
      ) : (
        <>
          <div className="studio-card studio-stack">
            <div className="studio-grid-2">
              <div className="ucs-field">
                <label htmlFor="publish-doc-select" className="ucs-field__label">
                  Manuscript Document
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

              <div className="ucs-field">
                <label htmlFor="publish-profile-select" className="ucs-field__label">
                  Edition Profile
                </label>
                <div className="studio-row">
                  <select
                    id="publish-profile-select"
                    className="ucs-select"
                    style={{ flex: 1 }}
                    value={selectedProfileId}
                    onChange={(e) => setSelectedProfileId(e.target.value)}
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({TRIM_LABELS[p.config.trimSize]})
                      </option>
                    ))}
                  </select>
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
            </div>

            {activeProfile ? (
              <form onSubmit={handleSaveProfile} className="studio-stack">
                <div className="studio-grid-2">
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
                  <div className="ucs-field">
                    <label htmlFor="profile-trim" className="ucs-field__label">
                      Trim Size
                    </label>
                    <select
                      id="profile-trim"
                      className="ucs-select"
                      value={trimSize}
                      disabled={readOnly}
                      onChange={(e) => setTrimSize(e.target.value as TrimSizePreset)}
                    >
                      {(Object.keys(TRIM_LABELS) as TrimSizePreset[]).map((key) => (
                        <option key={key} value={key}>
                          {TRIM_LABELS[key]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="studio-grid-2">
                  <div className="ucs-field">
                    <label htmlFor="profile-font" className="ucs-field__label">
                      Book Typography
                    </label>
                    <select
                      id="profile-font"
                      className="ucs-select"
                      value={fontFamily}
                      disabled={readOnly}
                      onChange={(e) => setFontFamily(e.target.value as 'serif' | 'sans' | 'mono')}
                    >
                      <option value="serif">Book Serif (Georgia / Palatino)</option>
                      <option value="sans">Clean Sans-Serif</option>
                      <option value="mono">Technical Monospace</option>
                    </select>
                  </div>
                  <div className="ucs-field">
                    <label htmlFor="profile-size" className="ucs-field__label">
                      Base Font Size (pt)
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
                    />
                  </div>
                </div>

                <div className="studio-row">
                  <label className="studio-row" style={{ gap: '6px' }}>
                    <input
                      type="checkbox"
                      checked={includeTitlePage}
                      disabled={readOnly}
                      onChange={(e) => setIncludeTitlePage(e.target.checked)}
                    />
                    <span>Title Page</span>
                  </label>
                  <label className="studio-row" style={{ gap: '6px' }}>
                    <input
                      type="checkbox"
                      checked={includeToc}
                      disabled={readOnly}
                      onChange={(e) => setIncludeToc(e.target.checked)}
                    />
                    <span>Table of Contents</span>
                  </label>
                  <label className="studio-row" style={{ gap: '6px' }}>
                    <input
                      type="checkbox"
                      checked={runningHeader}
                      disabled={readOnly}
                      onChange={(e) => setRunningHeader(e.target.checked)}
                    />
                    <span>Running Header</span>
                  </label>
                  <label className="studio-row" style={{ gap: '6px' }}>
                    <input
                      type="checkbox"
                      checked={pageNumbers}
                      disabled={readOnly}
                      onChange={(e) => setPageNumbers(e.target.checked)}
                    />
                    <span>Page Numbers</span>
                  </label>
                </div>

                <div className="studio-row" style={{ flexWrap: 'wrap' }}>
                  <label className="studio-row" style={{ gap: '6px' }}>
                    <input
                      type="checkbox"
                      checked={dropCaps}
                      disabled={readOnly}
                      onChange={(e) => setDropCaps(e.target.checked)}
                      data-testid="publish-dropcaps-check"
                    />
                    <span>Drop Caps</span>
                  </label>
                  <label className="studio-row" style={{ gap: '6px' }}>
                    <span>Scene Break</span>
                    <select
                      className="ucs-select"
                      value={sceneBreakOrnament}
                      disabled={readOnly}
                      onChange={(e) =>
                        setSceneBreakOrnament(
                          e.target.value as 'asterism' | 'fleuron' | 'rule' | 'dots',
                        )
                      }
                      data-testid="publish-ornament-select"
                    >
                      <option value="asterism">⁂ Asterism</option>
                      <option value="fleuron">❦ Fleuron</option>
                      <option value="rule">— Rule</option>
                      <option value="dots">• • • Dots</option>
                    </select>
                  </label>
                  <label className="studio-row" style={{ gap: '6px' }}>
                    <span>Cover Artwork</span>
                    <select
                      className="ucs-select"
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
                        {manifest.coverAssetId
                          ? 'Use Project Default Cover'
                          : 'None (Typography Cover)'}
                      </option>
                      {imageAssets.map((asset) => (
                        <option key={asset.id} value={asset.id}>
                          {asset.originalName}
                        </option>
                      ))}
                    </select>
                  </label>
                  {coverPreviewUrl ? (
                    <img
                      src={coverPreviewUrl}
                      alt="Selected cover preview"
                      data-testid="publish-cover-thumb"
                      style={{
                        width: '28px',
                        height: '40px',
                        objectFit: 'cover',
                        borderRadius: '3px',
                        border: '1px solid var(--ucs-color-border)',
                      }}
                    />
                  ) : null}
                  <label className="studio-row" style={{ gap: '6px' }}>
                    <input
                      type="checkbox"
                      checked={compileAll}
                      onChange={(e) => setCompileAll(e.target.checked)}
                      data-testid="publish-compile-all-check"
                    />
                    <span>
                      Compile whole book ({documents.length}{' '}
                      {documents.length === 1 ? 'document' : 'documents'})
                    </span>
                  </label>
                </div>

                <div className="studio-row">
                  {!readOnly ? (
                    <Button type="submit" disabled={busy}>
                      Save Profile
                    </Button>
                  ) : null}
                  <Button
                    onClick={() => void handlePreflight()}
                    disabled={busy}
                    data-testid="publish-preflight-btn"
                  >
                    Run Preflight
                  </Button>
                  <Button
                    onClick={() => void handleGeneratePreview()}
                    disabled={busy}
                    data-testid="publish-preview-btn"
                  >
                    Generate Page Preview
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void handleExport('pdf')}
                    disabled={busy}
                    data-testid="publish-export-pdf-btn"
                  >
                    Export PDF
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void handleExport('epub')}
                    disabled={busy}
                    data-testid="publish-export-epub-btn"
                  >
                    Export EPUB 3
                  </Button>
                  <Button
                    onClick={() => void handleExport('html')}
                    disabled={busy}
                    data-testid="publish-export-html-btn"
                  >
                    Export HTML
                  </Button>
                  <Button
                    onClick={() => void handleExport('markdown')}
                    disabled={busy}
                    data-testid="publish-export-markdown-btn"
                  >
                    Export Markdown
                  </Button>
                  <Button
                    onClick={() => void handleExport('docx')}
                    disabled={busy}
                    data-testid="publish-export-docx-btn"
                  >
                    Export DOCX
                  </Button>
                </div>
              </form>
            ) : null}
          </div>

          {status ? <Banner tone={status.tone}>{status.text}</Banner> : null}

          {preflight ? (
            <div className="studio-card studio-stack" data-testid="preflight-report">
              <div className="studio-row studio-row--between">
                <strong>Preflight Validation Report</strong>
                <div className="studio-row">
                  <Badge tone={preflight.ok ? 'success' : 'danger'}>
                    {preflight.ok ? 'Ready to Publish' : 'Blocking Errors'}
                  </Badge>
                  <Badge tone="neutral">{preflight.wordCount} words</Badge>
                  <Badge tone="info">~{preflight.estimatedPages} pages</Badge>
                </div>
              </div>
              {preflight.issues.length === 0 ? (
                <p className="ucs-field__hint" style={{ margin: 0 }}>
                  All structural, metadata, and asset integrity checks passed with zero issues.
                </p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: '20px' }}>
                  {preflight.issues.map((issue, idx) => (
                    <li key={idx}>
                      <strong>[{issue.severity.toUpperCase()}]</strong> {issue.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {previewDoc && activeProfile ? (
            <section className="studio-card studio-stack" data-testid="page-preview-panel">
              <div className="studio-toolbar">
                <div className="studio-toolbar__group">
                  <strong>Live Book Preview</strong>
                  <Badge tone="info">{TRIM_LABELS[activeProfile.config.trimSize]}</Badge>
                  <Badge tone="neutral">~{previewPages} pages</Badge>
                </div>

                <div className="studio-toolbar__group" data-testid="publish-device-switcher">
                  <Button
                    size="sm"
                    variant={previewDevice === 'print' ? 'primary' : 'ghost'}
                    onClick={() => setPreviewDevice('print')}
                    data-testid="device-print-btn"
                  >
                    <BookOpen size={13} style={{ marginRight: 4 }} />
                    Print
                  </Button>
                  <Button
                    size="sm"
                    variant={previewDevice === 'kindle' ? 'primary' : 'ghost'}
                    onClick={() => setPreviewDevice('kindle')}
                    data-testid="device-kindle-btn"
                  >
                    <Tablet size={13} style={{ marginRight: 4 }} />
                    Kindle
                  </Button>
                  <Button
                    size="sm"
                    variant={previewDevice === 'tablet' ? 'primary' : 'ghost'}
                    onClick={() => setPreviewDevice('tablet')}
                  >
                    Tablet
                  </Button>
                  <Button
                    size="sm"
                    variant={previewDevice === 'phone' ? 'primary' : 'ghost'}
                    onClick={() => setPreviewDevice('phone')}
                    data-testid="device-phone-btn"
                  >
                    <Smartphone size={13} style={{ marginRight: 4 }} />
                    Phone
                  </Button>

                  <span className="studio-toolbar__divider" aria-hidden="true" />

                  <select
                    aria-label="Book Style Preset"
                    className="ucs-select"
                    value={bookStyle}
                    onChange={(e) => {
                      const next = e.target.value as 'classic' | 'modern' | 'editorial';
                      setBookStyle(next);
                      void persistStyle({ bookStyle: next });
                    }}
                    data-testid="publish-style-select"
                  >
                    <option value="classic">Style: Classic Literary</option>
                    <option value="modern">Style: Modern Clean</option>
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

              {(() => {
                const blocksPerPage = Math.max(
                  1,
                  Math.ceil(previewDoc.document.content.length / Math.max(1, previewPages)),
                );
                const pageSliceCount = Math.max(
                  1,
                  Math.ceil(previewDoc.document.content.length / blocksPerPage),
                );
                const safePageIdx = Math.min(previewPageIndex, pageSliceCount - 1);
                const visibleNodes = previewDoc.document.content.slice(
                  safePageIdx * blocksPerPage,
                  (safePageIdx + 1) * blocksPerPage,
                );
                return (
                  <div className="ucs-preview-stage">
                    <div
                      className={`ucs-device-frame ucs-device-frame--${previewDevice} ucs-book-style--${bookStyle}`}
                      data-testid="publish-device-frame"
                    >
                      <div
                        className={`ucs-preview-sheet ucs-preview-sheet--${activeProfile.config.fontFamily} ucs-preview-sheet--zoom-${zoom} ${dropCaps ? 'ucs-preview-sheet--dropcaps' : ''}`}
                      >
                        {activeProfile.config.runningHeader ? (
                          <div className="ucs-preview-running-header">{manifest.title}</div>
                        ) : null}

                        {safePageIdx === 0 && coverPreviewUrl ? (
                          <div
                            style={{
                              textAlign: 'center',
                              marginBottom: '24px',
                              paddingBottom: '20px',
                              borderBottom: '1px dashed var(--ucs-color-border-strong)',
                            }}
                          >
                            <img
                              src={coverPreviewUrl}
                              alt={`${manifest.title} Cover`}
                              style={{
                                maxWidth: '240px',
                                maxHeight: '340px',
                                borderRadius: '4px',
                                boxShadow: 'var(--ucs-shadow-md)',
                              }}
                            />
                          </div>
                        ) : null}

                        {safePageIdx === 0 && activeProfile.config.includeTitlePage ? (
                          <div className="ucs-preview-titlepage">
                            <h1>{manifest.title}</h1>
                            {manifest.subtitle ? (
                              <p className="ucs-preview-subtitle">{manifest.subtitle}</p>
                            ) : null}
                            {manifest.author ? (
                              <p className="ucs-preview-author">{manifest.author}</p>
                            ) : null}
                            <span className="ucs-preview-edition-label">{activeProfile.name}</span>
                          </div>
                        ) : null}

                        {safePageIdx === 0 &&
                        activeProfile.config.includeToc &&
                        previewDoc.outline.length > 0 ? (
                          <div className="ucs-preview-toc">
                            <h2>Contents</h2>
                            <ol>
                              {previewDoc.outline.map((item) => (
                                <li key={item.id}>{item.text}</li>
                              ))}
                            </ol>
                          </div>
                        ) : null}

                        <div className="ucs-preview-body">
                          {visibleNodes.map((node, idx) =>
                            renderPreviewNode(
                              node,
                              `blk-${safePageIdx}-${idx}`,
                              previewAssets,
                              sceneBreakOrnament,
                            ),
                          )}
                        </div>

                        {activeProfile.config.pageNumbers ? (
                          <div className="ucs-preview-footer">{safePageIdx + 1}</div>
                        ) : null}
                      </div>
                    </div>

                    {pageSliceCount > 1 ? (
                      <div
                        className="studio-row"
                        style={{ justifyContent: 'center', marginTop: '12px' }}
                      >
                        <Button
                          size="sm"
                          disabled={safePageIdx <= 0}
                          onClick={() => setPreviewPageIndex((p) => Math.max(0, p - 1))}
                        >
                          ← Prev Sheet
                        </Button>
                        <span style={{ fontSize: '0.8125rem' }}>
                          Sheet {safePageIdx + 1} / {pageSliceCount}
                        </span>
                        <Button
                          size="sm"
                          disabled={safePageIdx >= pageSliceCount - 1}
                          onClick={() =>
                            setPreviewPageIndex((p) => Math.min(pageSliceCount - 1, p + 1))
                          }
                        >
                          Next Sheet →
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })()}
            </section>
          ) : null}

          <section className="studio-stack" aria-labelledby="export-history-heading">
            <h2 id="export-history-heading" className="studio-card__title" style={{ margin: 0 }}>
              Export History & Validation Reports ({jobs.length})
            </h2>
            {jobs.length === 0 ? (
              <EmptyState
                title="No exports generated yet"
                description="Export a validated PDF or EPUB 3 above; outputs are saved inside your project's exports/ folder."
              />
            ) : (
              <div className="recent-list" data-testid="export-jobs-list">
                {jobs.map((job) => (
                  <div key={job.id} className="studio-card studio-stack">
                    <div className="studio-row studio-row--between">
                      <div className="studio-row">
                        <Badge tone="info">{job.targetFormat.toUpperCase()}</Badge>
                        <Badge tone={job.report?.valid ? 'success' : 'danger'}>
                          {job.report?.valid ? 'Validated' : 'Validation Failed'}
                        </Badge>
                        {job.report ? (
                          <Badge tone="neutral">{job.report.byteSize} bytes</Badge>
                        ) : null}
                      </div>
                      <span className="ucs-field__hint">
                        {new Date(job.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {job.outputPath ? (
                      <span className="recent-item__path">{job.outputPath}</span>
                    ) : null}
                    {job.report ? (
                      <div className="studio-row" style={{ gap: '6px' }}>
                        {job.report.checks.map((c, idx) => (
                          <Badge key={idx} tone={c.passed ? 'success' : 'danger'}>
                            {c.passed ? '✓' : '✕'} {c.name}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
