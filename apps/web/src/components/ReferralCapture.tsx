'use client';

import React, { useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { apiRequest } from '@/lib/api';
import { trackEvent } from '@/lib/analytics';

const PENDING_REF_KEY = 'cc_pending_referral_code';

export function ReferralCapture() {
  const { profile } = useAuth();
  const claimingRef = useRef(false);

  // Capture ?ref=CODE from any landing URL
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = (params.get('ref') || '').trim().toUpperCase();
      if (/^[A-Z0-9-]{4,24}$/.test(raw)) {
        window.localStorage.setItem(PENDING_REF_KEY, raw);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Automatically claim pending referral once student signs in
  useEffect(() => {
    if (!profile || profile.role !== 'STUDENT' || claimingRef.current) return;
    if (typeof window === 'undefined') return;

    let code = '';
    try {
      code = (window.localStorage.getItem(PENDING_REF_KEY) || '').trim().toUpperCase();
    } catch {
      return;
    }
    if (!/^[A-Z0-9-]{4,24}$/.test(code)) return;

    claimingRef.current = true;
    void apiRequest('/referrals/claim', {
      method: 'POST',
      auth: true,
      body: { code },
    })
      .then(() => {
        trackEvent('referral_claimed', { code });
        try {
          window.localStorage.removeItem(PENDING_REF_KEY);
        } catch {
          // Ignore
        }
      })
      .catch(() => {
        // Clear invalid or self-referral codes so we don't retry forever
        try {
          window.localStorage.removeItem(PENDING_REF_KEY);
        } catch {
          // Ignore
        }
      })
      .finally(() => {
        claimingRef.current = false;
      });
  }, [profile]);

  return null;
}
