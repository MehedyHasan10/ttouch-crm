import type { NextFunction, Request, Response } from 'express';
import { hasPermission } from '../config/permissions';
import { forbidden, unauthorized } from '../utils/http-error';

/** Allows the request when the user holds at least one of the given permissions. */
export const requirePermission =
  (...permissions: string[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (permissions.some((p) => hasPermission(req.user!.permissions, p))) return next();
    next(forbidden());
  };
