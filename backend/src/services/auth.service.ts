import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'node:crypto';
import type { Role, User } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { LOGIN_LOCK_MINUTES, LOGIN_MAX_ATTEMPTS } from '../config/constants';
import type { ActorContext, AuthUser } from '../types';
import { AppError, badRequest, unauthorized } from '../utils/http-error';
import { writeAudit } from './audit.service';

const JWT_ISSUER = 'centralized-crm';
/** A refresh token rotated within this window may be replayed by a parallel tab without being treated as theft. */
const ROTATION_GRACE_MS = 30_000;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

// Used to equalize timing when the account does not exist.
const DUMMY_HASH = bcrypt.hashSync('timing-equalizer-password', 10);

export function toAuthUser(user: User & { role: Role }, sessionId: string): AuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    username: user.username,
    roleId: user.roleId,
    roleName: user.role.name,
    permissions: user.role.permissions,
    sessionId,
  };
}

export function publicUser(u: AuthUser) {
  const { sessionId: _sessionId, ...rest } = u;
  return rest;
}

function signAccessToken(userId: string, sessionId: string) {
  return jwt.sign({ sid: sessionId }, env.JWT_SECRET, {
    subject: userId,
    issuer: JWT_ISSUER,
    algorithm: 'HS256',
    expiresIn: `${env.ACCESS_TOKEN_TTL_MINUTES}m`,
  });
}

export function verifyAccessToken(token: string): { sub: string; sid: string } {
  const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'], issuer: JWT_ISSUER }) as jwt.JwtPayload;
  if (!payload.sub || typeof payload.sid !== 'string') throw new Error('Malformed token');
  return { sub: payload.sub, sid: payload.sid };
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  persistent: boolean;
  refreshExpiresAt: Date;
}

async function createSession(userId: string, persistent: boolean, meta: { ip: string; userAgent: string }): Promise<{ tokens: IssuedTokens; sessionId: string }> {
  const refreshToken = randomBytes(48).toString('base64url');
  // Non-persistent ("remember me" off) sessions still need a server-side lifetime.
  const ttlMs = (persistent ? env.REFRESH_TOKEN_TTL_DAYS : 1) * 86400000;
  const expiresAt = new Date(Date.now() + ttlMs);
  const session = await prisma.session.create({
    data: { userId, tokenHash: hashToken(refreshToken), persistent, expiresAt, ip: meta.ip, userAgent: meta.userAgent.slice(0, 300) },
  });
  return {
    sessionId: session.id,
    tokens: { accessToken: signAccessToken(userId, session.id), refreshToken, persistent, refreshExpiresAt: expiresAt },
  };
}

export async function login(input: { login: string; password: string; remember: boolean }, meta: { ip: string; userAgent: string }) {
  const login = input.login.toLowerCase();
  const user = await prisma.user.findFirst({ where: { OR: [{ email: login }, { username: login }] }, include: { role: true } });
  if (!user) {
    await bcrypt.compare(input.password, DUMMY_HASH);
    throw unauthorized('Invalid email/username or password');
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
    throw new AppError(423, `Account temporarily locked after repeated failed sign-ins. Try again in ${minutes} minute(s).`, 'ACCOUNT_LOCKED');
  }
  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    const attempts = user.failedLoginAttempts + 1;
    const lock = attempts >= LOGIN_MAX_ATTEMPTS;
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: lock ? 0 : attempts, lockedUntil: lock ? new Date(Date.now() + LOGIN_LOCK_MINUTES * 60000) : null },
    });
    if (lock) {
      await writeAudit(prisma, { userId: user.id, ip: meta.ip, userAgent: meta.userAgent, permissions: [] }, {
        action: 'LOCKED', entity: 'User', entityId: user.id, summary: `Account locked after ${LOGIN_MAX_ATTEMPTS} failed sign-in attempts`,
      });
    }
    throw unauthorized('Invalid email/username or password');
  }
  if (!user.isActive) throw new AppError(403, 'Your account is deactivated. Contact an administrator.', 'ACCOUNT_DISABLED');

  await prisma.user.update({ where: { id: user.id }, data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } });
  const { tokens, sessionId } = await createSession(user.id, input.remember, meta);
  await writeAudit(prisma, { userId: user.id, ip: meta.ip, userAgent: meta.userAgent, permissions: [] }, {
    action: 'LOGIN', entity: 'User', entityId: user.id, summary: `${user.name} signed in`,
  });
  return { user: toAuthUser(user, sessionId), tokens };
}

/**
 * Rotates a refresh token. Presenting an already-rotated token outside the
 * short grace window revokes the session (possible token theft).
 */
export async function refresh(refreshToken: string, meta: { ip: string; userAgent: string }) {
  if (!refreshToken) throw unauthorized('Session expired. Please sign in again.');
  const hash = hashToken(refreshToken);
  const session = await prisma.session.findUnique({ where: { tokenHash: hash }, include: { user: { include: { role: true } } } });

  if (!session) {
    const replayed = await prisma.session.findUnique({ where: { previousTokenHash: hash } });
    if (replayed) {
      const withinGrace = replayed.rotatedAt && Date.now() - replayed.rotatedAt.getTime() < ROTATION_GRACE_MS;
      if (!withinGrace) {
        await prisma.session.delete({ where: { id: replayed.id } }).catch(() => undefined);
        await writeAudit(prisma, { userId: replayed.userId, ip: meta.ip, userAgent: meta.userAgent, permissions: [] }, {
          action: 'SESSION_REVOKED', entity: 'User', entityId: replayed.userId, summary: 'Session revoked: a previously used refresh token was presented',
        });
      }
    }
    throw unauthorized('Session expired. Please sign in again.');
  }
  if (session.expiresAt <= new Date() || !session.user.isActive) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    throw unauthorized('Session expired. Please sign in again.');
  }

  const nextToken = randomBytes(48).toString('base64url');
  // Optimistic rotation: only one concurrent request can swap the hash.
  const rotated = await prisma.session.updateMany({
    where: { id: session.id, tokenHash: hash },
    data: {
      tokenHash: hashToken(nextToken),
      previousTokenHash: hash,
      rotatedAt: new Date(),
      lastUsedAt: new Date(),
      ip: meta.ip,
      ...(session.persistent ? { expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400000) } : {}),
    },
  });
  if (!rotated.count) throw unauthorized('Session expired. Please sign in again.');
  const expiresAt = session.persistent ? new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400000) : session.expiresAt;
  return {
    user: toAuthUser(session.user, session.id),
    tokens: { accessToken: signAccessToken(session.userId, session.id), refreshToken: nextToken, persistent: session.persistent, refreshExpiresAt: expiresAt },
  };
}

export async function logout(refreshToken: string | undefined, sessionId: string | undefined, actor: ActorContext | null) {
  if (sessionId) await prisma.session.deleteMany({ where: { id: sessionId } });
  if (refreshToken) await prisma.session.deleteMany({ where: { tokenHash: hashToken(refreshToken) } });
  if (actor?.userId) {
    await writeAudit(prisma, actor, { action: 'LOGOUT', entity: 'User', entityId: actor.userId, summary: 'Signed out' });
  }
}

/** Loads the user behind a verified access token; returns null for revoked sessions or inactive users. */
export async function loadSessionUser(userId: string, sessionId: string): Promise<AuthUser | null> {
  const session = await prisma.session.findUnique({ where: { id: sessionId }, include: { user: { include: { role: true } } } });
  if (!session || session.userId !== userId || session.expiresAt <= new Date() || !session.user.isActive) return null;
  return toAuthUser(session.user, session.id);
}

export async function changePassword(userId: string, currentSessionId: string, currentPassword: string, newPassword: string, actor: ActorContext) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw badRequest('Current password is incorrect');
  if (await bcrypt.compare(newPassword, user.passwordHash)) throw badRequest('New password must be different from the current password');
  const passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { passwordHash, passwordChangedAt: new Date() } }),
    // Sign out every other device; the current session stays signed in.
    prisma.session.deleteMany({ where: { userId, NOT: { id: currentSessionId } } }),
  ]);
  await writeAudit(prisma, actor, { action: 'PASSWORD_CHANGE', entity: 'User', entityId: userId, summary: 'Changed own password' });
}

export async function updateProfile(userId: string, name: string, actor: ActorContext) {
  const user = await prisma.user.update({ where: { id: userId }, data: { name }, include: { role: true } });
  await writeAudit(prisma, actor, { action: 'UPDATE', entity: 'User', entityId: userId, summary: 'Updated own profile' });
  return user;
}

export async function listSessions(userId: string, currentSessionId: string) {
  const sessions = await prisma.session.findMany({ where: { userId, expiresAt: { gt: new Date() } }, orderBy: { lastUsedAt: 'desc' } });
  return sessions.map((s) => ({
    id: s.id,
    current: s.id === currentSessionId,
    userAgent: s.userAgent,
    ip: s.ip,
    persistent: s.persistent,
    createdAt: s.createdAt.toISOString(),
    lastUsedAt: s.lastUsedAt.toISOString(),
  }));
}

export async function revokeOtherSessions(userId: string, currentSessionId: string) {
  const { count } = await prisma.session.deleteMany({ where: { userId, NOT: { id: currentSessionId } } });
  return count;
}
