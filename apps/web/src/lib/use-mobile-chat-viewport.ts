'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';

const MOBILE_BREAKPOINT_PX = 768;

interface ViewportState {
  height: number;
  top: number;
  isKeyboardOpen: boolean;
}

/**
 * Locks outer document scroll on mobile (< 768px) and tracks the live
 * `window.visualViewport` + `window.innerHeight` so the chat composer lifts
 * cleanly right above the Android APK / iOS soft keyboard with zero dead gap
 * and zero header scroll-off.
 *
 * Works seamlessly on both `interactive-widget=resizes-content` Android WebViews
 * and iOS Safari `visualViewport` resizing, with zero SSR hydration mismatch.
 */
export function useMobileChatViewport(
  active: boolean,
  onKeyboardShrink?: () => void
): {
  isMobileViewport: boolean;
  isKeyboardOpen: boolean;
  mobileContainerStyle: CSSProperties | undefined;
} {
  const [viewport, setViewport] = useState<ViewportState | null>(null);
  const prevHeightRef = useRef<number | null>(null);
  const baselineHeightRef = useRef<number>(0);
  const onShrinkRef = useRef(onKeyboardShrink);
  onShrinkRef.current = onKeyboardShrink;

  useEffect(() => {
    if (!active || typeof window === 'undefined') {
      setViewport(null);
      return;
    }

    const html = document.documentElement;
    const body = document.body;

    let locked = false;
    let savedScrollY = 0;
    let prevHtmlOverflow = '';
    let prevBodyOverflow = '';
    let prevBodyOverscroll = '';
    let rafId: number | null = null;

    const applyLock = () => {
      if (locked) return;
      savedScrollY = window.scrollY;
      prevHtmlOverflow = html.style.overflow;
      prevBodyOverflow = body.style.overflow;
      prevBodyOverscroll = body.style.overscrollBehavior;

      html.style.overflow = 'hidden';
      body.style.overflow = 'hidden';
      body.style.overscrollBehavior = 'none';
      locked = true;
    };

    const releaseLock = () => {
      if (!locked) return;
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehavior = prevBodyOverscroll;
      locked = false;
      if (savedScrollY > 0) {
        window.scrollTo({ top: savedScrollY, behavior: 'instant' as ScrollBehavior });
      }
    };

    const syncViewport = () => {
      const isMobile = window.innerWidth < MOBILE_BREAKPOINT_PX;
      if (!isMobile) {
        releaseLock();
        prevHeightRef.current = null;
        baselineHeightRef.current = 0;
        setViewport(null);
        return;
      }

      applyLock();

      const vv = window.visualViewport;
      const vvHeight = vv ? vv.height : window.innerHeight;
      // Pick the smaller of visualViewport.height and innerHeight so both adjustResize and overlay WebViews align tightly above the keyboard
      const nextHeight = Math.round(Math.min(vvHeight, window.innerHeight));
      const nextTop = Math.max(0, Math.round(vv ? vv.offsetTop : 0));

      // Keep baseline height updated to the tallest seen height in this orientation
      if (nextHeight > baselineHeightRef.current) {
        baselineHeightRef.current = nextHeight;
      }
      const keyboardOpen = baselineHeightRef.current - nextHeight > 100;

      // Guard against Android WebView panning the outer document when an input focuses
      if (window.scrollY !== 0) {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }

      const prevHeight = prevHeightRef.current;
      prevHeightRef.current = nextHeight;

      setViewport((prev) => {
        if (
          prev &&
          prev.height === nextHeight &&
          prev.top === nextTop &&
          prev.isKeyboardOpen === keyboardOpen
        ) {
          return prev;
        }
        return { height: nextHeight, top: nextTop, isKeyboardOpen: keyboardOpen };
      });

      // Soft keyboard opened (viewport shrank by > 80px) -> keep newest messages pinned above the composer
      if (prevHeight !== null && prevHeight - nextHeight > 80) {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          onShrinkRef.current?.();
        });
      }
    };

    const handleOrientationChange = () => {
      baselineHeightRef.current = 0;
      window.setTimeout(syncViewport, 120);
    };

    syncViewport();

    const vv = window.visualViewport;
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', handleOrientationChange);
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', handleOrientationChange);
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      releaseLock();
    };
  }, [active]);

  if (!viewport) {
    return {
      isMobileViewport: false,
      isKeyboardOpen: false,
      mobileContainerStyle: undefined,
    };
  }

  return {
    isMobileViewport: true,
    isKeyboardOpen: viewport.isKeyboardOpen,
    mobileContainerStyle: {
      top: `${viewport.top}px`,
      height: `${viewport.height}px`,
      bottom: 'auto',
    },
  };
}
