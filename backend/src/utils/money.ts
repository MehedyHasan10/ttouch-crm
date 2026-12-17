import { Prisma } from '@prisma/client';
import { asciiDigits } from './strings';

export const Decimal = Prisma.Decimal;
export type Decimal = Prisma.Decimal;

export const MONEY_MAX = new Prisma.Decimal('999999999999.99');
export const ZERO = new Prisma.Decimal(0);

/**
 * Parses a monetary amount from user or spreadsheet input.
 * Accepts numbers and strings with thousands separators or currency markers (৳, Tk, BDT).
 * Rounds to 2 decimal places (half up). Returns null for blank input and
 * throws a descriptive Error for invalid values.
 */
export function parseMoney(value: unknown, label = 'Amount'): Decimal | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Prisma.Decimal) return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  let text = asciiDigits(String(value)).trim();
  if (!text) return null;
  text = text.replace(/(৳|bdt|tk\.?|taka)/gi, '').replace(/[,\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(text)) throw new Error(`${label} must be a number`);
  const amount = new Prisma.Decimal(text).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  if (amount.isNegative()) throw new Error(`${label} cannot be negative`);
  if (amount.greaterThan(MONEY_MAX)) throw new Error(`${label} is too large`);
  return amount;
}

export interface CodInput {
  price: Decimal;
  dc?: Decimal | null;
  advance?: Decimal | null;
  discount?: Decimal | null;
}

/** COD = Price + DC − Advance − Discount. The server value is authoritative. */
export function calculateCod({ price, dc, advance, discount }: CodInput): Decimal {
  return price
    .plus(dc ?? ZERO)
    .minus(advance ?? ZERO)
    .minus(discount ?? ZERO)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function moneyString(value: Decimal | number | string | null | undefined): string {
  if (value === null || value === undefined) return '0.00';
  return new Prisma.Decimal(value).toFixed(2);
}

export function moneyNumber(value: Decimal | number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return new Prisma.Decimal(value).toNumber();
}
