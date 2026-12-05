import React, { useCallback, useEffect, useState } from 'react';
import type {
  DocumentContentResult,
  SyncConfig,
  SyncConflictRecord,
  SyncMode,
  SyncRunResult,
} from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import { invokeCommand } from '../ipc-client.js';

interface SyncStudioViewProps {
  projectId: string;
  readOnly: boolean;
  onDocumentModified?: (updated: DocumentContentResult) => void;
}

const SYNC_MODE_LABELS: Record<SyncMode, string> = {
  'offline-only': 'Offline-Only (Default, Zero Network)',
  'local-folder-sync': 'Local Shared Folder Sync (Peer Snapshots)',
  'remote-endpoint': 'Custom Sync Endpoint (Opt-In)',
};

export function SyncStudioView({
  projectId,
  readOnly,
  onDocumentModified,
}: SyncStudioViewProps): React.ReactElement {
  const [config, setConfig] = useState<SyncConfig | null>(null);
  const [mode, setMode] = useState<SyncMode>('offline-only');
  const [targetLocation, setTargetLocation] = useState('');
  const [autoSyncOnSave, setAutoSyncOnSave] = useState(false);
  const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([]);
  const [lastRun, setLastRun] = useState<SyncRunResult | null>(null);
  const [mergeDrafts, setMergeDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'info' | 'success' | 'danger';
    text: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [cfg, conflictList] = await Promise.all([
        invokeCommand('sync.getStatus', { projectId }),
        invokeCommand('sync.listConflicts', { projectId }),
      ]);
      setConfig(cfg);
      setMode(cfg.mode);
      setTargetLocation(cfg.targetLocation ?? '');
      setAutoSyncOnSave(cfg.autoSyncOnSave);
      setConflicts(conflictList);
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to load sync configuration.',
      });
    }
  }, [projectId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleBrowseFolder = async () => {
    const picked = await invokeCommand('workspace.pickDirectory', {
      title: 'Select Shared Folder for Local-First Sync',
    });
    if (!picked.cancelled && picked.path) {
      setTargetLocation(picked.path);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const saved = await invokeCommand('sync.configure', {
        projectId,
        mode,
        targetLocation: mode === 'offline-only' ? null : targetLocation.trim() || null,
        autoSyncOnSave,
      });
      setConfig(saved);
      setStatusMsg({
        tone: 'success',
        text: `Sync configuration saved (${SYNC_MODE_LABELS[saved.mode]}).`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to save sync configuration.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRunSync = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const result = await invokeCommand('sync.runNow', { projectId });
      setLastRun(result);
      setStatusMsg({
        tone: result.conflictsDetected > 0 ? 'info' : 'success',
        text: result.message,
      });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Sync run failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveConflict = async (
    conflictId: string,
    resolution: 'keep-local' | 'use-remote' | 'manual-merge',
  ) => {
    if (readOnly) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await invokeCommand('sync.resolveConflict', {
        projectId,
        conflictId,
        resolution,
        ...(resolution === 'manual-merge' ? { mergedText: mergeDrafts[conflictId] ?? '' } : {}),
      });
      if (res.updatedDocument && onDocumentModified) {
        onDocumentModified(res.updatedDocument);
      }
      setStatusMsg({
        tone: 'success',
        text: `Conflict resolved via "${resolution}" and recorded in revision history.`,
      });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to resolve conflict.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportAudit = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await invokeCommand('sync.exportAuditLog', { projectId });
      setStatusMsg({
        tone: 'success',
        text: `Exported sync audit log (${res.conflictCount} record(s)) to ${res.auditPath}.`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to export sync audit log.',
      });
    } finally {
      setBusy(false);
    }
  };

  const openConflicts = conflicts.filter((c) => c.status === 'open');

  return (
    <div className="studio-stack" data-testid="sync-studio-view">
      <div>
        <h1 className="studio-hero__title">Optional Sync &amp; Collaboration Conflicts</h1>
        <p className="studio-hero__lead">
          Local editing never blocks on network connectivity. Opt into local shared-folder peer
          snapshots or configure a sync endpoint with explicit conflict resolution and audit export.
        </p>
      </div>

      {statusMsg ? (
        <Banner tone={statusMsg.tone} data-testid="sync-status-banner">
          {statusMsg.text}
        </Banner>
      ) : null}

      <div className="studio-row">
        <Badge tone={config?.mode === 'offline-only' ? 'neutral' : 'success'}>
          Mode: {config ? SYNC_MODE_LABELS[config.mode] : 'Loading…'}
        </Badge>
        <Badge tone={openConflicts.length > 0 ? 'warning' : 'success'}>
          {openConflicts.length} Open Conflicts
        </Badge>
        {config?.lastSyncedAt ? (
          <Badge tone="neutral">Last Sync: {new Date(config.lastSyncedAt).toLocaleString()}</Badge>
        ) : null}
      </div>

      <form onSubmit={handleSaveConfig} className="studio-card studio-stack">
        <strong>Sync Transport Configuration</strong>
        <div className="ucs-field">
          <label htmlFor="sync-mode-select" className="ucs-field__label">
            Sync Mode
          </label>
          <select
            id="sync-mode-select"
            data-testid="sync-mode-select"
            className="ucs-select"
            value={mode}
            disabled={readOnly}
            onChange={(e) => setMode(e.target.value as SyncMode)}
          >
            {(Object.keys(SYNC_MODE_LABELS) as SyncMode[]).map((k) => (
              <option key={k} value={k}>
                {SYNC_MODE_LABELS[k]}
              </option>
            ))}
          </select>
        </div>

        {mode !== 'offline-only' ? (
          <div className="ucs-field">
            <label htmlFor="sync-target-input" className="ucs-field__label">
              {mode === 'local-folder-sync' ? 'Shared Folder Path' : 'Endpoint URL (https://)'}
            </label>
            <div className="studio-row">
              <input
                id="sync-target-input"
                data-testid="sync-target-input"
                className="ucs-input"
                style={{ flex: 1 }}
                placeholder={
                  mode === 'local-folder-sync'
                    ? '/path/to/shared-sync-folder'
                    : 'https://sync.example.org/ucs'
                }
                value={targetLocation}
                disabled={readOnly}
                onChange={(e) => setTargetLocation(e.target.value)}
              />
              {mode === 'local-folder-sync' && !readOnly ? (
                <Button onClick={() => void handleBrowseFolder()} disabled={busy}>
                  Browse…
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        <label className="studio-row" style={{ gap: '8px', fontSize: '0.875rem' }}>
          <input
            type="checkbox"
            checked={autoSyncOnSave}
            disabled={readOnly || mode === 'offline-only'}
            onChange={(e) => setAutoSyncOnSave(e.target.checked)}
          />
          <span>Remember preference to sync automatically when peer is reachable</span>
        </label>

        <div className="studio-row">
          {!readOnly ? (
            <Button
              type="submit"
              variant="primary"
              disabled={busy}
              data-testid="sync-save-config-btn"
            >
              Save Sync Configuration
            </Button>
          ) : null}
          <Button
            onClick={() => void handleRunSync()}
            disabled={busy}
            data-testid="sync-run-now-btn"
          >
            Sync Now
          </Button>
          <Button
            onClick={() => void handleExportAudit()}
            disabled={busy}
            data-testid="sync-export-audit-btn"
          >
            Export Sync Audit Log
          </Button>
        </div>

        {lastRun ? (
          <div style={{ fontSize: '0.8125rem', color: 'var(--ucs-color-text-secondary)' }}>
            Last run: pushed {lastRun.pushedDocuments}, pulled {lastRun.pulledDocuments}, conflicts{' '}
            {lastRun.conflictsDetected}.
          </div>
        ) : null}
      </form>

      <div className="studio-card studio-stack" data-testid="sync-conflicts-list">
        <strong>Sync Conflicts ({conflicts.length})</strong>
        {conflicts.length === 0 ? (
          <EmptyState
            title="Zero sync conflicts"
            description="Local edits and peer snapshots are cleanly aligned."
          />
        ) : (
          <div className="studio-stack" style={{ gap: '10px' }}>
            {conflicts.map((c) => (
              <div
                key={c.id}
                className="studio-card studio-stack"
                style={{ gap: '8px', padding: '12px' }}
              >
                <div className="studio-row" style={{ justifyContent: 'space-between' }}>
                  <div className="studio-row">
                    <Badge tone={c.status === 'open' ? 'warning' : 'success'}>{c.status}</Badge>
                    <strong>{c.documentTitle}</strong>
                  </div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--ucs-color-text-muted)' }}>
                    Peer: {c.remoteActor}
                  </span>
                </div>

                <div className="studio-grid-2" style={{ fontSize: '0.8125rem' }}>
                  <div>
                    <strong>Local Copy:</strong>
                    <pre style={{ whiteSpace: 'pre-wrap', margin: '4px 0' }}>
                      {c.localPlainText}
                    </pre>
                  </div>
                  <div>
                    <strong>Remote Peer Copy:</strong>
                    <pre style={{ whiteSpace: 'pre-wrap', margin: '4px 0' }}>
                      {c.remotePlainText}
                    </pre>
                  </div>
                </div>

                {c.status === 'open' && !readOnly ? (
                  <div className="studio-stack" style={{ gap: '6px' }}>
                    <textarea
                      aria-label={`Manual merge draft for ${c.id}`}
                      className="ucs-textarea"
                      rows={2}
                      placeholder="Optional manually merged text…"
                      value={mergeDrafts[c.id] ?? c.localPlainText}
                      onChange={(e) =>
                        setMergeDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                    />
                    <div className="studio-row">
                      <Button
                        size="sm"
                        onClick={() => void handleResolveConflict(c.id, 'keep-local')}
                        data-testid={`sync-keep-local-${c.id}`}
                      >
                        Keep Local
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => void handleResolveConflict(c.id, 'use-remote')}
                        data-testid={`sync-use-remote-${c.id}`}
                      >
                        Use Remote
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => void handleResolveConflict(c.id, 'manual-merge')}
                        data-testid={`sync-manual-merge-${c.id}`}
                      >
                        Save Manual Merge
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
