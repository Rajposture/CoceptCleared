'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiRequest, ApiClientError } from '@/lib/api';

export default function VerifyEmailPage() {
  const [status, setStatus] = useState<'verifying' | 'done' | 'error'>('verifying');
  const [message, setMessage] = useState('Verifying your email...');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tokenHash = params.get('token_hash');
    const type = params.get('type') || 'signup';
    if (!tokenHash) {
      setStatus('error');
      setMessage('Missing verification token in link.');
      return;
    }

    apiRequest('/auth/verify-email', {
      method: 'POST',
      body: { tokenHash, type },
    })
      .then((res) => {
        setStatus('done');
        setMessage(res.message || 'Email verified successfully.');
      })
      .catch((err) => {
        setStatus('error');
        setMessage(err instanceof ApiClientError ? err.message : 'Verification failed.');
      });
  }, []);

  return (
    <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-xl font-bold">Email Verification</h1>
      <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{message}</p>
      {status !== 'verifying' && (
        <Link
          href="/login"
          className="mt-6 inline-block rounded-xl bg-baby-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-baby-600"
        >
          Continue to Sign in
        </Link>
      )}
    </div>
  );
}
