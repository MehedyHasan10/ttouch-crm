import type { CookieOptions, Response } from 'express';
import { env } from '../config/env';
import { COOKIE_NAMES } from '../config/constants';
import type { IssuedTokens } from '../services/auth.service';

const base: CookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: env.COOKIE_SECURE,
};

/** The refresh cookie is only sent to the auth endpoints. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export function setAuthCookies(res: Response, tokens: IssuedTokens) {
  res.cookie(COOKIE_NAMES.access, tokens.accessToken, { ...base, path: '/', maxAge: env.ACCESS_TOKEN_TTL_MINUTES * 60000 });
  res.cookie(COOKIE_NAMES.refresh, tokens.refreshToken, {
    ...base,
    path: REFRESH_COOKIE_PATH,
    // Without "remember me" the refresh cookie lasts for the browser session only.
    ...(tokens.persistent ? { expires: tokens.refreshExpiresAt } : {}),
  });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(COOKIE_NAMES.access, { ...base, path: '/' });
  res.clearCookie(COOKIE_NAMES.refresh, { ...base, path: REFRESH_COOKIE_PATH });
}
