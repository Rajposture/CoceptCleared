import crypto from 'node:crypto';
import { Errors } from './errors';

const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  avatarUrl: string | null;
  signInProvider: string;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface FirebaseJwtPayload {
  iss?: string;
  aud?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  firebase?: {
    sign_in_provider?: string;
    identities?: Record<string, string[]>;
  };
}

export interface GoogleUserInfo {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

function decodeBase64UrlJson<T>(segment: string): T {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(raw) as T;
  } catch {
    throw Errors.unauthorized('Malformed Firebase authentication token');
  }
}

async function fetchGoogleCerts(bypassCache = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!bypassCache && certCache && certCache.expiresAtMs > now) {
    return certCache.certs;
  }

  const resp = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    throw Errors.unauthorized('Could not retrieve Firebase signing certificates');
  }

  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;

  certCache = {
    certs,
    expiresAtMs: now + maxAgeSec * 1000,
  };
  return certs;
}

async function fetchGoogleUserInfo(googleAccessToken: string): Promise<GoogleUserInfo | null> {
  try {
    const resp = await fetch(GOOGLE_USERINFO_URL, {
      headers: {
        Authorization: `Bearer ${googleAccessToken}`,
        Accept: 'application/json',
      },
    });
    if (!resp.ok) return null;
    return (await resp.json()) as GoogleUserInfo;
  } catch {
    return null;
  }
}

/**
 * Cryptographically verifies a Firebase Auth ID token per Google's official specification:
 * - RS256 signature against Google's X.509 certificates for securetoken@system.gserviceaccount.com
 * - Strict aud, iss, sub, exp, iat, auth_time checks
 * - Supports both single-account and multiple-accounts-per-email Firebase Auth settings by
 *   extracting email from top-level claim, firebase.identities.email, or cross-verified Google OIDC userinfo
 * - Requires verified email address to prevent unverified-email account takeover
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string,
  options?: {
    googleAccessToken?: string;
    certLoader?: (bypassCache?: boolean) => Promise<Record<string, string>>;
    userInfoLoader?: (accessToken: string) => Promise<GoogleUserInfo | null>;
  }
): Promise<VerifiedFirebaseToken> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw Errors.unauthorized('Invalid Firebase ID token format');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson<JwtHeader>(headerB64);
  const payload = decodeBase64UrlJson<FirebaseJwtPayload>(payloadB64);

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    throw Errors.unauthorized('Unsupported Firebase ID token algorithm or missing key ID');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const clockSkewSec = 300; // 5-minute tolerance

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw Errors.unauthorized('Firebase authentication token has expired. Please sign in again.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + clockSkewSec) {
    throw Errors.unauthorized('Firebase authentication token has an invalid issued-at timestamp');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + clockSkewSec) {
    throw Errors.unauthorized('Firebase authentication token has an invalid auth_time');
  }

  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;
  if (payload.aud !== expectedProjectId || payload.iss !== expectedIssuer) {
    throw Errors.unauthorized('Firebase token project mismatch');
  }

  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    throw Errors.unauthorized('Firebase token missing valid subject');
  }

  const loadCerts = options?.certLoader ?? fetchGoogleCerts;
  let certs = await loadCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    // Handle seamless Google key rotation by retrying once with fresh certs
    certs = await loadCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw Errors.unauthorized('Firebase token signed with unknown certificate');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signatureValid = verifier.verify(certPem, Buffer.from(signatureB64, 'base64url'));
  if (!signatureValid) {
    throw Errors.unauthorized('Firebase token signature verification failed');
  }

  const signInProvider = payload.firebase?.sign_in_provider || 'google.com';

  // 1. Primary: top-level email claim OR firebase.identities.email[0] (used when multiple accounts per email is enabled)
  const identityEmail = payload.firebase?.identities?.email?.[0];
  let resolvedEmail =
    (typeof payload.email === 'string' && payload.email.trim()) ||
    (typeof identityEmail === 'string' && identityEmail.trim()) ||
    '';
  let resolvedEmailVerified: boolean | undefined =
    typeof payload.email_verified === 'boolean'
      ? payload.email_verified
      : resolvedEmail && signInProvider === 'google.com'
        ? true
        : undefined;
  let resolvedName = typeof payload.name === 'string' ? payload.name : '';
  let resolvedPicture = typeof payload.picture === 'string' ? payload.picture : '';

  // 2. Fallback: if Firebase multi-account mode omitted email from the ID token, cross-verify Google OIDC userinfo
  if (!resolvedEmail && options?.googleAccessToken && signInProvider === 'google.com') {
    const loadUserInfo = options.userInfoLoader ?? fetchGoogleUserInfo;
    const info = await loadUserInfo(options.googleAccessToken);
    const googleIdentityIds = payload.firebase?.identities?.['google.com'] || [];
    if (info && info.sub && googleIdentityIds.includes(info.sub) && typeof info.email === 'string') {
      resolvedEmail = info.email.trim();
      resolvedEmailVerified = info.email_verified === true;
      if (!resolvedName && typeof info.name === 'string') resolvedName = info.name;
      if (!resolvedPicture && typeof info.picture === 'string') resolvedPicture = info.picture;
    }
  }

  const normalizedEmail = resolvedEmail.toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw Errors.unauthorized('Google account did not provide a valid email address');
  }
  if (resolvedEmailVerified !== true) {
    throw Errors.forbidden('Please use a Google account with a verified email address');
  }

  const rawName = (resolvedName || normalizedEmail.split('@')[0]).replace(/[<>]/g, '').trim();
  const fullName = rawName.length >= 2 ? rawName.slice(0, 120) : `${rawName || 'Student'} User`;
  const avatarUrl =
    resolvedPicture && /^https:\/\//i.test(resolvedPicture) ? resolvedPicture.slice(0, 1000) : null;

  return {
    uid: payload.sub,
    email: normalizedEmail,
    emailVerified: true,
    fullName,
    avatarUrl,
    signInProvider,
  };
}

export function clearFirebaseCertCache() {
  certCache = null;
}
