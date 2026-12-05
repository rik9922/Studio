import React, { useCallback, useEffect, useState } from 'react';
import type { AssetAuditReport, AssetRecord } from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import { invokeCommand } from '../ipc-client.js';

interface AssetsStudioViewProps {
  projectId: string;
  readOnly: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AssetsStudioView({
  projectId,
  readOnly,
}: AssetsStudioViewProps): React.ReactElement {
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [manualPath, setManualPath] = useState('');
  const [auditReport, setAuditReport] = useState<AssetAuditReport | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'info' | 'success' | 'danger';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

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
        text: `Imported "${imported.originalName}" (SHA-256: ${imported.sha256.slice(0, 12)}…) into immutable assets store.`,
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
            Content-addressed SHA-256 asset store. Originals are never modified and missing
            references are detected automatically.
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
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleImportByPath(manualPath);
          }}
          className="studio-row"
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
      ) : null}

      {statusMsg ? <Banner tone={statusMsg.tone}>{statusMsg.text}</Banner> : null}

      {auditReport ? (
        <Banner tone={auditReport.ok ? 'success' : 'danger'}>
          {auditReport.ok
            ? `Audit passed at ${new Date(auditReport.checkedAt).toLocaleTimeString()}: ${auditReport.totalAssets} assets verified by SHA-256, ${auditReport.totalReferences} document references intact.`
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
                </div>
                <span className="recent-item__path" title={asset.sha256}>
                  sha256: {asset.sha256.slice(0, 16)}…
                </span>
                {!readOnly ? (
                  <div className="studio-row" style={{ marginTop: '4px' }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || asset.referenceCount > 0}
                      onClick={() => void handleDelete(asset)}
                      title={
                        asset.referenceCount > 0
                          ? 'Asset is currently referenced by a document'
                          : 'Delete unused asset'
                      }
                    >
                      Remove
                    </Button>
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
