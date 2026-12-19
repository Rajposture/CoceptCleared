'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { apiRequest, ApiClientError } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest('/auth/forgot-password', {
        method: 'POST',
        body: { email },
      });
      setMessage(res.message || 'Reset instructions sent.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">Reset Password</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Enter your registered email to receive a password recovery link.
      </p>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
      {message && <p className="mt-4 text-sm text-emerald-600">{message}</p>}

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="student@example.com"
          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
        />
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-baby-500 py-2.5 text-sm font-semibold text-white hover:bg-baby-600"
        >
          {loading ? 'Sending...' : 'Send Reset Link'}
        </button>
      </form>
      <Link href="/login" className="mt-4 inline-block text-xs text-baby-600 hover:underline">
        Back to Sign in
      </Link>
    </div>
  );
}
