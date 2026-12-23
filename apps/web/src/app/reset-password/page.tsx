'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiRequest, ApiClientError } from '@/lib/api';

function isStrongPassword(pw: string): boolean {
  return (
    pw.length >= 10 &&
    /[A-Z]/.test(pw) &&
    /[a-z]/.test(pw) &&
    /[0-9]/.test(pw) &&
    /[^A-Za-z0-9]/.test(pw)
  );
}

export default function ResetPasswordPage() {
  const [accessToken, setAccessToken] = useState('');
  const [tokenChecked, setTokenChecked] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const token = hashParams.get('access_token');
    if (token) setAccessToken(token);
    setTokenChecked(true);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || submitting) return;
    if (!isStrongPassword(newPassword)) {
      setError(
        'Password must be at least 10 characters and include uppercase, lowercase, a number, and a special character.'
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: { accessToken, newPassword },
      });
      setMessage(res.message || 'Password updated.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">Choose New Password</h1>
      {tokenChecked && !accessToken && !message && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/40 dark:text-amber-200">
          Your password reset link is missing or expired. Please request a fresh link from{' '}
          <Link href="/forgot-password" className="font-semibold underline">
            Forgot Password
          </Link>
          .
        </div>
      )}
      {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {message ? (
        <div className="mt-4 space-y-4">
          <p className="text-sm text-emerald-600 dark:text-emerald-400">{message}</p>
          <Link href="/login" className="inline-block rounded-xl bg-baby-500 px-4 py-2 text-sm text-white">
            Sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <input
            type="password"
            required
            minLength={10}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 10 chars, Aa1!)"
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Use at least 10 characters with uppercase, lowercase, a number, and a special character (e.g. `@`, `#`, `!`).
          </p>
          <button
            type="submit"
            disabled={!accessToken || submitting}
            className="w-full rounded-xl bg-baby-500 py-2.5 text-sm font-semibold text-white hover:bg-baby-600 disabled:opacity-50"
          >
            {submitting ? 'Updating Password...' : 'Update Password'}
          </button>
        </form>
      )}
    </div>
  );
}
