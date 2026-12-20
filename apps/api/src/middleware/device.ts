import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { hmacDeviceToken } from '../utils/crypto';
import { Errors } from '../utils/errors';
import { recordSecurityEvent } from '../utils/audit';

export const DEVICE_COOKIE_NAME = 'cc_device_token';

// Enforces one-device application policy for protected student resources
export async function enforceSingleDevice(req: Request, _res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(Errors.unauthorized());
    }
    if (req.user.role === 'ADMIN') {
      return next();
    }

    const rawCookieToken = req.cookies?.[DEVICE_COOKIE_NAME] || req.headers['x-device-token'];
    if (!rawCookieToken || typeof rawCookieToken !== 'string') {
      return next(
        Errors.forbidden(
          'Device registration required. Please register this browser as your authorized study device.'
        )
      );
    }

    const tokenHash = hmacDeviceToken(rawCookieToken);
    const { data: activeDevice } = await supabaseAdmin
      .from('devices')
      .select('id, device_token_hash, is_active')
      .eq('user_id', req.user.id)
      .eq('is_active', true)
      .maybeSingle();

    if (!activeDevice) {
      return next(
        Errors.forbidden('No active device registered on your account. Please register this device first.')
      );
    }

    const expectedBuf = Buffer.from(activeDevice.device_token_hash, 'utf8');
    const actualBuf = Buffer.from(tokenHash, 'utf8');
    const tokensMatch =
      expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!tokensMatch) {
      await recordSecurityEvent({
        userId: req.user.id,
        eventType: 'DEVICE_MISMATCH_BLOCKED',
        severity: 'MEDIUM',
        description: 'Student attempted protected resource access from an unrecognized device.',
        ipAddress: req.ip,
      });
      return next(
        Errors.forbidden(
          'Access denied: your account is locked to another registered device. Contact Admin if you changed devices.'
        )
      );
    }

    await supabaseAdmin
      .from('devices')
      .update({ last_seen_at: new Date().toISOString() })
      .eq('id', activeDevice.id);

    req.deviceId = activeDevice.id;
    return next();
  } catch (err) {
    return next(err);
  }
}
