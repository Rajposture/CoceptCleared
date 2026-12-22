'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Download, Share, Smartphone, Sparkles, X } from 'lucide-react';
import { isCapacitorNativeApp } from '@/lib/api';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const CONFIGURED_APK_URL = (process.env.NEXT_PUBLIC_APK_DOWNLOAD_URL || '').trim();
const DEFAULT_LOCAL_APK_PATH = '/downloads/ConceptCleared.apk';
const DOWNLOADED_STORAGE_KEY = 'cc_android_app_downloaded';

export function AndroidAppDownloadButton({
  variant = 'hero',
}: {
  variant?: 'hero' | 'footer' | 'banner';
}) {
  // Start hidden until client verifies app is not already installed/downloaded (prevents flash inside APK)
  const [hidden, setHidden] = useState(true);
  const [mounted, setMounted] = useState(false);
  const [checking, setChecking] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [installed, setInstalled] = useState(false);

  const markAppDownloadedAndHide = () => {
    setInstalled(true);
    setHidden(true);
    setModalOpen(false);
    try {
      window.localStorage.setItem(DOWNLOADED_STORAGE_KEY, '1');
    } catch {
      // Ignore storage quota errors
    }
  };

  useEffect(() => {
    setMounted(true);
    if (typeof window === 'undefined') return;

    const ua = window.navigator.userAgent || '';
    const isAndroidWebView = /; wv\)/i.test(ua) || ua.includes('com.conceptcleared.lms');
    const isStandalone =
      isCapacitorNativeApp() ||
      isAndroidWebView ||
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);

    let alreadyDownloaded = false;
    try {
      alreadyDownloaded = window.localStorage.getItem(DOWNLOADED_STORAGE_KEY) === '1';
    } catch {
      alreadyDownloaded = false;
    }

    if (isStandalone || alreadyDownloaded) {
      setHidden(true);
      return;
    }

    // Check Android Chrome's installed related apps API when supported
    const navWithRelated = window.navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<Array<{ id?: string; platform?: string }>>;
    };
    if (typeof navWithRelated.getInstalledRelatedApps === 'function') {
      void navWithRelated
        .getInstalledRelatedApps()
        .then((apps) => {
          if (apps && apps.length > 0) {
            markAppDownloadedAndHide();
          } else {
            setHidden(false);
          }
        })
        .catch(() => setHidden(false));
    } else {
      setHidden(false);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      markAppDownloadedAndHide();
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  if (hidden) return null;

  const triggerFileDownload = (url: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ConceptCleared.apk';
    if (url.startsWith('http')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Permanently hide the download banner once the student downloads the APK
    markAppDownloadedAndHide();
  };

  const handleInstallPwa = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
      markAppDownloadedAndHide();
    }
  };

  const handleClick = async () => {
    // 1. If an external APK download URL is explicitly configured, launch it directly
    if (CONFIGURED_APK_URL.startsWith('http')) {
      triggerFileDownload(CONFIGURED_APK_URL);
      return;
    }

    // 2. Verify whether /downloads/ConceptCleared.apk actually exists before downloading (never show a 404!)
    setChecking(true);
    try {
      const targetPath = CONFIGURED_APK_URL || DEFAULT_LOCAL_APK_PATH;
      const head = await fetch(targetPath, { method: 'HEAD', cache: 'no-store' });
      const contentType = (head.headers.get('content-type') || '').toLowerCase();
      // Guard against SPA/Next HTML fallback responses — only download if not HTML
      if (head.ok && !contentType.includes('text/html')) {
        triggerFileDownload(targetPath);
        return;
      }
    } catch {
      // Fall through cleanly to native PWA install / guide modal
    } finally {
      setChecking(false);
    }

    // 3. If Android Chrome / Edge supports instant 1-tap App Install, launch it immediately
    if (deferredPrompt) {
      await handleInstallPwa();
      return;
    }

    // 4. Otherwise show a clean branded mobile app install modal (zero 404!)
    setModalOpen(true);
  };

  const buttonClasses =
    variant === 'hero'
      ? 'group inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200/90 bg-emerald-50/85 px-4 py-2.5 text-xs font-semibold text-emerald-800 backdrop-blur transition hover:border-emerald-300 hover:bg-emerald-100/80 disabled:opacity-60 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25 sm:w-auto sm:px-5 sm:py-3.5 sm:text-sm'
      : 'inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-60 dark:border-white/15 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100';

  return (
    <>
      {variant === 'banner' ? (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-sky-700 p-3.5 text-white shadow-md ring-1 ring-white/15 sm:p-4">
          <div className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-white/15 blur-2xl" />
          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/20 shadow-inner ring-1 ring-white/25 backdrop-blur-sm">
                <Smartphone className="h-6 w-6 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-extrabold tracking-tight text-white sm:text-base">
                    Get the ConceptCleared Android App
                  </span>
                  <span className="rounded-full bg-amber-300 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-slate-950">
                    OFFICIAL APK
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] font-medium text-emerald-50/95 sm:text-xs">
                  Faster PDFs • Instant UPI Unlock • Live Mentor Chat &amp; MHT-CET Alerts
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={checking}
              onClick={() => void handleClick()}
              className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-md transition active:scale-[0.98] hover:bg-emerald-50 disabled:opacity-70 sm:w-auto sm:px-5 sm:text-sm"
            >
              <Download className="h-4 w-4 text-emerald-600" />
              <span>{checking ? 'Preparing App...' : 'Download Android App'}</span>
              <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                APK
              </span>
            </button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={checking} onClick={() => void handleClick()} className={buttonClasses}>
          <Smartphone
            className={
              variant === 'hero'
                ? 'h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400'
                : 'h-3.5 w-3.5 shrink-0'
            }
          />
          <span className="truncate">{checking ? 'Preparing App...' : 'Download Android App'}</span>
          <span
            className={
              variant === 'hero'
                ? 'inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white'
                : 'inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300 dark:bg-emerald-600/15 dark:text-emerald-700'
            }
          >
            <Download className="h-2.5 w-2.5" />
            APK
          </span>
        </button>
      )}

      {mounted &&
        createPortal(
          <AnimatePresence>
            {modalOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-0 backdrop-blur-sm sm:items-center sm:p-4"
                onClick={() => setModalOpen(false)}
              >
                <motion.div
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 20 }}
                  transition={{ duration: 0.2 }}
                  onClick={(e) => e.stopPropagation()}
                  className="relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200/80 bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl dark:border-white/10 dark:bg-slate-900 sm:rounded-3xl sm:p-6"
                >
                  <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    aria-label="Close app install dialog"
                    className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10"
                  >
                    <X className="h-4 w-4" />
                  </button>

                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md">
                      <Smartphone className="h-6 w-6" />
                    </div>
                    <div>
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                        <Sparkles className="h-3 w-3" /> Mobile App
                      </span>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        Install ConceptCleared App
                      </h3>
                    </div>
                  </div>

                  {installed ? (
                    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      ConceptCleared has been installed to your device home screen!
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3 text-xs text-slate-600 dark:text-slate-300">
                      <p className="leading-relaxed">
                        Install ConceptCleared directly on your phone for full-screen MHT-CET notes, CBT mock tests,
                        and instant offline caching — no Play Store required.
                      </p>

                      {deferredPrompt && (
                        <button
                          type="button"
                          onClick={() => void handleInstallPwa()}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500"
                        >
                          <Download className="h-4 w-4" />
                          Install App Now (1-Tap)
                        </button>
                      )}

                      <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-white/10 dark:bg-white/[0.03]">
                        <p className="font-semibold text-slate-900 dark:text-white">On Android (Chrome):</p>
                        <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed">
                          <li>
                            Tap the menu icon (<strong>⋮</strong>) at the top-right corner of Chrome.
                          </li>
                          <li>
                            Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                          </li>
                          <li>
                            Confirm <strong>Install</strong> — ConceptCleared appears right on your home screen.
                          </li>
                        </ol>
                      </div>

                      <div className="space-y-1.5 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-white/10 dark:bg-white/[0.03]">
                        <p className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                          <Share className="h-3.5 w-3.5 text-sky-500" /> On iPhone (Safari):
                        </p>
                        <p className="text-[11px] leading-relaxed">
                          Tap the <strong>Share</strong> button at the bottom of Safari, then select{' '}
                          <strong>Add to Home Screen</strong>.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={markAppDownloadedAndHide}
                      className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                    >
                      I&apos;ve Installed It
                    </button>
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
                    >
                      Later
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
