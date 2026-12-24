import { z } from 'zod';
import { cleanLine } from '../utils/strings';
import {
  customerIdOptional,
  dateOptional,
  dateRequired,
  invoiceOptional,
  invoiceRequired,
  isdOsdOptional,
  issuePriorityOptional,
  issueStatusOptional,
  longText,
  moneyOptional,
  moneyRequired,
  phoneOptional,
  phoneRequired,
  quantityRequired,
  requiredText,
  text,
} from './fields';

/* ───────────── Shared fragments ───────────── */

const customerProfileFields = {
  name: text(150, 'Name'),
  address: longText(500, 'Address'),
  ld: text(100, 'LD'),
  riskCheck: text(100, 'Risk Check'),
  isdOsd: isdOsdOptional(),
  district: text(100, 'District'),
  division: text(100, 'Division'),
};

const saleAmountFields = {
  quantity: quantityRequired(),
  price: moneyRequired('Price'),
  dc: moneyOptional('DC'),
  advance: moneyOptional('Advance'),
  discount: moneyOptional('Discount'),
  /** Accepted for spreadsheet compatibility, never trusted — COD is recalculated. */
  cod: moneyOptional('COD'),
};

/* ───────────── Main Data Management ───────────── */

/**
 * One Main Data row: customer + sale + optional issue. Used for manual
 * creation and for the Main bulk upload.
 */
export const mainRowSchema = z.object({
  customerId: customerIdOptional(),
  date: dateRequired(),
  invoice: invoiceRequired(),
  phone: phoneOptional(),
  ...customerProfileFields,
  ...saleAmountFields,
  cr: text(100, 'CR'),
  issue: longText(2000, 'Issue'),
  note: longText(2000, 'Note'),
  agent: text(100, 'Agent'),
});
export type MainRowInput = z.infer<typeof mainRowSchema>;

/** Partial update used by the edit form and inline cell editing. */
export const mainUpdateSchema = z
  .object({
    date: dateRequired(),
    invoice: invoiceRequired(),
    name: requiredText(150, 'Name'),
    phone: phoneRequired(),
    address: longText(500, 'Address'),
    ld: text(100, 'LD'),
    riskCheck: text(100, 'Risk Check'),
    isdOsd: isdOsdOptional(),
    district: text(100, 'District'),
    division: text(100, 'Division'),
    ...saleAmountFields,
    cr: text(100, 'CR'),
    issue: longText(2000, 'Issue'),
    note: longText(2000, 'Note'),
    agent: text(100, 'Agent'),
  })
  .partial()
  .strict();
export type MainUpdateInput = z.infer<typeof mainUpdateSchema>;

/* ───────────── Customers ───────────── */

export const customerCreateSchema = z.object({
  ...customerProfileFields,
  customerId: customerIdOptional(),
  name: requiredText(150, 'Name'),
  phone: phoneRequired(),
});
export type CustomerCreateInput = z.infer<typeof customerCreateSchema>;

/** Customer bulk-upload row. Name is only required when the customer is new. */
export const customerImportSchema = z.object({
  customerId: customerIdOptional(),
  phone: phoneOptional(),
  ...customerProfileFields,
});
export type CustomerImportInput = z.infer<typeof customerImportSchema>;

export const customerUpdateSchema = z
  .object({
    name: requiredText(150, 'Name'),
    phone: phoneRequired(),
    address: longText(500, 'Address'),
    ld: text(100, 'LD'),
    riskCheck: text(100, 'Risk Check'),
    isdOsd: isdOsdOptional(),
    district: text(100, 'District'),
    division: text(100, 'Division'),
    alternatePhones: z.array(phoneRequired('Alternate phone')).max(10).optional(),
  })
  .partial()
  .strict();
export type CustomerUpdateInput = z.infer<typeof customerUpdateSchema>;

export const mergePreviewSchema = z.object({
  survivorId: z.string().min(1),
  mergeIds: z.array(z.string().min(1)).min(1, 'Select at least one customer to merge').max(20),
});

export const mergeSchema = mergePreviewSchema.extend({
  reason: z.string().trim().max(500).default(''),
  /** Optional field values chosen in the merge preview (e.g. keep the other customer's address). */
  fields: z
    .object({
      name: requiredText(150, 'Name'),
      address: longText(500, 'Address'),
      ld: text(100, 'LD'),
      riskCheck: text(100, 'Risk Check'),
      isdOsd: isdOsdOptional(),
      district: text(100, 'District'),
      division: text(100, 'Division'),
    })
    .partial()
    .optional(),
});

/* ───────────── Sales ───────────── */

const newCustomerSchema = z.object({
  ...customerProfileFields,
  customerId: customerIdOptional(),
  name: requiredText(150, 'Customer name'),
  phone: phoneRequired(),
});

export const saleCreateSchema = z
  .object({
    /** Internal id of an existing customer… */
    customerRef: z.string().min(1).max(64).optional(),
    /** …or details for a new customer (requires customers.create). */
    newCustomer: newCustomerSchema.optional(),
    date: dateRequired(),
    invoice: invoiceRequired(),
    ...saleAmountFields,
    note: longText(2000, 'Note'),
    agent: text(100, 'Agent'),
    deliveryAddress: longText(500, 'Delivery address'),
    deliveryDistrict: text(100, 'District'),
    deliveryDivision: text(100, 'Division'),
    deliveryIsdOsd: isdOsdOptional(),
  })
  .refine((v) => Boolean(v.customerRef) !== Boolean(v.newCustomer), {
    message: 'Select an existing customer or enter new customer details',
    path: ['customerRef'],
  });
export type SaleCreateInput = z.infer<typeof saleCreateSchema>;

export const saleUpdateSchema = z
  .object({
    customerRef: z.string().min(1).max(64),
    date: dateRequired(),
    invoice: invoiceRequired(),
    ...saleAmountFields,
    note: longText(2000, 'Note'),
    agent: text(100, 'Agent'),
    deliveryAddress: longText(500, 'Delivery address'),
    deliveryDistrict: text(100, 'District'),
    deliveryDivision: text(100, 'Division'),
    deliveryIsdOsd: isdOsdOptional(),
  })
  .partial()
  .strict();
export type SaleUpdateInput = z.infer<typeof saleUpdateSchema>;

/** Sales bulk-upload row: links to an existing customer by Customer ID or phone. */
export const saleImportSchema = z.object({
  customerId: customerIdOptional(),
  phone: phoneOptional(),
  name: text(150, 'Name'),
  date: dateRequired(),
  invoice: invoiceRequired(),
  ...saleAmountFields,
  note: longText(2000, 'Note'),
  agent: text(100, 'Agent'),
  address: longText(500, 'Address'),
  district: text(100, 'District'),
  division: text(100, 'Division'),
  isdOsd: isdOsdOptional(),
});
export type SaleImportInput = z.infer<typeof saleImportSchema>;

/* ───────────── Issues ───────────── */

export const issueCreateSchema = z
  .object({
    customerRef: z.string().min(1).max(64).optional(),
    invoice: invoiceOptional(),
    date: dateRequired(),
    cr: text(100, 'CR'),
    issue: requiredText(2000, 'Issue'),
    status: issueStatusOptional(),
    priority: issuePriorityOptional(),
    resolution: longText(2000, 'Resolution'),
    note: longText(2000, 'Note'),
    assignedToId: z.string().min(1).max(64).nullable().optional(),
  })
  .refine((v) => Boolean(v.customerRef || v.invoice), {
    message: 'Select a customer or an invoice',
    path: ['customerRef'],
  });
export type IssueCreateInput = z.infer<typeof issueCreateSchema>;

export const issueUpdateSchema = z
  .object({
    customerRef: z.string().min(1).max(64),
    // Blank or null unlinks the issue from its invoice, so it must reach the service as ''.
    invoice: z.preprocess(
      (v) => (v === undefined ? undefined : v === null ? '' : cleanLine(v).replace(/\.0+$/, '')),
      z.string().max(64, 'Invoice must be at most 64 characters').optional(),
    ),
    date: dateRequired(),
    cr: text(100, 'CR'),
    issue: requiredText(2000, 'Issue'),
    status: issueStatusOptional(),
    priority: issuePriorityOptional(),
    resolution: longText(2000, 'Resolution'),
    note: longText(2000, 'Note'),
    assignedToId: z.string().min(1).max(64).nullable(),
  })
  .partial()
  .strict();
export type IssueUpdateInput = z.infer<typeof issueUpdateSchema>;

export const issueImportSchema = z.object({
  customerId: customerIdOptional(),
  phone: phoneOptional(),
  invoice: invoiceOptional(),
  date: dateOptional(),
  cr: text(100, 'CR'),
  issue: requiredText(2000, 'Issue'),
  status: issueStatusOptional(),
  priority: issuePriorityOptional(),
  resolution: longText(2000, 'Resolution'),
  note: longText(2000, 'Note'),
});
export type IssueImportInput = z.infer<typeof issueImportSchema>;
