import { compactKey } from './strings';

/** Bangladesh's 8 divisions and 64 districts (current official spellings). */
export const BD_DIVISIONS: Record<string, string[]> = {
  Barishal: ['Barguna', 'Barishal', 'Bhola', 'Jhalokati', 'Patuakhali', 'Pirojpur'],
  Chattogram: [
    'Bandarban', 'Brahmanbaria', 'Chandpur', 'Chattogram', "Cox's Bazar", 'Cumilla', 'Feni',
    'Khagrachhari', 'Lakshmipur', 'Noakhali', 'Rangamati',
  ],
  Dhaka: [
    'Dhaka', 'Faridpur', 'Gazipur', 'Gopalganj', 'Kishoreganj', 'Madaripur', 'Manikganj', 'Munshiganj',
    'Narayanganj', 'Narsingdi', 'Rajbari', 'Shariatpur', 'Tangail',
  ],
  Khulna: ['Bagerhat', 'Chuadanga', 'Jashore', 'Jhenaidah', 'Khulna', 'Kushtia', 'Magura', 'Meherpur', 'Narail', 'Satkhira'],
  Mymensingh: ['Jamalpur', 'Mymensingh', 'Netrokona', 'Sherpur'],
  Rajshahi: ['Bogura', 'Chapainawabganj', 'Joypurhat', 'Naogaon', 'Natore', 'Pabna', 'Rajshahi', 'Sirajganj'],
  Rangpur: ['Dinajpur', 'Gaibandha', 'Kurigram', 'Lalmonirhat', 'Nilphamari', 'Panchagarh', 'Rangpur', 'Thakurgaon'],
  Sylhet: ['Habiganj', 'Moulvibazar', 'Sunamganj', 'Sylhet'],
};

const LEGACY_SPELLINGS: Record<string, string> = {
  barisal: 'Barishal',
  chittagong: 'Chattogram',
  ctg: 'Chattogram',
  comilla: 'Cumilla',
  jessore: 'Jashore',
  bogra: 'Bogura',
  chapainawabganj: 'Chapainawabganj',
  nawabganj: 'Chapainawabganj',
  coxsbazar: "Cox's Bazar",
  coxbazar: "Cox's Bazar",
  moulvibazar: 'Moulvibazar',
  maulvibazar: 'Moulvibazar',
  laxmipur: 'Lakshmipur',
  lakshmipur: 'Lakshmipur',
  netrakona: 'Netrokona',
  jhalakathi: 'Jhalokati',
  jhalokathi: 'Jhalokati',
  khagrachari: 'Khagrachhari',
  narshingdi: 'Narsingdi',
  narsinghdi: 'Narsingdi',
  jhenaidaha: 'Jhenaidah',
  brahmanbaria: 'Brahmanbaria',
};

const districtIndex = new Map<string, { district: string; division: string }>();
for (const [division, districts] of Object.entries(BD_DIVISIONS)) {
  for (const district of districts) districtIndex.set(compactKey(district), { district, division });
}
const divisionIndex = new Map(Object.keys(BD_DIVISIONS).map((d) => [compactKey(d), d]));

/** Returns the canonical district spelling and its division, or null when unknown. */
export function lookupDistrict(value: string): { district: string; division: string } | null {
  const key = compactKey(value);
  if (!key) return null;
  const direct = districtIndex.get(key);
  if (direct) return direct;
  const legacy = LEGACY_SPELLINGS[key];
  return legacy ? (districtIndex.get(compactKey(legacy)) ?? null) : null;
}

export function canonicalDivision(value: string): string | null {
  const key = compactKey(value);
  if (!key) return null;
  return divisionIndex.get(key) ?? divisionIndex.get(compactKey(LEGACY_SPELLINGS[key] ?? '')) ?? null;
}

/**
 * Standardizes district/division spelling. Unknown values are kept as entered.
 * When the district is known and the division is blank, the division is derived.
 */
export function normalizeLocation(district: string, division: string): { district: string; division: string } {
  const d = lookupDistrict(district);
  const div = canonicalDivision(division);
  return {
    district: d?.district ?? district,
    division: div ?? (division || d?.division || ''),
  };
}
