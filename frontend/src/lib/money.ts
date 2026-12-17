/**
 * Client-side money helpers using integer paisa (1/100 taka) so previews match
 * the server's decimal arithmetic exactly. The server value is authoritative.
 */

const MONEY_RE = /^\d+(\.\d+)?$/;

export function toPaisa(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/[,\s৳]/g, '').trim();
  if (!text) return 0;
  if (!MONEY_RE.test(text)) return null;
  const [whole, frac = ''] = text.split('.');
  const paisa = Number(whole) * 100 + Number((frac + '00').slice(0, 2)) + (Number(frac[2] ?? 0) >= 5 ? 1 : 0);
  return Number.isSafeInteger(paisa) ? paisa : null;
}

export function fromPaisa(paisa: number): string {
  const sign = paisa < 0 ? '-' : '';
  const abs = Math.abs(paisa);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** COD = Price + DC − Advance − Discount. Returns null when an input is invalid. */
export function calculateCod(price: unknown, dc: unknown, advance: unknown, discount: unknown): string | null {
  const values = [price, dc, advance, discount].map((v) => toPaisa(v as string));
  if (values.some((v) => v === null)) return null;
  const [p, d, a, s] = values as number[];
  return fromPaisa(p + d - a - s);
}

export function isValidMoney(value: string | number | null | undefined, { required = false } = {}): boolean {
  const text = value === null || value === undefined ? '' : String(value).replace(/[,\s৳]/g, '');
  if (!text) return !required;
  return MONEY_RE.test(text) && /^\d+(\.\d{1,2})?$/.test(text);
}
