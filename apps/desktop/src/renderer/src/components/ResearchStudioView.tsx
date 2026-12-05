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
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);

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

  const filteredSources = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.authors.some((a) => a.toLowerCase().includes(q)) ||
        (s.identifier ?? '').toLowerCase().includes(q),
    );
  }, [sources, filterQuery]);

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

      <div className="studio-grid-2">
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
      </div>

      <div className="studio-card studio-stack" data-testid="research-source-list">
        <div className="studio-row" style={{ justifyContent: 'space-between' }}>
          <strong>Source Library ({filteredSources.length})</strong>
          <input
            aria-label="Filter sources"
            className="ucs-input"
            style={{ maxWidth: '280px' }}
            placeholder="Filter by title, author, ID…"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
          />
        </div>

        {filteredSources.length === 0 ? (
          <EmptyState
            title="No research sources recorded"
            description="Capture books, articles, archival records, or URLs to cite and annotate them offline."
          />
        ) : (
          <div className="studio-stack" style={{ gap: '8px' }}>
            {filteredSources.map((src) => {
              const safeUrl = src.url ? sanitizeLinkHref(src.url) : null;
              const formattedCitation = citationBySourceId.get(src.id);
              const sourceAnnotations = annotations.filter((a) => a.sourceId === src.id);
              return (
                <div
                  key={src.id}
                  className="studio-card"
                  style={{
                    padding: '12px',
                    borderColor:
                      selectedSource?.id === src.id ? 'var(--ucs-color-accent-primary)' : undefined,
                  }}
                >
                  <div className="studio-row" style={{ justifyContent: 'space-between' }}>
                    <div className="studio-stack" style={{ gap: '4px' }}>
                      <div className="studio-row" style={{ gap: '8px' }}>
                        <strong>{src.title}</strong>
                        <Badge tone="neutral">{SOURCE_TYPE_LABELS[src.sourceType]}</Badge>
                        {src.publicationDate ? (
                          <Badge tone="neutral">{src.publicationDate}</Badge>
                        ) : null}
                      </div>
                      <span
                        style={{ fontSize: '0.8125rem', color: 'var(--ucs-color-text-secondary)' }}
                      >
                        {src.authors.length > 0 ? src.authors.join(', ') : 'Unknown author'}
                        {src.publisher ? ` · ${src.publisher}` : ''}
                        {src.identifier ? ` · ${src.identifier}` : ''}
                      </span>
                      {safeUrl ? (
                        <span style={{ fontSize: '0.75rem', color: 'var(--ucs-color-text-muted)' }}>
                          {safeUrl}
                        </span>
                      ) : null}
                      {formattedCitation ? (
                        <span style={{ fontSize: '0.8125rem', fontStyle: 'italic' }}>
                          {formattedCitation}
                        </span>
                      ) : null}
                    </div>

                    <div className="studio-row">
                      {formattedCitation ? (
                        <Button
                          size="sm"
                          onClick={() => void handleCopyText(formattedCitation, 'Citation')}
                        >
                          Copy Citation
                        </Button>
                      ) : null}
                      {!readOnly ? (
                        <>
                          <Button size="sm" onClick={() => handleEditSource(src)}>
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={busy}
                            onClick={() => void handleDeleteSource(src)}
                          >
                            Delete
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>

                  {sourceAnnotations.length > 0 ? (
                    <div
                      className="studio-stack"
                      style={{
                        gap: '6px',
                        marginTop: '10px',
                        paddingLeft: '12px',
                        borderLeft: '2px solid var(--ucs-color-border)',
                      }}
                    >
                      {sourceAnnotations.map((ann) => {
                        const linkedDoc = ann.documentId
                          ? documents.find((d) => d.id === ann.documentId)
                          : null;
                        return (
                          <div
                            key={ann.id}
                            className="studio-row"
                            style={{ justifyContent: 'space-between' }}
                          >
                            <div
                              className="studio-stack"
                              style={{ gap: '2px', fontSize: '0.8125rem' }}
                            >
                              <div>
                                <Badge tone="neutral">{ann.kind}</Badge>{' '}
                                {ann.locator ? <strong>{ann.locator} — </strong> : null}
                                {ann.noteText}
                              </div>
                              {ann.quoteText ? (
                                <blockquote
                                  style={{
                                    margin: '2px 0',
                                    color: 'var(--ucs-color-text-secondary)',
                                  }}
                                >
                                  “{ann.quoteText}”
                                </blockquote>
                              ) : null}
                            </div>
                            <div className="studio-row">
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
              );
            })}
          </div>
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
  );
}
