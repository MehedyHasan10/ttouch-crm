import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { COOKIE_NAMES } from '../config/constants';
import { loadSessionUser, verifyAccessToken } from '../services/auth.service';
import { AppError, unauthorized } from '../utils/http-error';

export function clientIp(req: Request): string {
  return (req.ip ?? '').replace(/^::ffff:/, '');
}

/** Verifies the access token (cookie or Bearer header) and loads the live session and permissions. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.get('authorization');
  const token = (header?.startsWith('Bearer ') ? header.slice(7) : undefined) ?? req.cookies?.[COOKIE_NAMES.access];
  if (!token) return next(unauthorized());
  let claims: { sub: string; sid: string };
  try {
    claims = verifyAccessToken(token);
  } catch (e) {
    return next(
      e instanceof jwt.TokenExpiredError
        ? new AppError(401, 'Your session has expired', 'TOKEN_EXPIRED')
        : unauthorized('Invalid session. Please sign in again.'),
    );
  }
  const user = await loadSessionUser(claims.sub, claims.sid);
  if (!user) return next(new AppError(401, 'Your session has ended. Please sign in again.', 'SESSION_REVOKED'));
  req.user = user;
  req.actor = { userId: user.id, ip: clientIp(req), userAgent: req.get('user-agent') ?? '', permissions: user.permissions };
  next();
}

/** Like `authenticate`, but continues anonymously when there is no valid session. */
export function optionalAuthenticate(req: Request, res: Response, next: NextFunction) {
  return authenticate(req, res, () => next());
}
