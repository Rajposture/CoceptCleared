'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Mail, Trash2 } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

export default function DeleteAccountPage() {
  const { profile } = useAuth();
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmed || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest('/students/account-deletion-request', {
        method: 'POST',
        auth: true,
        body: { reason: reason.trim() || undefined },
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to submit request right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-8">
      <header className="border-b border-slate-100 pb-4 dark:border-slate-800">
        <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
          ConceptCleared Account &amp; Data Deletion
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Delete Your ConceptCleared Account
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          Applies to both conceptcleared.site and the ConceptCleared Android App (com.conceptcleared.lms)
        </p>
      </header>

      <div className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
        <p>
          You can request permanent deletion of your ConceptCleared account and associated personal data at any time. Requests are processed within <strong>7 business days</strong>.
        </p>
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60">
          <p className="font-bold text-slate-900 dark:text-white">What gets deleted:</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-400">
            <li>Account profile (name, email, phone, avatar, target exam preferences)</li>
            <li>Authorized device records, active sessions, bookmarks, and study progress</li>
            <li>CBT test attempts, mistake notebook entries, and mentor chat history</li>
          </ul>
          <p className="mt-3 font-bold text-slate-900 dark:text-white">What may be retained for compliance:</p>
          <p className="mt-1 text-slate-600 dark:text-slate-400">
            Minimal anonymized billing/tax records (order ID, amount, date) for completed paid transactions where required under Indian accounting and tax law.
          </p>
        </div>
      </div>

      {submitted ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
          <div className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            Account deletion request received
          </div>
          <p className="mt-1.5 text-xs leading-relaxed">
            We sent a confirmation email to <strong>{profile?.email}</strong>. Your account and personal data will be deleted within 7 business days.
          </p>
        </div>
      ) : profile ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            Signed in as <strong className="text-slate-900 dark:text-white">{profile.email}</strong>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Reason for leaving (optional)
            </label>
            <textarea
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Optional feedback..."
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-baby-500 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 rounded border-slate-300"
            />
            <span>
              I understand that deleting my account permanently removes access to my enrolled courses, study PDFs, and CBT test history.
            </span>
          </label>

          <button
            type="submit"
            disabled={!confirmed || submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            {submitting ? 'Submitting Request...' : 'Request Permanent Account Deletion'}
          </button>
        </form>
      ) : (
        <div className="space-y-3 rounded-xl border border-baby-200/80 bg-baby-50/50 p-4 text-xs dark:border-baby-800/50 dark:bg-baby-950/20">
          <p className="font-bold text-slate-900 dark:text-white">How to submit a deletion request:</p>
          <p className="text-slate-600 dark:text-slate-300">
            <strong>Option 1 (Fastest):</strong>{' '}
            <Link href="/login" className="font-semibold text-baby-700 underline dark:text-baby-300">
              Sign in to your account
            </Link>{' '}
            and return to this page to submit a verified 1-click deletion request.
          </p>
          <p className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <Mail className="h-3.5 w-3.5 shrink-0 text-baby-600" />
            <span>
              <strong>Option 2 (By Email):</strong> Send an email from your registered address to{' '}
              <a
                href="mailto:support@conceptcleared.site?subject=ConceptCleared%20Account%20Deletion%20Request"
                className="font-semibold text-baby-700 underline dark:text-baby-300"
              >
                support@conceptcleared.site
              </a>{' '}
              with the subject &ldquo;Account Deletion Request&rdquo;.
            </span>
          </p>
        </div>
      )}

      <footer className="flex flex-wrap gap-4 border-t border-slate-100 pt-4 text-xs font-semibold text-baby-600 dark:border-slate-800 dark:text-baby-400">
        <Link href="/privacy" className="hover:underline">Privacy Policy</Link>
        <Link href="/terms" className="hover:underline">Terms &amp; Refund Policy</Link>
        <Link href="/" className="hover:underline">Back to Home</Link>
      </footer>
    </div>
  );
}
