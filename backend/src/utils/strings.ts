const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const BENGALI_DIGITS = /[০-৯]/g;

/** Trims, strips control characters and collapses runs of spaces. Newlines are kept. */
export function cleanText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(CONTROL_CHARS, '')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}

/** Single-line variant: also replaces newlines with spaces. */
export function cleanLine(value: unknown): string {
  return cleanText(value).replace(/\s*\n\s*/g, ' ');
}

/** Converts Bengali numerals (০-৯) to ASCII digits. */
export function asciiDigits(value: string): string {
  return value.replace(BENGALI_DIGITS, (d) => String(d.charCodeAt(0) - 0x09e6));
}

/** Lower-case alphanumeric key used to compare headers, addresses and names. */
export function normalizeKey(value: unknown): string {
  return cleanLine(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function compactKey(value: unknown): string {
  return normalizeKey(value).replace(/\s+/g, '');
}

export function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
