'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MessageSquare, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { StudentChatPanel } from '@/components/dashboard/StudentChatPanel';

export default function ChatPage() {
  const router = useRouter();
  const { profile, loading } = useAuth();

  useEffect(() => {
    if (!loading && profile?.role === 'ADMIN') {
      router.replace('/admin?tab=chat');
    }
  }, [loading, profile, router]);

  if (loading || profile?.role === 'ADMIN') {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="h-[520px] animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-baby-50 text-baby-600 dark:bg-baby-950/60 dark:text-baby-300">
          <MessageSquare className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
          Direct Mentor &amp; Support Chat
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Sign in to ask subject doubts, share question screenshots, and get instant help from the ConceptCleared team.
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <Link
            href="/login"
            className="w-full rounded-xl bg-baby-500 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-baby-600"
          >
            Sign in to Start Chat
          </Link>
          <Link
            href="/register"
            className="w-full rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Create Student Account
          </Link>
        </div>
        <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
          Private encrypted chat • Real-time replies
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <StudentChatPanel onBack={() => router.push('/')} />
    </div>
  );
}
