import { FileSpreadsheet, LifeBuoy, ShoppingBag, Users, type LucideIcon } from 'lucide-react';
import type { ImportMode, ImportModuleKey, ImportStatus } from '@/types/api';

export interface ImportModuleMeta {
  key: ImportModuleKey;
  title: string;
  description: string;
  permission: string;
  icon: LucideIcon;
}

export const IMPORT_MODULES: ImportModuleMeta[] = [
  {
    key: 'main',
    title: 'Main Data',
    description: 'Your combined sheet: each row creates or links the customer, records the invoice as a sale and logs the issue when Issue or CR is filled.',
    permission: 'main.import',
    icon: FileSpreadsheet,
  },
  {
    key: 'customers',
    title: 'Customers',
    description: 'Customer profiles only. Existing customers (same phone or Customer ID) are skipped or updated.',
    permission: 'customers.import',
    icon: Users,
  },
  {
    key: 'sales',
    title: 'Sales',
    description: 'One invoice per row, linked to the customer by Customer ID or phone number.',
    permission: 'sales.import',
    icon: ShoppingBag,
  },
  {
    key: 'issues',
    title: 'Issues',
    description: 'Customer issues, linked to an existing invoice or customer. Status and priority are optional.',
    permission: 'issues.import',
    icon: LifeBuoy,
  },
];

export const MODULE_TITLE: Record<ImportModuleKey, string> = { main: 'Main Data', customers: 'Customers', sales: 'Sales', issues: 'Issues' };

export const MODE_LABEL: Record<ImportMode, string> = { SKIP: 'Skip existing', UPDATE: 'Update existing' };

export const HISTORY_STATUS_OPTIONS: { label: string; value: Exclude<ImportStatus, 'DRAFT'> }[] = [
  { label: 'Processing', value: 'PROCESSING' },
  { label: 'Completed', value: 'COMPLETED' },
  { label: 'Completed with issues', value: 'COMPLETED_WITH_ERRORS' },
  { label: 'Failed', value: 'FAILED' },
];

/** "2 min 05 s" between two ISO timestamps (or until now). */
export function formatDuration(from: string | null, to: string | null): string {
  if (!from) return '—';
  const ms = (to ? new Date(to).getTime() : Date.now()) - new Date(from).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const s = Math.round(ms / 1000);
  if (s < 1) return '< 1 s';
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
