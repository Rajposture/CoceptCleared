'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Download, KeyRound, Laptop, ShieldAlert } from 'lucide-react';
import { apiRequest, ApiClientError, fetchProtectedBlobUrl, getStoredDeviceToken } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface DocumentAccessMeta {
  purchaseId: string;
  purchaseCode: string;
  noteId: string;
  title: string;
  pageCount: number;
  accessMode: 'VIEW_ONLY' | 'WATERMARKED_DOWNLOAD';
  expiresAt: string;
  watermarkBanner: string;
}

export default function ProtectedViewerPage() {
  const params = useParams<{ purchaseId: string }>();
  const { activeDevice, registerDevice } = useAuth();
  const [meta, setMeta] = useState<DocumentAccessMeta | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [downloadStatus, setDownloadStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDocument = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Automatically bind primary study device on first open so newly paid PDFs open smoothly
      if (!getStoredDeviceToken()) {
        try {
          await registerDevice('Primary Study Browser');
        } catch {
          // If another device is already bound, let the server's strict single-device error surface below
        }
      }
      const accessRes = await apiRequest<DocumentAccessMeta>(`/documents/${params.purchaseId}/access`, {
        method: 'POST',
        auth: true,
        includeDeviceToken: true,
      });
      setMeta(accessRes.data);
      const url = await fetchProtectedBlobUrl(`/documents/${params.purchaseId}/pages/1`);
      setPdfBlobUrl(url);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to open protected document');
    } finally {
      setLoading(false);
    }
  }, [params.purchaseId, registerDevice]);

  useEffect(() => {
    void loadDocument();
    return () => {
      if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadDocument]);

  const handleBindDevice = async () => {
    setError(null);
    try {
      await registerDevice('Primary Study Browser');
      await loadDocument();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Device registration failed');
    }
  };

  const handleDownloadWatermarked = async () => {
    setDownloadStatus('Generating watermarked & AES-256 encrypted PDF...');
    setError(null);
    try {
      const res = await apiRequest<{ downloadUrl: string; notice: string }>(
        `/documents/${params.purchaseId}/download`,
        {
          method: 'POST',
          auth: true,
          includeDeviceToken: true,
        }
      );
      setDownloadStatus(res.data.notice);
      window.open(res.data.downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setDownloadStatus(null);
      setError(err instanceof ApiClientError ? err.message : 'Download failed');
    }
  };

  const handleResendPassword = async () => {
    setError(null);
    try {
      const res = await apiRequest(`/documents/${params.purchaseId}/password`, {
        method: 'POST',
        auth: true,
        includeDeviceToken: true,
      });
      setDownloadStatus(res.message || 'Unlock password resent to your verified email.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not resend password');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-baby-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="min-w-0">
          <h1 className="break-words text-base font-bold sm:text-lg">{meta?.title || 'Protected Document Viewer'}</h1>
          {meta && (
            <p className="break-words text-xs text-slate-500">
              {meta.watermarkBanner} • Expires {new Date(meta.expiresAt).toLocaleDateString()}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!activeDevice && (
            <button
              type="button"
              onClick={handleBindDevice}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-600"
            >
              <Laptop className="h-4 w-4" />
              Register This Device
            </button>
          )}
          {meta && meta.accessMode !== 'VIEW_ONLY' && (
            <>
              <button
                type="button"
                onClick={handleDownloadWatermarked}
                className="inline-flex items-center gap-1.5 rounded-xl bg-baby-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-baby-600"
              >
                <Download className="h-4 w-4" />
                Download Encrypted PDF
              </button>
              <button
                type="button"
                onClick={handleResendPassword}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium dark:border-slate-700"
              >
                <KeyRound className="h-4 w-4" />
                Resend PDF Password
              </button>
            </>
          )}
        </div>
      </div>

      {downloadStatus && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
          {downloadStatus}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div>{error}</div>
            {error.toLowerCase().includes('device') && (
              <button
                type="button"
                onClick={handleBindDevice}
                className="mt-2 rounded-lg bg-baby-500 px-3 py-1 text-xs font-semibold text-white"
              >
                Register Primary Study Device
              </button>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-500 dark:border-slate-800">
          Decrypting authorized stream...
        </div>
      ) : pdfBlobUrl ? (
        <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950">
          {meta && (
            <div className="pointer-events-none select-none bg-baby-500/10 px-4 py-1.5 text-center text-xs font-medium text-baby-700 dark:text-baby-300">
              Licensed View: {meta.watermarkBanner}
            </div>
          )}
          {/* Mobile / Android WebView direct fallback (WebView iframes do not include desktop PDF plugin) */}
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900 md:hidden">
            <span className="text-slate-600 dark:text-slate-300">On Android / Mobile? Open directly:</span>
            <a
              href={pdfBlobUrl}
              download={`${(meta?.title || 'ConceptCleared_Document').replace(/[^a-zA-Z0-9._-]+/g, '_')}.pdf`}
              className="shrink-0 rounded-xl bg-baby-500 px-3 py-1.5 font-semibold text-white"
            >
              Open / Save PDF
            </a>
          </div>
          <iframe src={pdfBlobUrl} title={meta?.title || 'Protected PDF'} className="h-[68dvh] w-full sm:h-[78vh]" />
        </div>
      ) : null}
    </div>
  );
}
