'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ClipboardList, CreditCard, Send } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { invalidateCache } from '@/lib/cache';

export interface AssignmentRow {
  id: string;
  title: string;
  instructions: string;
  max_marks: number;
  due_at: string;
  subjects?: { name: string } | null;
  mySubmission?: {
    id: string;
    answer_text: string | null;
    marks_awarded: number | null;
    admin_feedback: string | null;
    status: 'SUBMITTED' | 'GRADED' | 'RESUBMISSION_REQUESTED';
    submitted_at: string;
  } | null;
}

export interface PaymentOrderRow {
  id: string;
  order_number: string;
  final_amount_inr: number;
  status: string;
  utr_number: string | null;
  merchant_upi_id?: string | null;
  created_at?: string;
  products?: { title: string; product_type: string } | null;
}

export function AssignmentsTab({
  assignments,
  onSubmitted,
}: {
  assignments: AssignmentRow[];
  onSubmitted: () => Promise<void>;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [answerText, setAnswerText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (assignmentId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/assignments/${assignmentId}/submit`, {
        method: 'POST',
        auth: true,
        body: { answerText: answerText.trim() },
      });
      setActiveId(null);
      setAnswerText('');
      await onSubmitted();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (assignments.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-800">
        No published assignments right now.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}
      {assignments.map((a) => {
        const sub = a.mySubmission;
        const isEditing = activeId === a.id;
        return (
          <div
            key={a.id}
            className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-baby-600 dark:text-baby-400">
                  <ClipboardList className="h-4 w-4" />
                  {a.subjects?.name || 'Assignment'} • Max {a.max_marks} marks
                </div>
                <h3 className="mt-1 text-base font-semibold">{a.title}</h3>
                <p className="mt-1 text-xs text-slate-500">Due {new Date(a.due_at).toLocaleString()}</p>
              </div>
              {sub ? (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    sub.status === 'GRADED'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                      : sub.status === 'RESUBMISSION_REQUESTED'
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-baby-100 text-baby-700 dark:bg-baby-700/30 dark:text-baby-300'
                  }`}
                >
                  {sub.status}
                  {sub.marks_awarded !== null ? ` (${sub.marks_awarded}/${a.max_marks})` : ''}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setActiveId(isEditing ? null : a.id);
                    setAnswerText('');
                  }}
                  className="rounded-xl bg-baby-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-baby-600"
                >
                  {isEditing ? 'Cancel' : 'Submit Answer'}
                </button>
              )}
            </div>

            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{a.instructions}</p>

            {sub?.admin_feedback && (
              <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                <span className="font-semibold">Instructor Feedback: </span>
                {sub.admin_feedback}
              </div>
            )}

            {isEditing && (
              <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                <textarea
                  rows={4}
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                  placeholder="Write your solution or paste notes..."
                  className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="button"
                  disabled={submitting || answerText.trim().length < 2}
                  onClick={() => void handleSubmit(a.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {submitting ? 'Submitting...' : 'Confirm Submission'}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function PaymentsTab({
  payments,
  onUpdated,
}: {
  payments: PaymentOrderRow[];
  onUpdated: () => Promise<void>;
}) {
  const [utrOrderId, setUtrOrderId] = useState<string | null>(null);
  const [utr, setUtr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmitUtr = async (orderId: string) => {
    setSubmitting(true);
    setError(null);
    setMsg(null);
    try {
      const res = await apiRequest(`/payments/orders/${orderId}/submit`, {
        method: 'POST',
        auth: true,
        body: { utrNumber: utr.trim().replace(/[\s\-_/]+/g, '') },
      });
      invalidateCache('auth:');
      invalidateCache('pub:');
      setUtrOrderId(null);
      setUtr('');
      setMsg(res.message || 'Payment confirmed! Access unlocked immediately.');
      await onUpdated();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to submit UTR');
    } finally {
      setSubmitting(false);
    }
  };

  if (payments.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-800">
        No UPI payment orders found.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4" />
          {msg}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {payments.map((ord) => (
        <div
          key={ord.id}
          className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-baby-50 text-baby-600 dark:bg-slate-800 dark:text-baby-300">
                <CreditCard className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold">{ord.products?.title || ord.order_number}</div>
                <div className="text-xs text-slate-500">
                  Order #{ord.order_number} • ₹{ord.final_amount_inr}
                  {ord.utr_number ? ` • UTR: ${ord.utr_number}` : ''}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  ord.status === 'APPROVED'
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                    : ord.status === 'REJECTED' || ord.status === 'EXPIRED'
                      ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                      : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                }`}
              >
                {ord.status === 'APPROVED' ? 'Unlocked' : ord.status.replace('_', ' ')}
              </span>
              {ord.status === 'PENDING_PAYMENT' && (
                <>
                  <Link
                    href={`/checkout/${ord.id}`}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    Open QR
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setUtrOrderId(utrOrderId === ord.id ? null : ord.id);
                      setUtr('');
                    }}
                    className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Enter UTR &amp; Unlock
                  </button>
                </>
              )}
            </div>
          </div>

          {utrOrderId === ord.id && (
            <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3 dark:border-slate-800 sm:flex-row">
              <input
                type="text"
                minLength={12}
                value={utr}
                onChange={(e) => setUtr(e.target.value)}
                placeholder="Enter 12-digit UTR reference from PhonePe / GPay / Paytm"
                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                disabled={submitting || utr.trim().replace(/[\s\-_/]+/g, '').length < 12}
                onClick={() => void handleSubmitUtr(ord.id)}
                className="rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? 'Unlocking...' : 'Confirm & Unlock'}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
