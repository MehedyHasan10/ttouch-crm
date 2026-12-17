import { Router } from 'express';
import { authenticate, optionalAuthenticate } from '../middlewares/authenticate';
import { loginLimiter } from '../middlewares/rate-limit';
import * as auth from '../controllers/auth.controller';

/** Public endpoints (login/refresh/logout) followed by authenticated account endpoints. */
export const authRoutes = Router();

authRoutes.post('/login', loginLimiter, auth.login);
authRoutes.post('/refresh', loginLimiter, auth.refresh);
// Logout also works with an expired access token.
authRoutes.post('/logout', optionalAuthenticate, auth.logout);

authRoutes.get('/me', authenticate, auth.me);
authRoutes.patch('/me', authenticate, auth.updateMe);
authRoutes.post('/change-password', authenticate, auth.changePassword);
authRoutes.get('/sessions', authenticate, auth.sessions);
authRoutes.delete('/sessions', authenticate, auth.revokeOtherSessions);
