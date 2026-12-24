'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    try {
      const key = `cc_err_reported:${error.digest || error.message.slice(0, 60)}`;
      if (typeof window !== 'undefined' && window.sessionStorage.getItem(key)) {
        return;
      }
      window.sessionStorage.setItem(key, '1');
      void fetch(`${getApiBaseUrl()}/telemetry/client-error`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: error.message || 'Client rendering error',
          digest: error.digest,
          path: typeof window !== 'undefined' ? window.location.pathname : '/',
        }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Never cascade errors inside ErrorBoundary
    }
  }, [error]);

  return (
    <div className="mx-auto my-12 max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h1 className="text-lg font-bold text-slate-900 dark:text-white">Something went wrong</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
        We hit an unexpected issue loading this screen. Your courses, PDFs, and progress are completely safe.
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={() => reset()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-baby-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-baby-700"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Try Again
        </button>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <Home className="h-3.5 w-3.5" />
          Go Home
        </Link>
      </div>
    </div>
  );
}
