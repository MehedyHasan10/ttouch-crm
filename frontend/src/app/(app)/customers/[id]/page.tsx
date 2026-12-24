'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import {
  ArrowLeft,
  BadgePercent,
  Banknote,
  CalendarClock,
  CalendarPlus,
  Download,
  GitMerge,
  HandCoins,
  LifeBuoy,
  Loader2,
  MapPin,
  Package,
  Pencil,
  Phone,
  RefreshCw,
  ShoppingBag,
  Trash2,
  Truck,
  UserX,
  Wallet,
} from 'lucide-react';
import { customerService } from '@/services/modules';
import { ApiError, errorMessage } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { formatCurrency, formatDate, formatNumber, pluralize } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Hint } from '@/components/ui/tooltip';
import { StatCard } from '@/components/shared/stat-card';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { IsdOsdBadge, RiskBadge } from '@/components/shared/badges';
import { CustomerForm } from '@/components/customers/customer-form';
import { MergeDialog } from '@/components/customers/merge-dialog';
import { CustomerOverview } from '@/components/customers/customer-overview';
import { WhatsAppSend } from '@/components/whatsapp/whatsapp-send';
import { CustomerSalesHistory } from '@/components/customers/customer-sales-history';
import { CustomerIssueHistory } from '@/components/customers/customer-issue-history';
import { CustomerAddressHistory } from '@/components/customers/customer-address-history';
import { CustomerActivity } from '@/components/customers/customer-activity';
import { customerKeys, customerProfileQuery, formatLocalDate } from '@/components/customers/customer-utils';
import type { CustomerProfile } from '@/types/api';

type Tab = 'overview' | 'sales' | 'issues' | 'addresses' | 'activity';

const CUSTOMER_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/;

function ProfileSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 10 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-9 w-96 max-w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function NotFoundState({ id }: { id: string }) {
  return (
    <Card className="mx-auto mt-6 w-full max-w-lg">
      <CardContent className="flex flex-col items-center gap-3 py-6 text-center">
        <span className="bg-muted text-muted-foreground flex size-12 items-center justify-center rounded-full">
          <UserX className="size-6" />
        </span>
        <h1 className="text-lg font-semibold">Customer not found</h1>
        <p className="text-muted-foreground text-sm">
          There is no customer <span className="font-mono">{id}</span>. The profile may have been deleted, or merged into another customer — search for the
          old Customer ID or phone number to find the surviving profile.
        </p>
        <Button asChild>
          <Link href="/customers">
            <ArrowLeft /> Back to customers
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export default function CustomerProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = useAuth();
  const [tab, setTab] = React.useState<Tab>('overview');
  const [editOpen, setEditOpen] = React.useState(false);
  const [mergeOpen, setMergeOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [lookupDoneFor, setLookupDoneFor] = React.useState<string | null>(null);

  const profileQuery = useQuery({ ...customerProfileQuery(id), meta: { silent: true } });
  const customer = profileQuery.data;
  const notFound = profileQuery.error instanceof ApiError && profileQuery.error.status === 404;
  const canResolve = notFound && CUSTOMER_ID.test(id);

  // A link may use a Customer ID (or a retired, merged one) instead of the internal id: resolve it to the profile.
  React.useEffect(() => {
    if (!canResolve) return;
    let cancelled = false;
    customerService
      .lookup({ customerId: id })
      .then((res) => {
        if (cancelled) return;
        if (res.data && res.data.id !== id) router.replace(`/customers/${res.data.id}`);
        else setLookupDoneFor(id);
      })
      .catch(() => !cancelled && setLookupDoneFor(id));
    return () => {
      cancelled = true;
    };
  }, [canResolve, id, router]);

  React.useEffect(() => {
    if (customer) document.title = `${customer.name} · ${customer.customerId}`;
  }, [customer]);

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: customerKeys.profile(id) });
    void queryClient.invalidateQueries({ queryKey: customerKeys.list });
  };

  const exportHistory = async () => {
    setExporting(true);
    const toastId = toast.loading('Preparing customer history…');
    try {
      await customerService.exportHistory(id);
      toast.update(toastId, { render: 'Customer history downloaded', type: 'success', isLoading: false, autoClose: 3000 });
    } catch (e) {
      toast.update(toastId, { render: errorMessage(e), type: 'error', isLoading: false, autoClose: 5000 });
    } finally {
      setExporting(false);
    }
  };

  const confirmDelete = async () => {
    try {
      const res = await customerService.remove(id);
      toast.success(res.message);
      queryClient.removeQueries({ queryKey: customerKeys.profile(id) });
      void queryClient.invalidateQueries({ queryKey: customerKeys.list });
      router.push('/customers');
    } catch (e) {
      toast.error(errorMessage(e));
      throw e;
    }
  };

  if (profileQuery.isLoading || (canResolve && lookupDoneFor !== id)) return <ProfileSkeleton />;
  if (notFound) return <NotFoundState id={id} />;
  if (profileQuery.isError || !customer) {
    return (
      <Card className="mx-auto mt-6 w-full max-w-lg">
        <CardContent className="flex flex-col items-center gap-3 py-6 text-center">
          <h1 className="text-lg font-semibold">Could not load this customer</h1>
          <p className="text-muted-foreground text-sm">{errorMessage(profileQuery.error)}</p>
          <div className="flex gap-2">
            <Button variant="outline" asChild>
              <Link href="/customers">
                <ArrowLeft /> Back to customers
              </Link>
            </Button>
            <Button onClick={() => void profileQuery.refetch()}>
              <RefreshCw /> Try again
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <ProfileHeader
        customer={customer}
        actions={
          <>
            <WhatsAppSend customer={customer} variant="button" />
            {can('customers.update') && (
              <Button variant="outline" onClick={() => setEditOpen(true)}>
                <Pencil /> Edit
              </Button>
            )}
            {can('customers.export') && (
              <Button variant="outline" onClick={exportHistory} disabled={exporting}>
                {exporting ? <Loader2 className="animate-spin" /> : <Download />} Export history
              </Button>
            )}
            {can('customers.merge') && (
              <Button variant="outline" onClick={() => setMergeOpen(true)}>
                <GitMerge /> Merge another customer
              </Button>
            )}
            {can('customers.delete') && <DeleteButton customer={customer} onClick={() => setDeleteOpen(true)} />}
          </>
        }
      />

      <StatGrid customer={customer} />

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="sales">
            Sales History
            <Badge variant="muted" className="px-1.5 text-[10px]">
              {formatNumber(customer.stats.totalOrders)}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="issues">
            Issue History
            <Badge variant={customer.stats.openIssues ? 'warning' : 'muted'} className="px-1.5 text-[10px]">
              {formatNumber(customer.stats.totalIssues)}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="addresses">Address History</TabsTrigger>
          <TabsTrigger value="activity">Activity History</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <CustomerOverview customer={customer} onShowTab={setTab} />
        </TabsContent>
        <TabsContent value="sales">
          <CustomerSalesHistory customerRef={customer.id} />
        </TabsContent>
        <TabsContent value="issues">
          <CustomerIssueHistory customerRef={customer.id} />
        </TabsContent>
        <TabsContent value="addresses">
          <CustomerAddressHistory customerRef={customer.id} />
        </TabsContent>
        <TabsContent value="activity">
          <CustomerActivity customerRef={customer.id} />
        </TabsContent>
      </Tabs>

      <CustomerForm open={editOpen} onOpenChange={setEditOpen} customer={customer} onSaved={refreshAll} />
      <MergeDialog open={mergeOpen} onOpenChange={setMergeOpen} survivorId={customer.id} allowPick />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        destructive
        title={`Delete ${customer.customerId}?`}
        description={`${customer.name}'s profile, phone numbers and address history will be permanently deleted.`}
        confirmLabel="Delete customer"
        onConfirm={confirmDelete}
      />
    </>
  );
}

function ProfileHeader({ customer, actions }: { customer: CustomerProfile; actions: React.ReactNode }) {
  const location = [customer.address, customer.district, customer.division].filter(Boolean).join(', ');
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1.5">
        <Link href="/customers" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs">
          <ArrowLeft className="size-3.5" /> Customers
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight">{customer.name}</h1>
          <Badge variant="outline" className="font-mono">
            {customer.customerId}
          </Badge>
          {customer.riskCheck && <RiskBadge value={customer.riskCheck} />}
          {customer.isdOsd && <IsdOsdBadge value={customer.isdOsd} />}
        </div>
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1.5">
            <Phone className="size-3.5" />
            <span className="text-foreground font-mono">{customer.phone}</span>
            {customer.phones.length > 1 && <span className="text-xs">+{customer.phones.length - 1} more</span>}
          </span>
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <MapPin className="size-3.5 shrink-0" />
            <span className="truncate">{location || 'No address'}</span>
          </span>
          <span>Customer since {formatLocalDate(customer.createdAt)}</span>
        </div>
        {customer.aliases.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Retired IDs (merged):</span>
            {customer.aliases.map((a) => (
              <Badge key={a} variant="muted" className="font-mono">
                {a}
              </Badge>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    </div>
  );
}

function DeleteButton({ customer, onClick }: { customer: CustomerProfile; onClick: () => void }) {
  const { totalOrders, totalIssues } = customer.stats;
  if (totalOrders || totalIssues) {
    return (
      <Hint label={`Has ${pluralize(totalOrders, 'order')} and ${pluralize(totalIssues, 'issue')}. Delete those records first, or merge this profile into another customer.`}>
        <span tabIndex={0} className="inline-flex rounded-md">
          <Button variant="outline" disabled className="text-destructive">
            <Trash2 /> Delete
          </Button>
        </span>
      </Hint>
    );
  }
  return (
    <Button variant="outline" className="text-destructive hover:text-destructive" onClick={onClick}>
      <Trash2 /> Delete
    </Button>
  );
}

function StatGrid({ customer }: { customer: CustomerProfile }) {
  const s = customer.stats;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <StatCard label="Total orders" icon={ShoppingBag} value={formatNumber(s.totalOrders)} />
      <StatCard label="Total quantity" icon={Package} value={formatNumber(s.totalQuantity)} hint="Items ordered" />
      <StatCard label="Total order value" icon={Banknote} value={formatCurrency(s.totalOrderValue)} />
      <StatCard label="Total discount" icon={BadgePercent} value={formatCurrency(s.totalDiscount)} />
      <StatCard label="Total delivery charges" icon={Truck} value={formatCurrency(s.totalDc)} hint="DC" />
      <StatCard label="Total advance" icon={HandCoins} value={formatCurrency(s.totalAdvance)} />
      <StatCard label="Total COD" icon={Wallet} value={formatCurrency(s.totalCod)} />
      <StatCard
        label="Total issues"
        icon={LifeBuoy}
        value={formatNumber(s.totalIssues)}
        hint={s.openIssues ? <span className="font-medium text-amber-700 dark:text-warning">{pluralize(s.openIssues, 'open issue')}</span> : 'None open'}
      />
      <StatCard label="First order date" icon={CalendarPlus} value={s.firstOrderDate ? formatDate(s.firstOrderDate) : '—'} />
      <StatCard label="Last order date" icon={CalendarClock} value={s.lastOrderDate ? formatDate(s.lastOrderDate) : '—'} />
    </div>
  );
}
