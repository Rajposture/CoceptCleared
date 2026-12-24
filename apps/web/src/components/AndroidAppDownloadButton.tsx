'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { isCapacitorNativeApp } from '@/lib/api';
import { trackEvent } from '@/lib/analytics';

const CONFIGURED_PLAY_STORE_URL = (process.env.NEXT_PUBLIC_PLAY_STORE_URL || '').trim();
const CONFIGURED_APK_URL = (process.env.NEXT_PUBLIC_APK_DOWNLOAD_URL || '').trim();
const DEFAULT_LOCAL_APK_PATH = '/downloads/ConceptCleared.apk';
const LEGACY_DOWNLOADED_STORAGE_KEY = 'cc_android_app_downloaded';

export function AndroidAppDownloadButton({
  variant = 'hero',
}: {
  variant?: 'hero' | 'footer' | 'banner' | 'navbar';
}) {
  // Visible on the website by default; automatically hides inside the installed Android APK / standalone PWA
  const [hidden, setHidden] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    try {
      window.localStorage.removeItem(LEGACY_DOWNLOADED_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }

    const ua = window.navigator.userAgent || '';
    // Do NOT check generic "; wv)" here because WhatsApp/Instagram/Telegram in-app Android
    // browsers include "; wv)" and students opening links from there still need the app install link.
    const isInstalledAndroidApk =
      isCapacitorNativeApp() ||
      ua.includes('ConceptClearedSecure') ||
      ua.includes('com.conceptcleared.lms');
    const isStandalonePwa =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);

    if (isInstalledAndroidApk || isStandalonePwa) {
      setHidden(true);
    }

    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  if (hidden) return null;

  const isPlayStore = CONFIGURED_PLAY_STORE_URL.startsWith('https://');
  const downloadHref = isPlayStore
    ? CONFIGURED_PLAY_STORE_URL
    : CONFIGURED_APK_URL.startsWith('http')
      ? CONFIGURED_APK_URL
      : CONFIGURED_APK_URL || DEFAULT_LOCAL_APK_PATH;
  const isExternal = downloadHref.startsWith('http');
  const downloadAttr = isPlayStore || isExternal ? undefined : 'ConceptCleared.apk';

  const handleDownloadClick = () => {
    trackEvent('apk_download_click', { variant, isPlayStore });
    if (isPlayStore) return;
    setDownloading(true);
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => setDownloading(false), 2500);
  };

  if (variant === 'banner') {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-baby-50 text-baby-600 ring-1 ring-baby-100 dark:bg-baby-500/15 dark:text-baby-300 dark:ring-baby-500/20">
            <Smartphone className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
              ConceptCleared for Android
            </p>
            <p className="truncate text-[11.5px] text-slate-500 dark:text-slate-400">
              Instant UPI unlock, protected PDFs &amp; real-time doubt chat
            </p>
          </div>
        </div>

        <a
          href={downloadHref}
          download={downloadAttr}
          target={isExternal ? '_blank' : undefined}
          rel={isExternal ? 'noopener noreferrer' : undefined}
          onClick={handleDownloadClick}
          className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-baby-600 px-4 py-2.5 text-xs font-bold text-white transition active:scale-[0.98] hover:bg-baby-700 sm:w-auto"
        >
          <Download className="h-3.5 w-3.5" />
          <span>
            {isPlayStore ? 'Get on Google Play' : downloading ? 'Starting Download...' : 'Download APK'}
          </span>
        </a>
      </div>
    );
  }

  if (variant === 'navbar') {
    return (
      <a
        href={downloadHref}
        download={downloadAttr}
        target={isExternal ? '_blank' : undefined}
        rel={isExternal ? 'noopener noreferrer' : undefined}
        onClick={handleDownloadClick}
        title={isPlayStore ? 'Get ConceptCleared on Google Play' : 'Download ConceptCleared Android App (APK)'}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-baby-200 bg-baby-50 px-2.5 text-xs font-semibold text-baby-700 transition active:scale-95 hover:bg-baby-100 dark:border-baby-500/30 dark:bg-baby-500/15 dark:text-baby-300 sm:px-3"
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>Get App</span>
      </a>
    );
  }

  const buttonClasses =
    variant === 'hero'
      ? 'inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 shadow-sm transition hover:border-baby-300 hover:bg-baby-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white sm:w-auto sm:px-5 sm:py-3 sm:text-sm'
      : 'inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-900';

  return (
    <a
      href={downloadHref}
      download={downloadAttr}
      target={isExternal ? '_blank' : undefined}
      rel={isExternal ? 'noopener noreferrer' : undefined}
      onClick={handleDownloadClick}
      className={buttonClasses}
    >
      <Smartphone className="h-4 w-4 shrink-0 text-baby-600 dark:text-baby-400" />
      <span className="truncate">
        {isPlayStore ? 'Get on Google Play' : downloading ? 'Downloading APK...' : 'Download Android App'}
      </span>
      <Download className="h-3.5 w-3.5 shrink-0 text-slate-400" />
    </a>
  );
}
