'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiRequest, ApiClientError } from '@/lib/api';

export default function ResetPasswordPage() {
  const [accessToken, setAccessToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const token = hashParams.get('access_token');
    if (token) setAccessToken(token);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: { accessToken, newPassword },
      });
      setMessage(res.message || 'Password updated.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update password');
    }
  };

  return (
    <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">Choose New Password</h1>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      {message ? (
        <div className="mt-4 space-y-4">
          <p className="text-sm text-emerald-600">{message}</p>
          <Link href="/login" className="inline-block rounded-xl bg-baby-500 px-4 py-2 text-sm text-white">
            Sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 8 chars)"
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={!accessToken}
            className="w-full rounded-xl bg-baby-500 py-2.5 text-sm font-semibold text-white hover:bg-baby-600 disabled:opacity-50"
          >
            Update Password
          </button>
        </form>
      )}
    </div>
  );
}
