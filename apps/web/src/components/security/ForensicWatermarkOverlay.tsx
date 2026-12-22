'use client';

import React, { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';

const POSITIONS = [
  'top-[14%] left-[8%]',
  'top-[42%] right-[8%]',
  'bottom-[18%] left-[12%]',
  'top-[24%] right-[14%]',
  'bottom-[28%] right-[10%]',
  'top-[58%] left-[10%]',
] as const;

/**
 * Dynamic forensic watermark overlay rendered on top of protected PDFs, course video players,
 * and CBT exams. Gently drifts every 9 seconds so any external camera photo or recording
 * carries unmistakable provenance back to the licensed student account.
 */
export function ForensicWatermarkOverlay({
  label,
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  const { profile } = useAuth();
  const [posIdx, setPosIdx] = useState(0);
  const [timeStamp, setTimeStamp] = useState('');

  useEffect(() => {
    const updateStamp = () => {
      setTimeStamp(
        new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        })
      );
    };
    updateStamp();
    const id = window.setInterval(() => {
      setPosIdx((i) => (i + 1) % POSITIONS.length);
      updateStamp();
    }, 9000);
    return () => window.clearInterval(id);
  }, []);

  if (!profile || profile.role === 'ADMIN') return null;

  const text = label || `${profile.full_name} • ${profile.email}`;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden select-none"
    >
      <div
        className={`absolute -rotate-12 transition-all duration-1000 ${POSITIONS[posIdx]} ${
          compact ? 'text-[10px]' : 'text-[11px] sm:text-xs'
        }`}
      >
        <div className="rounded-lg bg-slate-950/20 px-2.5 py-1 font-mono font-bold tracking-wide text-white/40 backdrop-blur-[1px] dark:text-white/35">
          {text} {timeStamp ? `• ${timeStamp}` : ''}
        </div>
      </div>
    </div>
  );
}
