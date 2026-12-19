'use client';

import React, { useId } from 'react';

export function BrandLogo({ size = 36 }: { size?: number }) {
  const uid = useId().replace(/:/g, '');
  const mainGradId = `cc-grad-main-${uid}`;
  const accentGradId = `cc-grad-accent-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="ConceptCleared Logo"
      className="shrink-0"
    >
      <defs>
        <linearGradient id={mainGradId} x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="55%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
        <linearGradient id={accentGradId} x1="12" y1="10" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="100%" stopColor="#7DD3FC" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="10" fill={`url(#${mainGradId})`} />
      <rect x="2.75" y="2.75" width="34.5" height="34.5" rx="9.25" stroke="white" strokeOpacity="0.22" strokeWidth="1.5" />
      {/* Outer precision C-arc */}
      <path
        d="M27.5 13.5C25.7 11.4 23 10 20 10C14.477 10 10 14.477 10 20C10 25.523 14.477 30 20 30C23 30 25.7 28.6 27.5 26.5"
        stroke="white"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      {/* Inner prism C-arc */}
      <path
        d="M24.2 16.2C23.1 15.1 21.6 14.5 20 14.5C16.962 14.5 14.5 16.962 14.5 20C14.5 23.038 16.962 25.5 20 25.5C21.6 25.5 23.1 24.9 24.2 23.8"
        stroke={`url(#${accentGradId})`}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {/* Core focus node */}
      <circle cx="27.5" cy="20" r="2.2" fill="white" />
    </svg>
  );
}
