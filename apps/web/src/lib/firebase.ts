'use client';

import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() || '',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() || '',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || '',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() || '',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim() || '',
};

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

function getFirebaseApp(): FirebaseApp {
  if (!isFirebaseConfigured()) {
    throw new Error(
      'Google Sign-In is not configured yet. Please add NEXT_PUBLIC_FIREBASE_* keys in Vercel environment variables.'
    );
  }
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

function mapFirebaseAuthError(err: unknown): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return new Error('Google sign-in popup was closed before finishing.');
    case 'auth/popup-blocked':
      return new Error('Popup was blocked by your browser. Please allow popups for this site and try again.');
    case 'auth/unauthorized-domain':
      return new Error(
        'This domain is not authorized in Firebase Console yet. Add it under Firebase Auth → Settings → Authorized domains.'
      );
    case 'auth/operation-not-allowed':
      return new Error('Google Sign-In provider is not enabled yet in Firebase Console.');
    case 'auth/network-request-failed':
      return new Error('Network error while connecting to Google. Please check your internet connection.');
    default:
      return err instanceof Error ? err : new Error('Google authentication failed. Please try again.');
  }
}

export interface GoogleSignInTokens {
  idToken: string;
  googleAccessToken?: string;
}

export async function signInWithGooglePopup(): Promise<GoogleSignInTokens> {
  try {
    const app = getFirebaseApp();
    const auth = getAuth(app);
    const provider = new GoogleAuthProvider();
    provider.addScope('email');
    provider.addScope('profile');
    provider.setCustomParameters({ prompt: 'select_account' });

    const credential = await signInWithPopup(auth, provider);
    const idToken = await credential.user.getIdToken(true);
    const oauthCred = GoogleAuthProvider.credentialFromResult(credential);
    return {
      idToken,
      googleAccessToken: oauthCred?.accessToken || undefined,
    };
  } catch (err) {
    throw mapFirebaseAuthError(err);
  }
}

export async function signOutFirebaseQuietly(): Promise<void> {
  if (!isFirebaseConfigured() || getApps().length === 0) return;
  try {
    await signOut(getAuth(getApp()));
  } catch {
    // Non-blocking cleanup
  }
}
