/** Bangladesh's 8 divisions and 64 districts — used for suggestions and auto-filling the division. */
export const BD_DIVISIONS: Record<string, string[]> = {
  Barishal: ['Barguna', 'Barishal', 'Bhola', 'Jhalokati', 'Patuakhali', 'Pirojpur'],
  Chattogram: ['Bandarban', 'Brahmanbaria', 'Chandpur', 'Chattogram', "Cox's Bazar", 'Cumilla', 'Feni', 'Khagrachhari', 'Lakshmipur', 'Noakhali', 'Rangamati'],
  Dhaka: ['Dhaka', 'Faridpur', 'Gazipur', 'Gopalganj', 'Kishoreganj', 'Madaripur', 'Manikganj', 'Munshiganj', 'Narayanganj', 'Narsingdi', 'Rajbari', 'Shariatpur', 'Tangail'],
  Khulna: ['Bagerhat', 'Chuadanga', 'Jashore', 'Jhenaidah', 'Khulna', 'Kushtia', 'Magura', 'Meherpur', 'Narail', 'Satkhira'],
  Mymensingh: ['Jamalpur', 'Mymensingh', 'Netrokona', 'Sherpur'],
  Rajshahi: ['Bogura', 'Chapainawabganj', 'Joypurhat', 'Naogaon', 'Natore', 'Pabna', 'Rajshahi', 'Sirajganj'],
  Rangpur: ['Dinajpur', 'Gaibandha', 'Kurigram', 'Lalmonirhat', 'Nilphamari', 'Panchagarh', 'Rangpur', 'Thakurgaon'],
  Sylhet: ['Habiganj', 'Moulvibazar', 'Sunamganj', 'Sylhet'],
};

export const DIVISIONS = Object.keys(BD_DIVISIONS);
export const DISTRICTS = Object.values(BD_DIVISIONS).flat().sort((a, b) => a.localeCompare(b));

const districtToDivision = new Map<string, string>();
for (const [division, districts] of Object.entries(BD_DIVISIONS)) {
  for (const d of districts) districtToDivision.set(d.toLowerCase(), division);
}

export function divisionForDistrict(district: string): string | undefined {
  return districtToDivision.get(district.trim().toLowerCase());
}

/** Suggests ISD for Dhaka district, OSD elsewhere (user can override). */
export function suggestIsdOsd(district: string): 'ISD' | 'OSD' | undefined {
  if (!district.trim()) return undefined;
  if (!divisionForDistrict(district)) return undefined;
  return district.trim().toLowerCase() === 'dhaka' ? 'ISD' : 'OSD';
}
