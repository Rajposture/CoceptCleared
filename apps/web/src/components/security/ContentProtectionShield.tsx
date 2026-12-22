'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { EyeOff, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { apiRequest } from '@/lib/api';
import { ForensicWatermarkOverlay } from './ForensicWatermarkOverlay';

type CaptureTrigger =
  | 'PRINT_SCREEN'
  | 'PRINT_ATTEMPT'
  | 'SAVE_ATTEMPT'
  | 'DEVTOOLS_ATTEMPT'
  | 'SCREEN_CAPTURE_API'
  | 'CONTEXT_COPY_ATTEMPT';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

function isAuthOnlyRoute(pathname: string): boolean {
  return (
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/reset-password') ||
    pathname.startsWith('/verify-email')
  );
}

/**
 * Best-effort browser capture deterrence. Web pages cannot block operating-system screenshots or recordings.
 * - Active across EVERY student tab & screen (Home, Store, Courses, Study PDFs, Viewer, Tests, Chats, Profile, Checkout).
 * - Paired with full-lifecycle hardware Android FLAG_SECURE + setRecentsScreenshotEnabled(false) in the APK.
 * - Skipped for ADMIN accounts and public auth routes so administration & sign-in remain smooth.
 * - Never blocks typing or pasting inside inputs/textareas (e.g. UTR, Search, or Student Chat).
 */
export function ContentProtectionShield() {
  const pathname = usePathname();
  const { profile } = useAuth();
  const [curtainVisible, setCurtainVisible] = useState(false);
  const [curtainReason, setCurtainReason] = useState<'focus' | 'capture'>('focus');
  const [warningToast, setWarningToast] = useState<string | null>(null);

  const lastAlertAtRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const captureHoldTimerRef = useRef<number | null>(null);

  const isAdmin = profile?.role === 'ADMIN';
  const shieldActive = !isAdmin && !isAuthOnlyRoute(pathname);

  const showWarning = useCallback((message: string) => {
    setWarningToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setWarningToast(null), 3500);
  }, []);

  const reportCaptureAttempt = useCallback(
    (trigger: CaptureTrigger) => {
      if (!profile || profile.role === 'ADMIN') return;
      const now = Date.now();
      if (now - lastAlertAtRef.current < 30_000) return;
      lastAlertAtRef.current = now;
      void apiRequest('/security/capture-alert', {
        method: 'POST',
        auth: true,
        body: { trigger, route: pathname.slice(0, 160) },
      }).catch(() => undefined);
    },
    [profile, pathname]
  );

  const triggerCaptureCurtain = useCallback(
    (trigger: CaptureTrigger, toastText: string) => {
      setCurtainReason('capture');
      setCurtainVisible(true);
      showWarning(toastText);
      reportCaptureAttempt(trigger);

      if (captureHoldTimerRef.current !== null) window.clearTimeout(captureHoldTimerRef.current);
      captureHoldTimerRef.current = window.setTimeout(() => {
        setCurtainVisible(false);
      }, 2400);
    },
    [reportCaptureAttempt, showWarning]
  );

  // Apply non-selectable / no-callout CSS class across every student screen
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (shieldActive) {
      document.body.classList.add('cc-student-shield');
    } else {
      document.body.classList.remove('cc-student-shield');
    }
    return () => {
      document.body.classList.remove('cc-student-shield');
    };
  }, [shieldActive]);

  useEffect(() => {
    if (!shieldActive) {
      setCurtainVisible(false);
      return;
    }

    // Block screen sharing initiated through this page; this cannot block OS-level recording tools.
    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    const originalGetDisplayMedia = mediaDevices?.getDisplayMedia?.bind(mediaDevices);
    if (mediaDevices && originalGetDisplayMedia) {
      try {
        Object.defineProperty(mediaDevices, 'getDisplayMedia', {
          configurable: true,
          value: async () => {
            triggerCaptureCurtain(
              'SCREEN_CAPTURE_API',
              'Screen sharing started from this page is blocked. Operating-system recording controls are outside browser control.'
            );
            throw new DOMException('Screen recording is disabled by ConceptCleared security policy.', 'NotAllowedError');
          },
        });
      } catch {
        // Ignore read-only mediaDevices implementations
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      // PrintScreen key
      if (e.key === 'PrintScreen') {
        e.preventDefault();
        try {
          void navigator.clipboard?.writeText('');
        } catch {
          // Ignore clipboard permission errors
        }
        triggerCaptureCurtain(
          'PRINT_SCREEN',
          'Capture shortcut detected. Browser controls cannot block operating-system screenshots.'
        );
        return;
      }

      // macOS screenshot / screen recording shortcuts (Cmd+Shift+3 / 4 / 5) & Ctrl/Cmd+Shift+S
      if (e.shiftKey && mod && (key === '3' || key === '4' || key === '5' || key === 's')) {
        e.preventDefault();
        triggerCaptureCurtain(
          'PRINT_SCREEN',
          'Capture shortcut detected. Protected content is watermarked, but browser controls cannot block operating-system capture.'
        );
        return;
      }

      // Print (Ctrl/Cmd+P)
      if (mod && key === 'p') {
        e.preventDefault();
        triggerCaptureCurtain('PRINT_ATTEMPT', 'Printing is disabled to protect copyrighted MHT-CET content.');
        return;
      }

      // Save page (Ctrl/Cmd+S)
      if (mod && !e.shiftKey && key === 's') {
        e.preventDefault();
        triggerCaptureCurtain('SAVE_ATTEMPT', 'The browser save shortcut is blocked; browser controls cannot prevent all copying.');
        return;
      }

      // DevTools & View Source (F12, Ctrl/Cmd+Shift+I/J/C, Ctrl/Cmd+U)
      if (
        e.key === 'F12' ||
        (mod && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) ||
        (mod && !e.shiftKey && key === 'u')
      ) {
        e.preventDefault();
        showWarning('Browser developer tools cannot be reliably disabled; protected content remains marked.');
        reportCaptureAttempt('DEVTOOLS_ATTEMPT');
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen') {
        try {
          void navigator.clipboard?.writeText('');
        } catch {
          // Ignore
        }
        triggerCaptureCurtain(
          'PRINT_SCREEN',
          'Capture shortcut detected. Browser controls cannot block operating-system screenshots.'
        );
      }
    };

    const handleBeforePrint = () => {
      triggerCaptureCurtain('PRINT_ATTEMPT', 'Printing is disabled on ConceptCleared.');
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (isEditableElement(e.target)) return;
      e.preventDefault();
    };

    const handleDragStart = (e: DragEvent) => {
      if (isEditableElement(e.target)) return;
      e.preventDefault();
    };

    const handleCopy = (e: ClipboardEvent) => {
      if (isEditableElement(e.target)) return;
      e.preventDefault();
      showWarning('Copying content is disabled on student sessions.');
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        setCurtainReason('focus');
        setCurtainVisible(true);
      } else {
        setCurtainVisible(false);
      }
    };

    const handleWindowBlur = () => {
      // Do NOT trigger curtain when focus enters an embedded YouTube/PDF iframe inside the app
      window.setTimeout(() => {
        if (document.activeElement?.tagName === 'IFRAME') return;
        if (!document.hasFocus()) {
          setCurtainReason('focus');
          setCurtainVisible(true);
        }
      }, 40);
    };

    const handleWindowFocus = () => {
      setCurtainVisible(false);
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    window.addEventListener('keyup', handleKeyUp, { capture: true });
    window.addEventListener('beforeprint', handleBeforePrint);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('dragstart', handleDragStart);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      if (mediaDevices && originalGetDisplayMedia) {
        try {
          Object.defineProperty(mediaDevices, 'getDisplayMedia', {
            configurable: true,
            value: originalGetDisplayMedia,
          });
        } catch {
          // Ignore
        }
      }
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('keyup', handleKeyUp, { capture: true });
      window.removeEventListener('beforeprint', handleBeforePrint);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('dragstart', handleDragStart);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (captureHoldTimerRef.current !== null) window.clearTimeout(captureHoldTimerRef.current);
    };
  }, [shieldActive, reportCaptureAttempt, showWarning, triggerCaptureCurtain]);

  if (!shieldActive) return null;

  return (
    <>
      <ForensicWatermarkOverlay fixed compact />

      {/* Best-effort privacy curtain while the page is hidden or loses focus. */}
      {curtainVisible && (
        <div
          aria-live="assertive"
          onClick={() => setCurtainVisible(false)}
          className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-slate-950/98 px-6 text-center text-white backdrop-blur-2xl"
        >
          <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30">
            <EyeOff className="h-8 w-8" />
          </div>
          <h2 className="mt-4 text-lg font-extrabold tracking-tight">
            {curtainReason === 'capture' ? 'Capture Attempt Detected' : 'Screen Protected'}
          </h2>
          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-300">
            Browser controls deter in-page capture and a generic watermark marks protected content. They cannot prevent
            operating-system screenshots or recordings. Tap anywhere to resume.
          </p>
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Capture Deterrence Active
          </div>
        </div>
      )}

      {/* Non-intrusive security toast */}
      {warningToast && (
        <div
          role="status"
          className="fixed left-1/2 top-4 z-[9998] flex w-[92vw] max-w-md -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-rose-500/30 bg-slate-950/95 px-4 py-3 text-xs font-semibold text-white shadow-2xl backdrop-blur-md"
        >
          <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
          <span className="leading-snug">{warningToast}</span>
        </div>
      )}
    </>
  );
}
