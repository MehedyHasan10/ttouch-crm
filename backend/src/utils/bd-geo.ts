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

/*
 * Recovering a district from a free-text address.
 *
 * Legacy sheets filled in the address but left District blank, so the geographic
 * views would otherwise be empty. Addresses in Bangladesh run most-specific first
 * and usually end with the district, so the LAST district name in the string wins
 * ("Dhaka road, Tangail Sadar" is Tangail, not Dhaka). Matches are whole words, so
 * "Dhanmondi" never counts as "Dhaka". This is a best-effort guess, never a
 * substitute for the recorded district.
 */
/** Letters only, single-spaced - applied to both the alias and the address so "Cox's Bazar" matches "cox s bazar". */
const lettersOnly = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim();

/**
 * Everyday spelling drift seen in handwritten addresses. "-ganj" is written "-gonj"
 * at least as often as not (Sunamgonj, Narayangonj, Sirajgonj), so every alias is
 * also registered in that form.
 */
function spellingVariants(key: string): string[] {
  const out = new Set([key]);
  if (key.includes('ganj')) out.add(key.replace(/ganj/g, 'gonj'));
  if (key.includes('gonj')) out.add(key.replace(/gonj/g, 'ganj'));
  return [...out];
}

const ADDRESS_ALIASES: { needle: RegExp; district: string }[] = (() => {
  const seen = new Map<string, string>();
  const add = (key: string, district: string) => {
    for (const v of spellingVariants(key)) if (v && !seen.has(v)) seen.set(v, district);
  };
  for (const districts of Object.values(BD_DIVISIONS)) {
    for (const d of districts) add(lettersOnly(d), d);
  }
  for (const [legacy, canonical] of Object.entries(LEGACY_SPELLINGS)) {
    add(lettersOnly(legacy), canonical);
  }
  return [...seen.entries()]
    // Longer names first so a longer alias wins over a shorter one starting at the same spot.
    .sort((a, b) => b[0].length - a[0].length)
    .map(([needle, district]) => ({
      needle: new RegExp(`(?<![a-z])${needle.split(' ').join('\\s+')}(?![a-z])`, 'g'),
      district,
    }));
})();

/** Best-effort district for an address with no District column. Returns null when nothing matches. */
export function districtFromAddress(address: string): string | null {
  const text = lettersOnly(address);
  if (!text.trim()) return null;
  let best: { at: number; len: number; district: string } | null = null;
  for (const { needle, district } of ADDRESS_ALIASES) {
    needle.lastIndex = 0;
    let m: RegExpExecArray | null;
    let last = -1;
    while ((m = needle.exec(text)) !== null) last = m.index;
    if (last === -1) continue;
    if (!best || last > best.at || (last === best.at && district.length > best.len)) {
      best = { at: last, len: district.length, district };
    }
  }
  return best ? (lookupDistrict(best.district)?.district ?? null) : null;
}
