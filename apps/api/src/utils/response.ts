import { Response } from 'express';
import { PaginationMeta } from '@jee/shared-types';

export function sendSuccess<T>(res: Response, data: T, message?: string, statusCode = 200, meta?: PaginationMeta) {
  return res.status(statusCode).json({
    success: true,
    data,
    ...(message ? { message } : {}),
    ...(meta ? { meta } : {}),
  });
}
