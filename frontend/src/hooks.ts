import { useEffect, useState } from 'react';

export type WakeLockState = 'unsupported' | 'off' | 'on';

/**
 * Keeps the phone screen on while `enabled` (Screen Wake Lock API: Chrome/Edge/Samsung on
 * Android, Safari 16.4+ on iOS). Browsers drop the lock when the tab is hidden, so it is
 * re-requested whenever the page becomes visible again. Needs HTTPS (or localhost).
 */
export function useWakeLock(enabled: boolean): WakeLockState {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const [state, setState] = useState<WakeLockState>(supported ? 'off' : 'unsupported');

  useEffect(() => {
    if (!enabled || !supported) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (cancelled || sentinel || document.visibilityState !== 'visible') return;
      try {
        const s = await navigator.wakeLock.request('screen');
        if (cancelled) {
          void s.release();
          return;
        }
        sentinel = s;
        setState('on');
        s.addEventListener('release', () => {
          sentinel = null;
          if (!cancelled) setState('off');
        });
      } catch {
        // Denied (e.g. battery saver) or not allowed here; the screen just follows its normal timeout.
        setState('off');
      }
    };

    void acquire();
    const onVisible = () => void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release();
      sentinel = null;
      setState('off');
    };
  }, [enabled, supported]);

  return state;
}

/**
 * While a game is running, hide the app chrome on small screens (see `body.in-game` in the CSS),
 * so the whole game fits on one phone screen without scrolling.
 */
export function useFocusMode(active: boolean): void {
  useEffect(() => {
    document.body.classList.toggle('in-game', active);
    return () => document.body.classList.remove('in-game');
  }, [active]);
}
