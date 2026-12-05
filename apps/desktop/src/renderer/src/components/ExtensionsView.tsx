import React, { useCallback, useEffect, useState } from 'react';
import type {
  ExtensionExecutionResult,
  ExtensionInspectionResult,
  ExtensionPermission,
  InstalledExtensionRecord,
} from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import { Play } from 'lucide-react';
import { invokeCommand } from '../ipc-client.js';

const PERMISSION_DESCRIPTIONS: Record<ExtensionPermission, string> = {
  'read-manuscript': 'Read manuscript structure and text within active projects',
  'write-annotations': 'Create research annotations and editorial review notes',
  'export-format': 'Register custom post-processing or export formatting steps',
  'ui-panel': 'Contribute an isolated studio side-panel view',
  'network-sync': 'Transmit data to user-configured external endpoints',
};

export function ExtensionsView({ projectId }: { projectId?: string }): React.ReactElement {
  const [extensions, setExtensions] = useState<InstalledExtensionRecord[]>([]);
  const [packagePath, setPackagePath] = useState('');
  const [inspection, setInspection] = useState<ExtensionInspectionResult | null>(null);
  const [approvedPerms, setApprovedPerms] = useState<Set<ExtensionPermission>>(new Set());
  const [execResult, setExecResult] = useState<{
    extensionName: string;
    result: ExtensionExecutionResult;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'info' | 'success' | 'danger';
    text: string;
  } | null>(null);

  const loadExtensions = useCallback(async () => {
    try {
      const list = await invokeCommand('extensions.list', {});
      setExtensions(list);
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to load extensions.',
      });
    }
  }, []);

  useEffect(() => {
    void loadExtensions();
  }, [loadExtensions]);

  const handleBrowseFolder = async () => {
    const picked = await invokeCommand('workspace.pickDirectory', {
      title: 'Select Extension Package Folder (containing manifest.json)',
    });
    if (!picked.cancelled && picked.path) {
      setPackagePath(picked.path);
    }
  };

  const handleInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!packagePath.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await invokeCommand('extensions.inspectPackage', {
        packagePath: packagePath.trim(),
      });
      setInspection(res);
      setApprovedPerms(new Set());
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to inspect extension package.',
      });
    } finally {
      setBusy(false);
    }
  };

  const togglePerm = (perm: ExtensionPermission) => {
    setApprovedPerms((prev) => {
      const next = new Set(prev);
      if (next.has(perm)) next.delete(perm);
      else next.add(perm);
      return next;
    });
  };

  const handleInstall = async () => {
    if (!inspection?.valid || !inspection.manifest) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const installed = await invokeCommand('extensions.installLocal', {
        packagePath: inspection.sourcePath,
        approvedPermissions: Array.from(approvedPerms),
      });
      setInspection(null);
      setPackagePath('');
      setApprovedPerms(new Set());
      setStatusMsg({
        tone: 'success',
        text: `Installed extension "${installed.manifest.name}" v${installed.manifest.version}.`,
      });
      await loadExtensions();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Extension installation failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEnabled = async (ext: InstalledExtensionRecord) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const updated = await invokeCommand('extensions.setEnabled', {
        extensionId: ext.id,
        enabled: !ext.enabled,
      });
      setStatusMsg({
        tone: 'info',
        text: `${updated.manifest.name} is now ${updated.enabled ? 'enabled' : 'disabled'}.`,
      });
      await loadExtensions();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to toggle extension.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUninstall = async (ext: InstalledExtensionRecord) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await invokeCommand('extensions.uninstall', { extensionId: ext.id });
      setExecResult(null);
      setStatusMsg({ tone: 'info', text: `Uninstalled "${ext.manifest.name}".` });
      await loadExtensions();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to uninstall extension.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRunInSandbox = async (ext: InstalledExtensionRecord) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const result = await invokeCommand('extensions.execute', {
        extensionId: ext.id,
        ...(projectId ? { projectId } : {}),
      });
      setExecResult({ extensionName: ext.manifest.name, result });
      setStatusMsg({
        tone: result.ok ? 'success' : 'danger',
        text: result.ok
          ? `Executed "${ext.manifest.name}" in isolated sandbox (${result.durationMs}ms).`
          : `Extension "${ext.manifest.name}" execution halted: ${result.output}`,
      });
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Sandbox execution failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const allPermissionsApproved = Boolean(
    inspection?.manifest?.permissions.every((p) => approvedPerms.has(p)),
  );

  return (
    <div className="studio-stack" data-testid="extensions-studio-view">
      <div>
        <h1 className="studio-hero__title">Extension Manager &amp; Plugin API (v1.0)</h1>
        <p className="studio-hero__lead">
          Inspect local extension packages, review requested capability permissions, verify SHA-256
          entry checksums, and enable or uninstall extensions cleanly.
        </p>
      </div>

      {statusMsg ? (
        <Banner tone={statusMsg.tone} data-testid="extensions-status-banner">
          {statusMsg.text}
        </Banner>
      ) : null}

      <form onSubmit={handleInspect} className="studio-card studio-stack">
        <strong>Inspect &amp; Install Local Extension Package</strong>
        <div className="studio-row">
          <input
            aria-label="Extension Package Folder Path"
            data-testid="extensions-path-input"
            className="ucs-input"
            style={{ flex: 1 }}
            placeholder="/path/to/my-ucs-plugin"
            value={packagePath}
            onChange={(e) => setPackagePath(e.target.value)}
            required
          />
          <Button onClick={() => void handleBrowseFolder()} disabled={busy}>
            Browse…
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy}
            data-testid="extensions-inspect-btn"
          >
            Inspect Manifest
          </Button>
        </div>

        {inspection ? (
          <div
            className="studio-card studio-stack"
            style={{ gap: '8px' }}
            data-testid="extensions-inspection-panel"
          >
            <div className="studio-row" style={{ justifyContent: 'space-between' }}>
              <div className="studio-row">
                <Badge tone={inspection.valid ? 'success' : 'danger'}>
                  {inspection.valid ? 'Manifest Valid' : 'Validation Failed'}
                </Badge>
                <Badge
                  tone={
                    inspection.riskLevel === 'high'
                      ? 'danger'
                      : inspection.riskLevel === 'medium'
                        ? 'warning'
                        : 'success'
                  }
                >
                  Risk: {inspection.riskLevel}
                </Badge>
              </div>
              {inspection.entrySha256 ? (
                <span style={{ fontSize: '0.75rem', color: 'var(--ucs-color-text-muted)' }}>
                  SHA-256: {inspection.entrySha256.slice(0, 16)}…
                </span>
              ) : null}
            </div>

            {inspection.manifest ? (
              <div className="studio-stack" style={{ gap: '6px' }}>
                <div>
                  <strong>{inspection.manifest.name}</strong> v{inspection.manifest.version} · API v
                  {inspection.manifest.apiVersion} · by {inspection.manifest.author}
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: '0.875rem',
                    color: 'var(--ucs-color-text-secondary)',
                  }}
                >
                  {inspection.manifest.description}
                </p>
                {inspection.manifest.permissions.length > 0 ? (
                  <div className="studio-stack" style={{ gap: '4px', marginTop: '6px' }}>
                    <strong style={{ fontSize: '0.8125rem' }}>
                      Explicit Permission Approval Required:
                    </strong>
                    {inspection.manifest.permissions.map((perm) => (
                      <label
                        key={perm}
                        className="studio-row"
                        style={{ gap: '8px', fontSize: '0.875rem' }}
                      >
                        <input
                          type="checkbox"
                          data-testid={`perm-check-${perm}`}
                          checked={approvedPerms.has(perm)}
                          onChange={() => togglePerm(perm)}
                        />
                        <span>
                          <strong>{perm}</strong> — {PERMISSION_DESCRIPTIONS[perm]}
                        </span>
                      </label>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {inspection.errors.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: '20px', color: 'var(--ucs-color-danger)' }}>
                {inspection.errors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            ) : null}

            {inspection.valid ? (
              <div>
                <Button
                  variant="primary"
                  disabled={busy || !allPermissionsApproved}
                  onClick={() => void handleInstall()}
                  data-testid="extensions-install-btn"
                >
                  Approve Permissions &amp; Install
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </form>

      <div className="studio-card studio-stack" data-testid="extensions-installed-list">
        <strong>Installed Extensions ({extensions.length})</strong>
        {extensions.length === 0 ? (
          <EmptyState
            title="No extensions installed"
            description="Universal Creative Studio runs core workflows with zero external plugins required."
          />
        ) : (
          <div className="studio-stack" style={{ gap: '8px' }}>
            {extensions.map((ext) => (
              <div
                key={ext.id}
                className="studio-card studio-row"
                style={{ justifyContent: 'space-between', padding: '12px' }}
              >
                <div className="studio-stack" style={{ gap: '4px' }}>
                  <div className="studio-row">
                    <strong>{ext.manifest.name}</strong>
                    <Badge tone={ext.enabled ? 'success' : 'neutral'}>
                      {ext.enabled ? 'Enabled' : 'Disabled'}
                    </Badge>
                    <Badge tone="neutral">v{ext.manifest.version}</Badge>
                  </div>
                  <span style={{ fontSize: '0.8125rem', color: 'var(--ucs-color-text-secondary)' }}>
                    {ext.manifest.description} · Permissions:{' '}
                    {ext.approvedPermissions.join(', ') || 'none'}
                  </span>
                </div>
                <div className="studio-row">
                  {ext.enabled ? (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={busy}
                      data-testid={`run-ext-${ext.id}`}
                      onClick={() => void handleRunInSandbox(ext)}
                    >
                      <Play size={12} style={{ marginRight: 4 }} />
                      Run in Sandbox
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    disabled={busy}
                    data-testid={`toggle-ext-${ext.id}`}
                    onClick={() => void handleToggleEnabled(ext)}
                  >
                    {ext.enabled ? 'Disable' : 'Enable'}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy}
                    data-testid={`uninstall-ext-${ext.id}`}
                    onClick={() => void handleUninstall(ext)}
                  >
                    Uninstall
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {execResult ? (
        <div className="studio-card studio-stack" data-testid="extensions-sandbox-output">
          <div className="studio-row studio-row--between">
            <strong>Sandbox Execution Result: {execResult.extensionName}</strong>
            <Badge tone={execResult.result.ok ? 'success' : 'danger'}>
              {execResult.result.ok ? 'Isolated OK' : 'Halted'} · {execResult.result.durationMs}ms
            </Badge>
          </div>
          <div style={{ fontSize: '0.875rem' }}>
            <strong>Output:</strong> <code>{execResult.result.output}</code>
          </div>
          {execResult.result.logs.length > 0 ? (
            <pre style={{ margin: 0, fontSize: '0.8125rem' }}>
              {execResult.result.logs.join('\n')}
            </pre>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
