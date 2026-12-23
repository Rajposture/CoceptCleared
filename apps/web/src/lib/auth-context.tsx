'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  apiRequest,
  getStoredAccessToken,
  getStoredDeviceToken,
  isCapacitorNativeApp,
  setStoredDeviceToken,
  setStoredSessionTokens,
} from './api';
import { invalidateCache, readCache, writeCache } from './cache';
import { signInWithGooglePopup, signOutFirebaseQuietly } from './firebase';

export interface AuthProfile {
  id: string;
  email: string;
  full_name: string;
  role: 'ADMIN' | 'STUDENT';
  status: 'ACTIVE' | 'SUSPENDED';
  email_verified: boolean;
  target_exam?: string | null;
  target_year?: number | null;
  avatar_url?: string | null;
}

export interface ActiveDevice {
  id: string;
  device_label: string;
  user_agent_summary: string | null;
  is_active: boolean;
  registered_at: string;
  last_seen_at: string | null;
}

interface CachedAuthPayload {
  profile: AuthProfile;
  activeDevice: ActiveDevice | null;
}

const AUTH_CACHE_KEY = 'auth:/auth/me';
const AUTH_FRESH_TTL_MS = 5 * 60 * 1000; // 5 minutes fresh window — keeps server load near zero

interface AuthContextValue {
  profile: AuthProfile | null;
  activeDevice: ActiveDevice | null;
  loading: boolean;
  refreshMe: (force?: boolean) => Promise<void>;
  login: (email: string, password: string) => Promise<AuthProfile>;
  loginWithGoogle: (options?: { targetExam?: string; targetYear?: number }) => Promise<AuthProfile>;
  completeAppGoogleLogin: (code: string) => Promise<AuthProfile>;
  logout: () => Promise<void>;
  registerDevice: (deviceLabel?: string) => Promise<ActiveDevice>;
  ensureDeviceRegistered: (force?: boolean) => Promise<ActiveDevice | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [activeDevice, setActiveDevice] = useState<ActiveDevice | null>(null);
  const [loading, setLoading] = useState(true);
  const autoBoundUserIdRef = useRef<string | null>(null);
  const registerInFlightRef = useRef<Promise<ActiveDevice> | null>(null);

  const refreshMe = useCallback(async (force = false) => {
    const token = getStoredAccessToken();
    if (!token) {
      setProfile(null);
      setActiveDevice(null);
      setLoading(false);
      return;
    }

    // 1. Instant local cache hydration (0ms UI render, zero server hit when fresh)
    if (!force) {
      const cached = readCache<CachedAuthPayload>(AUTH_CACHE_KEY, true);
      if (cached) {
        setProfile(cached.value.profile);
        setActiveDevice(cached.value.activeDevice);
        setLoading(false);
        if (!cached.isStale) {
          return;
        }
      }
    }

    // 2. Background or forced server sync
    try {
      const res = await apiRequest<CachedAuthPayload>('/auth/me', { auth: true });
      setProfile(res.data.profile);
      setActiveDevice(res.data.activeDevice);
      writeCache(AUTH_CACHE_KEY, res.data, AUTH_FRESH_TTL_MS, true);
    } catch {
      setStoredSessionTokens(null);
      invalidateCache('auth:');
      autoBoundUserIdRef.current = null;
      setProfile(null);
      setActiveDevice(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe(false);
  }, [refreshMe]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        expiresAt: number;
        profile: AuthProfile;
      }>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      // Purge any previous account's cached auth data before storing new session
      invalidateCache('auth:');
      setStoredSessionTokens({
        accessToken: res.data.accessToken,
        refreshToken: res.data.refreshToken,
        expiresAt: res.data.expiresAt,
      });
      setProfile(res.data.profile);
      writeCache(AUTH_CACHE_KEY, { profile: res.data.profile, activeDevice: null }, AUTH_FRESH_TTL_MS, true);
      await refreshMe(true);
      return res.data.profile;
    },
    [refreshMe]
  );

  const loginWithGoogle = useCallback(
    async (options?: { targetExam?: string; targetYear?: number }) => {
      const { idToken, googleAccessToken } = await signInWithGooglePopup();
      const res = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        expiresAt: number;
        profile: AuthProfile;
      }>('/auth/firebase', {
        method: 'POST',
        body: {
          idToken,
          ...(googleAccessToken ? { googleAccessToken } : {}),
          ...(options?.targetExam ? { targetExam: options.targetExam } : {}),
          ...(options?.targetYear ? { targetYear: options.targetYear } : {}),
        },
      });
      invalidateCache('auth:');
      setStoredSessionTokens({
        accessToken: res.data.accessToken,
        refreshToken: res.data.refreshToken,
        expiresAt: res.data.expiresAt,
      });
      setProfile(res.data.profile);
      writeCache(AUTH_CACHE_KEY, { profile: res.data.profile, activeDevice: null }, AUTH_FRESH_TTL_MS, true);
      await refreshMe(true);
      return res.data.profile;
    },
    [refreshMe]
  );

  const completeAppGoogleLogin = useCallback(
    async (code: string) => {
      const res = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        expiresAt: number;
        profile: AuthProfile;
      }>('/auth/firebase/app-exchange', {
        method: 'POST',
        body: { code },
      });
      invalidateCache('auth:');
      setStoredSessionTokens({
        accessToken: res.data.accessToken,
        refreshToken: res.data.refreshToken,
        expiresAt: res.data.expiresAt,
      });
      setProfile(res.data.profile);
      writeCache(AUTH_CACHE_KEY, { profile: res.data.profile, activeDevice: null }, AUTH_FRESH_TTL_MS, true);
      await refreshMe(true);
      return res.data.profile;
    },
    [refreshMe]
  );

  const logout = useCallback(async () => {
    try {
      if (getStoredAccessToken()) {
        await apiRequest('/auth/logout', { method: 'POST', auth: true });
      }
      await signOutFirebaseQuietly();
    } catch {
      // Clear local session even if server token already expired
    } finally {
      setStoredSessionTokens(null);
      invalidateCache('auth:');
      autoBoundUserIdRef.current = null;
      setProfile(null);
      setActiveDevice(null);
    }
  }, []);

  const registerDevice = useCallback(
    async (deviceLabel?: string) => {
      if (registerInFlightRef.current) {
        return registerInFlightRef.current;
      }
      const resolvedLabel =
        deviceLabel ||
        (isCapacitorNativeApp() ? 'ConceptCleared Android App' : 'Primary Study Browser');
      const reqPromise = apiRequest<{ device: ActiveDevice; deviceToken: string }>('/auth/device/register', {
        method: 'POST',
        auth: true,
        body: { deviceLabel: resolvedLabel },
      })
        .then((res) => {
          setStoredDeviceToken(res.data.deviceToken);
          setActiveDevice(res.data.device);
          if (profile) {
            writeCache(AUTH_CACHE_KEY, { profile, activeDevice: res.data.device }, AUTH_FRESH_TTL_MS, true);
          }
          return res.data.device;
        })
        .finally(() => {
          registerInFlightRef.current = null;
        });

      registerInFlightRef.current = reqPromise;
      return reqPromise;
    },
    [profile]
  );

  const ensureDeviceRegistered = useCallback(
    async (force = false): Promise<ActiveDevice | null> => {
      if (!profile || profile.role !== 'STUDENT') return null;
      if (!force && getStoredDeviceToken()) {
        return activeDevice;
      }
      return registerDevice();
    },
    [profile, activeDevice, registerDevice]
  );

  // Silently bind a newly installed Android APK or fresh browser once per session so PDFs open on 1st tap
  useEffect(() => {
    if (!profile || profile.role !== 'STUDENT') return;
    if (getStoredDeviceToken()) return;
    if (autoBoundUserIdRef.current === profile.id) return;
    autoBoundUserIdRef.current = profile.id;
    void registerDevice().catch(() => undefined);
  }, [profile, registerDevice]);

  return (
    <AuthContext.Provider
      value={{
        profile,
        activeDevice,
        loading,
        refreshMe,
        login,
        loginWithGoogle,
        completeAppGoogleLogin,
        logout,
        registerDevice,
        ensureDeviceRegistered,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
