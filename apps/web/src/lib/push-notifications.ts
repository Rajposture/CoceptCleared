'use client';

import { getApp, getApps, initializeApp } from 'firebase/app';
import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { apiRequest } from '@/lib/api';

const VAPID_KEY = (process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY || '').trim();

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() || '',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() || '',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || '',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() || '',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim() || '',
};

export function isWebPushConfigPresent(): boolean {
  return Boolean(
    VAPID_KEY &&
      firebaseConfig.apiKey &&
      firebaseConfig.projectId &&
      firebaseConfig.messagingSenderId &&
      firebaseConfig.appId
  );
}

export async function enableWebPushNotifications(): Promise<{
  ok: boolean;
  message: string;
}> {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return { ok: false, message: 'Push notifications are not supported in this browser.' };
  }
  if (!isWebPushConfigPresent()) {
    return { ok: false, message: 'Push alerts are being activated on the server. Please check back shortly.' };
  }

  const supported = await isSupported().catch(() => false);
  if (!supported) {
    return { ok: false, message: 'This browser does not support Firebase Web Push.' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, message: 'Notification permission was denied. Enable notifications in browser settings.' };
  }

  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;

  const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  const messaging = getMessaging(app);
  const token = await getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration,
  });

  if (!token) {
    return { ok: false, message: 'Could not generate a notification token. Please try again.' };
  }

  await apiRequest('/notifications/push-token', {
    method: 'POST',
    auth: true,
    body: {
      token,
      platform: /Android/i.test(navigator.userAgent)
        ? 'android'
        : /iPhone|iPad/i.test(navigator.userAgent)
          ? 'ios'
          : 'web',
    },
  });

  return { ok: true, message: 'Study alerts enabled! You will be notified of mentor replies and new uploads.' };
}

export async function disableWebPushNotifications(): Promise<void> {
  await apiRequest('/notifications/push-token', {
    method: 'DELETE',
    auth: true,
  });
}
