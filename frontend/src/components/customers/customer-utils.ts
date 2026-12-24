import { customerService } from '@/services/modules';

/**
 * Query keys for the Customers module. Everything about one customer lives
 * under ['customer', id] so a single invalidation refreshes the whole profile.
 */
export const customerKeys = {
  list: ['customers'] as const,
  profile: (id: string) => ['customer', id] as const,
  sales: (id: string) => ['customer', id, 'sales'] as const,
  issues: (id: string) => ['customer', id, 'issues'] as const,
  addresses: (id: string) => ['customer', id, 'addresses'] as const,
  activity: (id: string) => ['customer', id, 'activity'] as const,
  duplicates: ['customer-duplicates'] as const,
  merges: ['customer-merges'] as const,
};

export function customerProfileQuery(id: string) {
  return {
    queryKey: customerKeys.profile(id),
    queryFn: () => customerService.get(id).then((r) => r.data),
  };
}

/** Labels for customer / sale / issue fields as they appear in audit changes and merge choices. */
export const FIELD_LABELS: Record<string, string> = {
  customerId: 'Customer ID',
  name: 'Name',
  phone: 'Phone No',
  alternatePhones: 'Alternate phones',
  address: 'Address',
  ld: 'LD',
  riskCheck: 'Risk Check',
  isdOsd: 'ISD/OSD',
  district: 'District',
  division: 'Division',
  date: 'Date',
  invoice: 'Invoice',
  quantity: 'Quantity',
  price: 'Price',
  dc: 'DC',
  advance: 'Advance',
  discount: 'Discount',
  cod: 'COD',
  note: 'Note',
  cr: 'CR',
  issue: 'Issue',
  status: 'Status',
  priority: 'Priority',
  resolution: 'Resolution',
  assignedTo: 'Assigned to',
  assignedToId: 'Assigned to',
  deliveryAddress: 'Delivery address',
  deliveryDistrict: 'Delivery district',
  deliveryDivision: 'Delivery division',
  deliveryIsdOsd: 'Delivery ISD/OSD',
  customerRef: 'Customer',
  reason: 'Reason',
};

export function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
}

const SOURCES: Record<string, string> = {
  MANUAL: 'Manual entry',
  IMPORT: 'Bulk upload',
  SALE: 'From an order',
  MERGE: 'From a merge',
};

export function sourceLabel(source: string): string {
  return SOURCES[source] ?? source;
}

/** Badge tone for an audit action. */
export function actionTone(action: string): 'success' | 'info' | 'destructive' | 'warning' | 'muted' | 'secondary' {
  switch (action) {
    case 'CREATE':
    case 'IMPORT':
      return 'success';
    case 'UPDATE':
      return 'info';
    case 'DELETE':
      return 'destructive';
    case 'MERGE':
    case 'RISK_CHECK':
      return 'warning';
    case 'EXPORT':
      return 'muted';
    default:
      return 'secondary';
  }
}

/** Calendar date of a timestamp in the viewer's time zone, e.g. "17 Dec 2026". */
export function formatLocalDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
