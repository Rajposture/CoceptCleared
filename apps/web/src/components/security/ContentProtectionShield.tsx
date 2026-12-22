'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { EyeOff, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { apiRequest } from '@/lib/api';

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

function isProtectedStudyRoute(pathname: string): boolean {
  return (
    pathname.startsWith('/viewer') ||
    pathname.startsWith('/courses/') ||
    pathname.startsWith('/notes') ||
    pathname.startsWith('/exams/')
  );
}

/**
 * Multi-layer client anti-screenshot, anti-print, and anti-screen-capture shield.
 * - Paired with hardware-level Android FLAG_SECURE in the Capacitor APK.
 * - Skipped for ADMIN users so platform management remains unrestricted.
 * - Never blocks typing, copying, or pasting inside inputs/textareas (e.g. UTR or Chat).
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
  const protectedRoute = isProtectedStudyRoute(pathname);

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
      }, 2200);
    },
    [reportCaptureAttempt, showWarning]
  );

  useEffect(() => {
    if (isAdmin) {
      setCurtainVisible(false);
      return;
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
          'Screenshots are disabled on ConceptCleared. Protected content is licensed to your account.'
        );
        return;
      }

      // macOS screenshot / screen recording shortcuts (Cmd+Shift+3 / 4 / 5) & Ctrl/Cmd+Shift+S
      if (e.shiftKey && mod && (key === '3' || key === '4' || key === '5' || key === 's')) {
        e.preventDefault();
        triggerCaptureCurtain(
          'PRINT_SCREEN',
          'Screen capture & recording shortcuts are blocked on protected study material.'
        );
        return;
      }

      // Print (Ctrl/Cmd+P)
      if (mod && key === 'p') {
        e.preventDefault();
        triggerCaptureCurtain('PRINT_ATTEMPT', 'Printing is disabled to protect copyrighted MHT-CET notes.');
        return;
      }

      // Save page (Ctrl/Cmd+S)
      if (mod && !e.shiftKey && key === 's') {
        e.preventDefault();
        triggerCaptureCurtain('SAVE_ATTEMPT', 'Saving protected pages directly is disabled.');
        return;
      }

      // DevTools & View Source (F12, Ctrl/Cmd+Shift+I/J/C, Ctrl/Cmd+U)
      if (
        e.key === 'F12' ||
        (mod && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) ||
        (mod && !e.shiftKey && key === 'u')
      ) {
        e.preventDefault();
        showWarning('Developer inspection is disabled on student sessions.');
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
          'Screenshots are disabled on ConceptCleared. Protected content is licensed to your account.'
        );
      }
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
      if (!protectedRoute || isEditableElement(e.target)) return;
      e.preventDefault();
      showWarning('Copying protected study content is restricted.');
    };

    const handleVisibilityChange = () => {
      if (!protectedRoute) {
        setCurtainVisible(false);
        return;
      }
      if (document.hidden) {
        setCurtainReason('focus');
        setCurtainVisible(true);
      } else {
        setCurtainVisible(false);
      }
    };

    const handleWindowBlur = () => {
      if (!protectedRoute) return;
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
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('dragstart', handleDragStart);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('keyup', handleKeyUp, { capture: true });
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('dragstart', handleDragStart);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (captureHoldTimerRef.current !== null) window.clearTimeout(captureHoldTimerRef.current);
    };
  }, [isAdmin, protectedRoute, reportCaptureAttempt, showWarning, triggerCaptureCurtain]);

  if (isAdmin) return null;

  return (
    <>
      {/* Instant Privacy Curtain (blanks screen on focus loss, Snipping Tool, background switch, or capture shortcut) */}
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
            {curtainReason === 'capture' ? 'Screen Capture Blocked' : 'Content Protected'}
          </h2>
          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-300">
            Screenshots, screen recording, and external captures are restricted on ConceptCleared to protect
            copyrighted MHT-CET study materials.
          </p>
          <span className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-1.5 text-[11px] font-semibold text-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            Tap or return focus to resume studying
          </span>
        </div>
      )}

      {/* Sleek Non-Blocking Security Warning Toast */}
      {warningToast && !curtainVisible && (
        <div
          role="alert"
          className="fixed inset-x-3 top-16 z-[9998] mx-auto flex max-w-md items-center gap-2.5 rounded-2xl border border-rose-500/35 bg-slate-950/95 px-4 py-3 text-xs font-semibold text-white shadow-2xl backdrop-blur-xl sm:top-20"
        >
          <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
          <span className="leading-snug">{warningToast}</span>
        </div>
      )}
    </>
  );
}
