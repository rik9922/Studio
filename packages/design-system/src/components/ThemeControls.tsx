import React from 'react';
import type { ThemePreference } from '@ucs/contracts';
import { getNextQuickToggleTheme, resolveTheme, type ResolvedTheme } from '../theme/theme.js';

export interface ThemeToggleProps {
  theme: ThemePreference;
  systemTheme: ResolvedTheme;
  onSelectTheme: (nextTheme: ThemePreference) => void;
  size?: 'md' | 'sm';
  compact?: boolean;
  testId?: string;
}

/**
 * Accessible two-state Light / Dark quick toggle (UCS-SHELL-009).
 * Uses a real `<button>` with `aria-pressed` and a dynamic accessible label / tooltip.
 */
export function ThemeToggle({
  theme,
  systemTheme,
  onSelectTheme,
  size = 'sm',
  compact = false,
  testId = 'theme-toggle-btn',
}: ThemeToggleProps): React.ReactElement {
  const resolved = resolveTheme(theme, systemTheme);
  const isDark = resolved === 'dark';
  const nextTheme = getNextQuickToggleTheme(theme, systemTheme);
  const actionLabel = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      className={size === 'sm' ? 'ucs-theme-toggle ucs-theme-toggle--sm' : 'ucs-theme-toggle'}
      aria-pressed={isDark}
      aria-label={actionLabel}
      title={actionLabel}
      data-testid={testId}
      onClick={() => onSelectTheme(nextTheme)}
    >
      <span className="ucs-theme-toggle__icon" aria-hidden="true">
        {isDark ? '☀' : '☾'}
      </span>
      {!compact ? (
        <span className="ucs-theme-toggle__label">{isDark ? 'Light' : 'Dark'}</span>
      ) : null}
    </button>
  );
}

export interface ThemeSelectorProps {
  value: ThemePreference;
  onChange: (nextTheme: ThemePreference) => void;
  ariaLabelledBy?: string;
  testId?: string;
}

const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string; icon: string }> = [
  { value: 'light', label: 'Light', icon: '☀' },
  { value: 'dark', label: 'Dark (Default)', icon: '☾' },
  { value: 'system', label: 'System', icon: '◐' },
];

/**
 * Accessible three-state Light / Dark / System segmented radio group (UCS-SHELL-009).
 * Uses `role="radiogroup"` and `role="radio"` with arrow-key navigation so screen readers
 * accurately announce all three states.
 */
export function ThemeSelector({
  value,
  onChange,
  ariaLabelledBy,
  testId = 'pref-theme-selector',
}: ThemeSelectorProps): React.ReactElement {
  const activeIndex = Math.max(
    0,
    THEME_OPTIONS.findIndex((option) => option.value === value),
  );

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLButtonElement>) => {
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (index + 1) % THEME_OPTIONS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIndex = (index - 1 + THEME_OPTIONS.length) % THEME_OPTIONS.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = THEME_OPTIONS.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      const option = THEME_OPTIONS[nextIndex];
      if (option) {
        onChange(option.value);
        const group = e.currentTarget.parentElement;
        const buttons = group?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
        buttons?.[nextIndex]?.focus();
      }
    }
  };

  return (
    <div
      className="ucs-segmented"
      role="radiogroup"
      aria-label={ariaLabelledBy ? undefined : 'Application theme'}
      aria-labelledby={ariaLabelledBy}
      data-testid={testId}
    >
      {THEME_OPTIONS.map((opt, index) => {
        const checked = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={index === activeIndex ? 0 : -1}
            data-testid={`pref-theme-option-${opt.value}`}
            className="ucs-segmented__item"
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(index, e)}
          >
            <span aria-hidden="true">{opt.icon}</span>
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
