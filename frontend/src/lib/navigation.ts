import {
  BarChart3,
  Crown,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LifeBuoy,
  Map,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Upload,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  /** Visible when the user holds any of these permissions. */
  permissions: string[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAVIGATION: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { title: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, permissions: ['dashboard.view'] },
      { title: 'Heatmap', href: '/heatmap', icon: Map, permissions: ['dashboard.view'] },
    ],
  },
  {
    label: 'CRM',
    items: [
      { title: 'Main Data', href: '/main-data', icon: FileSpreadsheet, permissions: ['main.view'] },
      { title: 'Customers', href: '/customers', icon: Users, permissions: ['customers.view'] },
      { title: 'MVP Customers', href: '/mvp-customers', icon: Crown, permissions: ['customers.view'] },
      { title: 'Sales', href: '/sales', icon: ShoppingBag, permissions: ['sales.view'] },
      { title: 'Issues', href: '/issues', icon: LifeBuoy, permissions: ['issues.view'] },
    ],
  },
  {
    label: 'Data',
    items: [
      { title: 'Bulk Upload', href: '/imports', icon: Upload, permissions: ['imports.view', 'main.import', 'customers.import', 'sales.import', 'issues.import'] },
      { title: 'Reports', href: '/reports', icon: BarChart3, permissions: ['reports.view'] },
    ],
  },
  {
    label: 'Administration',
    items: [
      { title: 'Users', href: '/users', icon: UserCog, permissions: ['users.manage'] },
      { title: 'Roles & Permissions', href: '/roles', icon: ShieldCheck, permissions: ['roles.manage'] },
      { title: 'Activity Logs', href: '/activity-logs', icon: History, permissions: ['audit.view'] },
      { title: 'Settings', href: '/settings', icon: Settings, permissions: ['settings.manage'] },
    ],
  },
];
