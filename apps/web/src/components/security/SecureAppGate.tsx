'use client';

import { useEffect, useState } from 'react';
import { Download, ShieldAlert } from 'lucide-react';
import { isCapacitorNativeApp } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

// Must match android.appendUserAgent in capacitor.config.json
const SECURE_APP_MARKER = 'ConceptClearedSecure';
const CONFIGURED_APK_URL = (process.env.NEXT_PUBLIC_APK_DOWNLOAD_URL || '').trim();
const DEFAULT_LOCAL_APK_PATH = '/downloads/ConceptCleared.apk';

/**
 * Blocks Android installs that cannot prevent screenshots: browser "Add to Home screen"
 * installs and old APKs without FLAG_SECURE. Only activates when a reachable APK URL exists
 * (either `NEXT_PUBLIC_APK_DOWNLOAD_URL` or `/downloads/ConceptCleared.apk`), and never blocks Admins.
 */
export function SecureAppGate() {
  const { profile } = useAuth();
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.role === 'ADMIN') {
      setDownloadUrl(null);
      return;
    }

    const ua = window.navigator.userAgent || '';
    if (!/Android/i.test(ua)) return;

    const native = isCapacitorNativeApp();
    const webView = /; wv\)/i.test(ua);
    const installedFromBrowser =
      !native && !webView && window.matchMedia('(display-mode: standalone)').matches;
    const oldApk = native && !ua.includes(SECURE_APP_MARKER);

    if (!installedFromBrowser && !oldApk) {
      setDownloadUrl(null);
      return;
    }

    if (CONFIGURED_APK_URL.startsWith('https://')) {
      setDownloadUrl(CONFIGURED_APK_URL);
      return;
    }

    let active = true;
    void fetch(DEFAULT_LOCAL_APK_PATH, { method: 'HEAD', cache: 'no-store' })
      .then((res) => {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (active && res.ok && !ct.includes('text/html')) {
          setDownloadUrl(DEFAULT_LOCAL_APK_PATH);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [profile?.role]);

  if (!downloadUrl) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="secure-app-title"
      className="fixed inset-0 z-[9999] flex flex-col items-center justify-center gap-4 bg-slate-950 px-6 text-center text-white"
    >
      <ShieldAlert className="h-12 w-12 text-emerald-400" />
      <h2 id="secure-app-title" className="text-lg font-bold">
        Update to the secure app
      </h2>
      <p className="max-w-xs text-sm text-slate-300">
        This version is no longer supported. Uninstall it, then install the latest ConceptCleared app.
      </p>
      <a
        href={downloadUrl}
        download="ConceptCleared.apk"
        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold"
      >
        <Download className="h-4 w-4" />
        Download app
      </a>
    </div>
  );
}
