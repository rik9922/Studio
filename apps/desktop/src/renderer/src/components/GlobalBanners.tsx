import React, { useCallback, useEffect, useRef } from 'react';
import { Banner, Button } from '@ucs/design-system';
import { useStudioStore } from '../store/useStudioStore.js';

const INFO_TOAST_TIMEOUT_MS = 6500;
const INFO_TOAST_RESUME_MS = 2800;

export function GlobalBanners(): React.ReactElement | null {
  const bannerError = useStudioStore((s) => s.bannerError);
  const bannerInfo = useStudioStore((s) => s.bannerInfo);
  const clearMessages = useStudioStore((s) => s.clearMessages);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismissInfo = useCallback(() => {
    clearTimer();
    useStudioStore.setState({ bannerInfo: null });
  }, [clearTimer]);

  const startInfoTimer = useCallback(
    (duration: number) => {
      clearTimer();
      timerRef.current = setTimeout(dismissInfo, duration);
    },
    [clearTimer, dismissInfo],
  );

  useEffect(() => {
    if (!bannerInfo) {
      clearTimer();
      return;
    }
    startInfoTimer(INFO_TOAST_TIMEOUT_MS);
    return clearTimer;
  }, [bannerInfo, clearTimer, startInfoTimer]);

  if (!bannerError && !bannerInfo) {
    return null;
  }

  return (
    <div className="studio-toast-region" aria-live="polite">
      {bannerError ? (
        <div className="studio-banner-wrap studio-toast studio-toast--danger">
          <Banner
            tone="danger"
            action={
              <Button size="sm" variant="ghost" onClick={clearMessages}>
                Dismiss
              </Button>
            }
          >
            {bannerError}
          </Banner>
        </div>
      ) : null}

      {bannerInfo ? (
        <div
          className="studio-banner-wrap studio-toast studio-toast--info"
          onMouseEnter={clearTimer}
          onMouseLeave={() => startInfoTimer(INFO_TOAST_RESUME_MS)}
        >
          <Banner
            tone="info"
            action={
              <Button size="sm" variant="ghost" onClick={dismissInfo}>
                Dismiss
              </Button>
            }
          >
            {bannerInfo}
          </Banner>
        </div>
      ) : null}
    </div>
  );
}
