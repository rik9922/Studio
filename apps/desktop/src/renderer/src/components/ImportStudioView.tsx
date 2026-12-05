import React, { useCallback, useEffect, useState } from 'react';
import type { ImportJobRecord } from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import { invokeCommand } from '../ipc-client.js';

interface ImportStudioViewProps {
  projectId: string;
  readOnly: boolean;
  onDocumentImported: (documentId: string) => Promise<void>;
  onOpenDocument: (documentId: string) => void;
}

export function ImportStudioView({
  projectId,
  readOnly,
  onDocumentImported,
  onOpenDocument,
}: ImportStudioViewProps): React.ReactElement {
  const [jobs, setJobs] = useState<ImportJobRecord[]>([]);
  const [sourceFormat, setSourceFormat] = useState<'markdown' | 'docx'>('markdown');
  const [filePath, setFilePath] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const loadJobs = useCallback(async () => {
    try {
      const list = await invokeCommand('import.listJobs', { projectId });
      setJobs(list);
    } catch {
      // ignore load error
    }
  }, [projectId]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const handleBrowse = async () => {
    const picked = await invokeCommand('workspace.pickFile', {
      title: sourceFormat === 'markdown' ? 'Select Markdown File' : 'Select DOCX File',
      filters:
        sourceFormat === 'markdown'
          ? [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }]
          : [{ name: 'Word Document', extensions: ['docx'] }],
    });
    if (!picked.cancelled && picked.path) {
      setFilePath(picked.path);
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!filePath.trim()) return;
    setBusy(true);
    setStatus(null);
    try {
      const command = sourceFormat === 'markdown' ? 'import.markdown' : 'import.docx';
      const result = await invokeCommand(command, {
        projectId,
        sourcePath: filePath.trim(),
        ...(customTitle.trim() ? { title: customTitle.trim() } : {}),
      });
      setFilePath('');
      setCustomTitle('');
      setStatus({
        tone: 'success',
        text: `Imported "${result.document.title}" non-destructively (original preserved in Project Assets).`,
      });
      await loadJobs();
      await onDocumentImported(result.document.id);
    } catch (err) {
      setStatus({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Import failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="studio-stack" data-testid="import-studio-view">
      <div>
        <h1 className="studio-hero__title">Non-Destructive Import Studio</h1>
        <p className="studio-hero__lead">
          Import Markdown or DOCX manuscripts into structured documents. Source files are preserved
          safely alongside a detailed conversion report.
        </p>
      </div>

      {!readOnly ? (
        <form onSubmit={handleImport} className="studio-card studio-stack">
          <div className="studio-row">
            <Button
              size="sm"
              variant={sourceFormat === 'markdown' ? 'primary' : 'default'}
              onClick={() => setSourceFormat('markdown')}
              data-testid="import-format-markdown"
            >
              Markdown (.md)
            </Button>
            <Button
              size="sm"
              variant={sourceFormat === 'docx' ? 'primary' : 'default'}
              onClick={() => setSourceFormat('docx')}
              data-testid="import-format-docx"
            >
              Word Document (.docx)
            </Button>
          </div>

          <div
            className={`ucs-dropzone ${dragOver ? 'ucs-dropzone--active' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const first = Array.from(e.dataTransfer.files ?? [])[0];
              if (!first) return;
              const resolved =
                window.studioApi?.getPathForFile?.(first) ??
                ((first as File & { path?: string }).path || null);
              if (!resolved) {
                setStatus({
                  tone: 'danger',
                  text: 'Could not read dropped file path. Use Browse… to pick a file.',
                });
                return;
              }
              if (resolved.toLowerCase().endsWith('.docx')) {
                setSourceFormat('docx');
              } else {
                setSourceFormat('markdown');
              }
              setFilePath(resolved);
            }}
          >
            <span className="ucs-dropzone__label">
              Drop a .md or .docx file here, or choose one below
            </span>
            <div className="ucs-field" style={{ width: '100%' }}>
              <label htmlFor="import-file-path" className="ucs-field__label">
                Source File Path
              </label>
              <div className="studio-row">
                <input
                  id="import-file-path"
                  data-testid="import-source-path-input"
                  className="ucs-input"
                  style={{ flex: 1 }}
                  placeholder={
                    sourceFormat === 'markdown'
                      ? '/path/to/manuscript.md'
                      : '/path/to/manuscript.docx'
                  }
                  value={filePath}
                  onChange={(e) => setFilePath(e.target.value)}
                  required
                />
                <Button onClick={() => void handleBrowse()} disabled={busy}>
                  Browse…
                </Button>
              </div>
            </div>
          </div>

          <div className="ucs-field">
            <label htmlFor="import-doc-title" className="ucs-field__label">
              Document Title Override (Optional)
            </label>
            <input
              id="import-doc-title"
              className="ucs-input"
              placeholder="Defaults to first H1 heading or filename"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
            />
          </div>

          <div className="studio-row">
            <Button
              type="submit"
              variant="primary"
              disabled={busy || !filePath.trim()}
              data-testid="import-submit-btn"
            >
              {busy
                ? 'Importing…'
                : sourceFormat === 'markdown'
                  ? 'Import Markdown'
                  : 'Import DOCX'}
            </Button>
          </div>
        </form>
      ) : (
        <Banner tone="warning">
          Imports are disabled while this project is open in read-only mode.
        </Banner>
      )}

      {status ? <Banner tone={status.tone}>{status.text}</Banner> : null}

      <section className="studio-stack" aria-labelledby="import-history-heading">
        <h2 id="import-history-heading" className="studio-card__title" style={{ margin: 0 }}>
          Import History & Conversion Reports ({jobs.length})
        </h2>
        {jobs.length === 0 ? (
          <EmptyState
            title="No imports recorded yet"
            description="Import a Markdown or DOCX file above to inspect its construct-level conversion report."
          />
        ) : (
          <div className="recent-list" data-testid="import-jobs-list">
            {jobs.map((job) => (
              <div key={job.id} className="studio-card studio-stack">
                <div className="studio-row studio-row--between">
                  <div className="studio-row">
                    <strong>{job.sourceName}</strong>
                    <Badge
                      tone={
                        job.status === 'completed'
                          ? 'success'
                          : job.status === 'partial'
                            ? 'warning'
                            : 'danger'
                      }
                    >
                      {job.status}
                    </Badge>
                    {job.report ? <Badge tone="info">{job.report.sourceFormat}</Badge> : null}
                  </div>
                  {job.report?.createdDocumentId ? (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => onOpenDocument(job.report!.createdDocumentId)}
                    >
                      Open Document
                    </Button>
                  ) : null}
                </div>

                {job.report ? (
                  <>
                    <div className="studio-row" style={{ gap: '8px' }}>
                      <Badge tone="neutral">Headings: {job.report.convertedCounts.headings}</Badge>
                      <Badge tone="neutral">
                        Paragraphs: {job.report.convertedCounts.paragraphs}
                      </Badge>
                      <Badge tone="neutral">Lists: {job.report.convertedCounts.lists}</Badge>
                      <Badge tone="neutral">Tables: {job.report.convertedCounts.tables}</Badge>
                      <Badge tone="neutral">Images: {job.report.convertedCounts.images}</Badge>
                      <Badge tone="neutral">Quotes: {job.report.convertedCounts.blockquotes}</Badge>
                      <Badge tone="neutral">Code: {job.report.convertedCounts.codeBlocks}</Badge>
                    </div>
                    {job.report.unsupportedConstructs.length > 0 ? (
                      <Banner tone="warning">
                        Unsupported constructs reported:{' '}
                        {job.report.unsupportedConstructs
                          .map((u) => `${u.construct} (×${u.count})`)
                          .join(', ')}
                      </Banner>
                    ) : null}
                    {job.report.warnings.length > 0 ? (
                      <p className="ucs-field__hint" style={{ margin: 0 }}>
                        Notes: {job.report.warnings.join(' · ')}
                      </p>
                    ) : null}
                  </>
                ) : null}

                <span className="recent-item__path">
                  Imported {new Date(job.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
