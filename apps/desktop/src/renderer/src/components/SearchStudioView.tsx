import React, { useEffect, useState } from 'react';
import type { SearchHit } from '@ucs/contracts';
import { Badge, Banner, Button, EmptyState } from '@ucs/design-system';
import { invokeCommand } from '../ipc-client.js';

interface SearchStudioViewProps {
  projectId: string;
  onOpenDocument: (documentId: string) => void;
}

export function SearchStudioView({
  projectId,
  onOpenDocument,
}: SearchStudioViewProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiJobRequestId, setAiJobRequestId] = useState<string | null>(null);
  const [semanticResults, setSemanticResults] = useState<{
    mode: 'rerank' | 'embed';
    model?: string;
    items: Array<{ sourceId: string; title: string; score: number }>;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void invokeCommand('ai.getStatus', {})
      .then((res) => {
        if (!cancelled) setAiEnabled(res.config.enabled);
      })
      .catch(() => {
        if (!cancelled) setAiEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const results = await invokeCommand('document.search', {
        projectId,
        query: trimmed,
        limit: 50,
      });
      setHits(results);
      setHasSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSemanticRank = async (mode: 'rerank' | 'embed') => {
    const trimmed = query.trim();
    if (!trimmed || !aiEnabled) return;
    const reqId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `search-ai-${Date.now()}`;
    setAiJobRequestId(reqId);
    setError(null);
    try {
      if (mode === 'rerank') {
        const res = await invokeCommand('ai.rerankResearch', {
          projectId,
          query: trimmed,
          requestId: reqId,
        });
        setSemanticResults({ mode: 'rerank', items: res.results });
      } else {
        const res = await invokeCommand('ai.embedResearch', {
          projectId,
          query: trimmed,
          requestId: reqId,
        });
        setSemanticResults({ mode: 'embed', model: res.model, items: res.results });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Semantic research ranking failed.');
    } finally {
      setAiJobRequestId(null);
    }
  };

  const handleCancelAi = async () => {
    if (!aiJobRequestId) return;
    try {
      await invokeCommand('ai.cancelJob', { requestId: aiJobRequestId });
    } catch {
      // ignore if already settled
    } finally {
      setAiJobRequestId(null);
    }
  };

  return (
    <div className="studio-stack" data-testid="search-studio-view">
      <div>
        <h1 className="studio-hero__title">Project Full-Text Search</h1>
        <p className="studio-hero__lead">
          Instant offline full-text search across all manuscript titles and body text.
        </p>
      </div>

      <form onSubmit={handleSearch} className="studio-row">
        <input
          type="search"
          className="ucs-input"
          style={{ flex: 1, minWidth: 0 }}
          placeholder="Search manuscript terms, character names, chapters…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="fts-search-input"
          aria-label="Search manuscript text"
        />
        <Button type="submit" variant="primary" disabled={loading} data-testid="fts-search-submit">
          {loading ? 'Searching…' : 'Search'}
        </Button>
        {aiEnabled ? (
          aiJobRequestId ? (
            <Button
              type="button"
              variant="danger"
              onClick={() => void handleCancelAi()}
              data-testid="search-ai-cancel-btn"
            >
              Cancel AI
            </Button>
          ) : (
            <>
              <Button
                type="button"
                disabled={loading || !query.trim()}
                onClick={() => void handleSemanticRank('rerank')}
                data-testid="search-ai-rerank-btn"
              >
                Semantic Rank
              </Button>
              <Button
                type="button"
                disabled={loading || !query.trim()}
                onClick={() => void handleSemanticRank('embed')}
                data-testid="search-ai-embed-btn"
              >
                Embed Rank
              </Button>
            </>
          )
        ) : null}
      </form>

      {error ? <Banner tone="danger">{error}</Banner> : null}

      {semanticResults ? (
        <div className="studio-card studio-stack" data-testid="search-semantic-results">
          <div className="studio-row studio-row--between">
            <strong>
              {semanticResults.mode === 'rerank'
                ? 'Semantic Research Rerank (Jina)'
                : `Embedding Similarity (${semanticResults.model ?? 'Jina'})`}
            </strong>
            <Button size="sm" variant="ghost" onClick={() => setSemanticResults(null)}>
              Clear
            </Button>
          </div>
          {semanticResults.items.length === 0 ? (
            <span className="ucs-field__hint">No research sources found to rank.</span>
          ) : (
            <div className="recent-list">
              {semanticResults.items.map((item) => (
                <div key={item.sourceId} className="recent-item">
                  <div className="recent-item__meta">
                    <span className="recent-item__title">{item.title}</span>
                  </div>
                  <Badge tone="info">Score {item.score.toFixed(3)}</Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {hasSearched ? (
        hits.length === 0 ? (
          <EmptyState
            title="No matching passages found"
            description={`No documents matched "${query.trim()}". Try another keyword or prefix.`}
          />
        ) : (
          <div className="studio-stack" data-testid="fts-search-results">
            <div className="studio-row studio-row--between">
              <span className="ucs-field__hint">
                {hits.length} {hits.length === 1 ? 'result' : 'results'} found
              </span>
            </div>
            <div className="recent-list">
              {hits.map((hit, idx) => (
                <div key={`${hit.documentId}-${idx}`} className="recent-item">
                  <div className="recent-item__meta">
                    <div className="studio-row">
                      <span className="recent-item__title">{hit.documentTitle}</span>
                      <Badge tone="neutral">Match</Badge>
                    </div>
                    <p className="ucs-search-snippet">{hit.snippet}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => onOpenDocument(hit.documentId)}
                  >
                    Open
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )
      ) : (
        <EmptyState
          title="Search across your project"
          description="Enter any word or phrase above to search indexed manuscript content offline."
        />
      )}
    </div>
  );
}
