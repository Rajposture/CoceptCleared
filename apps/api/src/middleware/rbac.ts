import { NextFunction, Request, Response } from 'express';
import { UserRole } from '@jee/shared-types';
import { Errors } from '../utils/errors';
import { recordSecurityEvent } from '../utils/audit';

export function requireRole(...allowedRoles: UserRole[]) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user) {
        return next(Errors.unauthorized());
      }
      if (!allowedRoles.includes(req.user.role)) {
        await recordSecurityEvent({
          userId: req.user.id,
          eventType: 'UNAUTHORIZED_ROLE_ACCESS',
          severity: 'HIGH',
          description: `User with role ${req.user.role} attempted to access ${req.method} ${req.originalUrl}`,
          ipAddress: req.ip,
        });
        return next(Errors.forbidden('Insufficient role privileges'));
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
