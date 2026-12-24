import type { ImportModule } from '@prisma/client';
import type { ImportModuleKey } from '../types';
import { compactKey } from '../utils/strings';

export interface FieldDef {
  key: string;
  label: string;
  /** Alternative header spellings recognized during automatic column mapping. */
  aliases: string[];
  /** Shown in the template's instruction sheet. */
  hint: string;
  /** Stored as text in templates so Excel keeps leading zeros. */
  text?: boolean;
  /** Allowed values (adds an Excel dropdown to the template). */
  options?: string[];
}

const F = {
  customerId: { key: 'customerId', label: 'Customer ID', aliases: ['cid', 'customer code', 'customer no', 'client id', 'customerid'], hint: 'Existing ID to preserve or link (e.g. CID100001). Leave blank to auto-generate for new customers.', text: true },
  date: { key: 'date', label: 'Date', aliases: ['order date', 'invoice date', 'sale date', 'dt', 'issue date'], hint: 'YYYY-MM-DD or DD/MM/YYYY (day first).', text: true },
  invoice: { key: 'invoice', label: 'Invoice', aliases: ['invoice no', 'invoice number', 'inv', 'inv no', 'order id', 'order no', 'order number', 'memo no'], hint: 'Unique invoice number. One invoice = one sale.', text: true },
  name: { key: 'name', label: 'Name', aliases: ['customer name', 'client name', 'customer', 'full name'], hint: 'Customer name. Required for new customers.' },
  address: { key: 'address', label: 'Address', aliases: ['delivery address', 'shipping address', 'customer address', 'full address'], hint: 'Delivery address of this order.' },
  phone: { key: 'phone', label: 'Phone No', aliases: ['phone', 'phone number', 'mobile', 'mobile no', 'mobile number', 'contact', 'contact no', 'contact number', 'cell', 'phn', 'number'], hint: 'Bangladeshi mobile: 017XXXXXXXX, +88017XXXXXXXX or 88017XXXXXXXX.', text: true },
  quantity: { key: 'quantity', label: 'Quantity', aliases: ['qty', 'qn', 'pcs', 'quantity pcs', 'items'], hint: 'Whole number of items (1 or more).' },
  price: { key: 'price', label: 'Price', aliases: ['amount', 'total', 'product price', 'total price', 'bill', 'price tk', 'sale price'], hint: 'Order value in BDT, up to 2 decimals.' },
  dc: { key: 'dc', label: 'DC', aliases: ['delivery charge', 'delivery', 'shipping', 'shipping charge', 'delivery fee', 'd c'], hint: 'Delivery charge. Blank = 0.' },
  advance: { key: 'advance', label: 'Advance', aliases: ['adv', 'advance payment', 'advance paid', 'paid', 'prepaid'], hint: 'Advance payment received. Blank = 0.' },
  discount: { key: 'discount', label: 'Discount', aliases: ['disc', 'less', 'discount tk'], hint: 'Discount given. Blank = 0.' },
  cod: { key: 'cod', label: 'COD', aliases: ['cod amount', 'cash on delivery', 'collectable', 'collectable amount', 'due'], hint: 'Optional. Always recalculated as Price + DC − Advance − Discount.' },
  ld: { key: 'ld', label: 'LD', aliases: ['l d'], hint: 'LD value (free text).' },
  cr: { key: 'cr', label: 'CR', aliases: ['c r', 'cr no', 'complaint ref', 'complaint reference'], hint: 'CR value / reference for the issue (free text).' },
  issue: { key: 'issue', label: 'Issue', aliases: ['issues', 'problem', 'complaint', 'complain', 'issue details', 'issue description'], hint: 'Customer issue for this order. Leave blank if none.' },
  riskCheck: { key: 'riskCheck', label: 'Risk Check', aliases: ['risk', 'risk status', 'riskcheck', 'fraud check'], hint: 'Risk Check value (free text).' },
  isdOsd: { key: 'isdOsd', label: 'ISD/OSD', aliases: ['isd osd', 'isd or osd', 'area', 'zone', 'inside outside', 'delivery zone'], hint: 'ISD (inside Dhaka) or OSD (outside Dhaka).', options: ['ISD', 'OSD'] },
  district: { key: 'district', label: 'District', aliases: ['zilla', 'zila', 'city'], hint: 'District name, e.g. Dhaka, Chattogram.' },
  division: { key: 'division', label: 'Division', aliases: ['region'], hint: 'Division name. Derived from a known district when blank.' },
  agent: { key: 'agent', label: 'Agent', aliases: ['agent name', 'agent code', 'sales agent', 'handled by', 'order by', 'executive', 'moderator'], hint: 'Agent who handled the order (free text, e.g. initials). "Cancelled" is kept as written.' },
  note: { key: 'note', label: 'Note', aliases: ['notes', 'remarks', 'remark', 'comment', 'comments', 'memo'], hint: 'Order note.' },
  status: { key: 'status', label: 'Status', aliases: ['issue status', 'state'], hint: 'OPEN, IN_PROGRESS, RESOLVED or CLOSED. Blank = OPEN.', options: ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] },
  priority: { key: 'priority', label: 'Priority', aliases: ['issue priority', 'urgency'], hint: 'LOW, MEDIUM, HIGH or URGENT. Blank = MEDIUM.', options: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] },
  resolution: { key: 'resolution', label: 'Resolution', aliases: ['solution', 'action taken', 'resolution note'], hint: 'How the issue was resolved.' },
} satisfies Record<string, FieldDef>;

export interface ImportModuleDef {
  key: ImportModuleKey;
  enumValue: ImportModule;
  title: string;
  fields: FieldDef[];
  /** Field keys that must be mapped. Arrays mean "at least one of". */
  requiredMappings: (string | string[])[];
  permission: string;
}

export const IMPORT_MODULES: Record<ImportModuleKey, ImportModuleDef> = {
  main: {
    key: 'main',
    enumValue: 'MAIN',
    title: 'Main Data',
    // Default Main Data order, with the hidden calculation inputs (DC, Advance) next to Price.
    fields: [F.customerId, F.date, F.invoice, F.name, F.address, F.phone, F.quantity, F.price, F.dc, F.advance, F.cod, F.ld, F.cr, F.issue, F.riskCheck, F.isdOsd, F.district, F.division, F.note, F.discount, F.agent],
    requiredMappings: ['date', 'invoice', 'quantity', 'price', ['customerId', 'phone']],
    permission: 'main.import',
  },
  customers: {
    key: 'customers',
    enumValue: 'CUSTOMERS',
    title: 'Customers',
    fields: [F.customerId, F.name, F.address, F.phone, F.ld, F.riskCheck, F.isdOsd, F.district, F.division],
    requiredMappings: [['customerId', 'phone']],
    permission: 'customers.import',
  },
  sales: {
    key: 'sales',
    enumValue: 'SALES',
    title: 'Sales',
    fields: [F.customerId, F.phone, F.name, F.date, F.invoice, F.quantity, F.price, F.dc, F.advance, F.discount, F.cod, F.note, F.agent, F.address, F.district, F.division, F.isdOsd],
    requiredMappings: ['date', 'invoice', 'quantity', 'price', ['customerId', 'phone']],
    permission: 'sales.import',
  },
  issues: {
    key: 'issues',
    enumValue: 'ISSUES',
    title: 'Issues',
    fields: [F.customerId, F.phone, F.invoice, F.date, F.cr, F.issue, F.status, F.priority, F.resolution, F.note],
    requiredMappings: ['issue', ['customerId', 'phone', 'invoice']],
    permission: 'issues.import',
  },
};

export const moduleFromEnum = (value: ImportModule): ImportModuleDef =>
  Object.values(IMPORT_MODULES).find((m) => m.enumValue === value)!;

export function isImportModule(value: string): value is ImportModuleKey {
  return value in IMPORT_MODULES;
}

/** Header text → field key, for one module. */
export function headerIndex(def: ImportModuleDef): Map<string, string> {
  const map = new Map<string, string>();
  for (const f of def.fields) {
    for (const name of [f.key, f.label, ...f.aliases]) {
      const k = compactKey(name);
      if (k && !map.has(k)) map.set(k, f.key);
    }
  }
  return map;
}
