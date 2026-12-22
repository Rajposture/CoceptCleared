'use client';

import { useEffect, useState } from 'react';
import { Download, ShieldAlert } from 'lucide-react';
import { isCapacitorNativeApp } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

// Must match android.appendUserAgent in capacitor.config.json
const SECURE_APP_MARKER = 'ConceptClearedSecure';
const APK_URL = (process.env.NEXT_PUBLIC_APK_DOWNLOAD_URL || '').trim();

/**
 * Blocks Android installs that cannot prevent screenshots: browser "Add to Home screen"
 * installs and old APKs. Stays off until a full https APK link is configured, so students
 * are never locked out without somewhere to get the protected app.
 */
export function SecureAppGate() {
  const { profile } = useAuth();
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (profile?.role === 'ADMIN') {
      setBlocked(false);
      return;
    }
    if (!APK_URL.startsWith('https://')) return;
    const ua = window.navigator.userAgent || '';
    if (!/Android/i.test(ua)) return;

    const native = isCapacitorNativeApp();
    const webView = /; wv\)/i.test(ua);
    const installedFromBrowser =
      !native && !webView && window.matchMedia('(display-mode: standalone)').matches;
    const oldApk = native && !ua.includes(SECURE_APP_MARKER);

    setBlocked(installedFromBrowser || oldApk);
  }, [profile?.role]);

  if (!blocked) return null;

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
        href={APK_URL}
        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold"
      >
        <Download className="h-4 w-4" />
        Download app
      </a>
    </div>
  );
}
