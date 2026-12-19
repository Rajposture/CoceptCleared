'use client';

import React from 'react';

export function BrandLogo({ size = 36 }: { size?: number }) {
  return (
    <img
      src="/logo.png"
      width={size}
      height={size}
      alt="ConceptCleared Logo"
      style={{ width: size, height: size }}
      className="shrink-0 rounded-[22%] object-contain"
    />
  );
}
