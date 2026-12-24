import crypto from 'node:crypto';
import { Router } from 'express';
import { supabaseAdmin, supabasePublic } from '../../config/supabase';
import { validateBody } from '../../middleware/validate';
import { authRateLimiter, refreshRateLimiter, registerRateLimiter } from '../../middleware/rateLimit';
import { requireAuth } from '../../middleware/auth';
import { DEVICE_COOKIE_NAME } from '../../middleware/device';
import {
  appAuthExchangeSchema,
  firebaseAuthSchema,
  forgotPasswordSchema,
  loginSchema,
  registerDeviceSchema,
  registerSchema,
  resetPasswordSchema,
} from '../../validators/auth.schema';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { generateRandomDeviceToken, hmacDeviceToken, sha256Hex } from '../../utils/crypto';
import { recordAuditLog, recordSecurityEvent } from '../../utils/audit';
import { checkLoginLockout, clearLoginAttempts, recordFailedLoginAttempt } from '../../utils/loginGuard';
import { verifyFirebaseIdToken } from '../../utils/firebaseAuth';
import { sendLoginAlertEmail, sendWelcomeSignupEmail } from '../../services/email.service';
import { env } from '../../config/env';

const primaryFrontendOrigin = () =>
  env.FRONTEND_URL.split(',')[0]?.trim().replace(/\/+$/, '') ||
  (env.NODE_ENV === 'production' ? 'https://conceptcleared.site' : 'http://localhost:3000');

function getClientIp(req: { headers: Record<string, string | string[] | undefined>; ip?: string }): string | null {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  const xff = req.headers['x-forwarded-for'];
  const rawXff = Array.isArray(xff) ? xff[0] : xff;
  if (typeof rawXff === 'string' && rawXff.trim()) {
    const firstPublic = rawXff
      .split(',')
      .map((p) => p.trim())
      .find((p) => p && !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(p));
    if (firstPublic) return firstPublic;
    return rawXff.split(',')[0]?.trim() || null;
  }
  return req.ip ?? null;
}

export const authRouter = Router();

// Strictly prevent browsers/proxies from ever caching auth tokens or credentials
authRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
});

authRouter.post('/register', registerRateLimiter, validateBody(registerSchema), async (req, res, next) => {
  try {
    const { email, password, fullName, phone, targetExam, targetYear, batchId } = req.body;
    let { data, error } = await supabasePublic.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
        emailRedirectTo: `${primaryFrontendOrigin()}/verify-email`,
      },
    });

    // In local development, bypass Supabase's shared built-in email rate limit via Admin API
    if (
      env.NODE_ENV !== 'production' &&
      error &&
      error.message.toLowerCase().includes('rate limit')
    ) {
      const adminRes = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
      data = { user: adminRes.data.user, session: null };
      error = adminRes.error;
    }

    if (error || !data.user) {
      return next(Errors.badRequest(error?.message || 'Registration failed'));
    }

    // Never allow client to set role; always STUDENT
    await supabaseAdmin
      .from('profiles')
      .update({
        full_name: fullName,
        phone: phone ?? null,
        target_exam: targetExam,
        target_year: targetYear ?? null,
        batch_id: batchId ?? null,
        role: 'STUDENT',
      })
      .eq('id', data.user.id);

    await recordAuditLog({
      actorId: data.user.id,
      actorRole: 'STUDENT',
      action: 'STUDENT_REGISTERED',
      entityType: 'PROFILE',
      entityId: data.user.id,
      ipAddress: req.ip,
    });

    if (data.user.email) {
      void sendWelcomeSignupEmail({
        userId: data.user.id,
        to: data.user.email,
        fullName,
        targetExam,
        targetYear,
        authMethod: 'EMAIL',
        emailVerificationRequired: !data.user.email_confirmed_at,
      }).catch(() => undefined);
    }

    return sendSuccess(
      res,
      {
        userId: data.user.id,
        email: data.user.email,
        emailVerificationRequired: !data.user.email_confirmed_at,
      },
      'Registration successful. Please verify your email address.',
      201
    );
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/login', authRateLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // Per-account brute-force lockout protection
    const lockout = checkLoginLockout(email);
    if (lockout.locked) {
      res.setHeader('Retry-After', String(lockout.retryAfterSeconds));
      return next(
        Errors.tooManyRequests(
          `Account temporarily locked due to repeated failed attempts. Try again in ${Math.ceil(lockout.retryAfterSeconds / 60)} minute(s).`
        )
      );
    }

    const { data, error } = await supabasePublic.auth.signInWithPassword({ email, password });
    if (error || !data.session || !data.user) {
      const failStatus = recordFailedLoginAttempt(email);
      await recordSecurityEvent({
        eventType: failStatus.newlyLocked ? 'BRUTE_FORCE_LOCKOUT' : 'LOGIN_FAILED',
        severity: failStatus.newlyLocked ? 'HIGH' : 'LOW',
        description: failStatus.newlyLocked
          ? `Account locked after ${failStatus.failures} consecutive failed login attempts for ${email}`
          : `Failed login attempt (${failStatus.failures}/5) for ${email}`,
        ipAddress: req.ip,
      });
      if (failStatus.newlyLocked) {
        res.setHeader('Retry-After', String(failStatus.retryAfterSeconds));
        return next(
          Errors.tooManyRequests('Too many failed login attempts. Account locked for 15 minutes.')
        );
      }
      return next(Errors.unauthorized('Invalid email or password'));
    }

    clearLoginAttempts(email);

    let { data: profile, error: profileErr } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profileErr) {
      return next(profileErr);
    }

    if (!profile) {
      const fallbackName =
        (typeof data.user.user_metadata?.full_name === 'string' && data.user.user_metadata.full_name.trim()) ||
        (data.user.email ? data.user.email.split('@')[0] : 'Student');
      const { data: createdProfile, error: createErr } = await supabaseAdmin
        .from('profiles')
        .insert({
          id: data.user.id,
          email: data.user.email,
          full_name: fallbackName.length >= 2 ? fallbackName : `${fallbackName} User`,
          role: 'STUDENT',
          status: 'ACTIVE',
          email_verified: Boolean(data.user.email_confirmed_at),
        })
        .select('*')
        .single();

      if (createErr || !createdProfile) {
        return next(createErr || Errors.forbidden('Profile could not be initialized'));
      }
      profile = createdProfile;
    }

    if (profile.status === 'SUSPENDED') {
      return next(Errors.forbidden('Account is suspended or inactive'));
    }

    // Sync email_verified flag if confirmed in Supabase Auth
    if (data.user.email_confirmed_at && !profile.email_verified) {
      await supabaseAdmin.from('profiles').update({ email_verified: true }).eq('id', profile.id);
      profile.email_verified = true;
    }

    await recordAuditLog({
      actorId: profile.id,
      actorRole: profile.role,
      action: 'LOGIN_SUCCESS',
      entityType: 'PROFILE',
      entityId: profile.id,
      ipAddress: req.ip,
    });

    if (profile.email) {
      void sendLoginAlertEmail({
        userId: profile.id,
        to: profile.email,
        fullName: profile.full_name,
        authMethod: 'EMAIL',
        userAgent: req.headers['user-agent'] ?? null,
        ipAddress: getClientIp(req),
      }).catch(() => undefined);
    }

    return sendSuccess(res, {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at,
      profile,
    });
  } catch (err) {
    return next(err);
  }
});

interface AppAuthHandoffEntry {
  accessToken: string;
  refreshToken: string;
  expiresAt: number | undefined;
  profile: Record<string, unknown>;
  isNewUser: boolean;
  expiresAtMs: number;
}

const APP_AUTH_HANDOFF_TTL_MS = 120_000;
const appAuthHandoffStore = new Map<string, AppAuthHandoffEntry>();

function pruneExpiredAppHandoffs() {
  const now = Date.now();
  for (const [k, v] of appAuthHandoffStore.entries()) {
    if (v.expiresAtMs <= now) {
      appAuthHandoffStore.delete(k);
    }
  }
}

async function authenticateFirebaseUser(params: {
  idToken: string;
  googleAccessToken?: string;
  targetExam?: string;
  targetYear?: number;
  ipAddress?: string;
  userAgent?: string | null;
}) {
  if (!env.FIREBASE_PROJECT_ID) {
    throw Errors.serviceUnavailable(
      'Google Sign-In is not configured on the server yet. Add FIREBASE_PROJECT_ID in environment variables.'
    );
  }

  const verified = await verifyFirebaseIdToken(params.idToken, env.FIREBASE_PROJECT_ID, {
    googleAccessToken: params.googleAccessToken,
  });

  // 1. Check if a profile already exists for this verified Google email (exact match avoids `_` wildcard in ILIKE)
  let { data: profile, error: profileErr } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('email', verified.email.toLowerCase())
    .maybeSingle();

  if (profileErr) {
    throw profileErr;
  }

  let isNewUser = false;

  // 2. If no account exists yet, provision a verified Supabase Auth user seamlessly
  if (!profile) {
    const { data: createdAuth, error: createAuthErr } = await supabaseAdmin.auth.admin.createUser({
      email: verified.email,
      password: crypto.randomBytes(24).toString('base64url'),
      email_confirm: true,
      user_metadata: {
        full_name: verified.fullName,
        avatar_url: verified.avatarUrl,
        firebase_uid: verified.uid,
        auth_provider: verified.signInProvider,
      },
    });

    if (createAuthErr && !/already\s*(been\s*)?registered|exists/i.test(createAuthErr.message)) {
      throw Errors.badRequest(createAuthErr.message || 'Could not create student account via Google');
    }

    if (createdAuth?.user) {
      isNewUser = true;
    }
  }

  // 3. Mint a real Supabase session (access + refresh tokens) without modifying any existing password
  const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
    type: 'magiclink',
    email: verified.email,
  });

  const hashedToken = linkData?.properties?.hashed_token;
  if (linkErr || !hashedToken || !linkData.user) {
    throw Errors.unauthorized('Could not initialize authenticated session for Google account');
  }

  const { data: otpData, error: otpErr } = await supabasePublic.auth.verifyOtp({
    token_hash: hashedToken,
    type: 'magiclink',
  });

  if (otpErr || !otpData.session || !otpData.user) {
    throw Errors.unauthorized(otpErr?.message || 'Google session verification failed');
  }

  const authUser = otpData.user;

  // 4. Re-read or initialize profile row, NEVER altering an existing ADMIN role
  const { data: existingById } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', authUser.id)
    .maybeSingle();

  profile = existingById ?? profile;

  if (!profile) {
    isNewUser = true;
    const { data: insertedProfile, error: insErr } = await supabaseAdmin
      .from('profiles')
      .insert({
        id: authUser.id,
        email: verified.email,
        full_name: verified.fullName,
        avatar_url: verified.avatarUrl,
        role: 'STUDENT',
        status: 'ACTIVE',
        email_verified: true,
        target_exam: params.targetExam || 'MHT_CET_PCM',
        target_year: params.targetYear ?? 2027,
      })
      .select('*')
      .single();

    if (insErr || !insertedProfile) {
      throw insErr || Errors.forbidden('Profile could not be initialized');
    }
    profile = insertedProfile;
  } else {
    if (profile.status === 'SUSPENDED') {
      throw Errors.forbidden('Account is suspended or inactive');
    }

    const patch: Record<string, unknown> = {};
    if (!profile.email_verified) patch.email_verified = true;
    if (!profile.avatar_url && verified.avatarUrl) patch.avatar_url = verified.avatarUrl;
    if ((!profile.full_name || profile.full_name.trim().length < 2) && verified.fullName) {
      patch.full_name = verified.fullName;
    }
    if (isNewUser && params.targetExam) patch.target_exam = params.targetExam;
    if (isNewUser && params.targetYear) patch.target_year = params.targetYear;

    if (Object.keys(patch).length > 0) {
      const { data: updatedProfile } = await supabaseAdmin
        .from('profiles')
        .update(patch)
        .eq('id', profile.id)
        .select('*')
        .single();
      if (updatedProfile) profile = updatedProfile;
    }
  }

  clearLoginAttempts(verified.email);

  await recordAuditLog({
    actorId: profile.id,
    actorRole: profile.role,
    action: isNewUser ? 'FIREBASE_GOOGLE_REGISTERED' : 'FIREBASE_GOOGLE_LOGIN',
    entityType: 'PROFILE',
    entityId: profile.id,
    metadata: { provider: verified.signInProvider, firebaseUid: verified.uid },
    ipAddress: params.ipAddress,
  });

  if (profile.email) {
    if (isNewUser) {
      void sendWelcomeSignupEmail({
        userId: profile.id,
        to: profile.email,
        fullName: profile.full_name,
        targetExam: profile.target_exam,
        targetYear: profile.target_year,
        authMethod: 'GOOGLE',
        emailVerificationRequired: false,
      }).catch(() => undefined);
    } else {
      void sendLoginAlertEmail({
        userId: profile.id,
        to: profile.email,
        fullName: profile.full_name,
        authMethod: 'GOOGLE',
        userAgent: params.userAgent ?? null,
        ipAddress: params.ipAddress ?? null,
      }).catch(() => undefined);
    }
  }

  return {
    accessToken: otpData.session.access_token,
    refreshToken: otpData.session.refresh_token,
    expiresAt: otpData.session.expires_at,
    profile,
    isNewUser,
  };
}

// Firebase Auth (Google Sign-In / Sign-Up) bridged cleanly to Supabase JWT sessions
authRouter.post('/firebase', authRateLimiter, validateBody(firebaseAuthSchema), async (req, res, next) => {
  try {
    const result = await authenticateFirebaseUser({
      idToken: req.body.idToken,
      googleAccessToken: req.body.googleAccessToken,
      targetExam: req.body.targetExam,
      targetYear: req.body.targetYear,
      ipAddress: getClientIp(req) ?? undefined,
      userAgent: req.headers['user-agent'] ?? null,
    });
    return sendSuccess(res, result);
  } catch (err) {
    return next(err);
  }
});

// Browser-mediated Android APK Google Sign-In handoff: creates a single-use 120s code for `conceptcleared://auth-callback`
authRouter.post('/firebase/app-handoff', authRateLimiter, validateBody(firebaseAuthSchema), async (req, res, next) => {
  try {
    const result = await authenticateFirebaseUser({
      idToken: req.body.idToken,
      googleAccessToken: req.body.googleAccessToken,
      targetExam: req.body.targetExam,
      targetYear: req.body.targetYear,
      ipAddress: getClientIp(req) ?? undefined,
      userAgent: req.headers['user-agent'] ?? null,
    });

    pruneExpiredAppHandoffs();
    if (appAuthHandoffStore.size > 500) {
      const oldestKey = appAuthHandoffStore.keys().next().value;
      if (oldestKey) appAuthHandoffStore.delete(oldestKey);
    }

    const code = crypto.randomBytes(32).toString('base64url');
    appAuthHandoffStore.set(code, {
      ...result,
      expiresAtMs: Date.now() + APP_AUTH_HANDOFF_TTL_MS,
    });

    return sendSuccess(res, { code, expiresInSeconds: 120 }, 'App sign-in handoff ready');
  } catch (err) {
    return next(err);
  }
});

// Redeems the single-use handoff code inside the Android APK WebView
authRouter.post('/firebase/app-exchange', authRateLimiter, validateBody(appAuthExchangeSchema), async (req, res, next) => {
  try {
    pruneExpiredAppHandoffs();
    const { code } = req.body as { code: string };
    const entry = appAuthHandoffStore.get(code);
    appAuthHandoffStore.delete(code);

    if (!entry || entry.expiresAtMs <= Date.now()) {
      return next(Errors.unauthorized('Sign-in link expired or already used. Please tap Continue with Google again.'));
    }

    return sendSuccess(res, {
      accessToken: entry.accessToken,
      refreshToken: entry.refreshToken,
      expiresAt: entry.expiresAt,
      profile: entry.profile,
      isNewUser: entry.isNewUser,
    });
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/refresh', refreshRateLimiter, async (req, res, next) => {
  try {
    const { refreshToken } = req.body as { refreshToken?: string };
    if (!refreshToken || typeof refreshToken !== 'string') {
      return next(Errors.unauthorized('Refresh token is required'));
    }

    const { data, error } = await supabasePublic.auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (error || !data.session) {
      return next(Errors.unauthorized('Session expired. Please sign in again.'));
    }

    return sendSuccess(res, {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at,
    });
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await supabaseAdmin
      .from('sessions')
      .update({ is_revoked: true })
      .eq('user_id', req.user!.id)
      .eq('is_revoked', false);

    res.clearCookie(DEVICE_COOKIE_NAME, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
      path: '/',
    });

    return sendSuccess(res, { loggedOut: true }, 'Logged out successfully');
  } catch (err) {
    return next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const [{ data: profile }, { data: activeDevice }] = await Promise.all([
      supabaseAdmin.from('profiles').select('*').eq('id', req.user!.id).single(),
      supabaseAdmin
        .from('devices')
        .select('id, device_label, user_agent_summary, is_active, registered_at, last_seen_at')
        .eq('user_id', req.user!.id)
        .eq('is_active', true)
        .maybeSingle(),
    ]);

    return sendSuccess(res, {
      profile,
      activeDevice: activeDevice ?? null,
    });
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/verify-email', authRateLimiter, async (req, res, next) => {
  try {
    const { tokenHash, type } = req.body as { tokenHash?: string; type?: string };
    if (!tokenHash || typeof tokenHash !== 'string') {
      return next(Errors.badRequest('Verification tokenHash is required'));
    }
    const safeType: 'signup' | 'email' = type === 'signup' ? 'signup' : 'email';
    const { data, error } = await supabasePublic.auth.verifyOtp({
      token_hash: tokenHash,
      type: safeType,
    });
    if (error || !data.user) {
      return next(Errors.badRequest(error?.message || 'Email verification failed'));
    }
    await supabaseAdmin.from('profiles').update({ email_verified: true }).eq('id', data.user.id);
    return sendSuccess(res, { verified: true, userId: data.user.id }, 'Email verified successfully');
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/forgot-password', authRateLimiter, validateBody(forgotPasswordSchema), async (req, res, next) => {
  try {
    await supabasePublic.auth.resetPasswordForEmail(req.body.email, {
      redirectTo: `${primaryFrontendOrigin()}/reset-password`,
    });
    return sendSuccess(res, { sent: true }, 'If an account exists for that email, a reset link has been sent.');
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/reset-password', authRateLimiter, validateBody(resetPasswordSchema), async (req, res, next) => {
  try {
    const { accessToken, newPassword } = req.body;
    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(accessToken);
    if (userErr || !userData.user) {
      return next(Errors.unauthorized('Invalid or expired recovery token'));
    }
    const { error } = await supabaseAdmin.auth.admin.updateUserById(userData.user.id, {
      password: newPassword,
    });
    if (error) {
      return next(Errors.badRequest(error.message));
    }
    await recordAuditLog({
      actorId: userData.user.id,
      action: 'PASSWORD_RESET_COMPLETED',
      entityType: 'PROFILE',
      entityId: userData.user.id,
      ipAddress: req.ip,
    });
    return sendSuccess(res, { reset: true }, 'Password updated successfully');
  } catch (err) {
    return next(err);
  }
});

// Single-device registration (sets HttpOnly, Secure, SameSite cookie; seamlessly transfers binding when moving from Web -> APK)
const MAX_SELF_DEVICE_SWITCHES_PER_30D = 6;

authRouter.post('/device/register', requireAuth, validateBody(registerDeviceSchema), async (req, res, next) => {
  try {
    const { data: existingActive } = await supabaseAdmin
      .from('devices')
      .select('id, device_label, registered_at, device_token_hash')
      .eq('user_id', req.user!.id)
      .eq('is_active', true)
      .maybeSingle();

    // Idempotent fast-path: if caller already presents the valid active device token, keep it
    // without revoking or burning the 30-day device-switch quota (crucial for APK retries/reloads).
    const presentedToken =
      (req.cookies?.[DEVICE_COOKIE_NAME] as string | undefined) ||
      (typeof req.headers['x-device-token'] === 'string' ? req.headers['x-device-token'].trim() : undefined);

    if (existingActive && presentedToken) {
      const presentedHash = hmacDeviceToken(presentedToken);
      const a = Buffer.from(presentedHash, 'hex');
      const b = Buffer.from(existingActive.device_token_hash || '', 'hex');
      if (a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b)) {
        await supabaseAdmin
          .from('devices')
          .update({ last_seen_at: new Date().toISOString() })
          .eq('id', existingActive.id);

        res.cookie(DEVICE_COOKIE_NAME, presentedToken, {
          httpOnly: true,
          secure: env.NODE_ENV === 'production',
          sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
          maxAge: 365 * 24 * 60 * 60 * 1000,
          path: '/',
        });

        return sendSuccess(
          res,
          {
            device: {
              id: existingActive.id,
              device_label: existingActive.device_label,
              registered_at: existingActive.registered_at,
            },
            deviceToken: presentedToken,
          },
          'Device already authorized',
          200
        );
      }
    }

    if (existingActive) {
      // Allow legitimate students switching from Website -> Android APK or reinstalling APK up to 6 times / 30 days,
      // while still blocking rapid account-sharing rings and enforcing strictly 1 active device at any moment.
      const thirtyDaysAgoIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const { count: recentRegistrations } = await supabaseAdmin
        .from('devices')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', req.user!.id)
        .gte('registered_at', thirtyDaysAgoIso);

      if ((recentRegistrations ?? 0) >= MAX_SELF_DEVICE_SWITCHES_PER_30D) {
        await recordSecurityEvent({
          userId: req.user!.id,
          eventType: 'DEVICE_SWITCH_LIMIT_REACHED',
          severity: 'MEDIUM',
          description: `Student reached 30-day self-service device transfer limit (${recentRegistrations} devices).`,
          ipAddress: req.ip,
        });
        return next(
          Errors.conflict(
            `Device transfer limit reached (${MAX_SELF_DEVICE_SWITCHES_PER_30D} devices in 30 days). Message Admin in Chats to reset your device.`
          )
        );
      }

      // Immediately deactivate previous device so strictly one device remains active
      const { error: revokeErr } = await supabaseAdmin
        .from('devices')
        .update({
          is_active: false,
          revoked_at: new Date().toISOString(),
          revoked_by: req.user!.id,
          revoked_reason: `Transferred to ${req.body.deviceLabel}`,
        })
        .eq('user_id', req.user!.id)
        .eq('is_active', true);

      if (revokeErr) {
        return next(new Error(`Failed to transfer device binding: ${revokeErr.message}`));
      }
    }

    const rawToken = generateRandomDeviceToken();
    const tokenHash = hmacDeviceToken(rawToken);
    const uaSummary = String(req.headers['user-agent'] || 'Unknown Browser').slice(0, 180);

    const { data: device, error } = await supabaseAdmin
      .from('devices')
      .insert({
        user_id: req.user!.id,
        device_token_hash: tokenHash,
        device_label: req.body.deviceLabel,
        user_agent_summary: uaSummary,
        ip_hash: sha256Hex(req.ip || '0.0.0.0'),
        is_active: true,
      })
      .select('id, device_label, registered_at')
      .single();

    if (error || !device) {
      return next(Errors.conflict('Unable to register device right now. Please try again.'));
    }

    res.cookie(DEVICE_COOKIE_NAME, rawToken, {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
      maxAge: 365 * 24 * 60 * 60 * 1000,
      path: '/',
    });

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: existingActive ? 'DEVICE_TRANSFERRED' : 'DEVICE_REGISTERED',
      entityType: 'DEVICE',
      entityId: device.id,
      metadata: existingActive ? { previousDeviceId: existingActive.id } : undefined,
      ipAddress: req.ip,
    });

    return sendSuccess(res, { device, deviceToken: rawToken }, 'Device registered successfully', 201);
  } catch (err) {
    return next(err);
  }
});
