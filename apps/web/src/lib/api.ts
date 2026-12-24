import type { ApiErrorResponse, ApiResponse } from '@jee/shared-types';
import { deduplicatedFetch, invalidateCache, readCache, writeCache } from './cache';

const DEFAULT_API_BASE = 'http://localhost:4000';
const PRODUCTION_API_BASE = 'https://api.conceptcleared.site';

function isProductionWebHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'conceptcleared.site' ||
    host === 'www.conceptcleared.site' ||
    host.endsWith('.vercel.app')
  );
}

export function getApiBaseUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_API_URL || '').trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && isProductionWebHost(window.location.hostname)) {
    return PRODUCTION_API_BASE;
  }
  return DEFAULT_API_BASE;
}

const TOKEN_STORAGE_KEY = 'cc_access_token';
const REFRESH_TOKEN_STORAGE_KEY = 'cc_refresh_token';
const TOKEN_EXPIRES_AT_KEY = 'cc_token_expires_at';
const DEVICE_TOKEN_STORAGE_KEY = 'cc_device_token';

export function getStoredAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredAccessToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
}

export function setStoredSessionTokens(tokens: {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: number | null;
} | null): void {
  if (typeof window === 'undefined') return;
  if (!tokens) {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(TOKEN_EXPIRES_AT_KEY);
    return;
  }
  window.localStorage.setItem(TOKEN_STORAGE_KEY, tokens.accessToken);
  if (tokens.refreshToken) {
    window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, tokens.refreshToken);
  }
  if (tokens.expiresAt) {
    window.localStorage.setItem(TOKEN_EXPIRES_AT_KEY, String(tokens.expiresAt));
  }
}

let activeRefreshPromise: Promise<string | null> | null = null;

async function refreshAccessTokenSilently(): Promise<string | null> {
  if (activeRefreshPromise) return activeRefreshPromise;

  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) return null;

  activeRefreshPromise = (async () => {
    try {
      const resp = await fetch(`${getApiBaseUrl()}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ refreshToken }),
      });
      const json = (await resp.json().catch(() => null)) as ApiResponse<{
        accessToken: string;
        refreshToken: string;
        expiresAt: number;
      }> | null;

      if (!resp.ok || !json || !json.success || !json.data?.accessToken) {
        // Only purge stored session on definitive auth rejection (401/403);
        // keep session intact on transient 5xx cold-starts or 429 rate limits.
        if (resp.status === 401 || resp.status === 403) {
          setStoredSessionTokens(null);
          invalidateCache('auth:');
        }
        return null;
      }

      setStoredSessionTokens(json.data);
      return json.data.accessToken;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

export async function getValidAccessToken(): Promise<string | null> {
  const token = getStoredAccessToken();
  if (!token) return null;

  if (typeof window !== 'undefined') {
    const expRaw = window.localStorage.getItem(TOKEN_EXPIRES_AT_KEY);
    const expSec = expRaw ? Number(expRaw) : 0;
    const nowSec = Math.floor(Date.now() / 1000);
    // Proactively refresh when within 120 seconds of expiry
    if (expSec > 0 && expSec - nowSec < 120 && getStoredRefreshToken()) {
      const refreshed = await refreshAccessTokenSilently();
      if (refreshed) return refreshed;
    }
  }
  return token;
}

export function getStoredDeviceToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY);
}

export function setStoredDeviceToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    window.localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(DEVICE_TOKEN_STORAGE_KEY);
  }
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(message: string, status: number, code = 'API_ERROR', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  auth?: boolean;
  includeDeviceToken?: boolean;
}

export interface CachedRequestOptions extends ApiRequestOptions {
  /** Cache lifetime in milliseconds (default 120_000 = 2 min) */
  ttlMs?: number;
  /** Return stale cached data immediately while revalidating in background */
  staleWhileRevalidate?: boolean;
  /** Persist into localStorage across reloads (default true) */
  persist?: boolean;
  /** Bypass cache and force network refresh */
  forceRefresh?: boolean;
  /** Optional callback invoked when background revalidation delivers fresher data */
  onRevalidate?: (fresh: ApiResponse<unknown>) => void;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<ApiResponse<T>> {
  const { body, auth = false, includeDeviceToken = false, headers: customHeaders, ...rest } = options;

  const headers = new Headers(customHeaders);
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  if (!isFormData && body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (auth) {
    const token = await getValidAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  if (includeDeviceToken) {
    const deviceToken = getStoredDeviceToken();
    if (deviceToken) {
      headers.set('X-Device-Token', deviceToken);
    }
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${getApiBaseUrl()}/api/v1${normalizedPath}`;
  const serializedBody = body === undefined ? undefined : isFormData ? (body as FormData) : JSON.stringify(body);

  let response = await fetch(url, {
    ...rest,
    headers,
    credentials: 'include',
    body: serializedBody,
  });

  // On 401 for authenticated routes (including /auth/me & /auth/device/register),
  // attempt one deduplicated silent token refresh and retry
  const isUnauthenticatedAuthEndpoint =
    normalizedPath === '/auth/login' ||
    normalizedPath === '/auth/register' ||
    normalizedPath === '/auth/refresh' ||
    normalizedPath.startsWith('/auth/firebase');

  if (response.status === 401 && auth && !isUnauthenticatedAuthEndpoint) {
    const freshToken = await refreshAccessTokenSilently();
    if (freshToken) {
      headers.set('Authorization', `Bearer ${freshToken}`);
      response = await fetch(url, {
        ...rest,
        headers,
        credentials: 'include',
        body: serializedBody,
      });
    }
  }

  const payload = (await response.json().catch(() => null)) as ApiResponse<T> | ApiErrorResponse | null;

  if (!response.ok || !payload || !payload.success) {
    const errObj = payload && !payload.success && 'error' in payload ? payload.error : null;
    throw new ApiClientError(
      errObj?.message || `Request failed with HTTP ${response.status}`,
      response.status,
      errObj?.code || 'HTTP_ERROR',
      errObj?.details
    );
  }

  // Automatically invalidate related cached GET entries after write mutations
  const method = (rest.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    if (normalizedPath.startsWith('/admin/notes')) {
      invalidateCache('pub:/notes');
    } else if (
      normalizedPath.startsWith('/admin/courses') ||
      normalizedPath.startsWith('/admin/course-modules') ||
      normalizedPath.startsWith('/admin/lessons')
    ) {
      invalidateCache('pub:/courses');
      invalidateCache('pub:/notes');
    } else if (normalizedPath.startsWith('/admin/test-series') || normalizedPath.startsWith('/admin/tests')) {
      invalidateCache('pub:/test-series');
    } else if (normalizedPath.startsWith('/students/profile')) {
      invalidateCache('auth:/students/profile');
      invalidateCache('auth:/auth/me');
    } else if (normalizedPath.startsWith('/payments') || normalizedPath.startsWith('/admin/payments')) {
      invalidateCache('auth:/payments');
      invalidateCache('auth:/purchases');
    } else if (normalizedPath.startsWith('/assignments')) {
      invalidateCache('auth:/assignments');
    } else if (normalizedPath.startsWith('/notifications')) {
      invalidateCache('auth:/notifications');
    } else if (normalizedPath.startsWith('/results')) {
      invalidateCache('auth:/results');
    } else if (
      normalizedPath.includes('/enroll') ||
      normalizedPath.startsWith('/lessons/') ||
      normalizedPath.startsWith('/exams/attempts/') ||
      normalizedPath.startsWith('/students/study-session')
    ) {
      invalidateCache('auth:/students/progress');
      invalidateCache('auth:/analytics');
      invalidateCache('auth:/purchases');
    } else if (normalizedPath.startsWith('/auth/device')) {
      invalidateCache('auth:/security');
      invalidateCache('auth:/auth/me');
    }
  }

  return payload;
}

export async function cachedApiRequest<T>(
  path: string,
  options: CachedRequestOptions = {}
): Promise<ApiResponse<T>> {
  const {
    ttlMs = 120_000,
    staleWhileRevalidate = true,
    persist = true,
    forceRefresh = false,
    onRevalidate,
    ...reqOptions
  } = options;

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const scope = reqOptions.auth ? 'auth' : 'pub';
  const cacheKey = `${scope}:${normalizedPath}`;

  if (!forceRefresh) {
    const hit = readCache<ApiResponse<T>>(cacheKey, staleWhileRevalidate);
    if (hit) {
      if (hit.isStale && staleWhileRevalidate) {
        void deduplicatedFetch(cacheKey, async () => {
          const fresh = await apiRequest<T>(normalizedPath, reqOptions);
          writeCache(cacheKey, fresh, ttlMs, persist);
          onRevalidate?.(fresh);
          return fresh;
        }).catch(() => undefined);
      }
      return hit.value;
    }
  }

  return deduplicatedFetch(cacheKey, async () => {
    const fresh = await apiRequest<T>(normalizedPath, reqOptions);
    writeCache(cacheKey, fresh, ttlMs, persist);
    return fresh;
  });
}

export function isCapacitorNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export async function fetchAuthenticatedBlob(
  path: string,
  options: { method?: 'GET' | 'POST'; includeDeviceToken?: boolean } = {}
): Promise<Blob> {
  const { method = 'GET', includeDeviceToken = false } = options;
  const url = `${getApiBaseUrl()}/api/v1${path.startsWith('/') ? path : `/${path}`}`;

  const doFetch = async (overrideToken?: string | null) => {
    const headers = new Headers();
    const token = overrideToken !== undefined ? overrideToken : await getValidAccessToken();
    const deviceToken = getStoredDeviceToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (includeDeviceToken && deviceToken) headers.set('X-Device-Token', deviceToken);
    return fetch(url, { method, headers, credentials: 'include' });
  };

  let response = await doFetch();
  if (response.status === 401 && getStoredRefreshToken()) {
    const refreshed = await refreshAccessTokenSilently();
    if (refreshed) {
      response = await doFetch(refreshed);
    }
  }

  if (!response.ok) {
    const errJson = (await response.json().catch(() => null)) as ApiErrorResponse | null;
    throw new ApiClientError(
      errJson?.error?.message || `Unable to load document (HTTP ${response.status})`,
      response.status,
      errJson?.error?.code || 'DOCUMENT_ERROR'
    );
  }

  return response.blob();
}

export async function fetchProtectedBlobUrl(path: string): Promise<string> {
  const blob = await fetchAuthenticatedBlob(path, { method: 'GET', includeDeviceToken: true });
  return URL.createObjectURL(blob);
}

type NativeConceptClearedBridge = {
  openExternalAuth?: (url: string) => void;
  openUpiUrl?: (url: string) => void;
  openPdfBase64?: (base64Pdf: string, fileName: string) => void;
  getAppVersion?: () => string;
};

export function getNativeAndroidBridge(): NativeConceptClearedBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { ConceptClearedNative?: NativeConceptClearedBridge }).ConceptClearedNative ?? null;
}

/**
 * Opens a PDF blob reliably across Desktop browsers, Mobile Safari/Chrome, and Capacitor Android APK.
 * Inside the ConceptCleared Android APK, passes the watermarked PDF bytes directly to our native
 * FileProvider PDF opener so students never hit Android WebView's silent `blob:` download limitation.
 */
export function openPdfBlobCrossPlatform(blob: Blob, rawTitle: string): void {
  const safeName = `${rawTitle.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/\.pdf$/i, '') || 'ConceptCleared_Notes'}.pdf`;

  const nativeBridge = getNativeAndroidBridge();
  if (nativeBridge?.openPdfBase64) {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        const commaIdx = reader.result.indexOf(',');
        const base64 = commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result;
        if (base64) {
          nativeBridge.openPdfBase64?.(base64, safeName);
        }
      }
    };
    reader.readAsDataURL(blob);
    return;
  }

  const blobUrl = URL.createObjectURL(blob);

  const isMobileUa =
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  if (!isCapacitorNativeApp() && !isMobileUa) {
    const popup = window.open(blobUrl, '_blank', 'noopener,noreferrer');
    if (popup) {
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      return;
    }
  }

  // Mobile browser / popup-blocked fallback: trigger direct download
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = safeName;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}
