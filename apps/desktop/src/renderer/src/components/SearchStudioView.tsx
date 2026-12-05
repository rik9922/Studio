import React, { useState } from 'react';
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

  return (
    <div className="studio-stack" data-testid="search-studio-view">
      <div>
        <h1 className="studio-hero__title">Project Full-Text Search</h1>
        <p className="studio-hero__lead">
          Instant offline SQLite FTS5 search across all manuscript titles and body text.
        </p>
      </div>

      <form onSubmit={handleSearch} className="studio-row">
        <input
          type="search"
          className="ucs-input"
          style={{ flex: 1 }}
          placeholder="Search manuscript terms, character names, chapters…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="fts-search-input"
          aria-label="Search manuscript text"
        />
        <Button type="submit" variant="primary" disabled={loading} data-testid="fts-search-submit">
          {loading ? 'Searching…' : 'Search'}
        </Button>
      </form>

      {error ? <Banner tone="danger">{error}</Banner> : null}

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
                      <Badge tone="neutral">FTS5</Badge>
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
