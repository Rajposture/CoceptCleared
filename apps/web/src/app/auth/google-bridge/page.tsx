'use client';

import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { signInWithGooglePopup } from '@/lib/firebase';
import { BrandLogo } from '@/components/BrandLogo';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';

/**
 * Browser-mediated Google Sign-In bridge for the ConceptCleared Android APK.
 * Opened in Android's Chrome browser so Firebase Google OAuth runs with full first-party
 * sessionStorage and Chrome's Google account cookies (never blocked by WebView restrictions),
 * then returns a single-use 120s handoff code directly back to `conceptcleared://auth-callback`.
 */
export default function AndroidGoogleBridgePage() {
  const [targetExam, setTargetExam] = useState<string | undefined>(undefined);
  const [targetYear, setTargetYear] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [deepLinkUrl, setDeepLinkUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qs = new URLSearchParams(window.location.search);
    const exam = qs.get('targetExam')?.trim();
    const yearRaw = qs.get('targetYear')?.trim();
    if (exam) setTargetExam(exam);
    if (yearRaw && /^\d{4}$/.test(yearRaw)) setTargetYear(Number(yearRaw));
  }, []);

  const handleContinueWithGoogle = async () => {
    setLoading(true);
    setError(null);
    try {
      const { idToken, googleAccessToken } = await signInWithGooglePopup();
      const res = await apiRequest<{ code: string }>('/auth/firebase/app-handoff', {
        method: 'POST',
        body: {
          idToken,
          ...(googleAccessToken ? { googleAccessToken } : {}),
          ...(targetExam ? { targetExam } : {}),
          ...(targetYear ? { targetYear } : {}),
        },
      });

      const callbackUri = `conceptcleared://auth-callback?code=${encodeURIComponent(res.data.code)}`;
      setDeepLinkUrl(callbackUri);
      window.location.assign(callbackUri);
    } catch (err) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : 'Google Sign-In could not be completed. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:p-8">
      <div className="mx-auto flex justify-center">
        <BrandLogo size={48} />
      </div>

      {deepLinkUrl ? (
        <div className="mt-5 space-y-4">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Google Account Verified!
          </h1>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Returning you to the ConceptCleared app automatically. If the app did not open yet, tap the button below.
          </p>
          <a
            href={deepLinkUrl}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700"
          >
            Return to ConceptCleared App
            <ArrowRight className="h-4 w-4" />
          </a>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Sign in to ConceptCleared App
          </h1>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Verify your Google account securely in Chrome and return directly to the ConceptCleared Android app.
          </p>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-left text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="pt-1">
            <GoogleSignInButton
              label="Continue with Google"
              loading={loading}
              onClick={handleContinueWithGoogle}
            />
          </div>

          <div className="flex items-center justify-center gap-1.5 pt-2 text-[11px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            Encrypted 1-time app handoff • Powered by Firebase Auth
          </div>
        </div>
      )}
    </div>
  );
}
