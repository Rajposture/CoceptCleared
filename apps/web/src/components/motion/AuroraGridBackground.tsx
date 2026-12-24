'use client';

import React from 'react';

/**
 * Clean, calm native-app canvas (zero drifting aurora blobs or decorative grids)
 * so course thumbnails, typography, and structured cards stay sharp and legible.
 */
export function AuroraGridBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 bg-[#F4F6FA] transition-colors duration-200 dark:bg-[#090E1A]"
    />
  );
}
