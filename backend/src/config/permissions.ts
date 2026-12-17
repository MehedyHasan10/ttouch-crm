/**
 * Action-based permission catalog. Roles store a list of these keys;
 * the Super Admin role stores the wildcard "*".
 */
export const PERMISSION_GROUPS = [
  { module: 'Dashboard', permissions: [{ key: 'dashboard.view', label: 'View dashboard' }] },
  {
    module: 'Main Data',
    permissions: [
      { key: 'main.view', label: 'View records' },
      { key: 'main.create', label: 'Create records' },
      { key: 'main.update', label: 'Edit records' },
      { key: 'main.delete', label: 'Delete records' },
      { key: 'main.import', label: 'Bulk upload' },
      { key: 'main.export', label: 'Export' },
    ],
  },
  {
    module: 'Customers',
    permissions: [
      { key: 'customers.view', label: 'View customers' },
      { key: 'customers.create', label: 'Create customers' },
      { key: 'customers.update', label: 'Edit customers' },
      { key: 'customers.delete', label: 'Delete customers' },
      { key: 'customers.merge', label: 'Merge customers' },
      { key: 'customers.import', label: 'Bulk upload' },
      { key: 'customers.export', label: 'Export' },
    ],
  },
  {
    module: 'Sales',
    permissions: [
      { key: 'sales.view', label: 'View sales' },
      { key: 'sales.create', label: 'Create sales' },
      { key: 'sales.update', label: 'Edit sales' },
      { key: 'sales.delete', label: 'Delete sales' },
      { key: 'sales.import', label: 'Bulk upload' },
      { key: 'sales.export', label: 'Export' },
    ],
  },
  {
    module: 'Issues',
    permissions: [
      { key: 'issues.view', label: 'View issues' },
      { key: 'issues.create', label: 'Create issues' },
      { key: 'issues.update', label: 'Edit issues' },
      { key: 'issues.delete', label: 'Delete issues' },
      { key: 'issues.import', label: 'Bulk upload' },
      { key: 'issues.export', label: 'Export' },
    ],
  },
  {
    module: 'Reports',
    permissions: [
      { key: 'reports.view', label: 'View reports' },
      { key: 'reports.export', label: 'Export reports' },
    ],
  },
  { module: 'Imports', permissions: [{ key: 'imports.view', label: 'View import history' }] },
  {
    module: 'Administration',
    permissions: [
      { key: 'users.manage', label: 'Manage users' },
      { key: 'roles.manage', label: 'Manage roles' },
      { key: 'audit.view', label: 'View activity logs' },
      { key: 'settings.manage', label: 'Manage settings' },
    ],
  },
] as const;

export type Permission = (typeof PERMISSION_GROUPS)[number]['permissions'][number]['key'];

export const ALL_PERMISSIONS: Permission[] = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key));

export const WILDCARD = '*';

const viewAll: Permission[] = [
  'dashboard.view',
  'main.view',
  'customers.view',
  'sales.view',
  'issues.view',
];

/** Roles created by the seed. Super Admin is protected and cannot be edited or deleted. */
export const DEFAULT_ROLES: { name: string; description: string; permissions: string[]; isSystem: boolean }[] = [
  { name: 'Super Admin', description: 'Unrestricted access to every module and setting.', permissions: [WILDCARD], isSystem: true },
  {
    name: 'Admin',
    description: 'Manages all CRM data, users and imports. Cannot edit roles or settings.',
    permissions: ALL_PERMISSIONS.filter((p) => !['roles.manage', 'settings.manage'].includes(p)),
    isSystem: false,
  },
  {
    name: 'Manager',
    description: 'Manages customer, sales and issue data, including imports, exports and merges.',
    permissions: [
      ...viewAll,
      'main.create', 'main.update', 'main.delete', 'main.import', 'main.export',
      'customers.create', 'customers.update', 'customers.merge', 'customers.import', 'customers.export',
      'sales.create', 'sales.update', 'sales.delete', 'sales.import', 'sales.export',
      'issues.create', 'issues.update', 'issues.delete', 'issues.import', 'issues.export',
      'reports.view', 'reports.export', 'imports.view', 'audit.view',
    ],
    isSystem: false,
  },
  {
    name: 'Customer Care Executive',
    description: 'Day-to-day data entry: creates and edits records and handles customer issues.',
    permissions: [
      ...viewAll,
      'main.create', 'main.update',
      'customers.create', 'customers.update',
      'sales.create', 'sales.update',
      'issues.create', 'issues.update',
    ],
    isSystem: false,
  },
  { name: 'Viewer', description: 'Read-only access to CRM data and reports.', permissions: [...viewAll, 'reports.view'], isSystem: false },
];

export function hasPermission(granted: readonly string[], required: string): boolean {
  return granted.includes(WILDCARD) || granted.includes(required);
}
