'use client';

import React, { useEffect, useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { isCapacitorNativeApp } from '@/lib/api';

const CONFIGURED_APK_URL = (process.env.NEXT_PUBLIC_APK_DOWNLOAD_URL || '').trim();
const DEFAULT_LOCAL_APK_PATH = '/downloads/ConceptCleared.apk';
const LEGACY_DOWNLOADED_STORAGE_KEY = 'cc_android_app_downloaded';

export function AndroidAppDownloadButton({
  variant = 'hero',
}: {
  variant?: 'hero' | 'footer' | 'banner' | 'navbar';
}) {
  // Visible on the website by default; automatically hides when opened inside the installed Android APK / PWA
  const [hidden, setHidden] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Clean up any legacy localStorage flag that previously hid the website download banner permanently
    try {
      window.localStorage.removeItem(LEGACY_DOWNLOADED_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }

    const ua = window.navigator.userAgent || '';
    const isInstalledAndroidApk =
      isCapacitorNativeApp() ||
      /; wv\)/i.test(ua) ||
      ua.includes('ConceptClearedSecure') ||
      ua.includes('com.conceptcleared.lms');
    const isStandalonePwa =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);

    if (isInstalledAndroidApk || isStandalonePwa) {
      setHidden(true);
    }
  }, []);

  if (hidden) return null;

  const downloadHref = CONFIGURED_APK_URL.startsWith('http')
    ? CONFIGURED_APK_URL
    : CONFIGURED_APK_URL || DEFAULT_LOCAL_APK_PATH;
  const isExternal = downloadHref.startsWith('http');

  const handleDownloadClick = () => {
    setDownloading(true);
    window.setTimeout(() => setDownloading(false), 2500);
  };

  if (variant === 'banner') {
    return (
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-sky-700 p-4 text-white shadow-lg ring-1 ring-white/15 sm:p-5">
        <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/15 blur-2xl" />
        <div className="relative flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/20 shadow-inner ring-1 ring-white/25 backdrop-blur-sm">
              <Smartphone className="h-6 w-6 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-extrabold tracking-tight text-white sm:text-lg">
                  Download ConceptCleared Android App
                </span>
                <span className="rounded-full bg-amber-300 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-slate-950">
                  OFFICIAL APK
                </span>
              </div>
              <p className="mt-0.5 text-xs font-medium text-emerald-50/95">
                Protected Course PDFs • Instant Direct UPI Unlock • Live Mentor Chat &amp; MHT-CET Alerts
              </p>
            </div>
          </div>

          <a
            href={downloadHref}
            download="ConceptCleared.apk"
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer' : undefined}
            onClick={handleDownloadClick}
            className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-extrabold text-slate-950 shadow-md transition active:scale-[0.98] hover:bg-emerald-50 sm:w-auto"
          >
            <Download className="h-4 w-4 text-emerald-600" />
            <span>{downloading ? 'Downloading APK...' : 'Download Android App'}</span>
            <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
              APK
            </span>
          </a>
        </div>
      </div>
    );
  }

  if (variant === 'navbar') {
    return (
      <a
        href={downloadHref}
        download="ConceptCleared.apk"
        target={isExternal ? '_blank' : undefined}
        rel={isExternal ? 'noopener noreferrer' : undefined}
        onClick={handleDownloadClick}
        title="Download ConceptCleared Android App (APK)"
        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-2.5 text-xs font-bold text-white shadow-xs transition active:scale-95 hover:opacity-95 sm:px-3"
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>Get App</span>
      </a>
    );
  }

  const buttonClasses =
    variant === 'hero'
      ? 'group inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200/90 bg-emerald-50/85 px-4 py-2.5 text-xs font-semibold text-emerald-800 backdrop-blur transition hover:border-emerald-300 hover:bg-emerald-100/80 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25 sm:w-auto sm:px-5 sm:py-3.5 sm:text-sm'
      : 'inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 dark:border-white/15 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100';

  return (
    <a
      href={downloadHref}
      download="ConceptCleared.apk"
      target={isExternal ? '_blank' : undefined}
      rel={isExternal ? 'noopener noreferrer' : undefined}
      onClick={handleDownloadClick}
      className={buttonClasses}
    >
      <Smartphone
        className={
          variant === 'hero'
            ? 'h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400'
            : 'h-3.5 w-3.5 shrink-0'
        }
      />
      <span className="truncate">{downloading ? 'Downloading APK...' : 'Download Android App'}</span>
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
    </a>
  );
}
