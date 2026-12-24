import { ISSUE_STATUS } from '@/lib/constants';
import type { IssueStatus, ReportType } from '@/types/api';

export type Bucket = 'day' | 'week' | 'month';

export interface ReportMeta {
  type: ReportType;
  label: string;
  group: 'Sales' | 'Customers' | 'Issues';
  description: string;
  /** Period reports are bucketed by day/week/month and accept groupBy. */
  period: boolean;
}

export const REPORTS: ReportMeta[] = [
  { type: 'sales-by-period', label: 'Sales by period', group: 'Sales', description: 'Orders, order value and COD over time.', period: true },
  { type: 'sales-by-district', label: 'Sales by district', group: 'Sales', description: 'Order value and orders by delivery district.', period: false },
  { type: 'sales-by-division', label: 'Sales by division', group: 'Sales', description: 'Order value and orders by delivery division.', period: false },
  { type: 'sales-by-zone', label: 'Sales by ISD/OSD', group: 'Sales', description: 'Inside Dhaka (ISD) versus outside Dhaka (OSD) deliveries.', period: false },
  { type: 'sales-by-agent', label: 'Sales by agent', group: 'Sales', description: 'Orders and order value per agent (including cancelled orders marked in the Agent column).', period: false },
  { type: 'top-customers', label: 'Top customers', group: 'Customers', description: 'Customers ranked by order value in the period (top 100).', period: false },
  { type: 'customer-growth', label: 'Customer growth', group: 'Customers', description: 'New customer profiles and the running total over time.', period: true },
  { type: 'issues-by-status', label: 'Issues by status', group: 'Issues', description: 'Issues logged in the period by current status and priority.', period: false },
  { type: 'issues-by-period', label: 'Issues by period', group: 'Issues', description: 'Issues logged over time, split into open and resolved.', period: true },
];

export const REPORT_GROUPS = ['Sales', 'Customers', 'Issues'] as const;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Label for a bucket start date: "05 Dec", "Week of 05 Dec 2026", "Dec 2026". */
export function bucketLabel(iso: string, bucket: Bucket, long = false): string {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso);
  const [y, mo, d] = [m[1], Number(m[2]), m[3]];
  if (bucket === 'month') return `${MONTHS[mo - 1]} ${long ? y : y.slice(2)}`;
  const day = `${d} ${MONTHS[mo - 1]}`;
  if (bucket === 'week') return long ? `Week of ${day} ${y}` : day;
  return long ? `${day} ${y}` : day;
}

export function statusLabel(value: string): string {
  return ISSUE_STATUS[value as IssueStatus]?.label ?? value;
}

/** Human text for the first ("label") column of a report row. */
export function rowLabel(type: ReportType, value: string | number | undefined, bucket: Bucket, long = true): string {
  const v = String(value ?? '');
  if (type === 'issues-by-status') return statusLabel(v);
  if (REPORTS.find((r) => r.type === type)?.period) return bucketLabel(v, bucket, long);
  return v || '—';
}
