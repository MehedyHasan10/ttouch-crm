import { z } from 'zod';

const MAX_BODY = 4096;

/** One saved message template. `id` is absent when the row was just added in Settings. */
export const whatsappTemplateSchema = z.object({
  id: z
    .string()
    .trim()
    .max(50)
    .regex(/^[a-z0-9][a-z0-9-]*$/i, 'Template id may only contain letters, numbers and "-"')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  name: z.string().trim().min(2, 'Template name must be at least 2 characters').max(60),
  body: z.string().min(1, 'The message cannot be empty').max(MAX_BODY, `The message must be at most ${MAX_BODY} characters`),
  /** Meta-approved template name, required only to message outside the 24-hour window. */
  metaName: z
    .string()
    .trim()
    .max(60)
    .regex(/^[a-z0-9_]*$/, 'A Meta template name may only contain lowercase letters, numbers and "_"')
    .optional(),
  isDefault: z.boolean().optional(),
});

export const whatsappUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  provider: z.enum(['link', 'cloud']).optional(),
  countryCode: z
    .string()
    .trim()
    .regex(/^\d{1,4}$/, 'Country code must be 1–4 digits, e.g. 880')
    .optional(),
  apiVersion: z
    .string()
    .trim()
    .regex(/^v\d+\.\d+$/, 'Graph API version looks like v21.0')
    .optional(),
  phoneNumberId: z
    .string()
    .trim()
    .max(40)
    .regex(/^\d*$/, 'The phone number ID is the numeric ID from Meta')
    .optional(),
  accessToken: z
    .string()
    .trim()
    .max(1000)
    .regex(/^[!-~]+$/, 'The access token contains invalid characters')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  clearAccessToken: z.boolean().optional(),
  templates: z.array(whatsappTemplateSchema).max(50, 'At most 50 templates').optional(),
});
export type WhatsAppUpdateInput = z.infer<typeof whatsappUpdateSchema>;

export const whatsappSendSchema = z.object({
  templateId: z.string().trim().max(50).optional(),
  /** The edited message. When absent the template body is used as saved. */
  body: z.string().max(MAX_BODY, `The message must be at most ${MAX_BODY} characters`).optional(),
});
export type WhatsAppSendInput = z.infer<typeof whatsappSendSchema>;

export const whatsappTestSchema = z.object({
  phone: z.string().trim().min(1, 'Enter a phone number to test with').max(30),
  body: z.string().max(MAX_BODY).optional(),
});
export type WhatsAppTestInput = z.infer<typeof whatsappTestSchema>;
