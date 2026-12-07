import React, { useCallback, useEffect, useState } from 'react';
import type {
  DocumentContentResult,
  DocumentSummary,
  EditionProfile,
  EditorialGate,
  EditorialGateStage,
  ReviewSuggestion,
  ReviewThread,
} from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import {
  extractInlineSuggestions,
  resolveInlineSuggestionMarksInDoc,
  type InlineTrackedSuggestion,
} from '@ucs/domain';
import { invokeCommand } from '../ipc-client.js';

interface ReviewStudioViewProps {
  projectId: string;
  documents: DocumentSummary[];
  readOnly: boolean;
  onOpenDocument?: (documentId: string) => void;
  onDocumentModified?: (updated: DocumentContentResult) => void;
}

const STAGE_LABELS: Record<EditorialGateStage, string> = {
  draft: 'Drafting',
  copy_edit: 'Copy Edit',
  design: 'Design & Layout',
  proof: 'Final Proof',
  approved: 'Approved for Release',
  released: 'Released',
};

const ORDERED_STAGES: EditorialGateStage[] = [
  'draft',
  'copy_edit',
  'design',
  'proof',
  'approved',
  'released',
];

export function ReviewStudioView({
  projectId,
  documents,
  readOnly,
  onOpenDocument,
  onDocumentModified,
}: ReviewStudioViewProps): React.ReactElement {
  const [filterDocId, setFilterDocId] = useState<string>('');
  const [threads, setThreads] = useState<ReviewThread[]>([]);
  const [suggestions, setSuggestions] = useState<ReviewSuggestion[]>([]);
  const [inlineSuggestions, setInlineSuggestions] = useState<
    Array<InlineTrackedSuggestion & { documentId: string; documentTitle: string }>
  >([]);
  const [gates, setGates] = useState<EditorialGate[]>([]);
  const [profiles, setProfiles] = useState<EditionProfile[]>([]);
  const [threadFilter, setThreadFilter] = useState<'all' | 'open' | 'resolved'>('all');

  // New Thread state
  const [threadDocId, setThreadDocId] = useState<string>(documents[0]?.id ?? '');
  const [threadAuthor, setThreadAuthor] = useState('Editor');
  const [threadAnchorQuote, setThreadAnchorQuote] = useState('');
  const [threadBody, setThreadBody] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // New Suggestion state
  const [sugDocId, setSugDocId] = useState<string>(documents[0]?.id ?? '');
  const [sugAuthor, setSugAuthor] = useState('Copy Editor');
  const [sugOriginal, setSugOriginal] = useState('');
  const [sugProposed, setSugProposed] = useState('');

  // Editorial Gate state
  const [gateProfileId, setGateProfileId] = useState('');
  const [gateStage, setGateStage] = useState<EditorialGateStage>('draft');
  const [gateApprover, setGateApprover] = useState('');
  const [gateNotes, setGateNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    tone: 'info' | 'success' | 'danger';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (documents.length > 0) {
      setThreadDocId((prev) =>
        prev && documents.some((d) => d.id === prev) ? prev : documents[0]!.id,
      );
      setSugDocId((prev) =>
        prev && documents.some((d) => d.id === prev) ? prev : documents[0]!.id,
      );
    }
  }, [documents]);

  const loadAll = useCallback(async () => {
    try {
      const [threadList, suggestionList, gateList, editionList] = await Promise.all([
        invokeCommand('review.listThreads', {
          projectId,
          ...(filterDocId ? { documentId: filterDocId } : {}),
        }),
        invokeCommand('review.listSuggestions', {
          projectId,
          ...(filterDocId ? { documentId: filterDocId } : {}),
        }),
        invokeCommand('review.listGates', { projectId }),
        invokeCommand('edition.list', { projectId }),
      ]);
      setThreads(threadList);
      setSuggestions(suggestionList);
      setGates(gateList);
      setProfiles(editionList);
      const dbSugIds = new Set(suggestionList.map((s) => s.id));
      const targetDocs = filterDocId ? documents.filter((d) => d.id === filterDocId) : documents;
      const inlineAll: Array<
        InlineTrackedSuggestion & { documentId: string; documentTitle: string }
      > = [];
      for (const doc of targetDocs) {
        try {
          const content = await invokeCommand('document.getContent', {
            projectId,
            documentId: doc.id,
          });
          for (const item of extractInlineSuggestions(content.document)) {
            if (!dbSugIds.has(item.suggestionId)) {
              inlineAll.push({ ...item, documentId: doc.id, documentTitle: doc.title });
            }
          }
        } catch {
          // ignore unreadable doc
        }
      }
      setInlineSuggestions(inlineAll);
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to load editorial review data.',
      });
    }
  }, [projectId, filterDocId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!threadDocId || !threadBody.trim() || readOnly) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await invokeCommand('review.createThread', {
        projectId,
        documentId: threadDocId,
        anchorQuote: threadAnchorQuote.trim() || null,
        authorName: threadAuthor.trim() || 'Editor',
        body: threadBody.trim(),
      });
      setThreadAnchorQuote('');
      setThreadBody('');
      setStatusMsg({ tone: 'success', text: 'Comment thread created.' });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to create comment thread.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddReply = async (threadId: string) => {
    const body = (replyDrafts[threadId] ?? '').trim();
    if (!body || readOnly) return;
    setBusy(true);
    try {
      await invokeCommand('review.addComment', {
        projectId,
        threadId,
        authorName: threadAuthor.trim() || 'Author',
        body,
      });
      setReplyDrafts((prev) => ({ ...prev, [threadId]: '' }));
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to post reply.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSetThreadStatus = async (threadId: string, status: 'open' | 'resolved') => {
    if (readOnly) return;
    setBusy(true);
    try {
      await invokeCommand('review.setThreadStatus', { projectId, threadId, status });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to update thread status.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSuggestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sugDocId || !sugOriginal || readOnly) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await invokeCommand('review.createSuggestion', {
        projectId,
        documentId: sugDocId,
        originalText: sugOriginal,
        proposedText: sugProposed,
        authorName: sugAuthor.trim() || 'Editor',
      });
      setSugOriginal('');
      setSugProposed('');
      setStatusMsg({ tone: 'success', text: 'Tracked suggestion created.' });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to create suggestion.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveSuggestion = async (
    suggestionId: string,
    action: 'accept' | 'reject' | 'withdraw',
  ) => {
    if (readOnly) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const result = await invokeCommand('review.resolveSuggestion', {
        projectId,
        suggestionId,
        action,
      });
      if (result.updatedDocument && onDocumentModified) {
        onDocumentModified(result.updatedDocument);
      }
      setStatusMsg({
        tone: action === 'accept' ? 'success' : 'info',
        text:
          action === 'accept'
            ? 'Suggestion accepted, applied to manuscript, and recorded as a revision snapshot.'
            : `Suggestion marked ${result.suggestion.status}.`,
      });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to resolve suggestion.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveInlineSuggestion = async (
    documentId: string,
    suggestionId: string,
    action: 'accept' | 'reject',
  ) => {
    if (readOnly) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const current = await invokeCommand('document.getContent', { projectId, documentId });
      const { updatedDoc, matched } = resolveInlineSuggestionMarksInDoc(
        current.document,
        suggestionId,
        action,
      );
      if (matched) {
        const saved = await invokeCommand('document.saveContent', {
          projectId,
          documentId,
          document: updatedDoc,
          createRevision: action === 'accept',
          revisionSource: action === 'accept' ? 'suggestion' : 'autosave',
        });
        onDocumentModified?.(saved);
      }
      setStatusMsg({
        tone: 'success',
        text: `Inline tracked change ${action === 'accept' ? 'accepted into prose' : 'rejected'}.`,
      });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to resolve inline suggestion.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateGate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const updated = await invokeCommand('review.setGateStage', {
        projectId,
        editionProfileId: gateProfileId || null,
        stage: gateStage,
        approvedBy: gateApprover.trim() || null,
        notes: gateNotes.trim() || null,
      });
      setStatusMsg({
        tone: 'success',
        text: `Editorial gate updated to "${STAGE_LABELS[updated.stage]}".`,
      });
      await loadAll();
    } catch (err) {
      setStatusMsg({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to update editorial gate.',
      });
    } finally {
      setBusy(false);
    }
  };

  const visibleThreads = threads.filter((t) =>
    threadFilter === 'all' ? true : t.status === threadFilter,
  );
  const openThreadsCount = threads.filter((t) => t.status === 'open').length;
  const openSuggestionsCount = suggestions.filter((s) => s.status === 'open').length;

  return (
    <div className="studio-stack" data-testid="review-studio-view">
      <div className="studio-row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 className="studio-hero__title">Editorial Review &amp; Release Gates</h1>
          <p className="studio-hero__lead">
            Manage anchored comment threads with stale-anchor detection, non-destructive change
            suggestions, and release gate sign-offs.
          </p>
        </div>

        <div className="ucs-field" style={{ minWidth: '220px' }}>
          <label htmlFor="review-doc-filter" className="ucs-field__label">
            Filter by Document
          </label>
          <select
            id="review-doc-filter"
            className="ucs-select"
            value={filterDocId}
            onChange={(e) => setFilterDocId(e.target.value)}
          >
            <option value="">All Documents</option>
            {documents.map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {statusMsg ? (
        <Banner tone={statusMsg.tone} data-testid="review-status-banner">
          {statusMsg.text}
        </Banner>
      ) : null}

      <div className="studio-row">
        <Badge tone={openThreadsCount > 0 ? 'warning' : 'success'}>
          {openThreadsCount} Open Threads
        </Badge>
        <Badge tone={openSuggestionsCount > 0 ? 'warning' : 'neutral'}>
          {openSuggestionsCount} Pending Suggestions
        </Badge>
        <Badge tone="neutral">{gates.length} Editorial Gates</Badge>
      </div>

      <div className="studio-card studio-stack" data-testid="review-gates-card">
        <strong>Editorial Gate Workflow</strong>
        <form onSubmit={handleUpdateGate} className="studio-grid-2">
          <div className="ucs-field">
            <label htmlFor="gate-profile" className="ucs-field__label">
              Edition Scope
            </label>
            <select
              id="gate-profile"
              className="ucs-select"
              value={gateProfileId}
              disabled={readOnly}
              onChange={(e) => setGateProfileId(e.target.value)}
            >
              <option value="">Project-Wide Manuscript Gate</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  Edition: {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="ucs-field">
            <label htmlFor="gate-stage" className="ucs-field__label">
              Gate Stage
            </label>
            <select
              id="gate-stage"
              data-testid="review-gate-stage-select"
              className="ucs-select"
              value={gateStage}
              disabled={readOnly}
              onChange={(e) => setGateStage(e.target.value as EditorialGateStage)}
            >
              {ORDERED_STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  {STAGE_LABELS[stage]}
                </option>
              ))}
            </select>
          </div>

          <div className="ucs-field">
            <label htmlFor="gate-approver" className="ucs-field__label">
              Reviewer / Approver
            </label>
            <input
              id="gate-approver"
              data-testid="review-gate-approver-input"
              className="ucs-input"
              placeholder="e.g. Managing Editor"
              value={gateApprover}
              disabled={readOnly}
              onChange={(e) => setGateApprover(e.target.value)}
            />
          </div>

          <div className="ucs-field">
            <label htmlFor="gate-notes" className="ucs-field__label">
              Sign-Off Notes
            </label>
            <input
              id="gate-notes"
              className="ucs-input"
              placeholder="Proofreading checklist verified"
              value={gateNotes}
              disabled={readOnly}
              onChange={(e) => setGateNotes(e.target.value)}
            />
          </div>

          {!readOnly ? (
            <div>
              <Button
                type="submit"
                variant="primary"
                disabled={busy}
                data-testid="review-save-gate-btn"
              >
                Record Editorial Gate
              </Button>
            </div>
          ) : null}
        </form>

        {gates.length > 0 ? (
          <div className="studio-stack" style={{ gap: '6px' }}>
            {gates.map((gate) => {
              const profile = gate.editionProfileId
                ? profiles.find((p) => p.id === gate.editionProfileId)
                : null;
              return (
                <div
                  key={gate.id}
                  className="studio-row"
                  style={{ justifyContent: 'space-between', fontSize: '0.875rem' }}
                >
                  <div>
                    <Badge
                      tone={
                        gate.stage === 'approved' || gate.stage === 'released'
                          ? 'success'
                          : 'neutral'
                      }
                    >
                      {STAGE_LABELS[gate.stage]}
                    </Badge>{' '}
                    <strong>{profile ? `Edition: ${profile.name}` : 'Project-Wide Gate'}</strong>
                    {gate.approvedBy ? ` · Signed by ${gate.approvedBy}` : ''}
                    {gate.notes ? ` — ${gate.notes}` : ''}
                  </div>
                  <span style={{ color: 'var(--ucs-color-text-muted)' }}>
                    {new Date(gate.updatedAt).toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="studio-grid-2">
        <form
          onSubmit={handleCreateThread}
          className="studio-card studio-stack"
          data-testid="review-new-thread-form"
        >
          <strong>Start Comment Thread</strong>
          <div className="studio-grid-2">
            <div className="ucs-field">
              <label htmlFor="thread-doc" className="ucs-field__label">
                Document
              </label>
              <select
                id="thread-doc"
                className="ucs-select"
                value={threadDocId}
                disabled={readOnly || documents.length === 0}
                onChange={(e) => setThreadDocId(e.target.value)}
              >
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="ucs-field">
              <label htmlFor="thread-author" className="ucs-field__label">
                Author
              </label>
              <input
                id="thread-author"
                className="ucs-input"
                value={threadAuthor}
                disabled={readOnly}
                onChange={(e) => setThreadAuthor(e.target.value)}
              />
            </div>
          </div>

          <div className="ucs-field">
            <label htmlFor="thread-quote" className="ucs-field__label">
              Anchor Quote (exact passage for anchor tracking)
            </label>
            <input
              id="thread-quote"
              data-testid="review-thread-anchor-input"
              className="ucs-input"
              placeholder="Exact manuscript phrase to monitor for drift…"
              value={threadAnchorQuote}
              disabled={readOnly}
              onChange={(e) => setThreadAnchorQuote(e.target.value)}
            />
          </div>

          <div className="ucs-field">
            <label htmlFor="thread-body" className="ucs-field__label">
              Comment
            </label>
            <textarea
              id="thread-body"
              data-testid="review-thread-body-input"
              className="ucs-textarea"
              rows={2}
              value={threadBody}
              disabled={readOnly}
              onChange={(e) => setThreadBody(e.target.value)}
              required
            />
          </div>

          {!readOnly ? (
            <Button
              type="submit"
              disabled={busy || documents.length === 0}
              data-testid="review-create-thread-btn"
            >
              Post Comment Thread
            </Button>
          ) : null}
        </form>

        <form
          onSubmit={handleCreateSuggestion}
          className="studio-card studio-stack"
          data-testid="review-new-suggestion-form"
        >
          <strong>Propose Text Suggestion</strong>
          <div className="studio-grid-2">
            <div className="ucs-field">
              <label htmlFor="sug-doc" className="ucs-field__label">
                Document
              </label>
              <select
                id="sug-doc"
                className="ucs-select"
                value={sugDocId}
                disabled={readOnly || documents.length === 0}
                onChange={(e) => setSugDocId(e.target.value)}
              >
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="ucs-field">
              <label htmlFor="sug-author" className="ucs-field__label">
                Suggested By
              </label>
              <input
                id="sug-author"
                className="ucs-input"
                value={sugAuthor}
                disabled={readOnly}
                onChange={(e) => setSugAuthor(e.target.value)}
              />
            </div>
          </div>

          <div className="ucs-field">
            <label htmlFor="sug-original" className="ucs-field__label">
              Original Text
            </label>
            <textarea
              id="sug-original"
              data-testid="review-suggestion-original-input"
              className="ucs-textarea"
              rows={2}
              placeholder="Exact passage currently in manuscript…"
              value={sugOriginal}
              disabled={readOnly}
              onChange={(e) => setSugOriginal(e.target.value)}
              required
            />
          </div>

          <div className="ucs-field">
            <label htmlFor="sug-proposed" className="ucs-field__label">
              Proposed Replacement
            </label>
            <textarea
              id="sug-proposed"
              data-testid="review-suggestion-proposed-input"
              className="ucs-textarea"
              rows={2}
              placeholder="Revised wording (leave empty to suggest deletion)…"
              value={sugProposed}
              disabled={readOnly}
              onChange={(e) => setSugProposed(e.target.value)}
            />
          </div>

          {!readOnly ? (
            <Button
              type="submit"
              disabled={busy || documents.length === 0}
              data-testid="review-create-suggestion-btn"
            >
              Submit Suggestion
            </Button>
          ) : null}
        </form>
      </div>

      <div className="studio-card studio-stack" data-testid="review-suggestions-list">
        <div className="studio-row" style={{ justifyContent: 'space-between' }}>
          <strong>Tracked Suggestions ({suggestions.length + inlineSuggestions.length})</strong>
          <Badge tone="neutral">Unaccepted edits are excluded from exports</Badge>
        </div>
        {inlineSuggestions.length > 0 ? (
          <div
            className="studio-stack"
            style={{ gap: '8px' }}
            data-testid="review-inline-suggestions-list"
          >
            {inlineSuggestions.map((ins) => (
              <div key={ins.suggestionId} className="studio-card" style={{ padding: '12px' }}>
                <div className="studio-row" style={{ justifyContent: 'space-between' }}>
                  <div className="studio-row">
                    <Badge tone="warning">inline suggesting</Badge>
                    <strong>{ins.documentTitle}</strong>
                    <span
                      style={{ fontSize: '0.8125rem', color: 'var(--ucs-color-text-secondary)' }}
                    >
                      by {ins.authorName}
                    </span>
                  </div>
                  <div className="studio-row">
                    {onOpenDocument ? (
                      <Button size="sm" onClick={() => onOpenDocument(ins.documentId)}>
                        Open Document
                      </Button>
                    ) : null}
                    {!readOnly ? (
                      <>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busy}
                          data-testid={`accept-inline-suggestion-${ins.suggestionId}`}
                          onClick={() =>
                            void handleResolveInlineSuggestion(
                              ins.documentId,
                              ins.suggestionId,
                              'accept',
                            )
                          }
                        >
                          Accept &amp; Apply
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy}
                          data-testid={`reject-inline-suggestion-${ins.suggestionId}`}
                          onClick={() =>
                            void handleResolveInlineSuggestion(
                              ins.documentId,
                              ins.suggestionId,
                              'reject',
                            )
                          }
                        >
                          Reject
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
                <div
                  className="studio-stack"
                  style={{ gap: '4px', marginTop: '8px', fontSize: '0.875rem' }}
                >
                  {ins.deletedText ? (
                    <div>
                      <span
                        style={{ color: 'var(--ucs-color-danger)', textDecoration: 'line-through' }}
                      >
                        {ins.deletedText}
                      </span>
                    </div>
                  ) : null}
                  {ins.insertedText ? (
                    <div>
                      <span style={{ color: 'var(--ucs-color-success)', fontWeight: 600 }}>
                        {ins.insertedText}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {suggestions.length === 0 && inlineSuggestions.length === 0 ? (
          <EmptyState
            title="No text suggestions yet"
            description="Propose non-destructive edits that authors can accept or reject with automatic revision snapshots."
          />
        ) : (
          <div className="studio-stack" style={{ gap: '8px' }}>
            {suggestions.map((sug) => {
              const docTitle = documents.find((d) => d.id === sug.documentId)?.title ?? 'Document';
              return (
                <div key={sug.id} className="studio-card" style={{ padding: '12px' }}>
                  <div className="studio-row" style={{ justifyContent: 'space-between' }}>
                    <div className="studio-row">
                      <Badge
                        tone={
                          sug.status === 'accepted'
                            ? 'success'
                            : sug.status === 'open'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {sug.status}
                      </Badge>
                      <strong>{docTitle}</strong>
                      <span
                        style={{ fontSize: '0.8125rem', color: 'var(--ucs-color-text-secondary)' }}
                      >
                        by {sug.authorName}
                      </span>
                    </div>
                    <div className="studio-row">
                      {onOpenDocument ? (
                        <Button size="sm" onClick={() => onOpenDocument(sug.documentId)}>
                          Open Document
                        </Button>
                      ) : null}
                      {!readOnly && sug.status === 'open' ? (
                        <>
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={busy}
                            data-testid={`accept-suggestion-${sug.id}`}
                            onClick={() => void handleResolveSuggestion(sug.id, 'accept')}
                          >
                            Accept &amp; Apply
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={busy}
                            onClick={() => void handleResolveSuggestion(sug.id, 'reject')}
                          >
                            Reject
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void handleResolveSuggestion(sug.id, 'withdraw')}
                          >
                            Withdraw
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <div
                    className="studio-stack"
                    style={{ gap: '4px', marginTop: '8px', fontSize: '0.875rem' }}
                  >
                    <div>
                      <span
                        style={{ color: 'var(--ucs-color-danger)', textDecoration: 'line-through' }}
                      >
                        {sug.originalText}
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--ucs-color-success)', fontWeight: 600 }}>
                        {sug.proposedText || '[delete passage]'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="studio-card studio-stack" data-testid="review-threads-list">
        <div className="studio-row" style={{ justifyContent: 'space-between' }}>
          <strong>Comment Threads ({visibleThreads.length})</strong>
          <div className="studio-row">
            {(['all', 'open', 'resolved'] as const).map((status) => (
              <Button
                key={status}
                size="sm"
                variant={threadFilter === status ? 'primary' : 'ghost'}
                onClick={() => setThreadFilter(status)}
              >
                {status[0]!.toUpperCase() + status.slice(1)}
              </Button>
            ))}
          </div>
        </div>

        {visibleThreads.length === 0 ? (
          <EmptyState
            title="No review comment threads"
            description="Create a comment thread anchored to a manuscript quote to review chapters cleanly."
          />
        ) : (
          <div className="studio-stack" style={{ gap: '10px' }}>
            {visibleThreads.map((thread) => {
              const docTitle =
                documents.find((d) => d.id === thread.documentId)?.title ?? 'Document';
              return (
                <div key={thread.id} className="studio-card" style={{ padding: '12px' }}>
                  <div className="studio-row" style={{ justifyContent: 'space-between' }}>
                    <div className="studio-row">
                      <Badge tone={thread.status === 'open' ? 'warning' : 'success'}>
                        {thread.status}
                      </Badge>
                      {thread.anchorStatus === 'stale' ? (
                        <Badge tone="danger">Stale Anchor</Badge>
                      ) : thread.anchorQuote ? (
                        <Badge tone="neutral">Anchored</Badge>
                      ) : null}
                      <strong>{docTitle}</strong>
                    </div>
                    <div className="studio-row">
                      {onOpenDocument ? (
                        <Button size="sm" onClick={() => onOpenDocument(thread.documentId)}>
                          Open Document
                        </Button>
                      ) : null}
                      {!readOnly ? (
                        <Button
                          size="sm"
                          onClick={() =>
                            void handleSetThreadStatus(
                              thread.id,
                              thread.status === 'open' ? 'resolved' : 'open',
                            )
                          }
                        >
                          {thread.status === 'open' ? 'Resolve' : 'Reopen'}
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {thread.anchorQuote ? (
                    <blockquote
                      style={{
                        margin: '8px 0',
                        paddingLeft: '10px',
                        borderLeft: '2px solid var(--ucs-color-accent-primary)',
                        color: 'var(--ucs-color-text-secondary)',
                        fontSize: '0.8125rem',
                      }}
                    >
                      “{thread.anchorQuote}”
                    </blockquote>
                  ) : null}

                  <div className="studio-stack" style={{ gap: '6px', marginTop: '6px' }}>
                    {thread.comments.map((comment) => (
                      <div key={comment.id} style={{ fontSize: '0.875rem' }}>
                        <strong>{comment.authorName}:</strong> {comment.body}
                      </div>
                    ))}
                  </div>

                  {!readOnly ? (
                    <div className="studio-row" style={{ marginTop: '8px' }}>
                      <input
                        aria-label={`Reply to thread ${thread.id}`}
                        className="ucs-input"
                        placeholder="Write a reply…"
                        value={replyDrafts[thread.id] ?? ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [thread.id]: e.target.value }))
                        }
                      />
                      <Button
                        size="sm"
                        disabled={busy || !(replyDrafts[thread.id] ?? '').trim()}
                        onClick={() => void handleAddReply(thread.id)}
                      >
                        Reply
                      </Button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
