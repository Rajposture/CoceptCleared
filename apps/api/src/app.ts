import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { generalRateLimiter } from './middleware/rateLimit';
import { requestLogger } from './middleware/requestLogger';
import { errorHandler } from './middleware/errorHandler';
import { apiV1Router } from './routes';

export function createApp() {
  const app = express();

  // Production custom domains, legacy Vercel preview/prod URL, local testing, and Capacitor APK origins
  const configuredOrigins = Array.from(
    new Set(
      [
        'https://conceptcleared.site',
        'https://www.conceptcleared.site',
        'https://api.conceptcleared.site',
        'https://conceptcleared.vercel.app',
        'http://localhost:3000',
        'http://127.0.0.1:3000',
        'capacitor://localhost',
        'https://localhost',
        'http://localhost',
        ...env.FRONTEND_URL.split(','),
        ...(env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(',') : []),
      ]
        .map((o) => o.trim().replace(/\/+$/, ''))
        .filter(Boolean)
    )
  );

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })
  );
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    next();
  });
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow server-to-server / native mobile requests with no Origin header or whitelisted web/Capacitor origins
        if (!origin || configuredOrigins.includes(origin.replace(/\/+$/, ''))) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Device-Token',
        'X-Job-Secret',
        'X-ConceptCleared-Secret',
        'If-None-Match',
      ],
    })
  );
  app.use('/api/v1/payments/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));
  app.use(cookieParser());
  app.use(generalRateLimiter);
  app.use(requestLogger);

  app.use('/api/v1', apiV1Router);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'API route not found' },
    });
  });

  app.use(errorHandler);
  return app;
}
