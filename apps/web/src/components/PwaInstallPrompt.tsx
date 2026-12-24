'use client';

import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { isCapacitorNativeApp } from '@/lib/api';
import { trackEvent } from '@/lib/analytics';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'cc_pwa_prompt_dismissed_at';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Register lightweight pass-through service worker for PWA installability & push notifications
    if ('serviceWorker' in navigator && !isCapacitorNativeApp()) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }

    const ua = window.navigator.userAgent || '';
    const isNativeApk =
      isCapacitorNativeApp() ||
      ua.includes('ConceptClearedSecure') ||
      ua.includes('com.conceptcleared.lms');
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);

    if (isNativeApk || isStandalone) return;

    try {
      const dismissedAt = Number(window.localStorage.getItem(DISMISS_KEY) || 0);
      if (dismissedAt > 0 && Date.now() - dismissedAt < DISMISS_TTL_MS) {
        return;
      }
    } catch {
      // Ignore
    }

    // Android browsers already get the native APK banner; show PWA prompt for iPhone/iPad & Desktop
    const isAndroidBrowser = /Android/i.test(ua);
    const isIos = /iPhone|iPad|iPod/i.test(ua) && /Safari/i.test(ua) && !/CriOS|FxiOS/i.test(ua);
    if (isIos) {
      setIsIosSafari(true);
      setVisible(true);
      return;
    }

    if (isAndroidBrowser) return;

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore
    }
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        trackEvent('pwa_install_accepted');
        setVisible(false);
      }
      setDeferredPrompt(null);
    } catch {
      dismiss();
    }
  };

  return (
    <div className="fixed bottom-20 left-3 right-3 z-40 mx-auto max-w-md rounded-2xl border border-baby-200 bg-white/95 p-3.5 shadow-lg backdrop-blur-md dark:border-baby-500/30 dark:bg-slate-900/95 md:bottom-5 md:left-auto md:right-5">
      <div className="flex items-start gap-3">
        <img
          src="/icon-192.png"
          alt="ConceptCleared"
          className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 dark:border-slate-700"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-slate-900 dark:text-white">Install ConceptCleared App</p>
          {isIosSafari ? (
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Tap <Share className="mx-0.5 inline h-3 w-3 text-baby-600" /> <strong>Share</strong> →{' '}
              <strong>Add to Home Screen</strong> for full-screen study mode.
            </p>
          ) : (
            <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
              Launch batches, PDFs &amp; mock tests straight from your desktop or home screen.
            </p>
          )}
          {!isIosSafari && deferredPrompt && (
            <button
              type="button"
              onClick={handleInstall}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-baby-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-baby-700"
            >
              <Download className="h-3 w-3" />
              Install App
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss install prompt"
          className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
