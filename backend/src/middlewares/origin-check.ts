import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { forbidden } from '../utils/http-error';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated requests: state-changing requests that
 * carry an Origin header must come from an allowed frontend origin.
 * (Cookies are also SameSite=Lax.)
 */
export function originCheck(req: Request, _res: Response, next: NextFunction) {
  if (SAFE.has(req.method)) return next();
  const origin = req.get('origin');
  if (origin && !env.corsOrigins.includes(origin.replace(/\/$/, ''))) return next(forbidden('Request origin is not allowed'));
  next();
}
