'use client';

import React, { useEffect, useState } from 'react';
import { Bell, BellOff, Check, Copy, Gift, Share2 } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { trackEvent } from '@/lib/analytics';
import {
  disableWebPushNotifications,
  enableWebPushNotifications,
  isWebPushConfigPresent,
} from '@/lib/push-notifications';

interface ReferralData {
  code: string;
  shareUrl: string;
  referralCount: number;
  goal: number;
  remaining: number;
  rewardUnlocked: boolean;
}

export function GrowthReferralPushSection() {
  const [referral, setReferral] = useState<ReferralData | null>(null);
  const [copied, setCopied] = useState(false);

  const [pushBusy, setPushBusy] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [pushSupported, setPushSupported] = useState(false);

  useEffect(() => {
    let active = true;
    void apiRequest<ReferralData>('/referrals/me', { auth: true })
      .then((res) => {
        if (active && res.data) setReferral(res.data);
      })
      .catch(() => {});

    if (typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator) {
      setPushSupported(true);
      if (Notification.permission === 'granted' && isWebPushConfigPresent()) {
        setPushEnabled(true);
      }
    }

    return () => {
      active = false;
    };
  }, []);

  const handleCopyLink = async () => {
    if (!referral) return;
    // Register lookup key lazily only when student actually shares
    void apiRequest('/referrals/activate', { method: 'POST', auth: true }).catch(() => {});
    try {
      await navigator.clipboard.writeText(referral.shareUrl);
      setCopied(true);
      trackEvent('referral_link_copied', { code: referral.code });
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleWhatsAppShare = () => {
    if (!referral) return;
    void apiRequest('/referrals/activate', { method: 'POST', auth: true }).catch(() => {});
    trackEvent('referral_whatsapp_share', { code: referral.code });
    const msg = `Preparing for MHT-CET? Join ConceptCleared for structured PCM/PCB batches, formula PDFs & CBT mock tests using my invite link: ${referral.shareUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const handleTogglePush = async () => {
    setPushBusy(true);
    setPushMessage(null);
    try {
      if (pushEnabled) {
        await disableWebPushNotifications();
        setPushEnabled(false);
        setPushMessage('Push alerts turned off for this device.');
      } else {
        const result = await enableWebPushNotifications();
        setPushEnabled(result.ok);
        setPushMessage(result.message);
      }
    } catch {
      setPushMessage('Could not update notification preferences right now.');
    } finally {
      setPushBusy(false);
    }
  };

  const progressPct = referral ? Math.min(100, Math.round((referral.referralCount / Math.max(1, referral.goal)) * 100)) : 0;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Referral / Share-to-Unlock Card */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
            <Gift className="h-5 w-5 text-baby-600 dark:text-baby-400" />
            Invite Friends &amp; Earn Rewards
          </div>
          {referral?.rewardUnlocked && (
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              Unlocked!
            </span>
          )}
        </div>

        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Share your invite link in MHT-CET study groups. Invite <strong>{referral?.goal ?? 3} friends</strong> to join
          ConceptCleared and unlock a bonus revision pack via Mentor Support.
        </p>

        {referral ? (
          <>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                <span>Invite Code: {referral.code}</span>
                <span className="text-baby-600 dark:text-baby-400">
                  {referral.referralCount} / {referral.goal} joined
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-baby-600 transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Invite Link Copied!' : 'Copy Invite Link'}
              </button>
              <button
                type="button"
                onClick={handleWhatsAppShare}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-baby-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-baby-700"
              >
                <Share2 className="h-3.5 w-3.5" />
                Share on WhatsApp
              </button>
            </div>
          </>
        ) : (
          <div className="h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
        )}
      </div>

      {/* Push Notifications Card */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
          <Bell className="h-5 w-5 text-baby-600 dark:text-baby-400" />
          Instant Study Alerts
        </div>
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Get instant notifications when a mentor replies to your doubt, or when new MHT-CET formula PDFs and CBT mock
          tests are published.
        </p>

        {pushMessage && (
          <div className="rounded-xl border border-baby-200 bg-baby-50 px-3 py-2 text-xs text-baby-800 dark:border-baby-500/30 dark:bg-baby-950/40 dark:text-baby-200">
            {pushMessage}
          </div>
        )}

        <button
          type="button"
          disabled={pushBusy || !pushSupported}
          onClick={() => void handleTogglePush()}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition disabled:opacity-50 ${
            pushEnabled
              ? 'border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              : 'bg-baby-600 text-white hover:bg-baby-700'
          }`}
        >
          {pushEnabled ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
          {pushBusy
            ? 'Updating...'
            : !pushSupported
              ? 'Alerts Not Supported Here'
              : pushEnabled
                ? 'Disable Study Alerts'
                : 'Enable Study Alerts'}
        </button>
      </div>
    </div>
  );
}
