'use client';

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, X } from 'lucide-react';

interface ImageLightboxProps {
  src: string | null;
  alt?: string;
  onClose: () => void;
}

export function ImageLightbox({ src, alt = 'Chat attachment', onClose }: ImageLightboxProps) {
  useEffect(() => {
    if (!src) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [src, onClose]);

  if (!src || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Image preview"
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[90vh] max-w-[94vw] flex-col items-center gap-3"
      >
        <div className="flex w-full items-center justify-end gap-2">
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/25"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open Full Size
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image preview"
            className="rounded-xl bg-white/15 p-1.5 text-white backdrop-blur-md transition hover:bg-white/25"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <img
          src={src}
          alt={alt}
          className="max-h-[80vh] max-w-[92vw] rounded-2xl border border-white/15 bg-slate-900 object-contain shadow-2xl"
        />
      </div>
    </div>,
    document.body
  );
}
