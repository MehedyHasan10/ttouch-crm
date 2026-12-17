'use client';

import { Loader2 } from 'lucide-react';
import { AuthProvider } from '@/providers/auth-provider';
import { AppSidebar } from '@/components/layout/app-sidebar';
import { AppHeader } from '@/components/layout/app-header';
import { usePersistentState } from '@/hooks/use-persistent-state';

function FullPageLoader() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <Loader2 className="text-muted-foreground size-6 animate-spin" aria-label="Loading" />
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = usePersistentState('crm.sidebar.collapsed', false);
  return (
    <div className="flex min-h-dvh">
      <AppSidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader />
        <main className="flex min-w-0 flex-1 flex-col gap-4 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider fallback={<FullPageLoader />}>
      <Shell>{children}</Shell>
    </AuthProvider>
  );
}
