import { asciiDigits } from './strings';

const BD_MOBILE = /^01[3-9]\d{8}$/;

/**
 * Normalizes a Bangladeshi mobile number to the 11-digit local format (01XXXXXXXXX).
 * Accepts 01XXXXXXXXX, +8801XXXXXXXXX, 8801XXXXXXXXX, 008801XXXXXXXXX and
 * 1XXXXXXXXX (spreadsheets often drop the leading zero), with spaces, dashes,
 * dots or parentheses, in ASCII or Bengali digits.
 * Returns null when the value is not a valid Bangladeshi mobile number.
 */
export function normalizePhone(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  let digits = asciiDigits(String(value)).trim();
  if (!digits) return null;
  // Spreadsheet numeric cells can arrive as "1712345678.0".
  digits = digits.replace(/\.0+$/, '');
  const hasPlus = digits.startsWith('+');
  digits = digits.replace(/[\s().\-+]/g, '');
  if (!/^\d+$/.test(digits)) return null;

  if (digits.startsWith('00880')) digits = digits.slice(5);
  else if (digits.startsWith('880')) digits = digits.slice(3);
  else if (hasPlus) return null; // A non-Bangladeshi international number.

  if (digits.length === 10 && digits.startsWith('1')) digits = `0${digits}`;
  return BD_MOBILE.test(digits) ? digits : null;
}

export function isValidPhone(value: unknown): boolean {
  return normalizePhone(value) !== null;
}

/**
 * Converts a search query that looks like (part of) a phone number into the
 * stored local format so "+88017123" matches "017123...". Returns null for
 * queries that are not phone-like.
 */
export function phoneSearchFragment(query: string): string | null {
  const raw = asciiDigits(query).trim();
  if (!/^\+?[\d\s\-().]{3,}$/.test(raw)) return null;
  let digits = raw.replace(/\D/g, '');
  // Country code removed → restore the local trunk prefix "0".
  if (digits.startsWith('00880')) digits = `0${digits.slice(5)}`;
  else if (digits.startsWith('880')) digits = `0${digits.slice(3)}`;
  return digits.length >= 3 ? digits : null;
}
