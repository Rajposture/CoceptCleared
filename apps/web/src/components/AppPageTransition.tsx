'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';

/**
 * Lightweight native-app screen transition wrapper for fluid tab & page switches.
 */
export function AppPageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const reduced = useReducedMotion();

  if (reduced) {
    return <>{children}</>;
  }

  // Use pure opacity fade (no CSS transform) so `position: fixed` full-screen mobile views
  // like WhatsApp-style Chat & Admin Chat are never trapped inside a transformed containing block.
  return (
    <motion.div
      key={pathname}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
