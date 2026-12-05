import { useEffect, useState } from 'react';
import { getSystemTheme, type ResolvedTheme } from '@ucs/design-system';

/**
 * Tracks OS `prefers-color-scheme: dark` live in the renderer so controls
 * stay synchronized when theme preference is set to `'system'`.
 */
export function useSystemTheme(): ResolvedTheme {
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() => getSystemTheme());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      setSystemTheme(media.matches ? 'dark' : 'light');
    };
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return systemTheme;
}
