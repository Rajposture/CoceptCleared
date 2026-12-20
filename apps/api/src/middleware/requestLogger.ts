import pino from 'pino';
import { NextFunction, Request, Response } from 'express';

export const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-device-token"]',
      'req.body.password',
      'req.body.newPassword',
      'req.body.userPassword',
      'req.body.idToken',
      'req.body.googleAccessToken',
      'req.body.refreshToken',
      'req.body.accessToken',
    ],
    censor: '[REDACTED]',
  },
});

function sanitizeLoggedUrl(originalUrl: string): string {
  // Never leak JWTs or secrets passed in query params (e.g., SSE /chat/stream?token=...)
  return originalUrl.replace(/([?&](?:token|access_token|secret|key)=)[^&]*/gi, '$1[REDACTED]');
}

export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const start = Date.now();
  res.on('finish', () => {
    logger.info({
      method: req.method,
      path: sanitizeLoggedUrl(req.originalUrl),
      statusCode: res.statusCode,
      durationMs: Date.now() - start,
    });
  });
  next();
}
