'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ImagePlus, Link2, Loader2, Trash2 } from 'lucide-react';
import { ApiClientError } from '@/lib/api';
import { resolveThumbnailUrl, uploadAdminThumbnail } from '@/lib/media';

interface ThumbnailUploaderProps {
  scope: 'courses' | 'notes';
  value: string | null;
  onChange: (nextUrl: string | null) => void;
  onUploadingChange?: (uploading: boolean) => void;
  label?: string;
  compact?: boolean;
}

export function ThumbnailUploader({
  scope,
  value,
  onChange,
  onUploadingChange,
  label = 'Cover Thumbnail (16:9)',
  compact = false,
}: ThumbnailUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [urlMode, setUrlMode] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [imgError, setImgError] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewSrc = resolveThumbnailUrl(value);

  useEffect(() => {
    setImgError(false);
  }, [previewSrc]);

  const handleFileSelect = async (file: File | null | undefined) => {
    if (!file) return;
    setUploading(true);
    onUploadingChange?.(true);
    setError(null);
    setImgError(false);
    try {
      const uploadedUrl = await uploadAdminThumbnail(file, scope);
      onChange(uploadedUrl);
      setUrlMode(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Thumbnail upload failed'
      );
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const applyExternalUrl = () => {
    const trimmed = urlDraft.trim();
    if (!trimmed) return;
    if (!/^https:\/\/[^\s<>"']+$/i.test(trimmed)) {
      setError('Enter a valid HTTPS image URL (starting with https://)');
      return;
    }
    setError(null);
    setImgError(false);
    onChange(trimmed);
    setUrlDraft('');
    setUrlMode(false);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{label}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setUrlMode((m) => !m);
              setError(null);
            }}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-baby-600 hover:underline dark:text-baby-400"
          >
            <Link2 className="h-3 w-3" />
            {urlMode ? 'Upload Image' : 'Paste URL'}
          </button>
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange(null);
                setError(null);
                setImgError(false);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
              Remove
            </button>
          )}
        </div>
      </div>

      {urlMode ? (
        <div className="flex gap-2">
          <input
            type="url"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            placeholder="https://example.com/course-cover.jpg"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="button"
            onClick={applyExternalUrl}
            className="shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-baby-600"
          >
            Apply
          </button>
        </div>
      ) : (
        <div className={`flex ${compact ? 'items-center gap-3' : 'flex-col gap-2.5 sm:flex-row sm:items-center'}`}>
          {previewSrc && !imgError ? (
            <div
              className={`relative shrink-0 overflow-hidden rounded-xl border border-emerald-300 bg-slate-900 shadow-2xs dark:border-emerald-700 ${
                compact ? 'aspect-video w-28' : 'aspect-video w-full sm:w-44'
              }`}
            >
              <img
                src={previewSrc}
                alt="Thumbnail preview"
                onError={() => setImgError(true)}
                className="h-full w-full object-cover"
              />
              <span className="absolute bottom-1 right-1 inline-flex items-center gap-0.5 rounded-md bg-emerald-600/90 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-xs">
                <CheckCircle2 className="h-2.5 w-2.5" />
                Ready
              </span>
            </div>
          ) : null}

          <label
            className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-3.5 text-center transition hover:border-baby-400 hover:bg-baby-50/30 dark:border-slate-700 dark:bg-slate-950/60 ${
              compact ? 'py-2.5' : 'py-3.5'
            }`}
          >
            {uploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-baby-500" />
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Optimizing &amp; uploading...
                </span>
              </>
            ) : (
              <>
                <ImagePlus className="h-4 w-4 shrink-0 text-baby-500" />
                <div className="text-left">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {value ? 'Tap to replace thumbnail' : 'Tap to upload thumbnail image'}
                  </p>
                  <p className="text-[10px] text-slate-400">PNG, JPG, or WebP • Auto-cropped to 16:9</p>
                </div>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              disabled={uploading}
              onChange={(e) => void handleFileSelect(e.target.files?.[0])}
              className="sr-only"
            />
          </label>
        </div>
      )}

      {imgError && previewSrc && (
        <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
          Preview could not load from server yet — check your connection or re-upload the image.
        </p>
      )}

      {error && (
        <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">{error}</p>
      )}
    </div>
  );
}
