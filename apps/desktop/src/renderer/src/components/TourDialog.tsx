import React, { useState } from 'react';
import { Button, Dialog } from '@ucs/design-system';

const TOUR_STEPS = [
  {
    title: '1. Local-First Portable Packages',
    body: 'Every project lives as a self-contained folder on your disk with a readable project.json manifest, a local SQLite database, and content-addressed asset folders. You can back it up, move it, or open it on macOS and Windows without any cloud account.',
  },
  {
    title: '2. Calm 4-Zone Studio Workspace',
    body: 'Work across a resizable Navigator, multi-tab Central Work Surface, contextual Inspector, and bottom Status Bar. Your panel widths, open tabs, and Focus Mode persist locally across restarts and can be reset at any time.',
  },
  {
    title: '3. Honest Durable Save States',
    body: 'The status bar only displays "Saved" after your local SQLite transaction and manifest commit succeed. Keyboard command search (Cmd/Ctrl+K) gives instant access to workspace navigation and project actions.',
  },
];

export interface TourDialogProps {
  open: boolean;
  onClose: (completed: boolean) => void;
}

export function TourDialog({ open, onClose }: TourDialogProps): React.ReactElement | null {
  const [stepIndex, setStepIndex] = useState(0);
  const current = TOUR_STEPS[stepIndex] ?? TOUR_STEPS[0]!;
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  return (
    <Dialog
      open={open}
      title="Studio Guided Tour"
      onClose={() => {
        setStepIndex(0);
        onClose(false);
      }}
      testId="guided-tour-dialog"
    >
      <div className="studio-stack">
        <h3 className="studio-card__title">{current.title}</h3>
        <p style={{ margin: 0 }}>{current.body}</p>
        <div className="studio-row studio-row--between" style={{ marginTop: '12px' }}>
          <span className="ucs-field__hint">
            Step {stepIndex + 1} of {TOUR_STEPS.length}
          </span>
          <div className="studio-row">
            <Button
              variant="ghost"
              onClick={() => {
                setStepIndex(0);
                onClose(false);
              }}
            >
              Skip Tour
            </Button>
            {stepIndex > 0 ? (
              <Button onClick={() => setStepIndex((i) => Math.max(0, i - 1))}>Back</Button>
            ) : null}
            {isLast ? (
              <Button
                variant="primary"
                onClick={() => {
                  setStepIndex(0);
                  onClose(true);
                }}
              >
                Finish Tour
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setStepIndex((i) => i + 1)}>
                Next
              </Button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
