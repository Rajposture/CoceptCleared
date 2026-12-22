'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, Smartphone, Sparkles, X } from 'lucide-react';
import { isCapacitorNativeApp } from '@/lib/api';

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
  const [modalOpen, setModalOpen] = useState(false);

  const markAppDownloadedAndHide = () => {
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

    // The APK cannot be installed on iPhone / iPad, so never offer it there
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    setHidden(isStandalone || alreadyDownloaded || isIos);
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

  const handleClick = async () => {
    if (CONFIGURED_APK_URL.startsWith('http')) {
      triggerFileDownload(CONFIGURED_APK_URL);
      return;
    }

    setChecking(true);
    try {
      const targetPath = CONFIGURED_APK_URL || DEFAULT_LOCAL_APK_PATH;
      const head = await fetch(targetPath, { method: 'HEAD', cache: 'no-store' });
      const contentType = (head.headers.get('content-type') || '').toLowerCase();
      if (head.ok && !contentType.includes('text/html')) {
        triggerFileDownload(targetPath);
        return;
      }
    } catch {
      // Fall through to the "not available yet" dialog
    } finally {
      setChecking(false);
    }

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
                    aria-label="Close app download dialog"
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
                        ConceptCleared Android App
                      </h3>
                    </div>
                  </div>

                  <p className="mt-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    The Android app is not available for download right now. Please try again later.
                  </p>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="mt-4 w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    Close
                  </button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
