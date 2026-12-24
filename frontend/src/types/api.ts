/** Shapes returned by the Centralized CRM API (/api/v1). Money values are fixed 2-decimal strings. */

export type IsdOsd = 'ISD' | 'OSD';
export type IssueStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type IssuePriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export interface ApiItem<T> {
  data: T;
  message?: string;
  warnings?: string[];
}

export interface ApiMessage {
  message: string;
  count?: number;
}

export interface FieldError {
  field: string;
  message: string;
}

/* ───────── Auth ───────── */

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  username: string | null;
  roleId: string;
  roleName: string;
  permissions: string[];
  organizationName?: string;
  /** WhatsApp is on and usable, so the Send buttons are shown. */
  whatsappEnabled?: boolean;
}

export interface SessionInfo {
  id: string;
  current: boolean;
  userAgent: string;
  ip: string;
  persistent: boolean;
  createdAt: string;
  lastUsedAt: string;
}

/* ───────── Main Data ───────── */

export interface MainRecord {
  id: string;
  salesId: string;
  customerRef: string;
  customerId: string;
  date: string;
  invoice: string;
  name: string;
  address: string;
  phone: string;
  quantity: number;
  price: string;
  dc: string;
  advance: string;
  cod: string;
  ld: string;
  cr: string;
  issue: string;
  issueRef: string | null;
  issueStatus: IssueStatus | null;
  issueCount: number;
  riskCheck: string;
  isdOsd: IsdOsd | null;
  district: string;
  division: string;
  note: string;
  discount: string;
  agent: string;
  createdAt: string;
  updatedAt: string;
}

/* ───────── Customers ───────── */

export interface Customer {
  id: string;
  customerId: string;
  name: string;
  phone: string;
  address: string;
  ld: string;
  riskCheck: string;
  /** Set when the risk came from a Delivery Lens check. */
  riskCheckedAt: string | null;
  riskSuccessRate: number | null;
  riskFraudCount: number | null;
  isdOsd: IsdOsd | null;
  district: string;
  division: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerTotals {
  totalOrders: number;
  totalQuantity: number;
  totalOrderValue: string;
  totalCod: string;
  lastOrderDate: string;
  lastAgent: string;
  totalIssues: number;
  openIssues: number;
}

export type CustomerListItem = Customer & CustomerTotals;

export interface MvpCustomer extends Customer {
  totalOrders: number;
  cancelledOrders: number;
  /** Price + DC − Discount over non-cancelled orders. */
  totalPaid: string;
  lastOrderDate: string;
}

/* ───────── Delivery Lens risk checks ───────── */

export interface FraudReport {
  id: string;
  name: string;
  phone: string;
  details: string;
  consignmentId: string;
  image: string;
  categories: string[];
  createdAt: string;
}

export interface CourierStat {
  courier: string;
  slug: string;
  logo: string;
  total: number;
  success: number;
  cancel: number;
  successRate: number;
  rating: string;
  fraudFound: boolean;
  fraudCount: number;
  fraudMessage: string;
  fraudReports: FraudReport[];
}

export interface DeliveryLensResult {
  phone: string;
  risk: string;
  total: number;
  success: number;
  cancel: number;
  successRate: number;
  fraudFound: boolean;
  fraudCount: number;
  fraudMessage: string;
  couriers: CourierStat[];
}

export interface RiskCheckSummary {
  id: string;
  phone: string;
  provider: string;
  risk: string;
  total: number;
  success: number;
  cancel: number;
  successRate: number;
  fraudCount: number;
  checkedBy: { id: string; name: string } | null;
  createdAt: string;
}

export interface RiskCheckDetail extends RiskCheckSummary {
  result: DeliveryLensResult;
}

export interface DeliveryLensSettings {
  url: string;
  defaultUrl: string;
  tokenConfigured: boolean;
  tokenPreview: string;
  tokenUnreadable: boolean;
  tokenUpdatedAt: string | null;
}

export interface CustomerPhone {
  id: string;
  phone: string;
  isPrimary: boolean;
  source: string;
  createdAt: string;
  lastUsedAt: string;
}

export interface CustomerProfile extends Customer {
  phones: CustomerPhone[];
  aliases: string[];
  stats: {
    totalOrders: number;
    totalQuantity: number;
    totalOrderValue: string;
    totalDiscount: string;
    totalDc: string;
    totalAdvance: string;
    totalCod: string;
    totalIssues: number;
    openIssues: number;
    issuesByStatus: Partial<Record<IssueStatus, number>>;
    firstOrderDate: string;
    lastOrderDate: string;
  };
}

export interface CustomerAddress {
  id: string;
  address: string;
  district: string;
  division: string;
  isdOsd: IsdOsd | null;
  isCurrent: boolean;
  source: string;
  orders: number;
  lastOrderDate: string;
  createdAt: string;
  lastUsedAt: string;
}

export interface DuplicateGroup {
  reason: string;
  customers: CustomerListItem[];
}

export interface PotentialDuplicate extends Customer {
  matchReason: string;
}

export interface MergePreview {
  survivor: Customer & { counts: { sales: number; issues: number; phones: number; addresses: number } };
  merged: (Customer & { counts: { sales: number; issues: number; phones: number; addresses: number } })[];
  moving: { sales: number; issues: number; phones: string[]; addresses: number; customerIdsRetired: string[] };
  fieldOptions: Record<string, string[]>;
  result: Record<string, string | null>;
}

export interface MergeRecord {
  id: string;
  survivorRef: string;
  survivorCustomerId: string;
  mergedCustomerIds: string[];
  movedSales: number;
  movedIssues: number;
  reason: string;
  user: { id: string; name: string } | null;
  createdAt: string;
}

/* ───────── Sales ───────── */

export interface Sale {
  id: string;
  salesId: string;
  customerRef: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  date: string;
  invoice: string;
  quantity: number;
  price: string;
  dc: string;
  advance: string;
  discount: string;
  cod: string;
  note: string;
  agent: string;
  deliveryAddress: string;
  deliveryDistrict: string;
  deliveryDivision: string;
  deliveryIsdOsd: IsdOsd | null;
  issueCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SaleDetail extends Sale {
  issues: { id: string; date: string; cr: string; issue: string; status: IssueStatus; priority: IssuePriority; resolution: string }[];
}

export interface SalesSummary {
  orders: number;
  customers: number;
  quantity: number;
  totalPrice: string;
  totalDc: string;
  totalAdvance: string;
  totalDiscount: string;
  totalCod: string;
  averageOrderValue: string;
}

/* ───────── Issues ───────── */

export interface Issue {
  id: string;
  issueId: string;
  customerRef: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  saleRef: string | null;
  invoice: string;
  /** Agent of the linked invoice. */
  agent: string;
  date: string;
  cr: string;
  issue: string;
  status: IssueStatus;
  priority: IssuePriority;
  resolution: string;
  note: string;
  assignedTo: { id: string; name: string } | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IssuesSummary {
  total: number;
  open: number;
  byStatus: Record<IssueStatus, number>;
  byPriority: Record<IssuePriority, number>;
}

/* ───────── Imports ───────── */

export type ImportModuleKey = 'main' | 'customers' | 'sales' | 'issues';
export type ImportRowStatus = 'CREATED' | 'UPDATED' | 'SKIPPED' | 'CONFLICT' | 'ERROR';
export type ImportStatus = 'DRAFT' | 'PROCESSING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED';
export type ImportMode = 'SKIP' | 'UPDATE';
export type StatusCounts = Record<ImportRowStatus, number>;

export interface ImportFieldDef {
  key: string;
  label: string;
  hint: string;
}

export interface ImportModuleFields {
  module: ImportModuleKey;
  title: string;
  fields: ImportFieldDef[];
  requiredMappings: (string | string[])[];
}

export interface ImportUpload {
  batchId: string;
  module: ImportModuleKey;
  fileName: string;
  headerRow: number;
  headers: string[];
  totalRows: number;
  mapping: Record<string, number>;
  sampleRows: string[][];
}

export interface ImportPreviewRow {
  rowNumber: number;
  status: ImportRowStatus;
  message: string;
  invoice?: string;
  customerId?: string;
  phone?: string;
  name?: string;
}

export interface ImportPreview {
  batchId: string;
  totalRows: number;
  mode: ImportMode;
  counts: StatusCounts;
  rows: ImportPreviewRow[];
}

export interface ImportBatch {
  id: string;
  module: ImportModuleKey;
  moduleTitle: string;
  fileName: string;
  status: ImportStatus;
  mode: ImportMode | null;
  totalRows: number;
  processedRows: number;
  counts: StatusCounts;
  failureReason: string;
  user: { id: string; name: string };
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface ImportRowResult {
  id: string;
  rowNumber: number;
  status: ImportRowStatus;
  message: string;
  data: Record<string, string>;
  entityId: string | null;
}

/* ───────── Dashboard & reports ───────── */

export interface DashboardSummary {
  range: { from: string; to: string; bucket: 'day' | 'week' | 'month' };
  totals: { customers: number; sales: number; issues: number; openIssues: number };
  period: {
    orders: number;
    revenue: string;
    cod: string;
    quantity: number;
    discount: string;
    dc: string;
    advance: string;
    averageOrderValue: string;
    newCustomers: number;
    issues: number;
    change: { orders: number | null; revenue: number | null; newCustomers: number | null };
  };
  trend: { bucket: string; orders: number; revenue: number; cod: number }[];
  issuesByStatus: { status: IssueStatus; count: number }[];
  topDistricts: { name: string; orders: number; revenue: number }[];
  divisions: { name: string; orders: number; revenue: number }[];
  isdOsd: { name: string; orders: number; revenue: number }[];
  recentSales: Sale[];
  recentIssues: Issue[];
}

export type ReportType =
  | 'sales-by-period'
  | 'sales-by-district'
  | 'sales-by-division'
  | 'sales-by-zone'
  | 'sales-by-agent'
  | 'top-customers'
  | 'issues-by-status'
  | 'issues-by-period'
  | 'customer-growth';

export interface ReportColumn {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'money' | 'date';
}

export interface Report {
  type: ReportType;
  title: string;
  range: { from: string; to: string; bucket: 'day' | 'week' | 'month' };
  columns: ReportColumn[];
  rows: Record<string, string | number>[];
  totals?: Record<string, string | number>;
}

/* ───────── Administration ───────── */

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  username: string | null;
  isActive: boolean;
  isLocked: boolean;
  roleId: string;
  role: { id: string; name: string };
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Role {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  isSystem: boolean;
  userCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PermissionGroup {
  module: string;
  permissions: { key: string; label: string }[];
}

export interface AuditLog {
  id: string;
  userId: string | null;
  user: { id: string; name: string; email: string } | null;
  action: string;
  entity: string;
  entityId: string | null;
  customerId: string | null;
  summary: string;
  changes: Record<string, unknown> | null;
  ip: string;
  userAgent: string;
  createdAt: string;
}

export interface AppSettings {
  organizationName: string;
  customerIdPrefix: string;
  customerIdStart: number;
  nextCustomerId: string;
  deliveryLensConfigured: boolean;
  whatsappConfigured: boolean;
}

/* ───────── WhatsApp ───────── */

export type WhatsAppProvider = 'link' | 'cloud';

export interface WhatsAppTemplate {
  id: string;
  name: string;
  body: string;
  /** Meta-approved template name; only needed outside the 24-hour window. */
  metaName: string;
  isDefault: boolean;
}

export interface WhatsAppSettings {
  enabled: boolean;
  provider: WhatsAppProvider;
  countryCode: string;
  apiVersion: string;
  phoneNumberId: string;
  templates: WhatsAppTemplate[];
  tokenConfigured: boolean;
  tokenPreview: string;
  tokenUnreadable: boolean;
  tokenUpdatedAt: string | null;
  /** The Send button is shown only when this is true. */
  ready: boolean;
  defaults: { countryCode: string; apiVersion: string; templates: WhatsAppTemplate[] };
}

/** Templates already rendered with one customer's values. */
export interface CustomerWhatsApp {
  enabled: boolean;
  provider: WhatsAppProvider;
  ready: boolean;
  customerId: string;
  name: string;
  phone: string;
  /** International digits, or null when the number is not a valid mobile. */
  to: string | null;
  templates: WhatsAppTemplate[];
  variables: Record<string, string>;
}

export interface WhatsAppSendResult {
  provider: WhatsAppProvider;
  phone: string;
  to: string;
  body: string;
  templateId: string | null;
  templateName: string | null;
  /** link provider: the URL the browser must open. */
  link: string | null;
  /** cloud provider: Meta's message id. */
  messageId: string | null;
}

export interface WhatsAppTestResult {
  provider: WhatsAppProvider;
  to: string;
  body: string;
  link: string | null;
  messageId: string | null;
}

/* ───────── Geographic heatmap ───────── */

export interface DistrictStats {
  district: string;
  division: string;
  customers: number;
  orders: number;
  cancelledOrders: number;
  revenue: string;
  issues: number;
  /** Of `orders`, how many were placed by reading the address rather than a recorded district. */
  inferredOrders: number;
}

export interface GeoSummary {
  districts: DistrictStats[];
  totals: {
    customers: number;
    orders: number;
    cancelledOrders: number;
    revenue: string;
    issues: number;
    districtsWithNoOrders: number;
  };
  coverage: {
    ordersRecorded: number;
    ordersInferred: number;
    /** Has an address, but no district could be read from it. */
    ordersUnplaced: number;
    ordersNoAddress: number;
    totalOrders: number;
    inferEnabled: boolean;
  };
  unmapped: { name: string; orders: number; issues: number; revenue: string }[];
  range: { from: string; to: string } | null;
}

export interface FilterOptions {
  districts: string[];
  divisions: string[];
  riskChecks: string[];
  agents: string[];
}
