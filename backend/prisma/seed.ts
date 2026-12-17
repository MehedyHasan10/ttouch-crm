/**
 * Initial setup: default roles, default settings and the first Super Admin.
 * Safe to run repeatedly — existing roles, settings and passwords are never overwritten.
 * No sample business data is created.
 */
import 'dotenv/config';
import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';
import { DEFAULT_ROLES, WILDCARD } from '../src/config/permissions';
import { DEFAULT_SETTINGS, SETTING_KEYS } from '../src/config/constants';

const prisma = new PrismaClient();

async function main() {
  for (const role of DEFAULT_ROLES) {
    await prisma.role.upsert({
      where: { name: role.name },
      // The protected Super Admin role always keeps full access; other roles keep admin customizations.
      update: role.isSystem ? { permissions: [WILDCARD], isSystem: true } : {},
      create: role,
    });
  }

  const defaults: [string, string | number][] = [
    [SETTING_KEYS.organizationName, DEFAULT_SETTINGS.organizationName],
    [SETTING_KEYS.customerIdPrefix, DEFAULT_SETTINGS.customerIdPrefix],
    [SETTING_KEYS.customerIdStart, DEFAULT_SETTINGS.customerIdStart],
  ];
  for (const [key, value] of defaults) {
    await prisma.setting.upsert({ where: { key }, update: {}, create: { key, value } });
  }

  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? '';
  const name = process.env.SEED_ADMIN_NAME?.trim() || 'CRM Administrator';
  const username = process.env.SEED_ADMIN_USERNAME?.trim().toLowerCase() || null;
  if (!email || password.length < 10 || password.startsWith('REPLACE_') || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new Error('Set SEED_ADMIN_EMAIL and a strong SEED_ADMIN_PASSWORD (10+ characters with letters and numbers) in backend/.env');
  }
  const superAdmin = await prisma.role.findUniqueOrThrow({ where: { name: 'Super Admin' } });
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Administrator ${email} already exists — password left unchanged.`);
  } else {
    const rounds = Number(process.env.BCRYPT_ROUNDS) || 12;
    await prisma.user.create({
      data: { email, name, username, roleId: superAdmin.id, passwordHash: await bcrypt.hash(password, rounds) },
    });
    console.log(`Created Super Admin ${email}${username ? ` (username: ${username})` : ''}.`);
  }
  console.log('Seed complete: roles and settings are ready.');
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
