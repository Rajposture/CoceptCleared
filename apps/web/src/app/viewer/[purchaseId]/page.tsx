'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { Download, Eye, FileText, KeyRound, Laptop, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  apiRequest,
  ApiClientError,
  fetchAuthenticatedBlob,
  getNativeAndroidBridge,
  getStoredDeviceToken,
  openPdfBlobCrossPlatform,
} from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface DocumentAccessMeta {
  purchaseId: string;
  purchaseCode: string;
  noteId: string;
  title: string;
  pageCount: number;
  accessMode: 'VIEW_ONLY' | 'WATERMARKED_DOWNLOAD';
  expiresAt: string;
}

export default function ProtectedViewerPage() {
  const params = useParams<{ purchaseId: string }>();
  const { activeDevice, loading: authLoading, registerDevice, ensureDeviceRegistered } = useAuth();
  const [meta, setMeta] = useState<DocumentAccessMeta | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [downloadStatus, setDownloadStatus] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [isEncryptedDownload, setIsEncryptedDownload] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const pdfBlobUrlRef = useRef<string | null>(null);

  const setManagedBlobUrl = useCallback((nextUrl: string | null) => {
    if (pdfBlobUrlRef.current && pdfBlobUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(pdfBlobUrlRef.current);
    }
    pdfBlobUrlRef.current = nextUrl;
    setPdfBlobUrl(nextUrl);
  }, []);

  useEffect(() => {
    return () => {
      if (pdfBlobUrlRef.current) {
        URL.revokeObjectURL(pdfBlobUrlRef.current);
        pdfBlobUrlRef.current = null;
      }
    };
  }, []);

  const loadDocument = useCallback(async () => {
    setLoading(true);
    setError(null);
    const openDoc = async () => {
      const accessRes = await apiRequest<DocumentAccessMeta>(`/documents/${params.purchaseId}/access`, {
        method: 'POST',
        auth: true,
        includeDeviceToken: true,
      });
      setMeta(accessRes.data);
      const blob = await fetchAuthenticatedBlob(`/documents/${params.purchaseId}/pages/1`, {
        method: 'GET',
        includeDeviceToken: true,
      });
      setPdfBlob(blob);
      setManagedBlobUrl(URL.createObjectURL(blob));
    };

    try {
      // Automatically bind primary study device on first open so newly paid PDFs open smoothly in APK & web
      if (!getStoredDeviceToken()) {
        await ensureDeviceRegistered(false).catch(() => undefined);
      }
      await openDoc();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403 && /device/i.test(err.message)) {
        try {
          await ensureDeviceRegistered(true);
          await openDoc();
          return;
        } catch (retryErr) {
          setError(retryErr instanceof ApiClientError ? retryErr.message : 'Unable to open protected document');
          return;
        }
      }
      setError(err instanceof ApiClientError ? err.message : 'Unable to open protected document');
    } finally {
      setLoading(false);
    }
  }, [params.purchaseId, ensureDeviceRegistered, setManagedBlobUrl]);

  useEffect(() => {
    if (authLoading) return;
    void loadDocument();
  }, [authLoading, loadDocument]);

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
    setDownloading(true);
    setDownloadStatus('Preparing your personalized watermarked PDF...');
    setError(null);
    try {
      const res = await apiRequest<{ downloadUrl: string; isEncrypted?: boolean; notice: string }>(
        `/documents/${params.purchaseId}/download`,
        {
          method: 'POST',
          auth: true,
          includeDeviceToken: true,
        }
      );
      setIsEncryptedDownload(Boolean(res.data.isEncrypted));
      setDownloadStatus(res.data.notice || 'Your watermarked PDF is ready.');

      const nativeBridge = getNativeAndroidBridge();
      if (nativeBridge?.openPdfBase64 && pdfBlob) {
        openPdfBlobCrossPlatform(pdfBlob, meta?.title || 'ConceptCleared_Notes');
      } else {
        const a = document.createElement('a');
        a.href = res.data.downloadUrl;
        a.download = `${(meta?.title || 'ConceptCleared_Notes').replace(/[^a-zA-Z0-9._-]+/g, '_')}.pdf`;
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
    } catch (err) {
      // Fallback: if signed download URL fails for any reason, still open/save the already-watermarked stream blob
      if (pdfBlob) {
        openPdfBlobCrossPlatform(pdfBlob, meta?.title || 'ConceptCleared_Notes');
        setDownloadStatus('Watermarked PDF opened directly.');
      } else {
        setDownloadStatus(null);
        setError(err instanceof ApiClientError ? err.message : 'Download failed');
      }
    } finally {
      setDownloading(false);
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
              Purchase {meta.purchaseCode} • Expires {new Date(meta.expiresAt).toLocaleDateString()}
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
                disabled={downloading}
                onClick={handleDownloadWatermarked}
                className="inline-flex items-center gap-1.5 rounded-xl bg-baby-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-baby-600 disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                {downloading ? 'Preparing PDF...' : 'Download Watermarked PDF'}
              </button>
              {isEncryptedDownload && (
                <button
                  type="button"
                  onClick={handleResendPassword}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium dark:border-slate-700"
                >
                  <KeyRound className="h-4 w-4" />
                  Resend PDF Password
                </button>
              )}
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
        <div className="relative select-none overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950">
          {meta && (
            <div className="pointer-events-none select-none bg-baby-500/10 px-4 py-1.5 text-center text-xs font-medium text-baby-700 dark:text-baby-300">
              Protected View
            </div>
          )}
          {/* Clean Mobile PDF Card (Android/iOS browsers don't embed PDF plugins in iframes) */}
          <div className="flex flex-col items-center justify-center bg-white px-5 py-8 text-center dark:bg-slate-900 md:hidden">
            <div className="flex h-16 w-16 flex-col items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-400 dark:ring-rose-500/30">
              <FileText className="h-8 w-8" />
              <span className="mt-0.5 text-[9px] font-extrabold tracking-wider">PDF</span>
            </div>
            <h2 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
              {meta?.title || 'Study Material PDF'}
            </h2>
            <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              Protected PDF • {meta?.pageCount ?? 1} page{(meta?.pageCount ?? 1) === 1 ? '' : 's'}
            </p>
            <div className="mt-5 flex w-full max-w-xs flex-col gap-2.5">
              {meta && meta.accessMode !== 'VIEW_ONLY' ? (
                <>
                  <button
                    type="button"
                    disabled={downloading}
                    onClick={handleDownloadWatermarked}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-sky-500 disabled:opacity-60"
                  >
                    <Download className="h-4 w-4" />
                    {downloading ? 'Preparing PDF...' : 'Download Watermarked PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (pdfBlob) {
                        openPdfBlobCrossPlatform(pdfBlob, meta?.title || 'ConceptCleared_Document');
                      }
                    }}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                  >
                    Open / Save Watermarked Copy
                  </button>
                </>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (pdfBlob) {
                        openPdfBlobCrossPlatform(pdfBlob, meta?.title || 'ConceptCleared_ViewOnly');
                      }
                    }}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-sky-500"
                  >
                    <Eye className="h-4 w-4" />
                    Open Protected PDF
                  </button>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] font-medium text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/40 dark:text-amber-200">
                    View-Only Protection enabled • Direct downloads are disabled.
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Desktop embedded PDF viewer */}
          <iframe
            src={meta?.accessMode === 'VIEW_ONLY' ? `${pdfBlobUrl}#toolbar=0&navpanes=0` : pdfBlobUrl}
            title={meta?.title || 'Protected PDF'}
            className="hidden h-[78vh] w-full md:block"
          />
        </div>
      ) : null}
    </div>
  );
}
