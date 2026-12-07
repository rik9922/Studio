import React, { useCallback, useEffect, useState } from 'react';
import type { AssetAuditReport, AssetRecord } from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import { invokeCommand } from '../ipc-client.js';

interface AssetsStudioViewProps {
  projectId: string;
  readOnly: boolean;
  coverAssetId?: string | null;
  onSetCoverAsset?: (assetId: string | null) => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AssetsStudioView({
  projectId,
  readOnly,
  coverAssetId = null,
  onSetCoverAsset,
}: AssetsStudioViewProps): React.ReactElement {
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [manualPath, setManualPath] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [auditReport, setAuditReport] = useState<AssetAuditReport | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'info' | 'success' | 'danger';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [ocrRequestId, setOcrRequestId] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<{
    assetName: string;
    model: string;
    markdown: string;
  } | null>(null);

  const loadAssets = useCallback(async () => {
    try {
      const list = await invokeCommand('asset.list', { projectId });
      setAssets(list);
      const thumbs: Record<string, string> = {};
      for (const a of list) {
        if (a.mimeType.startsWith('image/') && a.byteSize <= 5 * 1024 * 1024) {
          try {
            const res = await invokeCommand('asset.readDataUrl', { projectId, assetId: a.id });
            thumbs[a.id] = res.dataUrl;
          } catch {
            // missing file will be caught by audit
          }
        }
      }
      setThumbnails(thumbs);
      try {
        const ai = await invokeCommand('ai.getStatus', {});
        setAiEnabled(ai.config.enabled);
      } catch {
        setAiEnabled(false);
      }
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to load project assets.',
      });
    }
  }, [projectId]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  const handleImportByPath = async (sourcePath: string) => {
    if (!sourcePath.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const imported = await invokeCommand('asset.import', {
        projectId,
        sourcePath: sourcePath.trim(),
      });
      setManualPath('');
      setStatusMsg({
        tone: 'success',
        text: `Imported "${imported.originalName}" into Project Assets.`,
      });
      await loadAssets();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Asset import failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleOcrAsset = async (asset: AssetRecord) => {
    const reqId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ocr-${Date.now()}`;
    setOcrRequestId(reqId);
    setStatusMsg(null);
    try {
      const res = await invokeCommand('ai.ocrImage', {
        projectId,
        assetId: asset.id,
        requestId: reqId,
      });
      setOcrResult({
        assetName: asset.originalName,
        model: res.model,
        markdown: res.markdown,
      });
      setStatusMsg({
        tone: 'success',
        text: `Extracted text from "${asset.originalName}" (${res.model}).`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'OCR extraction failed or cancelled.',
      });
    } finally {
      setOcrRequestId(null);
    }
  };

  const handleCancelOcr = async () => {
    if (!ocrRequestId) return;
    try {
      await invokeCommand('ai.cancelJob', { requestId: ocrRequestId });
    } catch {
      // ignore if already settled
    } finally {
      setOcrRequestId(null);
    }
  };

  const handlePickAndImport = async () => {
    const picked = await invokeCommand('workspace.pickFile', {
      title: 'Import Image or Project Asset',
      filters: [
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (!picked.cancelled && picked.path) {
      await handleImportByPath(picked.path);
    }
  };

  const handleAudit = async () => {
    setBusy(true);
    try {
      const report = await invokeCommand('asset.audit', { projectId });
      setAuditReport(report);
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Asset audit failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (asset: AssetRecord) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await invokeCommand('asset.delete', { projectId, assetId: asset.id });
      setStatusMsg({ tone: 'info', text: `Removed asset "${asset.originalName}" from registry.` });
      await loadAssets();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Could not delete asset.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="studio-stack" data-testid="assets-studio-view">
      <div className="studio-row studio-row--between">
        <div>
          <h1 className="studio-hero__title">Project Assets</h1>
          <p className="studio-hero__lead">
            Project media library. Originals are preserved safely and missing references are
            detected automatically.
          </p>
        </div>
        <div className="studio-row">
          <Button onClick={() => void handleAudit()} disabled={busy} data-testid="asset-audit-btn">
            Audit Integrity
          </Button>
          {!readOnly ? (
            <Button
              variant="primary"
              onClick={() => void handlePickAndImport()}
              disabled={busy}
              data-testid="asset-pick-import-btn"
            >
              Import File…
            </Button>
          ) : null}
        </div>
      </div>

      {!readOnly ? (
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
            const files = Array.from(e.dataTransfer.files ?? []);
            const first = files[0];
            if (!first) return;
            const resolved =
              window.studioApi?.getPathForFile?.(first) ??
              ((first as File & { path?: string }).path || null);
            if (resolved) {
              void handleImportByPath(resolved);
            } else {
              setStatusMsg({
                tone: 'danger',
                text: 'Could not read dropped file path. Use Import File… to browse.',
              });
            }
          }}
        >
          <span className="ucs-dropzone__label">
            Drop an image or media file here, or click Import File…
          </span>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleImportByPath(manualPath);
            }}
            className="studio-row"
            style={{ width: '100%' }}
          >
            <input
              className="ucs-input"
              style={{ flex: 1 }}
              placeholder="Or enter local file path to import (PNG, JPEG, SVG, WebP, etc.)…"
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              data-testid="asset-import-path-input"
              aria-label="Asset file path"
            />
            <Button
              type="submit"
              disabled={busy || !manualPath.trim()}
              data-testid="asset-import-path-submit"
            >
              Import Path
            </Button>
          </form>
        </div>
      ) : null}

      {statusMsg ? <Banner tone={statusMsg.tone}>{statusMsg.text}</Banner> : null}

      {ocrResult ? (
        <div className="studio-card studio-stack" data-testid="asset-ocr-result-panel">
          <div className="studio-row studio-row--between">
            <strong>
              OCR Result: {ocrResult.assetName} ({ocrResult.model})
            </strong>
            <div className="studio-row" style={{ gap: '6px' }}>
              <Button
                size="sm"
                onClick={() => void navigator.clipboard?.writeText(ocrResult.markdown)}
              >
                Copy Markdown
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setOcrResult(null)}>
                Dismiss
              </Button>
            </div>
          </div>
          <pre
            style={{
              margin: 0,
              padding: '10px',
              borderRadius: '6px',
              border: '1px solid var(--ucs-color-border)',
              background: 'var(--ucs-color-surface)',
              whiteSpace: 'pre-wrap',
              fontSize: '0.8rem',
            }}
          >
            {ocrResult.markdown}
          </pre>
        </div>
      ) : null}

      {auditReport ? (
        <Banner tone={auditReport.ok ? 'success' : 'danger'}>
          {auditReport.ok
            ? `Audit passed at ${new Date(auditReport.checkedAt).toLocaleTimeString()}: ${auditReport.totalAssets} assets verified, ${auditReport.totalReferences} document references intact.`
            : `Audit detected ${auditReport.issues.length} issue(s): ${auditReport.issues.map((i) => i.message).join(' | ')}`}
        </Banner>
      ) : null}

      {assets.length === 0 ? (
        <EmptyState
          title="No assets imported yet"
          description="Import images or source files to embed them in manuscripts and editions offline."
        />
      ) : (
        <div className="ucs-asset-grid" data-testid="assets-list">
          {assets.map((asset) => (
            <div key={asset.id} className="ucs-asset-card">
              <div className="ucs-asset-card__thumb">
                {thumbnails[asset.id] ? (
                  <img src={thumbnails[asset.id]} alt={asset.originalName} />
                ) : (
                  <span className="studio-mono">{asset.mimeType}</span>
                )}
              </div>
              <div className="ucs-asset-card__body">
                <strong className="recent-item__title">{asset.originalName}</strong>
                <div className="studio-row" style={{ gap: '6px' }}>
                  <Badge tone="neutral">{formatBytes(asset.byteSize)}</Badge>
                  {asset.width && asset.height ? (
                    <Badge tone="info">
                      {asset.width}×{asset.height}
                    </Badge>
                  ) : null}
                  <Badge tone={asset.referenceCount > 0 ? 'success' : 'neutral'}>
                    {asset.referenceCount} {asset.referenceCount === 1 ? 'ref' : 'refs'}
                  </Badge>
                  {coverAssetId === asset.id ? <Badge tone="info">Book Cover</Badge> : null}
                </div>
                <span className="recent-item__path" title={asset.sha256}>
                  {asset.mimeType}
                </span>
                {!readOnly ? (
                  <div className="studio-row" style={{ marginTop: '4px', gap: '6px' }}>
                    {asset.mimeType.startsWith('image/') && onSetCoverAsset ? (
                      <Button
                        size="sm"
                        variant={coverAssetId === asset.id ? 'primary' : 'default'}
                        disabled={busy}
                        data-testid={`asset-set-cover-${asset.id}`}
                        onClick={() =>
                          void onSetCoverAsset(coverAssetId === asset.id ? null : asset.id)
                        }
                      >
                        {coverAssetId === asset.id ? 'Cover ✓' : 'Set as Cover'}
                      </Button>
                    ) : null}
                    {aiEnabled && asset.mimeType.startsWith('image/') ? (
                      ocrRequestId ? (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => void handleCancelOcr()}
                          data-testid="asset-ocr-cancel-btn"
                        >
                          Cancel OCR
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          disabled={busy || Boolean(ocrRequestId)}
                          data-testid={`asset-ocr-${asset.id}`}
                          onClick={() => void handleOcrAsset(asset)}
                        >
                          Extract Text (OCR)
                        </Button>
                      )
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || asset.referenceCount > 0 || coverAssetId === asset.id}
                      onClick={() => void handleDelete(asset)}
                      title={
                        coverAssetId === asset.id
                          ? 'Asset is currently assigned as Book Cover'
                          : asset.referenceCount > 0
                            ? 'Asset is currently referenced by a document'
                            : 'Delete unused asset'
                      }
                    >
                      Remove
                    </Button>
                  </div>
                ) : aiEnabled && asset.mimeType.startsWith('image/') ? (
                  <div className="studio-row" style={{ marginTop: '4px', gap: '6px' }}>
                    {ocrRequestId ? (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => void handleCancelOcr()}
                        data-testid="asset-ocr-cancel-btn"
                      >
                        Cancel OCR
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        disabled={busy || Boolean(ocrRequestId)}
                        data-testid={`asset-ocr-${asset.id}`}
                        onClick={() => void handleOcrAsset(asset)}
                      >
                        Extract Text (OCR)
                      </Button>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
