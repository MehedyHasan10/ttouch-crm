import { z } from 'zod';
import { ALL_PERMISSIONS } from '../config/permissions';

const password = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(72, 'Password must be at most 72 characters')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password must contain letters and numbers');

export const loginSchema = z.object({
  login: z.string().trim().min(1, 'Email or username is required').max(254),
  password: z.string().min(1, 'Password is required').max(200),
  remember: z.boolean().default(false),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(200),
  newPassword: password,
});

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
});

const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,40}$/, 'Username: 3–40 letters, numbers, ".", "_" or "-"');

export const userCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
  username: username.optional().or(z.literal('').transform(() => undefined)),
  roleId: z.string().min(1, 'Select a role'),
  password,
  isActive: z.boolean().default(true),
});

export const userUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
    username: username.nullable().or(z.literal('').transform(() => null)),
    roleId: z.string().min(1),
    isActive: z.boolean(),
  })
  .partial();

export const resetPasswordSchema = z.object({ password });

export const roleSchema = z.object({
  name: z.string().trim().min(2, 'Role name must be at least 2 characters').max(60),
  description: z.string().trim().max(300).default(''),
  permissions: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])).max(ALL_PERMISSIONS.length),
});

export const settingsUpdateSchema = z
  .object({
    organizationName: z.string().trim().min(2).max(100),
    customerIdPrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z][A-Z0-9-]{0,9}$/, 'Prefix must start with a letter and contain up to 10 letters, numbers or "-"'),
    customerIdStart: z.coerce.number().int().min(1).max(899999999),
  })
  .partial();
export type SettingsUpdateInput = z.infer<typeof settingsUpdateSchema>;

export const deliveryLensUpdateSchema = z.object({
  url: z
    .string()
    .trim()
    .max(500)
    .url('Enter a valid URL')
    .refine((v) => v.startsWith('https://'), 'The API URL must start with https://')
    .optional(),
  token: z
    .string()
    .trim()
    .max(500)
    .regex(/^[!-~]+$/, 'The token contains invalid characters')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  clearToken: z.boolean().optional(),
});
export type DeliveryLensUpdateInput = z.infer<typeof deliveryLensUpdateSchema>;

export const deliveryLensTestSchema = z.object({
  phone: z.string().trim().min(1, 'Enter a phone number to test with').max(30),
});
