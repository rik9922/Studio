import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AssetRecord,
  BibliographyResult,
  CitationPreflightReport,
  CitationStyle,
  DocumentSummary,
  DuplicateSourceGroup,
  ResearchAnnotation,
  ResearchAnnotationKind,
  ResearchImportFormat,
  ResearchSource,
  ResearchSourceType,
} from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import { sanitizeLinkHref } from '@ucs/domain';
import { invokeCommand } from '../ipc-client.js';

interface ResearchStudioViewProps {
  projectId: string;
  documents: DocumentSummary[];
  readOnly: boolean;
  onOpenDocument?: (documentId: string) => void;
}

const SOURCE_TYPE_LABELS: Record<ResearchSourceType, string> = {
  book: 'Book',
  article: 'Article / Paper',
  web: 'Web Source',
  pdf: 'PDF Document',
  interview: 'Interview',
  archive: 'Archive Record',
  other: 'Other',
};

const CITATION_STYLE_LABELS: Record<CitationStyle, string> = {
  apa: 'APA 7th',
  chicago: 'Chicago',
  mla: 'MLA 9th',
  bibtex: 'BibTeX',
};

export function ResearchStudioView({
  projectId,
  documents,
  readOnly,
  onOpenDocument,
}: ResearchStudioViewProps): React.ReactElement {
  const [sources, setSources] = useState<ResearchSource[]>([]);
  const [annotations, setAnnotations] = useState<ResearchAnnotation[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateSourceGroup[]>([]);
  const [bibliography, setBibliography] = useState<BibliographyResult | null>(null);
  const [citationStyle, setCitationStyle] = useState<CitationStyle>('apa');
  const [preflight, setPreflight] = useState<CitationPreflightReport | null>(null);

  const [filterQuery, setFilterQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | ResearchSourceType>('all');
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [importFormat, setImportFormat] = useState<ResearchImportFormat>('bibtex');
  const [importRawText, setImportRawText] = useState('');
  const [captureUrlInput, setCaptureUrlInput] = useState('');
  const [aiEnabled, setAiEnabled] = useState(false);
  const [capturingUrl, setCapturingUrl] = useState(false);
  const [activeAiRequestId, setActiveAiRequestId] = useState<string | null>(null);
  const [transcribingAudio, setTranscribingAudio] = useState(false);
  const [transcriptText, setTranscriptText] = useState<string | null>(null);
  const [semanticScores, setSemanticScores] = useState<Record<string, number> | null>(null);
  const [rankingAi, setRankingAi] = useState(false);

  // Source form fields
  const [sourceType, setSourceType] = useState<ResearchSourceType>('book');
  const [title, setTitle] = useState('');
  const [authorsText, setAuthorsText] = useState('');
  const [publisher, setPublisher] = useState('');
  const [publicationDate, setPublicationDate] = useState('');
  const [url, setUrl] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [assetId, setAssetId] = useState('');
  const [licenseNote, setLicenseNote] = useState('');
  const [provenance, setProvenance] = useState('');

  // Annotation form fields
  const [annKind, setAnnKind] = useState<ResearchAnnotationKind>('quote');
  const [annDocumentId, setAnnDocumentId] = useState('');
  const [annLocator, setAnnLocator] = useState('');
  const [annQuote, setAnnQuote] = useState('');
  const [annNote, setAnnNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'info' | 'success' | 'danger';
    text: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [srcList, annList, assetList, bib] = await Promise.all([
        invokeCommand('research.listSources', { projectId }),
        invokeCommand('research.listAnnotations', { projectId }),
        invokeCommand('asset.list', { projectId }),
        invokeCommand('research.generateBibliography', { projectId, style: citationStyle }),
      ]);
      setSources(srcList);
      setAnnotations(annList);
      setAssets(assetList);
      setBibliography(bib);
      try {
        const ai = await invokeCommand('ai.getStatus', {});
        setAiEnabled(ai.config.enabled);
      } catch {
        setAiEnabled(false);
      }
      setSelectedSourceId((prev) =>
        prev && srcList.some((s) => s.id === prev) ? prev : (srcList[0]?.id ?? ''),
      );
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to load research library.',
      });
    }
  }, [projectId, citationStyle]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const resetSourceForm = () => {
    setEditingSourceId(null);
    setSourceType('book');
    setTitle('');
    setAuthorsText('');
    setPublisher('');
    setPublicationDate('');
    setUrl('');
    setIdentifier('');
    setAssetId('');
    setLicenseNote('');
    setProvenance('');
  };

  const handleEditSource = (source: ResearchSource) => {
    setEditingSourceId(source.id);
    setSourceType(source.sourceType);
    setTitle(source.title);
    setAuthorsText(source.authors.join(', '));
    setPublisher(source.publisher ?? '');
    setPublicationDate(source.publicationDate ?? '');
    setUrl(source.url ?? '');
    setIdentifier(source.identifier ?? '');
    setAssetId(source.assetId ?? '');
    setLicenseNote(source.licenseNote ?? '');
    setProvenance(source.provenance ?? '');
  };

  const handleSaveSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || readOnly) return;
    setBusy(true);
    setStatusMsg(null);
    const authors = authorsText
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    try {
      if (editingSourceId) {
        const updated = await invokeCommand('research.updateSource', {
          projectId,
          sourceId: editingSourceId,
          sourceType,
          title: title.trim(),
          authors,
          publisher: publisher.trim() || null,
          publicationDate: publicationDate.trim() || null,
          url: url.trim() || null,
          identifier: identifier.trim() || null,
          assetId: assetId.trim() || null,
          licenseNote: licenseNote.trim() || null,
          provenance: provenance.trim() || null,
        });
        setStatusMsg({ tone: 'success', text: `Updated source "${updated.title}".` });
      } else {
        const created = await invokeCommand('research.createSource', {
          projectId,
          sourceType,
          title: title.trim(),
          authors,
          publisher: publisher.trim() || null,
          publicationDate: publicationDate.trim() || null,
          url: url.trim() || null,
          identifier: identifier.trim() || null,
          assetId: assetId.trim() || null,
          language: 'en',
          licenseNote: licenseNote.trim() || null,
          provenance: provenance.trim() || null,
        });
        setSelectedSourceId(created.id);
        setStatusMsg({ tone: 'success', text: `Added research source "${created.title}".` });
      }
      resetSourceForm();
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to save research source.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSource = async (source: ResearchSource) => {
    if (readOnly) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await invokeCommand('research.deleteSource', { projectId, sourceId: source.id });
      if (editingSourceId === source.id) resetSourceForm();
      setStatusMsg({ tone: 'info', text: `Removed source "${source.title}".` });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to delete source.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDetectDuplicates = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const groups = await invokeCommand('research.detectDuplicates', { projectId });
      setDuplicates(groups);
      setStatusMsg({
        tone: groups.length > 0 ? 'info' : 'success',
        text:
          groups.length > 0
            ? `Found ${groups.length} potential duplicate source group(s).`
            : 'No duplicate research sources detected.',
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Duplicate scan failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAnnotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSourceId || !annNote.trim() || readOnly) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await invokeCommand('research.createAnnotation', {
        projectId,
        sourceId: selectedSourceId,
        documentId: annDocumentId || null,
        kind: annKind,
        locator: annLocator.trim() || null,
        quoteText: annQuote.trim() || null,
        noteText: annNote.trim(),
      });
      setAnnLocator('');
      setAnnQuote('');
      setAnnNote('');
      setStatusMsg({ tone: 'success', text: 'Annotation saved to project database.' });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to create annotation.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAnnotation = async (annotationId: string) => {
    if (readOnly) return;
    setBusy(true);
    try {
      await invokeCommand('research.deleteAnnotation', { projectId, annotationId });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to delete annotation.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRunPreflight = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const report = await invokeCommand('research.preflight', { projectId });
      setPreflight(report);
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Citation preflight failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setStatusMsg({ tone: 'success', text: `${label} copied to clipboard.` });
    } catch {
      setStatusMsg({ tone: 'info', text: `${label} ready in panel below.` });
    }
  };

  const handleImportText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !importRawText.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await invokeCommand('research.importText', {
        projectId,
        format: importFormat,
        rawText: importRawText.trim(),
      });
      setImportRawText('');
      setStatusMsg({
        tone: res.importedCount > 0 ? 'success' : 'info',
        text: `Imported ${res.importedCount} ${importFormat.toUpperCase()} source(s)${
          res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} duplicate skipped)` : ''
        }.`,
      });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to parse research references.',
      });
    } finally {
      setBusy(false);
    }
  };

  const cancelActiveAiJob = async () => {
    if (!activeAiRequestId) return;
    try {
      await invokeCommand('ai.cancelJob', { requestId: activeAiRequestId });
    } catch {
      // ignore if already settled
    } finally {
      setActiveAiRequestId(null);
      setCapturingUrl(false);
      setTranscribingAudio(false);
      setRankingAi(false);
    }
  };

  const handleSemanticRankResearch = async (mode: 'rerank' | 'embed') => {
    const q = filterQuery.trim();
    if (!q || !aiEnabled) return;
    const reqId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `res-rank-${Date.now()}`;
    setActiveAiRequestId(reqId);
    setRankingAi(true);
    setStatusMsg(null);
    try {
      const res =
        mode === 'rerank'
          ? await invokeCommand('ai.rerankResearch', { projectId, query: q, requestId: reqId })
          : await invokeCommand('ai.embedResearch', { projectId, query: q, requestId: reqId });
      const scores: Record<string, number> = {};
      for (const r of res.results) {
        scores[r.sourceId] = r.score;
      }
      setSemanticScores(scores);
      setStatusMsg({
        tone: 'success',
        text: `Ranked ${res.results.length} research source(s) by ${mode === 'rerank' ? 'Jina Rerank' : 'Jina Embeddings'}.`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Semantic research ranking failed.',
      });
    } finally {
      setRankingAi(false);
      setActiveAiRequestId(null);
    }
  };

  const handleTranscribeAudioFile = async (file: File) => {
    if (!aiEnabled || readOnly) return;
    const reqId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `whisper-${Date.now()}`;
    setActiveAiRequestId(reqId);
    setTranscribingAudio(true);
    setStatusMsg(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Failed to read selected audio file.'));
        reader.readAsDataURL(file);
      });
      const res = await invokeCommand('ai.transcribeAudio', {
        projectId,
        audioBase64: dataUrl,
        fileName: file.name || 'voice-note.webm',
        mimeType: file.type || 'audio/webm',
        requestId: reqId,
      });
      setTranscriptText(res.text);
      setStatusMsg({
        tone: 'success',
        text: `Transcribed "${file.name}" (${res.model}).`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Audio transcription failed.',
      });
    } finally {
      setTranscribingAudio(false);
      setActiveAiRequestId(null);
    }
  };

  const filteredSources = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    const list = sources.filter((s) => {
      if (filterType !== 'all' && s.sourceType !== filterType) return false;
      if (semanticScores) return true;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.authors.some((a) => a.toLowerCase().includes(q)) ||
        (s.identifier ?? '').toLowerCase().includes(q)
      );
    });
    if (semanticScores) {
      return [...list].sort(
        (a, b) => (semanticScores[b.id] ?? -Infinity) - (semanticScores[a.id] ?? -Infinity),
      );
    }
    return list;
  }, [sources, filterQuery, filterType, semanticScores]);

  const citationBySourceId = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of bibliography?.entries ?? []) {
      map.set(entry.sourceId, entry.citation);
    }
    return map;
  }, [bibliography]);

  const selectedSource = sources.find((s) => s.id === selectedSourceId) ?? null;

  return (
    <div className="studio-stack" data-testid="research-studio-view">
      <div>
        <h1 className="studio-hero__title">Research Studio &amp; Citations</h1>
        <p className="studio-hero__lead">
          Manage structured source records, annotations linked to manuscript sections, duplicate
          detection, formatted bibliographies, and citation preflight checks.
        </p>
      </div>

      {statusMsg ? (
        <Banner tone={statusMsg.tone} data-testid="research-status-banner">
          {statusMsg.text}
        </Banner>
      ) : null}

      <div className="studio-row">
        <Badge tone="neutral">{sources.length} Sources</Badge>
        <Badge tone="neutral">{annotations.length} Annotations</Badge>
        <Button
          onClick={() => void handleDetectDuplicates()}
          disabled={busy}
          data-testid="research-duplicates-btn"
        >
          Check Duplicates
        </Button>
        <Button
          onClick={() => void handleRunPreflight()}
          disabled={busy}
          data-testid="research-preflight-btn"
        >
          Citation Preflight
        </Button>
      </div>

      {duplicates.length > 0 ? (
        <div
          className="studio-card studio-stack"
          style={{ gap: '8px' }}
          data-testid="research-duplicates-panel"
        >
          <strong>Potential Duplicate Sources</strong>
          {duplicates.map((group) => (
            <div key={`${group.reason}-${group.matchKey}`} style={{ fontSize: '0.875rem' }}>
              <Badge tone="warning">{group.reason}</Badge> <span>{group.titles.join(' / ')}</span>{' '}
              <span style={{ color: 'var(--ucs-color-text-secondary)' }}>({group.matchKey})</span>
            </div>
          ))}
        </div>
      ) : null}

      {preflight ? (
        <div
          className="studio-card studio-stack"
          style={{ gap: '8px' }}
          data-testid="research-preflight-panel"
        >
          <div className="studio-row" style={{ justifyContent: 'space-between' }}>
            <strong>Citation Preflight Report</strong>
            <span style={{ fontSize: '0.875rem', color: 'var(--ucs-color-text-secondary)' }}>
              {preflight.citedSources}/{preflight.totalSources} sources cited
            </span>
          </div>
          {preflight.uncitedSourceIds.length === 0 &&
          preflight.missingMetadataFindings.length === 0 &&
          preflight.brokenAssetLinkIds.length === 0 ? (
            <Badge tone="success">
              All sources have citations, valid assets, and core metadata.
            </Badge>
          ) : (
            <div className="studio-stack" style={{ gap: '6px', fontSize: '0.875rem' }}>
              {preflight.uncitedSourceIds.length > 0 ? (
                <div>
                  Uncited sources: <strong>{preflight.uncitedSourceIds.length}</strong> (add an
                  annotation linked to a document)
                </div>
              ) : null}
              {preflight.missingMetadataFindings.map((finding) => (
                <div key={finding.sourceId}>
                  <Badge tone="warning">Metadata</Badge> <strong>{finding.title}</strong> missing:{' '}
                  {finding.missingFields.join(', ')}
                </div>
              ))}
              {preflight.brokenAssetLinkIds.length > 0 ? (
                <div>
                  <Badge tone="danger">Asset</Badge> {preflight.brokenAssetLinkIds.length} source(s)
                  reference missing project assets.
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      <div className="ucs-research-3pane" data-testid="research-3pane-layout">
        {/* Pane 1: Source Library & Type Filters */}
        <div
          className="studio-card studio-stack ucs-research-pane"
          data-testid="research-source-list"
        >
          <div className="studio-row" style={{ justifyContent: 'space-between' }}>
            <strong>Library ({filteredSources.length})</strong>
            <select
              aria-label="Filter by source type"
              className="ucs-select"
              style={{ maxWidth: '130px' }}
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as 'all' | ResearchSourceType)}
            >
              <option value="all">All types</option>
              {(Object.keys(SOURCE_TYPE_LABELS) as ResearchSourceType[]).map((key) => (
                <option key={key} value={key}>
                  {SOURCE_TYPE_LABELS[key]}
                </option>
              ))}
            </select>
          </div>
          <input
            aria-label="Filter sources"
            className="ucs-input"
            placeholder="Search title, author, DOI…"
            value={filterQuery}
            onChange={(e) => {
              setFilterQuery(e.target.value);
              if (semanticScores) setSemanticScores(null);
            }}
          />
          {aiEnabled && sources.length > 0 ? (
            <div className="studio-row" style={{ gap: '6px' }}>
              {rankingAi && activeAiRequestId ? (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => void cancelActiveAiJob()}
                  data-testid="research-rank-cancel-btn"
                >
                  Cancel Rank
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    disabled={!filterQuery.trim() || rankingAi}
                    onClick={() => void handleSemanticRankResearch('rerank')}
                    data-testid="research-rerank-btn"
                  >
                    Semantic Rank
                  </Button>
                  <Button
                    size="sm"
                    disabled={!filterQuery.trim() || rankingAi}
                    onClick={() => void handleSemanticRankResearch('embed')}
                    data-testid="research-embed-btn"
                  >
                    Embed Rank
                  </Button>
                  {semanticScores ? (
                    <Button size="sm" variant="ghost" onClick={() => setSemanticScores(null)}>
                      Clear Rank
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {filteredSources.length === 0 ? (
            <EmptyState
              title="No research sources recorded"
              description="Capture books, articles, BibTeX/RIS/DOIs, or archival records offline."
            />
          ) : (
            <div className="studio-stack" style={{ gap: '8px' }}>
              {filteredSources.map((src) => {
                const safeUrl = src.url ? sanitizeLinkHref(src.url) : null;
                const formattedCitation = citationBySourceId.get(src.id);
                const sourceAnnotations = annotations.filter((a) => a.sourceId === src.id);
                const isSelected = selectedSource?.id === src.id;
                return (
                  <div
                    key={src.id}
                    className="studio-card"
                    onClick={() => setSelectedSourceId(src.id)}
                    style={{
                      padding: '10px',
                      cursor: 'pointer',
                      borderColor: isSelected ? 'var(--ucs-color-accent-primary)' : undefined,
                    }}
                  >
                    <div className="studio-stack" style={{ gap: '4px' }}>
                      <div
                        className="studio-row"
                        style={{ justifyContent: 'space-between', gap: '6px' }}
                      >
                        <strong style={{ fontSize: '0.875rem' }}>{src.title}</strong>
                        <div className="studio-row" style={{ gap: '4px' }}>
                          {semanticScores && typeof semanticScores[src.id] === 'number' ? (
                            <Badge tone="info">Rank {semanticScores[src.id]!.toFixed(2)}</Badge>
                          ) : null}
                          <Badge tone="neutral">{SOURCE_TYPE_LABELS[src.sourceType]}</Badge>
                        </div>
                      </div>
                      <span
                        style={{ fontSize: '0.78rem', color: 'var(--ucs-color-text-secondary)' }}
                      >
                        {src.authors.length > 0 ? src.authors.join(', ') : 'Unknown author'}
                        {src.publicationDate ? ` · ${src.publicationDate}` : ''}
                        {src.identifier ? ` · ${src.identifier}` : ''}
                      </span>
                      {safeUrl ? (
                        <span style={{ fontSize: '0.72rem', color: 'var(--ucs-color-text-muted)' }}>
                          {safeUrl}
                        </span>
                      ) : null}
                      {formattedCitation ? (
                        <span style={{ fontSize: '0.75rem', fontStyle: 'italic' }}>
                          {formattedCitation}
                        </span>
                      ) : null}
                      <div className="studio-row" style={{ gap: '6px', marginTop: '4px' }}>
                        {formattedCitation ? (
                          <Button
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleCopyText(formattedCitation, 'Citation');
                            }}
                          >
                            Copy Citation
                          </Button>
                        ) : null}
                        {!readOnly ? (
                          <>
                            <Button
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleEditSource(src);
                              }}
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={busy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeleteSource(src);
                              }}
                            >
                              Delete
                            </Button>
                          </>
                        ) : null}
                      </div>
                      {sourceAnnotations.length > 0 ? (
                        <div
                          className="studio-stack"
                          style={{
                            gap: '4px',
                            marginTop: '6px',
                            paddingLeft: '8px',
                            borderLeft: '2px solid var(--ucs-color-border)',
                          }}
                        >
                          {sourceAnnotations.map((ann) => {
                            const linkedDoc = ann.documentId
                              ? documents.find((d) => d.id === ann.documentId)
                              : null;
                            return (
                              <div key={ann.id} style={{ fontSize: '0.78rem' }}>
                                <Badge tone="neutral">{ann.kind}</Badge>{' '}
                                {ann.locator ? <strong>{ann.locator} — </strong> : null}
                                {ann.noteText}
                                {ann.quoteText ? (
                                  <div style={{ color: 'var(--ucs-color-text-secondary)' }}>
                                    “{ann.quoteText}”
                                  </div>
                                ) : null}
                                <div
                                  className="studio-row"
                                  style={{ gap: '6px', marginTop: '2px' }}
                                >
                                  {linkedDoc && onOpenDocument ? (
                                    <Button size="sm" onClick={() => onOpenDocument(linkedDoc.id)}>
                                      Open {linkedDoc.title}
                                    </Button>
                                  ) : null}
                                  {!readOnly ? (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => void handleDeleteAnnotation(ann.id)}
                                    >
                                      Remove
                                    </Button>
                                  ) : null}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Pane 2: Capture Form + BibTeX / RIS / DOI Quick Import */}
        <div className="studio-stack ucs-research-pane" style={{ gap: '12px' }}>
          <form
            onSubmit={handleSaveSource}
            className="studio-card studio-stack"
            data-testid="research-source-form"
          >
            <div className="studio-row" style={{ justifyContent: 'space-between' }}>
              <strong>{editingSourceId ? 'Edit Research Source' : 'Add Research Source'}</strong>
              {editingSourceId ? (
                <Button size="sm" variant="ghost" onClick={resetSourceForm}>
                  Cancel Edit
                </Button>
              ) : null}
            </div>

            <div className="studio-grid-2">
              <div className="ucs-field">
                <label htmlFor="res-source-type" className="ucs-field__label">
                  Source Type
                </label>
                <select
                  id="res-source-type"
                  className="ucs-select"
                  value={sourceType}
                  disabled={readOnly}
                  onChange={(e) => setSourceType(e.target.value as ResearchSourceType)}
                >
                  {(Object.keys(SOURCE_TYPE_LABELS) as ResearchSourceType[]).map((key) => (
                    <option key={key} value={key}>
                      {SOURCE_TYPE_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ucs-field">
                <label htmlFor="res-source-date" className="ucs-field__label">
                  Publication Year / Date
                </label>
                <input
                  id="res-source-date"
                  className="ucs-input"
                  placeholder="e.g. 2024"
                  value={publicationDate}
                  disabled={readOnly}
                  onChange={(e) => setPublicationDate(e.target.value)}
                />
              </div>
            </div>

            <div className="ucs-field">
              <label htmlFor="res-source-title" className="ucs-field__label">
                Title
              </label>
              <input
                id="res-source-title"
                data-testid="research-source-title-input"
                className="ucs-input"
                placeholder="e.g. The Craft of Typography"
                value={title}
                disabled={readOnly}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="ucs-field">
              <label htmlFor="res-source-authors" className="ucs-field__label">
                Authors (comma-separated)
              </label>
              <input
                id="res-source-authors"
                data-testid="research-source-authors-input"
                className="ucs-input"
                placeholder="e.g. Robert Bringhurst, Ellen Lupton"
                value={authorsText}
                disabled={readOnly}
                onChange={(e) => setAuthorsText(e.target.value)}
              />
            </div>

            <div className="studio-grid-2">
              <div className="ucs-field">
                <label htmlFor="res-source-publisher" className="ucs-field__label">
                  Publisher / Journal
                </label>
                <input
                  id="res-source-publisher"
                  className="ucs-input"
                  value={publisher}
                  disabled={readOnly}
                  onChange={(e) => setPublisher(e.target.value)}
                />
              </div>
              <div className="ucs-field">
                <label htmlFor="res-source-identifier" className="ucs-field__label">
                  ISBN / DOI / Archive ID
                </label>
                <input
                  id="res-source-identifier"
                  data-testid="research-source-identifier-input"
                  className="ucs-input"
                  value={identifier}
                  disabled={readOnly}
                  onChange={(e) => setIdentifier(e.target.value)}
                />
              </div>
            </div>

            <div className="studio-grid-2">
              <div className="ucs-field">
                <label htmlFor="res-source-url" className="ucs-field__label">
                  URL (https:// or http://)
                </label>
                <input
                  id="res-source-url"
                  className="ucs-input"
                  placeholder="https://example.org/reference"
                  value={url}
                  disabled={readOnly}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </div>
              <div className="ucs-field">
                <label htmlFor="res-source-asset" className="ucs-field__label">
                  Linked Local Asset
                </label>
                <select
                  id="res-source-asset"
                  className="ucs-select"
                  value={assetId}
                  disabled={readOnly}
                  onChange={(e) => setAssetId(e.target.value)}
                >
                  <option value="">None</option>
                  {assets.map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.originalName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="studio-grid-2">
              <div className="ucs-field">
                <label htmlFor="res-source-license" className="ucs-field__label">
                  Rights / License Note
                </label>
                <input
                  id="res-source-license"
                  className="ucs-input"
                  value={licenseNote}
                  disabled={readOnly}
                  onChange={(e) => setLicenseNote(e.target.value)}
                />
              </div>
              <div className="ucs-field">
                <label htmlFor="res-source-provenance" className="ucs-field__label">
                  Provenance / Collection Note
                </label>
                <input
                  id="res-source-provenance"
                  className="ucs-input"
                  value={provenance}
                  disabled={readOnly}
                  onChange={(e) => setProvenance(e.target.value)}
                />
              </div>
            </div>

            {!readOnly ? (
              <Button
                type="submit"
                variant="primary"
                disabled={busy}
                data-testid="research-save-source-btn"
              >
                {editingSourceId ? 'Save Source Changes' : 'Add Source to Library'}
              </Button>
            ) : null}
          </form>

          <form
            onSubmit={(e) => void handleImportText(e)}
            className="studio-card studio-stack"
            data-testid="research-import-card"
          >
            <div className="studio-row" style={{ justifyContent: 'space-between' }}>
              <strong>Import BibTeX / RIS / DOI</strong>
              <select
                aria-label="Reference import format"
                className="ucs-select"
                style={{ maxWidth: '130px' }}
                value={importFormat}
                disabled={readOnly}
                onChange={(e) => setImportFormat(e.target.value as ResearchImportFormat)}
                data-testid="research-import-format-select"
              >
                <option value="bibtex">BibTeX (.bib)</option>
                <option value="ris">RIS (.ris)</option>
                <option value="doi">DOI List</option>
              </select>
            </div>
            <textarea
              className="ucs-textarea"
              rows={4}
              placeholder={
                importFormat === 'bibtex'
                  ? '@book{bringhurst2004, title={The Elements of Typographic Style}, author={Robert Bringhurst}, year={2004}}'
                  : importFormat === 'ris'
                    ? 'TY  - BOOK\nTI  - Book Title\nAU  - Author Name\nPY  - 2024\nER  -'
                    : '10.1000/xyz123'
              }
              value={importRawText}
              disabled={readOnly}
              onChange={(e) => setImportRawText(e.target.value)}
              data-testid="research-import-raw-input"
            />
            {!readOnly ? (
              <Button
                type="submit"
                disabled={busy || !importRawText.trim()}
                data-testid="research-import-submit-btn"
              >
                Import References Offline
              </Button>
            ) : null}
          </form>

          {aiEnabled ? (
            <>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (readOnly || !captureUrlInput.trim()) return;
                  const reqId =
                    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                      ? crypto.randomUUID()
                      : `capture-${Date.now()}`;
                  setActiveAiRequestId(reqId);
                  setCapturingUrl(true);
                  setStatusMsg(null);
                  try {
                    const res = await invokeCommand('ai.captureUrl', {
                      projectId,
                      url: captureUrlInput.trim(),
                      createResearchSource: true,
                      requestId: reqId,
                    });
                    setCaptureUrlInput('');
                    setStatusMsg({
                      tone: 'success',
                      text: `Captured "${res.source?.title ?? 'Web Page'}" into SHA-256 Markdown asset (${res.asset.byteSize} bytes).`,
                    });
                    await loadAll();
                  } catch (err) {
                    setStatusMsg({
                      tone: 'danger',
                      text:
                        err instanceof Error
                          ? err.message
                          : 'Failed to capture URL via Jina Reader.',
                    });
                  } finally {
                    setCapturingUrl(false);
                    setActiveAiRequestId(null);
                  }
                }}
                className="studio-card studio-stack"
                data-testid="research-url-capture-card"
              >
                <div className="studio-row" style={{ justifyContent: 'space-between' }}>
                  <strong>Capture Web URL (Jina Reader)</strong>
                  <Badge tone="success">Enabled</Badge>
                </div>
                <input
                  type="url"
                  className="ucs-input"
                  placeholder="https://example.org/article"
                  value={captureUrlInput}
                  disabled={readOnly || capturingUrl}
                  onChange={(e) => setCaptureUrlInput(e.target.value)}
                  data-testid="research-capture-url-input"
                />
                {!readOnly ? (
                  <div className="studio-row" style={{ gap: '6px' }}>
                    <Button
                      type="submit"
                      disabled={capturingUrl || !captureUrlInput.trim()}
                      data-testid="research-capture-url-btn"
                    >
                      {capturingUrl ? 'Capturing Markdown…' : 'Capture URL to Asset'}
                    </Button>
                    {capturingUrl && activeAiRequestId ? (
                      <Button
                        type="button"
                        variant="danger"
                        onClick={() => void cancelActiveAiJob()}
                        data-testid="research-capture-cancel-btn"
                      >
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </form>

              {!readOnly ? (
                <div
                  className="studio-card studio-stack"
                  data-testid="research-audio-transcribe-card"
                >
                  <div className="studio-row" style={{ justifyContent: 'space-between' }}>
                    <strong>Transcribe Interview Audio (Groq Whisper)</strong>
                    <Badge tone="info">Opt-In</Badge>
                  </div>
                  <div className="studio-row" style={{ gap: '6px' }}>
                    <input
                      type="file"
                      accept="audio/*,.mp3,.wav,.m4a,.webm,.ogg,.flac"
                      disabled={transcribingAudio}
                      aria-label="Select audio file to transcribe"
                      data-testid="research-audio-file-input"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleTranscribeAudioFile(file);
                        e.currentTarget.value = '';
                      }}
                    />
                    {transcribingAudio && activeAiRequestId ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        onClick={() => void cancelActiveAiJob()}
                        data-testid="research-transcribe-cancel-btn"
                      >
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                  {transcriptText ? (
                    <div className="studio-stack" style={{ gap: '6px' }}>
                      <textarea
                        className="ucs-textarea"
                        rows={3}
                        value={transcriptText}
                        onChange={(e) => setTranscriptText(e.target.value)}
                        aria-label="Audio transcript"
                        data-testid="research-transcript-output"
                      />
                      <div className="studio-row" style={{ gap: '6px' }}>
                        <Button
                          size="sm"
                          onClick={() =>
                            setAnnNote((prev) =>
                              prev ? `${prev}\n\n${transcriptText}` : transcriptText,
                            )
                          }
                        >
                          Copy to Annotation Note
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setTranscriptText(null)}>
                          Clear
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        {/* Pane 3: Annotations & Bibliography */}
        <div className="studio-stack ucs-research-pane" style={{ gap: '12px' }}>
          <div className="studio-card studio-stack" data-testid="research-annotations-card">
            <strong>Annotations &amp; Evidence Notes</strong>
            {sources.length === 0 ? (
              <EmptyState
                title="No sources available yet"
                description="Add a source record first to attach quotes, paraphrases, and document links."
              />
            ) : (
              <form
                onSubmit={handleCreateAnnotation}
                className="studio-stack"
                style={{ gap: '10px' }}
              >
                <div className="studio-grid-2">
                  <div className="ucs-field">
                    <label htmlFor="ann-source" className="ucs-field__label">
                      Source Record
                    </label>
                    <select
                      id="ann-source"
                      className="ucs-select"
                      value={selectedSourceId}
                      onChange={(e) => setSelectedSourceId(e.target.value)}
                    >
                      {sources.map((src) => (
                        <option key={src.id} value={src.id}>
                          {src.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="ucs-field">
                    <label htmlFor="ann-doc" className="ucs-field__label">
                      Linked Manuscript Document
                    </label>
                    <select
                      id="ann-doc"
                      className="ucs-select"
                      value={annDocumentId}
                      disabled={readOnly}
                      onChange={(e) => setAnnDocumentId(e.target.value)}
                    >
                      <option value="">Project-wide (unlinked)</option>
                      {documents.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="studio-grid-2">
                  <div className="ucs-field">
                    <label htmlFor="ann-kind" className="ucs-field__label">
                      Kind
                    </label>
                    <select
                      id="ann-kind"
                      className="ucs-select"
                      value={annKind}
                      disabled={readOnly}
                      onChange={(e) => setAnnKind(e.target.value as ResearchAnnotationKind)}
                    >
                      <option value="quote">Direct Quote</option>
                      <option value="paraphrase">Paraphrase</option>
                      <option value="note">Research Note</option>
                    </select>
                  </div>
                  <div className="ucs-field">
                    <label htmlFor="ann-locator" className="ucs-field__label">
                      Page / Locator
                    </label>
                    <input
                      id="ann-locator"
                      className="ucs-input"
                      placeholder="e.g. p. 42, Fig. 3"
                      value={annLocator}
                      disabled={readOnly}
                      onChange={(e) => setAnnLocator(e.target.value)}
                    />
                  </div>
                </div>

                <div className="ucs-field">
                  <label htmlFor="ann-quote" className="ucs-field__label">
                    Excerpt / Quote (optional)
                  </label>
                  <textarea
                    id="ann-quote"
                    className="ucs-textarea"
                    rows={2}
                    value={annQuote}
                    disabled={readOnly}
                    onChange={(e) => setAnnQuote(e.target.value)}
                  />
                </div>

                <div className="ucs-field">
                  <label htmlFor="ann-note" className="ucs-field__label">
                    Synthesis / Commentary
                  </label>
                  <textarea
                    id="ann-note"
                    data-testid="research-annotation-note-input"
                    className="ucs-textarea"
                    rows={2}
                    value={annNote}
                    disabled={readOnly}
                    onChange={(e) => setAnnNote(e.target.value)}
                    required
                  />
                </div>

                {!readOnly ? (
                  <Button type="submit" disabled={busy} data-testid="research-save-annotation-btn">
                    Save Annotation
                  </Button>
                ) : null}
              </form>
            )}
          </div>

          <div className="studio-card studio-stack" data-testid="research-bibliography-card">
            <div className="studio-row" style={{ justifyContent: 'space-between' }}>
              <strong>Bibliography Export</strong>
              <div className="studio-row">
                <select
                  aria-label="Citation Style"
                  className="ucs-select"
                  value={citationStyle}
                  onChange={(e) => setCitationStyle(e.target.value as CitationStyle)}
                  data-testid="research-citation-style-select"
                >
                  {(Object.keys(CITATION_STYLE_LABELS) as CitationStyle[]).map((styleKey) => (
                    <option key={styleKey} value={styleKey}>
                      {CITATION_STYLE_LABELS[styleKey]}
                    </option>
                  ))}
                </select>
                {bibliography?.formattedText ? (
                  <Button
                    size="sm"
                    onClick={() => void handleCopyText(bibliography.formattedText, 'Bibliography')}
                  >
                    Copy All
                  </Button>
                ) : null}
              </div>
            </div>
            <pre
              data-testid="research-bibliography-output"
              style={{
                margin: 0,
                padding: '12px',
                borderRadius: '8px',
                backgroundColor: 'var(--ucs-color-surface-subtle)',
                border: '1px solid var(--ucs-color-border)',
                whiteSpace: 'pre-wrap',
                fontFamily: citationStyle === 'bibtex' ? 'monospace' : 'inherit',
                fontSize: '0.875rem',
              }}
            >
              {bibliography?.formattedText || 'Add sources above to generate formatted citations.'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
