'use client';

import React, { useEffect, useState } from 'react';
import { ArrowUpCircle, X } from 'lucide-react';
import { getApiBaseUrl, getNativeAndroidBridge, isCapacitorNativeApp } from '@/lib/api';

interface AppVersionPayload {
  latestVersionCode: number;
  latestVersionName: string;
  minVersionCode: number;
  downloadUrl: string;
  releaseNotes?: string;
}

const DISMISS_PREFIX = 'cc_update_dismissed_v_';

export function AppUpdateBanner() {
  const [updateInfo, setUpdateInfo] = useState<{
    installedName: string;
    latest: AppVersionPayload;
    mandatory: boolean;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !isCapacitorNativeApp()) return;

    const bridge = getNativeAndroidBridge();
    if (!bridge?.getAppVersion) return;

    let installedCode = 0;
    let installedName = '';
    try {
      const parsed = JSON.parse(bridge.getAppVersion()) as {
        versionCode?: number;
        versionName?: string;
      };
      installedCode = Number(parsed.versionCode || 0);
      installedName = String(parsed.versionName || '');
    } catch {
      return;
    }

    if (!Number.isFinite(installedCode) || installedCode <= 0) return;

    let cancelled = false;
    void fetch(`${getApiBaseUrl()}/app-version`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { success?: boolean; data?: AppVersionPayload } | null) => {
        if (cancelled || !json?.success || !json.data) return;
        const latest = json.data;
        if (latest.latestVersionCode <= installedCode) return;

        const mandatory = installedCode < (latest.minVersionCode || 1);
        if (!mandatory) {
          try {
            if (window.sessionStorage.getItem(`${DISMISS_PREFIX}${latest.latestVersionCode}`)) {
              return;
            }
          } catch {
            // Ignore
          }
        }

        setUpdateInfo({ installedName, latest, mandatory });
      })
      .catch(() => {
        // Offline or unreachable — never block app usage
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!updateInfo) return null;

  const dismiss = () => {
    if (updateInfo.mandatory) return;
    try {
      window.sessionStorage.setItem(`${DISMISS_PREFIX}${updateInfo.latest.latestVersionCode}`, '1');
    } catch {
      // Ignore
    }
    setUpdateInfo(null);
  };

  return (
    <div className="border-b border-baby-200 bg-baby-50 px-3.5 py-2.5 text-slate-900 dark:border-baby-500/30 dark:bg-baby-950/60 dark:text-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <ArrowUpCircle className="h-4 w-4 shrink-0 text-baby-600 dark:text-baby-400" />
          <div className="min-w-0 text-xs">
            <span className="font-bold">Update v{updateInfo.latest.latestVersionName} available</span>
            {updateInfo.latest.releaseNotes ? (
              <span className="hidden text-slate-600 dark:text-slate-300 sm:inline">
                {' '}
                — {updateInfo.latest.releaseNotes}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <a
            href={updateInfo.latest.downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg bg-baby-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-baby-700"
          >
            Update Now
          </a>
          {!updateInfo.mandatory && (
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss update banner"
              className="rounded-lg p-1 text-slate-500 hover:bg-baby-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
