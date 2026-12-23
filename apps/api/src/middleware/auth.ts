import { NextFunction, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { Errors } from '../utils/errors';
import { UserRole } from '@jee/shared-types';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION';
  emailVerified: boolean;
  batchId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      deviceId?: string;
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (!token) {
      return next(Errors.unauthorized('Missing Bearer access token'));
    }

    const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !authData?.user) {
      return next(Errors.unauthorized('Invalid or expired session token'));
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, role, status, email_verified, batch_id')
      .eq('id', authData.user.id)
      .single();

    if (profileError || !profile) {
      return next(Errors.unauthorized('User profile not found'));
    }

    if (profile.status === 'SUSPENDED') {
      return next(Errors.forbidden('Your account has been suspended by an administrator.'));
    }

    // Enforce strictly two roles
    if (profile.role !== 'ADMIN' && profile.role !== 'STUDENT') {
      return next(Errors.forbidden('Invalid account role configuration'));
    }

    const isEmailVerified = Boolean(profile.email_verified || authData.user.email_confirmed_at);

    // Keep profiles.email_verified synchronized when verified via Supabase confirmation link
    if (isEmailVerified && !profile.email_verified) {
      void supabaseAdmin
        .from('profiles')
        .update({ email_verified: true })
        .eq('id', profile.id);
    }

    req.user = {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name,
      role: profile.role as UserRole,
      status: profile.status,
      emailVerified: isEmailVerified,
      batchId: profile.batch_id,
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireVerifiedEmail(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) {
    return next(Errors.unauthorized());
  }
  if (!req.user.emailVerified) {
    return next(Errors.forbidden('Email verification is required before accessing protected study material.'));
  }
  return next();
}
