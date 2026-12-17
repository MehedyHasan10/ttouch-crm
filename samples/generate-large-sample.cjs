/**
 * Generates a large synthetic Main Data file for load-testing bulk upload.
 *   node samples/generate-large-sample.cjs [rows=30000]
 * Writes samples/large/main-data-<rows>-rows.xlsx and .csv (git-ignored).
 * All names and phone numbers are synthetic.
 */
const path = require('path');
const fs = require('fs');
const ExcelJS = require(path.join(__dirname, '../backend/node_modules/exceljs'));

const ROWS = Number(process.argv[2] || 30000);
const OUT_DIR = path.join(__dirname, 'large');
fs.mkdirSync(OUT_DIR, { recursive: true });

// Deterministic pseudo-random generator so the file is reproducible.
let seed = 20261218;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));

const FIRST = ['Ayesha', 'Tanvir', 'Nusrat', 'Farhana', 'Mahmudul', 'Sabrina', 'Rakibul', 'Sharmin', 'Imran', 'Jannatul', 'Arif', 'Mitu', 'Sohel', 'Rumana', 'Kamrul', 'Tasnim', 'Rafiq', 'Shirin', 'Habib', 'Lamia', 'Fahim', 'Nadia', 'Shakil', 'Sumaiya', 'Rezaul', 'Tania', 'Masud', 'Moumita', 'Jahid', 'Afroza'];
const LAST = ['Rahman', 'Hasan', 'Jahan', 'Akter', 'Islam', 'Sultana', 'Hossain', 'Ferdous', 'Ahmed', 'Rana', 'Khan', 'Chowdhury', 'Uddin', 'Begum', 'Sarker', 'Mia', 'Alam', 'Karim', 'Haque', 'Sheikh'];
const PLACES = {
  Dhaka: ['Dhanmondi', 'Mirpur 10', 'Uttara Sector 7', 'Mohammadpur', 'Banani', 'Badda', 'Bashundhara R/A', 'Jatrabari', 'Khilgaon', 'Shyamoli'],
  Chattogram: ['Chawkbazar', 'Agrabad', 'Halishahar', 'Nasirabad'],
  Gazipur: ['Tongi', 'Board Bazar', 'Konabari'],
  Narayanganj: ['Chashara', 'Fatullah', 'Siddhirganj'],
  Sylhet: ['Zindabazar', 'Ambarkhana', 'Upashahar'],
  Rajshahi: ['Shaheb Bazar', 'Uposhohor', 'Kazla'],
  Khulna: ['Sonadanga', 'Boyra', 'Khalishpur'],
  Cumilla: ['Kandirpar', 'Tomsom Bridge'],
  Bogura: ['Satmatha', 'Sherpur Road'],
  Mymensingh: ['Ganginarpar', 'Chorpara'],
  Rangpur: ['Jahaj Company Mor', 'Dhap'],
  Barishal: ['Nathullabad', 'Band Road'],
};
const DISTRICTS = Object.keys(PLACES);
// Dhaka-heavy distribution, like a typical online clothing store.
const weightedDistrict = () => (rand() < 0.45 ? 'Dhaka' : pick(DISTRICTS));
const ISSUES = ['Parcel delayed by courier', 'Wrong size delivered', 'Colour different from photo', 'One item missing from parcel', 'Stitching problem', 'Customer refused parcel', 'Asked for exchange', 'Delivery man asked extra charge', 'Fabric quality complaint', 'Wants to change delivery time'];
const PREFIXES = ['013', '014', '015', '016', '017', '018', '019'];

const formatPhone = (local) => {
  const r = rand();
  if (r < 0.6) return local; // 017XXXXXXXX
  if (r < 0.75) return `+88${local}`; // +88017XXXXXXXX
  if (r < 0.88) return `88${local}`; // 88017XXXXXXXX
  return local.slice(1); // 17XXXXXXXX (leading zero lost in Excel)
};

// Build customers, then give each 1–6 orders until we reach ROWS.
const customers = [];
let rows = [];
let n = 0;
while (rows.length < ROWS) {
  n++;
  const district = weightedDistrict();
  const c = {
    name: `${pick(FIRST)} ${pick(LAST)}`,
    phone: `${pick(PREFIXES)}${String(10000000 + n).slice(-8)}`,
    district,
    address: `House ${int(1, 120)}, Road ${int(1, 30)}, ${pick(PLACES[district])}`,
    risk: rand() < 0.04 ? 'Risky' : rand() < 0.06 ? 'Check' : 'Safe',
  };
  customers.push(c);
  const orders = Math.min(ROWS - rows.length, rand() < 0.5 ? 1 : int(2, 6));
  for (let k = 0; k < orders; k++) rows.push({ c, moved: k > 0 && rand() < 0.12 });
}

// Spread order dates over 2025-01-01 … 2026-12-15 and sort chronologically like a real sheet.
const start = Date.UTC(2025, 0, 1);
const span = Date.UTC(2026, 11, 15) - start;
rows = rows.map((r) => ({ ...r, t: start + Math.floor(rand() * span) })).sort((a, b) => a.t - b.t);

const header = ['Customer ID', 'Date', 'Invoice', 'Name', 'Address', 'Phone No', 'Quantity', 'Price', 'DC', 'Advance', 'COD', 'LD', 'CR', 'Issue', 'Risk Check', 'ISD/OSD', 'District', 'Division', 'Note', 'Discount'];
const data = rows.map((r, i) => {
  const d = new Date(r.t);
  const date = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  const isd = r.c.district === 'Dhaka' ? 'ISD' : 'OSD';
  const qty = int(1, 4);
  const price = qty * int(6, 30) * 50;
  const dc = isd === 'ISD' ? 60 : 120;
  const advance = isd === 'OSD' && rand() < 0.4 ? dc : 0;
  const discount = rand() < 0.2 ? int(1, 4) * 50 : 0;
  const hasIssue = rand() < 0.15;
  const address = r.moved ? `Flat ${int(1, 9)}${pick(['A', 'B', 'C'])}, ${pick(PLACES[r.c.district])}` : r.c.address;
  return [
    '', date, `INV-L${String(i + 1).padStart(6, '0')}`, r.c.name, address, formatPhone(r.c.phone), qty, price, dc, advance,
    price + dc - advance - discount, '', hasIssue ? `CR-L${String(i + 1).padStart(6, '0')}` : '', hasIssue ? pick(ISSUES) : '',
    r.c.risk, isd, r.c.district, '', '', discount,
  ];
});

const base = path.join(OUT_DIR, `main-data-${ROWS}-rows`);
const csvCell = (v) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
fs.writeFileSync(`${base}.csv`, '﻿' + [header, ...data].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n');

(async () => {
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: `${base}.xlsx`, useSharedStrings: true });
  const ws = wb.addWorksheet('Main Data');
  ws.columns = header.map((h) => ({ header: h, key: h, width: 14, style: ['Phone No', 'Invoice', 'Date'].includes(h) ? { numFmt: '@' } : {} }));
  for (const r of data) ws.addRow(r).commit();
  ws.commit();
  await wb.commit();
  const issues = data.filter((r) => r[13]).length;
  console.log(`${data.length} rows, ${customers.length} customers, ${issues} issues`);
  console.log(`${base}.xlsx (${(fs.statSync(`${base}.xlsx`).size / 1048576).toFixed(1)} MB)`);
  console.log(`${base}.csv (${(fs.statSync(`${base}.csv`).size / 1048576).toFixed(1)} MB)`);
})();
