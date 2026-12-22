'use client';

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

/**
 * Ambient ReactBits-inspired Aurora + Architectural Grid background.
 * Uses GPU-composited transforms only and honors prefers-reduced-motion.
 */
export function AuroraGridBackground() {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#F3F6FA] transition-colors duration-300 dark:bg-[#080C14] md:bg-slate-50 md:dark:bg-[#030712]"
    >
      {/* Crisp native app surface on mobile; ambient grid & lightfield on desktop */}
      <div className="hidden md:block">
        {/* Subtle architectural hairline grid */}
        <div
          className="absolute inset-0 opacity-[0.45] dark:opacity-[0.22]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(14, 165, 233, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(14, 165, 233, 0.08) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
            maskImage: 'radial-gradient(ellipse 80% 60% at 50% 0%, #000 50%, transparent 100%)',
            WebkitMaskImage: 'radial-gradient(ellipse 80% 60% at 50% 0%, #000 50%, transparent 100%)',
          }}
        />

        {/* Primary ambient sky-blue lightfield */}
        <motion.div
          className="absolute -left-24 -top-32 h-[440px] w-[560px] rounded-full bg-gradient-to-br from-baby-300/35 via-sky-200/20 to-transparent blur-3xl dark:from-baby-500/20 dark:via-cyan-500/10"
          animate={
            prefersReducedMotion
              ? undefined
              : {
                  x: [0, 36, -18, 0],
                  y: [0, 22, -12, 0],
                  scale: [1, 1.06, 0.98, 1],
                }
          }
          transition={{
            duration: 18,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        />

        {/* Secondary indigo-cyan atmospheric counter-wave */}
        <motion.div
          className="absolute -right-28 top-1/4 h-[420px] w-[520px] rounded-full bg-gradient-to-tr from-indigo-300/25 via-baby-200/25 to-transparent blur-3xl dark:from-indigo-500/15 dark:via-baby-600/15"
          animate={
            prefersReducedMotion
              ? undefined
              : {
                  x: [0, -40, 16, 0],
                  y: [0, -28, 20, 0],
                  scale: [1, 0.95, 1.05, 1],
                }
          }
          transition={{
            duration: 22,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        />

        {/* Subtle bottom horizon light */}
        <motion.div
          className="absolute bottom-[-180px] left-1/3 h-[340px] w-[540px] rounded-full bg-gradient-to-t from-baby-300/20 via-sky-100/10 to-transparent blur-3xl dark:from-baby-600/12 dark:via-slate-900/0"
          animate={
            prefersReducedMotion
              ? undefined
              : {
                  x: [0, 24, -24, 0],
                }
          }
          transition={{
            duration: 26,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        />
      </div>
    </div>
  );
}
