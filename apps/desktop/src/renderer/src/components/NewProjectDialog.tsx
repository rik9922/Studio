import React, { useEffect, useRef, useState } from 'react';
import type { ProjectType, StarterStructure } from '@ucs/contracts';
import { Banner, Button, Dialog } from '@ucs/design-system';
import { invokeCommand } from '../ipc-client.js';
import { useStudioStore } from '../store/useStudioStore.js';

const PROJECT_TYPE_OPTIONS: Array<{ value: ProjectType; label: string; hint: string }> = [
  {
    value: 'book',
    label: 'Book',
    hint: 'Structured long-form manuscript for PDF & EPUB publishing',
  },
  {
    value: 'article',
    label: 'Article / Essay',
    hint: 'Short-form or serialized structured writing',
  },
  {
    value: 'research',
    label: 'Research Work',
    hint: 'Structured writing with integrated research & citations',
  },
  { value: 'magazine', label: 'Magazine / Issue', hint: 'Multi-section editorial issue structure' },
  {
    value: 'comic',
    label: 'Comic / Sequential Art',
    hint: 'Structured sequential project package',
  },
  {
    value: 'general',
    label: 'Blank Structured Project',
    hint: 'Flexible general-purpose local package',
  },
];

export function NewProjectDialog(): React.ReactElement | null {
  const open = useStudioStore((s) => s.newProjectOpen);
  const setOpen = useStudioStore((s) => s.setNewProjectOpen);
  const preferences = useStudioStore((s) => s.preferences);
  const createProject = useStudioStore((s) => s.createProject);
  const loading = useStudioStore((s) => s.loading);

  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [author, setAuthor] = useState('');
  const [language, setLanguage] = useState('en');
  const [projectType, setProjectType] = useState<ProjectType>('book');
  const [intendedOutput, setIntendedOutput] = useState('Print PDF & EPUB 3');
  const [description, setDescription] = useState('');
  const [starterStructure, setStarterStructure] = useState<StarterStructure>('book-starter');
  const [parentDirectory, setParentDirectory] = useState(preferences?.defaultWorkspacePath ?? '');
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  const allocateIdempotencyKey = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `create-${crypto.randomUUID()}`;
    }
    return `create-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  };

  useEffect(() => {
    if (open) {
      setParentDirectory(preferences?.defaultWorkspacePath ?? '');
      setError(null);
      submittingRef.current = false;
      idempotencyKeyRef.current = allocateIdempotencyKey();
    }
  }, [open, preferences?.defaultWorkspacePath]);

  const handleBrowse = async () => {
    const picked = await invokeCommand('workspace.pickDirectory', {
      title: 'Choose Folder for New Project Package',
      defaultPath: parentDirectory || undefined,
    });
    if (!picked.cancelled && picked.path) {
      setParentDirectory(picked.path);
      setError(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);
    if (!title.trim()) {
      setError('Project title is required.');
      return;
    }

    submittingRef.current = true;
    const key = idempotencyKeyRef.current ?? allocateIdempotencyKey();
    idempotencyKeyRef.current = key;

    try {
      await createProject({
        title: title.trim(),
        ...(subtitle.trim() ? { subtitle: subtitle.trim() } : {}),
        ...(author.trim() ? { author: author.trim() } : {}),
        language: language.trim() || 'en',
        projectType,
        ...(intendedOutput.trim() ? { intendedOutput: intendedOutput.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
        starterStructure,
        ...(parentDirectory.trim() ? { parentDirectory: parentDirectory.trim() } : {}),
        idempotencyKey: key,
      });
      setTitle('');
      setSubtitle('');
      setAuthor('');
      setDescription('');
      idempotencyKeyRef.current = allocateIdempotencyKey();
    } catch (err) {
      // Allow clean retry with a fresh key if the previous attempt failed before package creation
      idempotencyKeyRef.current = allocateIdempotencyKey();
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to create project package. Choose an alternate writable folder.',
      );
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <Dialog
      open={open}
      title="New Portable Project"
      onClose={() => setOpen(false)}
      testId="new-project-dialog"
      footer={
        <div className="studio-stack" style={{ width: '100%', gap: '10px' }}>
          {error ? <Banner tone="danger">{error}</Banner> : null}
          <div className="studio-row studio-row--between">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="new-project-form"
              variant="primary"
              disabled={loading}
              data-testid="new-project-submit"
            >
              {loading ? 'Creating Package…' : 'Create Project'}
            </Button>
          </div>
        </div>
      }
    >
      <form id="new-project-form" onSubmit={handleSubmit} className="studio-stack">
        <p className="studio-card__subtitle" style={{ marginBottom: 0 }}>
          All project types use the same portable, offline-first project package format.
        </p>

        <div className="ucs-field">
          <label htmlFor="np-title" className="ucs-field__label">
            Project Title *
          </label>
          <input
            id="np-title"
            data-testid="new-project-title"
            className="ucs-input"
            placeholder="e.g., The Archivist's Handbook"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
            required
          />
        </div>

        <div className="studio-grid-2">
          <div className="ucs-field">
            <label htmlFor="np-type" className="ucs-field__label">
              Project Intent
            </label>
            <select
              id="np-type"
              data-testid="new-project-type"
              className="ucs-select"
              value={projectType}
              onChange={(e) => setProjectType(e.target.value as ProjectType)}
            >
              {PROJECT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="ucs-field">
            <label htmlFor="np-starter" className="ucs-field__label">
              Starter Structure
            </label>
            <select
              id="np-starter"
              data-testid="new-project-starter"
              className="ucs-select"
              value={starterStructure}
              onChange={(e) => setStarterStructure(e.target.value as StarterStructure)}
            >
              <option value="book-starter">Starter Manuscript + Chapter 1</option>
              <option value="blank">Start Blank (No Initial Document)</option>
            </select>
          </div>
        </div>

        <details className="ucs-disclosure" data-testid="new-project-advanced">
          <summary>More options — subtitle, author, language, output</summary>
          <div className="ucs-disclosure__body">
            <div className="studio-grid-2">
              <div className="ucs-field">
                <label htmlFor="np-subtitle" className="ucs-field__label">
                  Subtitle (optional)
                </label>
                <input
                  id="np-subtitle"
                  className="ucs-input"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                />
              </div>
              <div className="ucs-field">
                <label htmlFor="np-author" className="ucs-field__label">
                  Author / Owner (optional)
                </label>
                <input
                  id="np-author"
                  className="ucs-input"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                />
              </div>
            </div>

            <div className="studio-grid-2">
              <div className="ucs-field">
                <label htmlFor="np-language" className="ucs-field__label">
                  Language
                </label>
                <input
                  id="np-language"
                  className="ucs-input"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                />
              </div>
              <div className="ucs-field">
                <label htmlFor="np-output" className="ucs-field__label">
                  Intended Output
                </label>
                <input
                  id="np-output"
                  className="ucs-input"
                  value={intendedOutput}
                  onChange={(e) => setIntendedOutput(e.target.value)}
                />
              </div>
            </div>

            <div className="ucs-field">
              <label htmlFor="np-description" className="ucs-field__label">
                Description (optional)
              </label>
              <textarea
                id="np-description"
                className="ucs-textarea"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>
        </details>

        <div className="ucs-field">
          <label htmlFor="np-location" className="ucs-field__label">
            Workspace Location
          </label>
          <div className="studio-row">
            <input
              id="np-location"
              data-testid="new-project-location"
              className="ucs-input"
              style={{ flex: 1 }}
              value={parentDirectory}
              onChange={(e) => setParentDirectory(e.target.value)}
            />
            <Button onClick={handleBrowse}>Choose…</Button>
          </div>
          <span className="ucs-field__hint">
            Saved as a self-contained portable project folder inside this directory.
          </span>
        </div>

        <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
      </form>
    </Dialog>
  );
}
