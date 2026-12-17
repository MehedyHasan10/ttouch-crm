import { z } from 'zod';
import { cleanLine, cleanText, asciiDigits } from '../utils/strings';
import { normalizePhone } from '../utils/phone';
import { parseMoney, type Decimal } from '../utils/money';
import { parseDate } from '../utils/date';

/**
 * Field primitives shared by JSON APIs and spreadsheet imports. Every
 * primitive accepts loosely-typed input (strings, numbers, null) and produces
 * a normalized value, so the same rules apply to manual entry and uploads.
 */

const isBlank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

export const text = (max: number, label: string) =>
  z.preprocess((v) => cleanLine(v), z.string().max(max, `${label} must be at most ${max} characters`));

export const longText = (max: number, label: string) =>
  z.preprocess((v) => cleanText(v), z.string().max(max, `${label} must be at most ${max} characters`));

export const requiredText = (max: number, label: string) =>
  z.preprocess(
    (v) => cleanLine(v),
    z.string().min(1, `${label} is required`).max(max, `${label} must be at most ${max} characters`),
  );

export const phoneOptional = (label = 'Phone No') =>
  z.unknown().transform((v, ctx): string | undefined => {
    if (isBlank(v)) return undefined;
    const phone = normalizePhone(v);
    if (!phone) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be a valid Bangladeshi mobile number (01XXXXXXXXX)` });
      return z.NEVER;
    }
    return phone;
  });

export const phoneRequired = (label = 'Phone No') =>
  z.unknown().transform((v, ctx): string => {
    if (isBlank(v)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} is required` });
      return z.NEVER;
    }
    const phone = normalizePhone(v);
    if (!phone) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be a valid Bangladeshi mobile number (01XXXXXXXXX)` });
      return z.NEVER;
    }
    return phone;
  });

export const moneyOptional = (label: string) =>
  z.unknown().transform((v, ctx): Decimal | undefined => {
    try {
      return parseMoney(v, label) ?? undefined;
    } catch (e) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: (e as Error).message });
      return z.NEVER;
    }
  });

export const moneyRequired = (label: string) =>
  z.unknown().transform((v, ctx): Decimal => {
    try {
      const amount = parseMoney(v, label);
      if (amount === null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} is required` });
        return z.NEVER;
      }
      return amount;
    } catch (e) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: (e as Error).message });
      return z.NEVER;
    }
  });

export const dateRequired = (label = 'Date') =>
  z.unknown().transform((v, ctx): Date => {
    if (isBlank(v)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} is required` });
      return z.NEVER;
    }
    const date = parseDate(v);
    if (!date) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be a valid date (YYYY-MM-DD or DD/MM/YYYY)` });
      return z.NEVER;
    }
    return date;
  });

export const dateOptional = (label = 'Date') =>
  z.unknown().transform((v, ctx): Date | undefined => {
    if (isBlank(v)) return undefined;
    const date = parseDate(v);
    if (!date) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be a valid date (YYYY-MM-DD or DD/MM/YYYY)` });
      return z.NEVER;
    }
    return date;
  });

export const quantityRequired = (label = 'Quantity') =>
  z.unknown().transform((v, ctx): number => {
    const raw = isBlank(v) ? '' : asciiDigits(String(v)).trim().replace(/,/g, '');
    if (!raw) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} is required` });
      return z.NEVER;
    }
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 100000) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be a whole number between 1 and 100,000` });
      return z.NEVER;
    }
    return n;
  });

const ISD_OSD_ALIASES: Record<string, 'ISD' | 'OSD'> = {
  isd: 'ISD',
  insidedhaka: 'ISD',
  inside: 'ISD',
  osd: 'OSD',
  outsidedhaka: 'OSD',
  outside: 'OSD',
};

/** ISD (inside Dhaka) / OSD (outside Dhaka). Blank → null. */
export const isdOsdOptional = () =>
  z.unknown().transform((v, ctx): 'ISD' | 'OSD' | null | undefined => {
    if (v === undefined) return undefined;
    if (isBlank(v)) return null;
    const key = String(v).toLowerCase().replace(/[^a-z]/g, '');
    const value = ISD_OSD_ALIASES[key];
    if (!value) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'ISD/OSD must be ISD or OSD' });
      return z.NEVER;
    }
    return value;
  });

const CUSTOMER_ID_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;

/** Customer IDs are stored upper-case. Blank → undefined (auto-generate / not provided). */
export const customerIdOptional = () =>
  z.unknown().transform((v, ctx): string | undefined => {
    if (isBlank(v)) return undefined;
    const id = cleanLine(v).toUpperCase().replace(/\s+/g, '');
    if (!CUSTOMER_ID_PATTERN.test(id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Customer ID may contain only letters, numbers, "-" or "_" (2–40 characters)',
      });
      return z.NEVER;
    }
    return id;
  });

export const invoiceRequired = () =>
  z.preprocess(
    (v) => cleanLine(v).replace(/\.0+$/, ''),
    z.string().min(1, 'Invoice is required').max(64, 'Invoice must be at most 64 characters'),
  );

export const invoiceOptional = () =>
  z.preprocess(
    (v) => (isBlank(v) ? undefined : cleanLine(v).replace(/\.0+$/, '')),
    z.string().max(64, 'Invoice must be at most 64 characters').optional(),
  );

export const ISSUE_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
export const ISSUE_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

const enumLoose = <T extends readonly [string, ...string[]]>(values: T, label: string) =>
  z.unknown().transform((v, ctx): T[number] | undefined => {
    if (isBlank(v)) return undefined;
    const key = String(v).trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (!(values as readonly string[]).includes(key)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be one of: ${values.join(', ')}` });
      return z.NEVER;
    }
    return key as T[number];
  });

export const issueStatusOptional = () => enumLoose(ISSUE_STATUSES, 'Status');
export const issuePriorityOptional = () => enumLoose(ISSUE_PRIORITIES, 'Priority');

export const idParam = z.object({ id: z.string().min(1).max(64) });

export const idList = z.object({
  ids: z.array(z.string().min(1).max(64)).min(1, 'Select at least one record').max(1000, 'At most 1,000 records at a time'),
});
