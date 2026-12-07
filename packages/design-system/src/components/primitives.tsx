import React, { useEffect, useRef } from 'react';
import type { SaveState } from '@ucs/contracts';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
  size?: 'md' | 'sm';
}

export function Button({
  variant = 'default',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps): React.ReactElement {
  const classes = [
    'ucs-btn',
    variant !== 'default' ? `ucs-btn--${variant}` : '',
    size === 'sm' ? 'ucs-btn--sm' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return <button type={type} className={classes} {...props} />;
}

export interface BadgeProps {
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
  children: React.ReactNode;
  title?: string;
}

export function Badge({ tone = 'neutral', children, title }: BadgeProps): React.ReactElement {
  const cls = tone === 'neutral' ? 'ucs-badge' : `ucs-badge ucs-badge--${tone}`;
  return (
    <span className={cls} title={title}>
      {children}
    </span>
  );
}

/**
 * Exact Save-State Indicator implementing Spec §23.3 vocabulary and §34.5 non-color-only cues.
 */
export function SaveStateBadge({ state }: { state: SaveState }): React.ReactElement {
  const config: Record<SaveState, { tone: BadgeProps['tone']; symbol: string }> = {
    Saved: { tone: 'success', symbol: '✓' },
    Saving: { tone: 'info', symbol: '…' },
    'Offline changes pending': { tone: 'warning', symbol: '◷' },
    'Save failed': { tone: 'danger', symbol: '!' },
    'Read-only': { tone: 'warning', symbol: '⊘' },
  };
  const { tone, symbol } = config[state];
  return (
    <span
      role="status"
      aria-live="polite"
      data-testid="save-state-badge"
      className={`ucs-badge ucs-badge--${tone}`}
    >
      <span aria-hidden="true">{symbol}</span>
      <span>{state}</span>
    </span>
  );
}

export interface BannerProps {
  tone?: 'info' | 'warning' | 'danger' | 'success';
  children: React.ReactNode;
  action?: React.ReactNode;
  'data-testid'?: string;
}

export function Banner({
  tone = 'info',
  children,
  action,
  'data-testid': testId,
}: BannerProps): React.ReactElement {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`ucs-banner ucs-banner--${tone}`}
      data-testid={testId}
    >
      <div>{children}</div>
      {action ? <div>{action}</div> : null}
    </div>
  );
}

export interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
}

export function Dialog({
  open,
  title,
  onClose,
  children,
  footer,
  testId,
}: DialogProps): React.ReactElement | null {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="ucs-dialog-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="ucs-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
      >
        <div className="ucs-dialog__header">
          <h2 className="ucs-dialog__title">{title}</h2>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close dialog">
            ✕
          </Button>
        </div>
        <div className="ucs-dialog__body">{children}</div>
        {footer ? <div className="ucs-dialog__footer">{footer}</div> : null}
      </div>
    </div>
  );
}

export interface EmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps): React.ReactElement {
  return (
    <div className="ucs-empty-state">
      <h3 className="ucs-empty-state__title">{title}</h3>
      <p className="ucs-empty-state__body">{description}</p>
      {action ? <div>{action}</div> : null}
    </div>
  );
}
