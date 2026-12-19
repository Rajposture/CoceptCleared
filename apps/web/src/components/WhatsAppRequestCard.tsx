'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  Check,
  Copy,
  FileSearch,
  MessageCircle,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import {
  buildWhatsAppMaterialMessage,
  buildWhatsAppMaterialUrl,
} from '@/lib/whatsapp';
import { SpotlightCard } from '@/components/motion/SpotlightCard';

export function WhatsAppRequestCard({
  defaultQuery = '',
  compact = false,
}: {
  defaultQuery?: string;
  compact?: boolean;
}) {
  const { profile } = useAuth();
  const [materialName, setMaterialName] = useState(defaultQuery);
  const [subject, setSubject] = useState('Physics');
  const [examLevel, setExamLevel] = useState('MHT-CET (PCM)');
  const [details, setDetails] = useState('');

  // Redirect handoff modal state
  const [redirectUrl, setRedirectUrl] = useState<string | null>(null);
  const [previewMessage, setPreviewMessage] = useState<string>('');
  const [redirectLaunched, setRedirectLaunched] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (defaultQuery.trim()) {
      setMaterialName(defaultQuery.trim());
    }
  }, [defaultQuery]);

  useEffect(() => {
    if (!redirectUrl) return;
    setRedirectLaunched(false);
    const timer = window.setTimeout(() => {
      window.open(redirectUrl, '_blank', 'noopener,noreferrer');
      setRedirectLaunched(true);
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [redirectUrl]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = materialName.trim();
    if (!trimmed) return;
    const payload = {
      materialName: trimmed,
      subject,
      examLevel,
      details,
      studentName: profile?.full_name,
      studentEmail: profile?.email,
    };
    setPreviewMessage(buildWhatsAppMaterialMessage(payload));
    setRedirectUrl(buildWhatsAppMaterialUrl(payload));
  };

  const handleCopyMessage = async () => {
    if (!previewMessage) return;
    await navigator.clipboard.writeText(previewMessage);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      <SpotlightCard
        spotlightColor="rgba(16, 185, 129, 0.14)"
        className={`border-emerald-200/80 dark:border-emerald-900/50 ${compact ? 'p-5' : 'p-6 sm:p-7'}`}
      >
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-xl space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
              <MessageCircle className="h-3.5 w-3.5" />
              Direct Study Material Desk
            </div>
            <h2 className={`${compact ? 'text-base' : 'text-xl'} font-bold tracking-tight text-slate-900 dark:text-white`}>
              Can&apos;t find a specific PDF or chapter notes?
            </h2>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 sm:text-sm">
              Tell us the exact chapter, formula sheet, PYQ booklet, or DPP you need. We&apos;ll prepare a formatted
              request and connect you directly to our academic team on WhatsApp.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="w-full max-w-xl space-y-3">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="relative sm:col-span-2">
                <FileSearch className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  required
                  minLength={2}
                  value={materialName}
                  onChange={(e) => setMaterialName(e.target.value)}
                  placeholder="e.g. Electrostatics PYQs PDF, Organic Named Reactions..."
                  className="w-full rounded-xl border border-slate-200 bg-white/95 py-2 pl-9 pr-3 text-sm focus:border-emerald-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="Physics">Physics</option>
                <option value="Chemistry">Chemistry</option>
                <option value="Mathematics">Mathematics</option>
                <option value="Biology">Biology</option>
                <option value="Full MHT-CET PCM Bundle">Full MHT-CET (PCM)</option>
                <option value="Full MHT-CET PCB Bundle">Full MHT-CET (PCB)</option>
              </select>

              <select
                value={examLevel}
                onChange={(e) => setExamLevel(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="MHT-CET (PCM)">MHT-CET (PCM)</option>
                <option value="MHT-CET (PCB)">MHT-CET (PCB)</option>
                <option value="MHT-CET (PCMB)">MHT-CET (PCMB)</option>
                <option value="Class 11 HSC + CET">Class 11 HSC</option>
                <option value="Class 12 HSC Boards + CET">Class 12 HSC + CET</option>
                <option value="Dropper / Repeater Batch">Repeater Batch</option>
              </select>

              {!compact && (
                <input
                  type="text"
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="Optional: preferred format (handwritten notes, formula sheet, DPP...)"
                  className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 sm:col-span-2"
                />
              )}
            </div>

            <button
              type="submit"
              className="group inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:scale-[1.01] hover:opacity-95 active:scale-[0.99]"
            >
              <MessageCircle className="h-4 w-4" />
              Request PDF on WhatsApp
              <ArrowUpRight className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </button>
          </form>
        </div>
      </SpotlightCard>

      {/* Silky Animated WhatsApp Handoff Modal */}
      <AnimatePresence>
        {redirectUrl && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-emerald-500/30 bg-white p-5 shadow-2xl dark:bg-slate-900 sm:p-6"
            >
              <button
                type="button"
                onClick={() => setRedirectUrl(null)}
                aria-label="Close redirect modal"
                className="absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="flex flex-col items-center text-center">
                <div className="relative flex h-16 w-16 items-center justify-center">
                  {!redirectLaunched && (
                    <motion.span
                      className="absolute inset-0 rounded-full border-2 border-emerald-500/60"
                      animate={{ scale: [1, 1.35], opacity: [0.8, 0] }}
                      transition={{ duration: 1.1, repeat: Infinity, ease: 'easeOut' }}
                    />
                  )}
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg">
                    {redirectLaunched ? <Sparkles className="h-7 w-7" /> : <MessageCircle className="h-7 w-7" />}
                  </div>
                </div>

                <h3 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
                  {redirectLaunched ? 'WhatsApp Chat Ready' : 'Connecting to ConceptCleared Desk...'}
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {redirectLaunched
                    ? "If WhatsApp didn't open automatically, tap the button below to message our study desk."
                    : 'Preparing your formatted PDF request for ConceptCleared Study Desk'}
                </p>

                {/* Animated Progress Track */}
                <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <motion.div
                    initial={{ width: '0%' }}
                    animate={{ width: '100%' }}
                    transition={{ duration: 1.05, ease: 'easeInOut' }}
                    className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-500"
                  />
                </div>

                {/* Live Pre-Filled Message Preview */}
                <pre className="mt-4 max-h-36 w-full overflow-y-auto whitespace-pre-wrap rounded-2xl border border-slate-200 bg-slate-50 p-3 text-left font-sans text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                  {previewMessage}
                </pre>

                <div className="mt-5 flex w-full gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyMessage()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={redirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:opacity-95"
                  >
                    Open WhatsApp Now
                    <ArrowUpRight className="h-4 w-4" />
                  </a>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
