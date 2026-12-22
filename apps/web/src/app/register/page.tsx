'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Eye, EyeOff, ShieldCheck, UserPlus, X } from 'lucide-react';
import { apiRequest, ApiClientError, isCapacitorNativeApp } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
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

export default function RegisterPage() {
  const router = useRouter();
  const { loginWithGoogle } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [targetExam, setTargetExam] = useState<
    'MHT_CET_PCM' | 'MHT_CET_PCB' | 'MHT_CET_PCMB' | 'JEE_MAIN' | 'JEE_ADVANCED' | 'JEE_MAIN_AND_ADVANCED'
  >('MHT_CET_PCM');
  const [targetYear, setTargetYear] = useState('2027');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const checks = useMemo(
    () => [
      { label: 'At least 10 characters', ok: password.length >= 10 },
      { label: 'Uppercase letter (A-Z)', ok: /[A-Z]/.test(password) },
      { label: 'Lowercase letter (a-z)', ok: /[a-z]/.test(password) },
      { label: 'Number (0-9)', ok: /[0-9]/.test(password) },
      { label: 'Special character (!@#$...)', ok: /[^A-Za-z0-9]/.test(password) },
    ],
    [password]
  );

  const passedCount = checks.filter((c) => c.ok).length;
  const passwordValid = passedCount === checks.length;
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordValid) {
      setError('Please meet all password strength requirements before continuing.');
      return;
    }
    if (!passwordsMatch) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest('/auth/register', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          password,
          targetExam,
          targetYear: Number(targetYear),
        },
      });
      setSuccessMsg(res.message || 'Account created! Please check your email to verify.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignUp = async () => {
    setError(null);

    if (isEmbeddedAndroidWebView()) {
      const nativeBridge = (window as WindowWithNativeAuth).ConceptClearedNative;
      if (nativeBridge?.openExternalAuth) {
        const qs = new URLSearchParams({
          targetExam,
          targetYear: String(Number(targetYear) || 2027),
        });
        nativeBridge.openExternalAuth(`${window.location.origin}/auth/google-bridge?${qs.toString()}`);
        return;
      }
      setError(
        'Please update to the latest ConceptCleared APK for 1-tap Google Sign-Up, or create your account with email below.'
      );
      return;
    }

    setGoogleLoading(true);
    try {
      const prof = await loginWithGoogle({
        targetExam,
        targetYear: Number(targetYear),
      });
      router.push(prof.role === 'ADMIN' ? '/admin' : '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-Up failed');
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <SpotlightCard className="mx-auto max-w-md rounded-3xl p-5 sm:p-8">
      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-baby-100 text-baby-600 dark:bg-baby-700/30 dark:text-baby-300">
        <UserPlus className="h-5 w-5" />
      </div>
      <h1 className="mt-4 text-2xl font-bold">Create Student Account</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Start with free MHT-CET resources and enroll in full PCM / PCB batches anytime.
      </p>

      {error && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {successMsg ? (
        <div className="mt-6 space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
          <p>{successMsg}</p>
          <Link
            href="/login"
            className="inline-block rounded-xl bg-baby-500 px-4 py-2 text-xs font-semibold text-white hover:bg-baby-600"
          >
            Go to Sign in
          </Link>
        </div>
      ) : (
        <>
          <div className="mt-5">
            <GoogleSignInButton
              label="Sign up with Google"
              loading={googleLoading}
              disabled={loading}
              onClick={handleGoogleSignUp}
            />
          </div>

          <div className="my-5 flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span>or create with email</span>
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          {mounted ? (
            <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Full Name</label>
            <input
              type="text"
              required
              minLength={2}
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Aarav Sharma"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Email</label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="aarav@example.com"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Strong Password</label>
            <div className="relative mt-1">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={10}
                maxLength={72}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 10 chars, upper, lower, number, symbol"
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-3.5 pr-10 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label="Toggle password visibility"
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {/* Password Strength Bar & Checklist */}
            {password.length > 0 && (
              <div className="mt-2.5 space-y-2">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all ${
                      passedCount <= 2
                        ? 'bg-red-500'
                        : passedCount <= 4
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${(passedCount / checks.length) * 100}%` }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-1 text-[11px]">
                  {checks.map((c) => (
                    <span
                      key={c.label}
                      className={`inline-flex items-center gap-1 ${
                        c.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      {c.ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                      {c.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Confirm Password</label>
            <input
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            {confirmPassword.length > 0 && !passwordsMatch && (
              <p className="mt-1 text-[11px] text-red-500">Passwords do not match</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Target Exam</label>
              <select
                value={targetExam}
                onChange={(e) => setTargetExam(e.target.value as typeof targetExam)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="MHT_CET_PCM">MHT-CET (PCM)</option>
                <option value="MHT_CET_PCB">MHT-CET (PCB)</option>
                <option value="MHT_CET_PCMB">MHT-CET (PCMB)</option>
                <option value="JEE_MAIN">JEE Main</option>
                <option value="JEE_MAIN_AND_ADVANCED">JEE Main + Adv</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Target Year</label>
              <input
                type="number"
                min={2025}
                max={2035}
                value={targetYear}
                onChange={(e) => setTargetYear(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !passwordValid || !passwordsMatch}
            className="w-full rounded-xl bg-gradient-to-r from-baby-500 to-baby-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
          >
            {loading ? 'Creating account...' : 'Create Secure Account'}
          </button>

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            Protected by brute-force lockout, RLS &amp; single-device binding
          </div>
        </form>
          ) : (
            <div className="space-y-4" aria-hidden="true">
              <div className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
              <div className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
              <div className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
            </div>
          )}
        </>
      )}
    </SpotlightCard>
  );
}
