/**
 * Typed wrappers for every API endpoint, grouped by module.
 * Pages use these through TanStack Query; they never call fetch directly.
 */
import { api, downloadFile, type QueryParams } from './api-client';
import type {
  ApiItem,
  ApiMessage,
  AppSettings,
  AuditLog,
  CurrentUser,
  Customer,
  CustomerAddress,
  CustomerListItem,
  CustomerPhone,
  CustomerProfile,
  CustomerWhatsApp,
  DashboardSummary,
  DeliveryLensResult,
  DeliveryLensSettings,
  DuplicateGroup,
  FilterOptions,
  GeoSummary,
  ImportBatch,
  ImportMode,
  ImportModuleFields,
  ImportModuleKey,
  ImportPreview,
  ImportRowResult,
  ImportUpload,
  Issue,
  IssuesSummary,
  MainRecord,
  MergePreview,
  MergeRecord,
  MvpCustomer,
  Paginated,
  PermissionGroup,
  PotentialDuplicate,
  Report,
  ReportType,
  RiskCheckDetail,
  RiskCheckSummary,
  Role,
  Sale,
  SaleDetail,
  SalesSummary,
  SessionInfo,
  UserRecord,
  WhatsAppSendResult,
  WhatsAppSettings,
  WhatsAppTestResult,
} from '@/types/api';

export type ExportFormat = 'xlsx' | 'csv';
export type ExportScope = 'all' | 'filtered' | 'selected';
export interface ExportRequest {
  format: ExportFormat;
  scope: ExportScope;
  ids?: string[];
  filters?: QueryParams;
  columns?: string[];
}

function exporter(path: string, name: string) {
  return (req: ExportRequest) => downloadFile(path, { method: 'POST', body: req, fallbackName: `${name}.${req.format}` });
}

/* ───────── Auth ───────── */

export const authService = {
  login: (body: { login: string; password: string; remember: boolean }) => api.post<ApiItem<CurrentUser>>('/auth/login', body),
  logout: () => api.post<ApiMessage>('/auth/logout'),
  me: () => api.get<ApiItem<CurrentUser>>('/auth/me'),
  updateProfile: (body: { name: string }) => api.patch<ApiItem<CurrentUser>>('/auth/me', body),
  changePassword: (body: { currentPassword: string; newPassword: string }) => api.post<ApiMessage>('/auth/change-password', body),
  sessions: () => api.get<ApiItem<SessionInfo[]>>('/auth/sessions'),
  revokeOtherSessions: () => api.delete<ApiMessage>('/auth/sessions'),
};

/* ───────── Main Data ───────── */

export const mainService = {
  list: (q: QueryParams) => api.get<Paginated<MainRecord>>('/main-records', q),
  get: (id: string) => api.get<ApiItem<MainRecord>>(`/main-records/${id}`),
  create: (body: Record<string, unknown>) => api.post<ApiItem<MainRecord>>('/main-records', body),
  update: (id: string, body: Record<string, unknown>) => api.patch<ApiItem<MainRecord>>(`/main-records/${id}`, body),
  remove: (id: string) => api.delete<ApiMessage>(`/main-records/${id}`),
  bulkDelete: (ids: string[]) => api.post<ApiMessage>('/main-records/bulk-delete', { ids }),
  export: exporter('/main-records/export', 'main-data'),
};

/* ───────── Customers ───────── */

export const customerService = {
  list: (q: QueryParams) => api.get<Paginated<CustomerListItem>>('/customers', q),
  search: (q: string) => api.get<ApiItem<Customer[]>>('/customers/search', { q }),
  lookup: (params: { phone?: string; customerId?: string }) => api.get<ApiItem<CustomerListItem | null>>('/customers/lookup', params),
  checkDuplicates: (body: { name?: string; phone?: string; address?: string; district?: string }) =>
    api.post<ApiItem<PotentialDuplicate[]>>('/customers/duplicates/check', body),
  duplicates: () => api.get<ApiItem<DuplicateGroup[]>>('/customers/duplicates'),
  get: (id: string) => api.get<ApiItem<CustomerProfile>>(`/customers/${id}`),
  sales: (id: string, q: QueryParams) => api.get<Paginated<Sale>>(`/customers/${id}/sales`, q),
  issues: (id: string, q: QueryParams) => api.get<Paginated<Issue>>(`/customers/${id}/issues`, q),
  addresses: (id: string) => api.get<ApiItem<{ addresses: CustomerAddress[]; phones: CustomerPhone[] }>>(`/customers/${id}/addresses`),
  activity: (id: string, q: QueryParams) => api.get<Paginated<AuditLog>>(`/customers/${id}/activity`, q),
  create: (body: Record<string, unknown>) => api.post<ApiItem<Customer>>('/customers', body),
  update: (id: string, body: Record<string, unknown>) => api.patch<ApiItem<Customer>>(`/customers/${id}`, body),
  remove: (id: string) => api.delete<ApiMessage>(`/customers/${id}`),
  bulkDelete: (ids: string[]) => api.post<ApiMessage>('/customers/bulk-delete', { ids }),
  export: exporter('/customers/export', 'customers'),
  exportHistory: (id: string) => downloadFile(`/customers/${id}/export`, { fallbackName: 'customer-history.xlsx' }),
  mergePreview: (body: { survivorId: string; mergeIds: string[] }) => api.post<ApiItem<MergePreview>>('/customers/merge/preview', body),
  merge: (body: { survivorId: string; mergeIds: string[]; reason: string; fields?: Record<string, string | null> }) =>
    api.post<ApiItem<{ customer: Customer; movedSales: number; movedIssues: number; mergeId: string }>>('/customers/merge', body),
  merges: (customerRef?: string) => api.get<ApiItem<MergeRecord[]>>('/customers/merges', { customerRef }),
  mvp: (q: QueryParams) => api.get<Paginated<MvpCustomer>>('/customers/mvp', q),
  riskChecks: (id: string, checkId?: string) =>
    api.get<ApiItem<{ check: RiskCheckDetail | null; history: RiskCheckSummary[] }>>(`/customers/${id}/risk-check`, { checkId }),
  runRiskCheck: (id: string) => api.post<ApiItem<{ customer: Customer; check: RiskCheckDetail }>>(`/customers/${id}/risk-check`),
  whatsapp: (id: string) => api.get<ApiItem<CustomerWhatsApp>>(`/customers/${id}/whatsapp`),
  sendWhatsapp: (id: string, body: { templateId?: string; body?: string }) => api.post<ApiItem<WhatsAppSendResult>>(`/customers/${id}/whatsapp`, body),
};

/* ───────── Sales ───────── */

export const saleService = {
  list: (q: QueryParams) => api.get<Paginated<Sale>>('/sales', q),
  summary: (q: QueryParams) => api.get<ApiItem<SalesSummary>>('/sales/summary', q),
  get: (id: string) => api.get<ApiItem<SaleDetail>>(`/sales/${id}`),
  create: (body: Record<string, unknown>) => api.post<ApiItem<Sale>>('/sales', body),
  update: (id: string, body: Record<string, unknown>) => api.patch<ApiItem<Sale>>(`/sales/${id}`, body),
  remove: (id: string) => api.delete<ApiMessage>(`/sales/${id}`),
  bulkDelete: (ids: string[]) => api.post<ApiMessage>('/sales/bulk-delete', { ids }),
  export: exporter('/sales/export', 'sales'),
};

/* ───────── Issues ───────── */

export const issueService = {
  list: (q: QueryParams) => api.get<Paginated<Issue>>('/issues', q),
  summary: (q: QueryParams) => api.get<ApiItem<IssuesSummary>>('/issues/summary', q),
  get: (id: string) => api.get<ApiItem<Issue>>(`/issues/${id}`),
  create: (body: Record<string, unknown>) => api.post<ApiItem<Issue>>('/issues', body),
  update: (id: string, body: Record<string, unknown>) => api.patch<ApiItem<Issue>>(`/issues/${id}`, body),
  remove: (id: string) => api.delete<ApiMessage>(`/issues/${id}`),
  bulkDelete: (ids: string[]) => api.post<ApiMessage>('/issues/bulk-delete', { ids }),
  export: exporter('/issues/export', 'issues'),
};

/* ───────── Bulk upload ───────── */

export const importService = {
  fields: (module: ImportModuleKey) => api.get<ApiItem<ImportModuleFields>>(`/imports/modules/${module}`),
  template: (module: ImportModuleKey, format: ExportFormat) =>
    downloadFile(`/imports/templates/${module}`, { query: { format }, fallbackName: `${module}-template.${format}` }),
  upload: (module: ImportModuleKey, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.post<ApiItem<ImportUpload>>(`/imports/${module}/upload`, form);
  },
  preview: (batchId: string, mapping: Record<string, number>, mode: ImportMode) =>
    api.post<ApiItem<ImportPreview>>(`/imports/${batchId}/preview`, { mapping, mode }),
  commit: (batchId: string, mapping: Record<string, number>, mode: ImportMode) =>
    api.post<ApiItem<ImportBatch>>(`/imports/${batchId}/commit`, { mapping, mode }),
  cancel: (batchId: string) => api.delete<ApiMessage>(`/imports/${batchId}`),
  get: (batchId: string) => api.get<ApiItem<ImportBatch>>(`/imports/${batchId}`),
  list: (q: QueryParams) => api.get<Paginated<ImportBatch>>('/imports', q),
  rows: (batchId: string, q: QueryParams) => api.get<Paginated<ImportRowResult>>(`/imports/${batchId}/rows`, q),
  exportRows: (batchId: string, status: string, format: ExportFormat = 'xlsx') =>
    downloadFile(`/imports/${batchId}/rows/export`, { query: { status, format }, fallbackName: `import-rows.${format}` }),
};

/* ───────── Dashboard & reports ───────── */

export const dashboardService = {
  summary: (q: QueryParams) => api.get<ApiItem<DashboardSummary>>('/dashboard', q),
  geo: (q: QueryParams) => api.get<ApiItem<GeoSummary>>('/dashboard/geo', q),
};

export const reportService = {
  get: (type: ReportType, q: QueryParams) => api.get<ApiItem<Report>>(`/reports/${type}`, q),
  export: (type: ReportType, q: QueryParams & { format: ExportFormat }) =>
    downloadFile(`/reports/${type}/export`, { query: q, fallbackName: `report-${type}.${q.format}` }),
};

/* ───────── Administration ───────── */

export const userService = {
  list: () => api.get<ApiItem<UserRecord[]>>('/users'),
  assignable: () => api.get<ApiItem<{ id: string; name: string }[]>>('/users/assignable'),
  create: (body: Record<string, unknown>) => api.post<ApiItem<UserRecord>>('/users', body),
  update: (id: string, body: Record<string, unknown>) => api.patch<ApiItem<UserRecord>>(`/users/${id}`, body),
  resetPassword: (id: string, password: string) => api.post<ApiMessage>(`/users/${id}/reset-password`, { password }),
};

export const roleService = {
  list: () => api.get<ApiItem<Role[]>>('/roles'),
  permissions: () => api.get<ApiItem<PermissionGroup[]>>('/roles/permissions'),
  create: (body: { name: string; description: string; permissions: string[] }) => api.post<ApiItem<Role>>('/roles', body),
  update: (id: string, body: { name: string; description: string; permissions: string[] }) => api.patch<ApiItem<Role>>(`/roles/${id}`, body),
  remove: (id: string) => api.delete<ApiMessage>(`/roles/${id}`),
};

export const auditService = {
  list: (q: QueryParams) => api.get<Paginated<AuditLog>>('/audit-logs', q),
  filters: () => api.get<ApiItem<{ entities: string[]; actions: string[] }>>('/audit-logs/filters'),
};

export const settingsService = {
  get: () => api.get<ApiItem<AppSettings>>('/settings'),
  update: (body: Partial<Pick<AppSettings, 'organizationName' | 'customerIdPrefix' | 'customerIdStart'>>) => api.patch<ApiItem<AppSettings>>('/settings', body),
  deliveryLens: () => api.get<ApiItem<DeliveryLensSettings>>('/settings/delivery-lens'),
  updateDeliveryLens: (body: { url?: string; token?: string; clearToken?: boolean }) =>
    api.patch<ApiItem<DeliveryLensSettings>>('/settings/delivery-lens', body),
  testDeliveryLens: (phone: string) => api.post<ApiItem<DeliveryLensResult>>('/settings/delivery-lens/test', { phone }),
  whatsapp: () => api.get<ApiItem<WhatsAppSettings>>('/settings/whatsapp'),
  updateWhatsapp: (body: Record<string, unknown>) => api.patch<ApiItem<WhatsAppSettings>>('/settings/whatsapp', body),
  testWhatsapp: (body: { phone: string; body?: string }) => api.post<ApiItem<WhatsAppTestResult>>('/settings/whatsapp/test', body),
};

export const metaService = {
  filterOptions: () => api.get<ApiItem<FilterOptions>>('/meta/filter-options'),
  geo: () => api.get<ApiItem<Record<string, string[]>>>('/meta/geo'),
};
