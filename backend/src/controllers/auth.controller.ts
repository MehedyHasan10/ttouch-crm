import type { Request, Response } from 'express';
import { COOKIE_NAMES } from '../config/constants';
import * as auth from '../services/auth.service';
import { changePasswordSchema, loginSchema, profileUpdateSchema } from '../validators/admin.validator';
import { clearAuthCookies, setAuthCookies } from '../utils/cookies';
import { clientIp } from '../middlewares/authenticate';
import { getSettings } from '../services/settings.service';
import { isWhatsAppConfigured } from '../services/whatsapp.service';

const meta = (req: Request) => ({ ip: clientIp(req), userAgent: req.get('user-agent') ?? '' });

export async function login(req: Request, res: Response) {
  const input = loginSchema.parse(req.body);
  const { user, tokens } = await auth.login(input, meta(req));
  setAuthCookies(res, tokens);
  res.json({ data: auth.publicUser(user), message: `Welcome back, ${user.name}` });
}

export async function refresh(req: Request, res: Response) {
  try {
    const { user, tokens } = await auth.refresh(req.cookies?.[COOKIE_NAMES.refresh] ?? '', meta(req));
    setAuthCookies(res, tokens);
    res.json({ data: auth.publicUser(user) });
  } catch (e) {
    clearAuthCookies(res);
    throw e;
  }
}

export async function logout(req: Request, res: Response) {
  await auth.logout(req.cookies?.[COOKIE_NAMES.refresh], req.user?.sessionId, req.actor ?? null);
  clearAuthCookies(res);
  res.json({ message: 'Signed out' });
}

export async function me(req: Request, res: Response) {
  const [settings, whatsappEnabled] = await Promise.all([getSettings(), isWhatsAppConfigured()]);
  res.json({ data: { ...auth.publicUser(req.user!), organizationName: settings.organizationName, whatsappEnabled } });
}

export async function updateMe(req: Request, res: Response) {
  const { name } = profileUpdateSchema.parse(req.body);
  await auth.updateProfile(req.user!.id, name, req.actor!);
  res.json({ data: { ...auth.publicUser(req.user!), name }, message: 'Profile updated' });
}

export async function changePassword(req: Request, res: Response) {
  const input = changePasswordSchema.parse(req.body);
  await auth.changePassword(req.user!.id, req.user!.sessionId, input.currentPassword, input.newPassword, req.actor!);
  res.json({ message: 'Password changed. Other devices have been signed out.' });
}

export async function sessions(req: Request, res: Response) {
  res.json({ data: await auth.listSessions(req.user!.id, req.user!.sessionId) });
}

export async function revokeOtherSessions(req: Request, res: Response) {
  const count = await auth.revokeOtherSessions(req.user!.id, req.user!.sessionId);
  res.json({ message: count ? `Signed out of ${count} other session(s)` : 'No other active sessions' });
}
