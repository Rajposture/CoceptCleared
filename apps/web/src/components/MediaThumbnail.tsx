'use client';

import React, { useEffect, useState } from 'react';
import { resolveThumbnailUrl } from '@/lib/media';

interface MediaThumbnailProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallback: React.ReactNode;
}

/**
 * Resilient thumbnail image with automatic API URL resolution and silent fallback
 * so a missing or unreachable external image never displays a broken icon.
 */
export function MediaThumbnail({ src, alt, className = '', fallback }: MediaThumbnailProps) {
  const resolved = resolveThumbnailUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  if (!resolved || failed) {
    return <>{fallback}</>;
  }

  return (
    <img
      src={resolved}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
