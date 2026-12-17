import type { ActorContext, AuthUser } from './index';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      actor?: ActorContext;
    }
  }
}

export {};
