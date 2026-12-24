import { z } from 'zod';
import { PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX } from '../config/constants';
import { dateOptional, ISSUE_PRIORITIES, ISSUE_STATUSES } from './fields';

/** Comma-separated query value → string array. */
const csvList = <T extends string = string>(allowed?: readonly T[]) =>
  z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => {
      const items = (Array.isArray(v) ? v.join(',') : (v ?? ''))
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 100);
      return (allowed ? items.map((s) => s.toUpperCase()).filter((s) => (allowed as readonly string[]).includes(s)) : items) as T[];
    });

const amount = z.coerce.number().min(0).max(1e12).optional();
const count = z.coerce.number().int().min(0).max(1e6).optional();
const yesNo = z.enum(['yes', 'no']).optional();

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).default(PAGE_SIZE_DEFAULT),
});

const baseList = paginationQuery.extend({
  search: z.string().trim().max(200).default(''),
  sortBy: z.string().trim().max(50).optional(),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
  dateFrom: dateOptional('Date from'),
  dateTo: dateOptional('Date to'),
});

export const mainListQuery = baseList.extend({
  agent: csvList(),
  district: csvList(),
  division: csvList(),
  riskCheck: csvList(),
  isdOsd: csvList(['ISD', 'OSD'] as const),
  hasIssue: yesNo,
  issueStatus: csvList(ISSUE_STATUSES),
  minPrice: amount,
  maxPrice: amount,
  minCod: amount,
  maxCod: amount,
  minQuantity: count,
  maxQuantity: count,
});
export type MainListQuery = z.infer<typeof mainListQuery>;

export const customerListQuery = baseList.extend({
  district: csvList(),
  division: csvList(),
  riskCheck: csvList(),
  isdOsd: csvList(['ISD', 'OSD'] as const),
  activity: z.enum(['new', 'active', 'inactive', 'no_orders', 'open_issues']).optional(),
});
export type CustomerListQuery = z.infer<typeof customerListQuery>;

export const saleListQuery = baseList.extend({
  customerRef: z.string().max(64).optional(),
  agent: csvList(),
  district: csvList(),
  division: csvList(),
  isdOsd: csvList(['ISD', 'OSD'] as const),
  minQuantity: count,
  maxQuantity: count,
  minPrice: amount,
  maxPrice: amount,
  minCod: amount,
  maxCod: amount,
});
export type SaleListQuery = z.infer<typeof saleListQuery>;

export const issueListQuery = baseList.extend({
  customerRef: z.string().max(64).optional(),
  saleRef: z.string().max(64).optional(),
  status: csvList(ISSUE_STATUSES),
  priority: csvList(ISSUE_PRIORITIES),
  hasInvoice: yesNo,
  assignedTo: z.string().max(64).optional(),
  agent: csvList(),
});
export type IssueListQuery = z.infer<typeof issueListQuery>;

export const auditListQuery = paginationQuery.extend({
  search: z.string().trim().max(200).default(''),
  userId: z.string().max(64).optional(),
  entity: z.string().max(50).optional(),
  action: z.string().max(50).optional(),
  customerRef: z.string().max(64).optional(),
  dateFrom: dateOptional('Date from'),
  dateTo: dateOptional('Date to'),
});
export type AuditListQuery = z.infer<typeof auditListQuery>;

/** Export scope: every record, the current filtered view, or explicitly selected ids. */
export const exportBody = z.object({
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
  scope: z.enum(['all', 'filtered', 'selected']).default('filtered'),
  ids: z.array(z.string().min(1).max(64)).max(10000).optional(),
  /** Same parameters as the list endpoint; used when scope = filtered. */
  filters: z.record(z.unknown()).optional(),
  /** Optional ordered list of column keys to include. */
  columns: z.array(z.string().max(50)).max(50).optional(),
});
export type ExportBody = z.infer<typeof exportBody>;

export const dateRangeQuery = z.object({
  dateFrom: dateOptional('Date from'),
  dateTo: dateOptional('Date to'),
});
