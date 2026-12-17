'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PanelLeftClose, PanelLeftOpen, Store } from 'lucide-react';
import { cn } from '@/lib/utils';
import { NAVIGATION } from '@/lib/navigation';
import { useAuth } from '@/providers/auth-provider';
import { Hint } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';

export function SidebarNav({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { can } = useAuth();
  return (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
      {NAVIGATION.map((group) => {
        const items = group.items.filter((i) => can(...i.permissions));
        if (!items.length) return null;
        return (
          <div key={group.label} className="flex flex-col gap-1">
            {!collapsed && <p className="text-muted-foreground px-2 pb-1 text-[11px] font-semibold tracking-wider uppercase">{group.label}</p>}
            {items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const link = (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  className={cn(
                    'flex h-9 items-center gap-3 rounded-md px-2.5 text-sm font-medium transition-colors',
                    active ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent/60',
                    collapsed && 'justify-center px-0',
                  )}
                  aria-current={active ? 'page' : undefined}
                >
                  <item.icon className="size-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.title}</span>}
                </Link>
              );
              return collapsed ? (
                <Hint key={item.href} label={item.title} side="right">
                  {link}
                </Hint>
              ) : (
                link
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

export function Brand({ collapsed = false }: { collapsed?: boolean }) {
  const { user } = useAuth();
  return (
    <Link href="/dashboard" className={cn('flex items-center gap-2.5', collapsed && 'justify-center')}>
      <span className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-lg">
        <Store className="size-4" />
      </span>
      {!collapsed && (
        <span className="min-w-0">
          <span className="block truncate text-sm leading-tight font-semibold">{user.organizationName || 'Centralized CRM'}</span>
          <span className="text-muted-foreground block text-[11px] leading-tight">Customer Care CRM</span>
        </span>
      )}
    </Link>
  );
}

export function AppSidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <aside
      className={cn(
        'bg-sidebar border-sidebar-border sticky top-0 hidden h-dvh shrink-0 flex-col border-r transition-[width] duration-200 lg:flex',
        collapsed ? 'w-[64px]' : 'w-60',
      )}
    >
      <div className={cn('flex h-14 items-center border-b px-4', collapsed && 'justify-center px-2')}>
        <Brand collapsed={collapsed} />
      </div>
      <SidebarNav collapsed={collapsed} />
      <div className={cn('border-t p-2', collapsed ? 'flex justify-center' : 'flex justify-end')}>
        <Button variant="ghost" size="icon-sm" onClick={onToggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </Button>
      </div>
    </aside>
  );
}
