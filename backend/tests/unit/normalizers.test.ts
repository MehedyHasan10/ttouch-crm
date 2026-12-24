import { describe, expect, it } from 'vitest';
import { normalizePhone, phoneSearchFragment } from '../../src/utils/phone';
import { parseDate, formatDate } from '../../src/utils/date';
import { calculateCod, parseMoney, Decimal } from '../../src/utils/money';
import { districtFromAddress, normalizeLocation } from '../../src/utils/bd-geo';
import { decideCustomerMatch } from '../../src/services/customer-identity.service';
import { mainRowSchema } from '../../src/validators/record.validator';

describe('normalizePhone', () => {
  it.each([
    ['01712345678', '01712345678'],
    ['+8801712345678', '01712345678'],
    ['8801712345678', '01712345678'],
    ['008801712345678', '01712345678'],
    ['+880 1712-345678', '01712345678'],
    ['(017) 1234 5678', '01712345678'],
    ['1712345678', '01712345678'], // leading zero dropped by a spreadsheet
    ['1712345678.0', '01712345678'],
    ['০১৭১২৩৪৫৬৭৮', '01712345678'], // Bengali digits
  ])('normalizes %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each(['', '12345', '01212345678', '+441712345678', '017123456789', 'phone'])('rejects %s', (input) => {
    expect(normalizePhone(input)).toBeNull();
  });

  it('turns phone-like search queries into the stored format', () => {
    expect(phoneSearchFragment('+88017123')).toBe('017123');
    expect(phoneSearchFragment('017-12')).toBe('01712');
    expect(phoneSearchFragment('Rahima')).toBeNull();
  });
});

describe('parseDate', () => {
  it.each([
    ['2026-12-31', '2026-12-31'],
    ['31/12/2026', '2026-12-31'],
    ['03/09/24', '2024-09-03'], // day first
    ['3.9.2024', '2024-09-03'],
    ['31 Dec 2026', '2026-12-31'],
    ['31-Dec-26', '2026-12-31'],
    ['Dec 31, 2026', '2026-12-31'],
    ['2026-12-31T18:30:00Z', '2026-12-31'],
    ['46022', '2025-12-31'], // Excel serial
  ])('parses %s', (input, expected) => {
    expect(formatDate(parseDate(input))).toBe(expected);
  });

  it.each(['31/02/2026', '2026-13-01', 'yesterday', '12/31/2026'])('rejects %s', (input) => {
    expect(parseDate(input)).toBeNull();
  });
});

describe('money and COD', () => {
  it('parses amounts with separators and currency markers', () => {
    expect(parseMoney('৳ 1,250.50')!.toFixed(2)).toBe('1250.50');
    expect(parseMoney('Tk 99')!.toFixed(2)).toBe('99.00');
    expect(parseMoney('')).toBeNull();
    expect(() => parseMoney('-5')).toThrow(/negative/);
    expect(() => parseMoney('abc')).toThrow(/number/);
  });

  it('rounds floating-point noise to two decimals', () => {
    expect(parseMoney(0.1 + 0.2)!.toFixed(2)).toBe('0.30');
  });

  it('calculates COD = Price + DC − Advance − Discount exactly', () => {
    const cod = calculateCod({ price: new Decimal('2000.10'), dc: new Decimal('100.20'), advance: new Decimal('150'), discount: new Decimal('50.30') });
    expect(cod.toFixed(2)).toBe('1900.00');
    expect(calculateCod({ price: new Decimal('0.1'), dc: new Decimal('0.2') }).toFixed(2)).toBe('0.30');
  });
});

describe('Bangladesh locations', () => {
  it('standardizes legacy district spellings and derives the division', () => {
    expect(normalizeLocation('chittagong', '')).toEqual({ district: 'Chattogram', division: 'Chattogram' });
    expect(normalizeLocation('Bogra', '')).toEqual({ district: 'Bogura', division: 'Rajshahi' });
    expect(normalizeLocation('dhaka', 'dhaka')).toEqual({ district: 'Dhaka', division: 'Dhaka' });
  });

  it('keeps unknown values as entered', () => {
    expect(normalizeLocation('Savar Area', '')).toEqual({ district: 'Savar Area', division: '' });
  });
});

describe('decideCustomerMatch', () => {
  const a = { id: 'a', customerId: 'CID100001', name: 'A', phone: '01711111111' };
  const b = { id: 'b', customerId: 'CID100002', name: 'B', phone: '01822222222' };

  it('links to the customer found by phone', () => {
    expect(decideCustomerMatch({ phone: a.phone }, null, a)).toEqual({ kind: 'existing', customer: a, newPhone: false });
  });

  it('links by Customer ID and records a new phone', () => {
    expect(decideCustomerMatch({ customerId: a.customerId, phone: '01933333333' }, a, null)).toEqual({ kind: 'existing', customer: a, newPhone: true });
  });

  it('flags a conflict when ID and phone belong to different customers', () => {
    expect(decideCustomerMatch({ customerId: a.customerId, phone: b.phone }, a, b).kind).toBe('conflict');
  });

  it('flags a conflict when the phone belongs to a customer with a different ID', () => {
    expect(decideCustomerMatch({ customerId: 'CID999999', phone: b.phone }, null, b).kind).toBe('conflict');
  });

  it('reports a new customer when nothing matches', () => {
    expect(decideCustomerMatch({ phone: '01944444444' }, null, null)).toEqual({ kind: 'new' });
  });
});

describe('mainRowSchema', () => {
  it('normalizes a spreadsheet-style row', () => {
    const row = mainRowSchema.parse({
      customerId: ' cid100001 ',
      date: '01/12/2026',
      invoice: '1001.0',
      phone: '1712345678',
      quantity: '2',
      price: '2,000',
      isdOsd: 'inside dhaka',
    });
    expect(row.customerId).toBe('CID100001');
    expect(formatDate(row.date)).toBe('2026-12-01');
    expect(row.invoice).toBe('1001');
    expect(row.phone).toBe('01712345678');
    expect(row.quantity).toBe(2);
    expect(row.price.toFixed(2)).toBe('2000.00');
    expect(row.isdOsd).toBe('ISD');
  });

  it('reports every invalid field', () => {
    const result = mainRowSchema.safeParse({ date: '31/02/2026', invoice: '', quantity: 0, price: 'x', phone: '123' });
    expect(result.success).toBe(false);
    const fields = result.error!.issues.map((i) => i.path[0]);
    expect(fields).toEqual(expect.arrayContaining(['date', 'invoice', 'quantity', 'price', 'phone']));
  });
});

describe('districtFromAddress', () => {
  it.each([
    // The district usually closes a Bangladeshi address, so the last name in the string wins.
    ['Sheba Bhaban, Dhaka road, Tangail Sadar.', 'Tangail'],
    ['Jalalcity, Derai Chandpur Sunamgonj', 'Sunamganj'],
    // Legacy spellings resolve to the modern district.
    ['Friends park, holding no 1698, Halishahar, Chittagong', 'Chattogram'],
    ['comilla cantonment', 'Cumilla'],
    ['bogra sadar', 'Bogura'],
    // Punctuation inside the name must not block the match.
    ["Hotel road, Cox's Bazar", "Cox's Bazar"],
    ['Village: mokimabhad\nThana : hajigonj\nDistrict: Chandpur', 'Chandpur'],
  ])('reads %j as %s', (address, expected) => {
    expect(districtFromAddress(address)).toBe(expected);
  });

  it.each([
    // Whole words only: a neighbourhood that merely starts like a district is not one.
    ['Bosila, west Dhanmondi, Block A-Road-7, Mohammadpur'],
    ['House 471 (3rd Floor) Lane 8, Baridhara DOHS'],
    ['Sector 4 Road 10 and house 37'],
    [''],
  ])('returns null for %j', (address) => {
    expect(districtFromAddress(address)).toBeNull();
  });
});
