const BENGALI = /[০-৯]/g;

/** Mirrors the server: normalizes Bangladeshi mobile numbers to 01XXXXXXXXX, or returns null. */
export function normalizePhone(value: string | null | undefined): string | null {
  if (!value) return null;
  let digits = value.replace(BENGALI, (d) => String(d.charCodeAt(0) - 0x09e6)).trim();
  const hasPlus = digits.startsWith('+');
  digits = digits.replace(/[\s().\-+]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  if (digits.startsWith('00880')) digits = digits.slice(5);
  else if (digits.startsWith('880')) digits = digits.slice(3);
  else if (hasPlus) return null;
  if (digits.length === 10 && digits.startsWith('1')) digits = `0${digits}`;
  return /^01[3-9]\d{8}$/.test(digits) ? digits : null;
}

export const PHONE_HINT = 'Bangladeshi mobile, e.g. 017XXXXXXXX or +88017XXXXXXXX';
