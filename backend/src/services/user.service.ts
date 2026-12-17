import bcrypt from 'bcrypt';
import type { z } from 'zod';
import { Prisma, type Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { PERMISSION_GROUPS, WILDCARD } from '../config/permissions';
import type { ActorContext } from '../types';
import type { roleSchema, userCreateSchema, userUpdateSchema } from '../validators/admin.validator';
import { AppError, badRequest, conflict, forbidden, notFound } from '../utils/http-error';
import { diffFields, writeAudit } from './audit.service';

const userSelect = {
  id: true,
  name: true,
  email: true,
  username: true,
  isActive: true,
  roleId: true,
  role: { select: { id: true, name: true } },
  lastLoginAt: true,
  lockedUntil: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

/** An actor may only grant permissions they hold themselves (Super Admin holds all). */
function assertCanGrant(actor: ActorContext, role: Pick<Role, 'permissions'>) {
  if (actor.permissions.includes(WILDCARD)) return;
  if (role.permissions.includes(WILDCARD) || role.permissions.some((p) => !actor.permissions.includes(p))) {
    throw forbidden('You cannot assign a role with more privileges than your own');
  }
}

async function activeSuperAdminCount(excludeUserId?: string) {
  return prisma.user.count({
    where: { isActive: true, role: { permissions: { has: WILDCARD } }, ...(excludeUserId ? { NOT: { id: excludeUserId } } : {}) },
  });
}

function uniqueViolation(e: unknown): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
    const target = String((e.meta?.target as string[] | undefined)?.join(',') ?? '');
    throw conflict(target.includes('username') ? 'Username is already in use' : 'Email is already in use');
  }
  throw e;
}

export async function listUsers() {
  const users = await prisma.user.findMany({ select: userSelect, orderBy: [{ isActive: 'desc' }, { name: 'asc' }] });
  return users.map((u) => ({ ...u, isLocked: Boolean(u.lockedUntil && u.lockedUntil > new Date()) }));
}

/** Minimal list for assignee pickers. */
export async function listAssignableUsers() {
  return prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
}

export async function createUser(input: z.infer<typeof userCreateSchema>, actor: ActorContext) {
  const role = await prisma.role.findUnique({ where: { id: input.roleId } });
  if (!role) throw badRequest('Selected role does not exist');
  assertCanGrant(actor, role);
  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
  const user = await prisma.user
    .create({
      data: { name: input.name, email: input.email, username: input.username ?? null, roleId: role.id, isActive: input.isActive, passwordHash },
      select: userSelect,
    })
    .catch(uniqueViolation);
  await writeAudit(prisma, actor, { action: 'CREATE', entity: 'User', entityId: user.id, summary: `Created user ${user.email} with role ${role.name}` });
  return user;
}

export async function updateUser(id: string, input: z.infer<typeof userUpdateSchema>, actor: ActorContext) {
  const existing = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!existing) throw notFound('User not found');
  assertCanGrant(actor, existing.role);
  if (id === actor.userId && (input.roleId !== undefined && input.roleId !== existing.roleId)) throw badRequest('You cannot change your own role');
  if (id === actor.userId && input.isActive === false) throw badRequest('You cannot deactivate your own account');

  let role = existing.role;
  if (input.roleId && input.roleId !== existing.roleId) {
    const next = await prisma.role.findUnique({ where: { id: input.roleId } });
    if (!next) throw badRequest('Selected role does not exist');
    assertCanGrant(actor, next);
    role = next;
  }
  const losingSuperAdmin =
    existing.role.permissions.includes(WILDCARD) && existing.isActive && (input.isActive === false || !role.permissions.includes(WILDCARD));
  if (losingSuperAdmin && (await activeSuperAdminCount(id)) === 0) {
    throw badRequest('At least one active Super Admin must remain');
  }

  const updated = await prisma.user
    .update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.username !== undefined ? { username: input.username } : {}),
        ...(input.roleId !== undefined ? { roleId: role.id } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.isActive === true ? { lockedUntil: null, failedLoginAttempts: 0 } : {}),
      },
      select: userSelect,
    })
    .catch(uniqueViolation);
  if (input.isActive === false || (input.roleId && input.roleId !== existing.roleId)) {
    await prisma.session.deleteMany({ where: { userId: id } });
  }
  await writeAudit(prisma, actor, {
    action: 'UPDATE',
    entity: 'User',
    entityId: id,
    summary: `Updated user ${updated.email}`,
    changes: diffFields(existing as unknown as Record<string, unknown>, { ...updated, roleId: updated.roleId } as unknown as Record<string, unknown>, [
      'name', 'email', 'username', 'roleId', 'isActive',
    ]),
  });
  return updated;
}

export async function resetUserPassword(id: string, password: string, actor: ActorContext) {
  const existing = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!existing) throw notFound('User not found');
  assertCanGrant(actor, existing.role);
  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
  await prisma.$transaction([
    prisma.user.update({ where: { id }, data: { passwordHash, passwordChangedAt: new Date(), lockedUntil: null, failedLoginAttempts: 0 } }),
    prisma.session.deleteMany({ where: { userId: id } }),
  ]);
  await writeAudit(prisma, actor, { action: 'PASSWORD_RESET', entity: 'User', entityId: id, summary: `Reset password for ${existing.email}` });
}

/* ───────────────────────── Roles ───────────────────────── */

export function permissionCatalog() {
  return PERMISSION_GROUPS;
}

export async function listRoles() {
  const roles = await prisma.role.findMany({ include: { _count: { select: { users: true } } }, orderBy: [{ isSystem: 'desc' }, { name: 'asc' }] });
  return roles.map(({ _count, ...r }) => ({ ...r, userCount: _count.users }));
}

export async function createRole(input: z.infer<typeof roleSchema>, actor: ActorContext) {
  assertCanGrant(actor, input);
  const role = await prisma.role.create({ data: input }).catch((e) => {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('A role with this name already exists');
    throw e;
  });
  await writeAudit(prisma, actor, { action: 'CREATE', entity: 'Role', entityId: role.id, summary: `Created role ${role.name}`, changes: { permissions: role.permissions } });
  return role;
}

export async function updateRole(id: string, input: z.infer<typeof roleSchema>, actor: ActorContext) {
  const existing = await prisma.role.findUnique({ where: { id } });
  if (!existing) throw notFound('Role not found');
  if (existing.isSystem) throw new AppError(400, 'The Super Admin role is protected and cannot be changed', 'PROTECTED_ROLE');
  assertCanGrant(actor, existing);
  assertCanGrant(actor, input);
  const role = await prisma.role.update({ where: { id }, data: input }).catch((e) => {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('A role with this name already exists');
    throw e;
  });
  await writeAudit(prisma, actor, {
    action: 'UPDATE',
    entity: 'Role',
    entityId: id,
    summary: `Updated role ${role.name}`,
    changes: diffFields(existing as unknown as Record<string, unknown>, role as unknown as Record<string, unknown>, ['name', 'description', 'permissions']),
  });
  return role;
}

export async function deleteRole(id: string, actor: ActorContext) {
  const existing = await prisma.role.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
  if (!existing) throw notFound('Role not found');
  if (existing.isSystem) throw new AppError(400, 'The Super Admin role is protected and cannot be deleted', 'PROTECTED_ROLE');
  if (existing._count.users) throw conflict(`Role is assigned to ${existing._count.users} user(s). Reassign them first.`);
  await prisma.role.delete({ where: { id } });
  await writeAudit(prisma, actor, { action: 'DELETE', entity: 'Role', entityId: id, summary: `Deleted role ${existing.name}` });
}
