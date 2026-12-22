'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { ApiClientError, isCapacitorNativeApp } from '@/lib/api';
import { SpotlightCard } from '@/components/motion/SpotlightCard';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';

type WindowWithNativeAuth = Window & {
  ConceptClearedNative?: {
    openExternalAuth?: (url: string) => void;
  };
};

function isEmbeddedAndroidWebView(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  return isCapacitorNativeApp() || /; wv\)/i.test(ua) || ua.includes('ConceptClearedSecure');
}

export default function LoginPage() {
  const router = useRouter();
  const { login, loginWithGoogle, completeAppGoogleLogin } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
    if (typeof window === 'undefined') return;
    const qs = new URLSearchParams(window.location.search);
    const appCode = qs.get('appCode')?.trim();
    if (!appCode) return;

    // Immediately strip single-use code from browser/WebView history
    window.history.replaceState({}, '', '/login');
    setGoogleLoading(true);
    setError(null);
    void completeAppGoogleLogin(appCode)
      .then((prof) => {
        router.replace(prof.role === 'ADMIN' ? '/admin' : '/');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Google Sign-In could not be completed. Please try again.');
        setGoogleLoading(false);
      });
  }, [completeAppGoogleLogin, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const prof = await login(email.trim().toLowerCase(), password);
      router.push(prof.role === 'ADMIN' ? '/admin' : '/');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);

    // Inside the Android APK, launch Chrome on our secure bridge so Google OAuth never hits WebView storage errors
    if (isEmbeddedAndroidWebView()) {
      const nativeBridge = (window as WindowWithNativeAuth).ConceptClearedNative;
      if (nativeBridge?.openExternalAuth) {
        const bridgeUrl = `${window.location.origin}/auth/google-bridge`;
        nativeBridge.openExternalAuth(bridgeUrl);
        return;
      }
      setError(
        'Please update to the latest ConceptCleared APK for 1-tap Google Sign-In, or sign in with your email and password below.'
      );
      return;
    }

    setGoogleLoading(true);
    try {
      const prof = await loginWithGoogle();
      router.push(prof.role === 'ADMIN' ? '/admin' : '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed');
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <SpotlightCard className="mx-auto max-w-md rounded-3xl p-5 sm:p-8">
      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-baby-100 text-baby-600 dark:bg-baby-700/30 dark:text-baby-300">
        <Lock className="h-5 w-5" />
      </div>
      <h1 className="mt-4 text-2xl font-bold">Sign in to ConceptCleared</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Access your courses, protected notes, and CBT exam dashboard.
      </p>

      {error && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="mt-5">
        <GoogleSignInButton
          label="Continue with Google"
          loading={googleLoading}
          disabled={loading}
          onClick={handleGoogleSignIn}
        />
      </div>

      <div className="my-5 flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        <span>or sign in with email</span>
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
      </div>

      {mounted ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Email</label>
            <input
              type="email"
              required
              suppressHydrationWarning
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@example.com"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Password</label>
            <div className="relative mt-1">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                suppressHydrationWarning
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-3.5 pr-10 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                suppressHydrationWarning
                onClick={() => setShowPassword((s) => !s)}
                aria-label="Toggle password visibility"
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <button
            type="submit"
            suppressHydrationWarning
            disabled={loading}
            className="w-full rounded-xl bg-gradient-to-r from-baby-500 to-baby-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
      ) : (
        <div className="space-y-4" aria-hidden="true">
          <div className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
          <div className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
          <div className="h-10 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
        </div>
      )}

      <div className="mt-5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <Link href="/forgot-password" className="hover:text-baby-600 hover:underline">
          Forgot password?
        </Link>
        <Link href="/register" className="font-medium text-baby-600 hover:underline dark:text-baby-400">
          Create student account
        </Link>
      </div>

      <div className="mt-5 flex items-center justify-center gap-1.5 border-t border-slate-100 pt-4 text-[11px] text-slate-400 dark:border-slate-800">
        <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
        Auto-lockout after 5 failed attempts • Silent JWT refresh
      </div>
    </SpotlightCard>
  );
}
