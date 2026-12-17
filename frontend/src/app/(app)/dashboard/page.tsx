'use client';

import * as React from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, Banknote, LifeBuoy, ReceiptText, ShoppingBag, Upload, UserPlus, Users, Wallet } from 'lucide-react';
import { dashboardService } from '@/services/modules';
import { useAuth } from '@/providers/auth-provider';
import { formatCurrency, formatDate, formatNumber, formatRelative, isoDaysAgo, todayIso } from '@/lib/format';
import { ISSUE_STATUS } from '@/lib/constants';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { StatCard } from '@/components/shared/stat-card';
import { DateRangeFilter, type DateRange } from '@/components/shared/filters';
import { IssueStatusBadge, PriorityBadge } from '@/components/shared/badges';
import { TrendChart } from '@/components/dashboard/trend-chart';
import { BarList } from '@/components/dashboard/bar-list';
import { NAVIGATION } from '@/lib/navigation';

function NoDashboardAccess() {
  const { can } = useAuth();
  const links = NAVIGATION.flatMap((g) => g.items).filter((i) => i.href !== '/dashboard' && can(...i.permissions));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Welcome</CardTitle>
        <CardDescription>Your role does not include the dashboard. Jump to a module you can use:</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {links.map((l) => (
          <Button key={l.href} variant="outline" asChild>
            <Link href={l.href}>
              <l.icon /> {l.title}
            </Link>
          </Button>
        ))}
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const { can, user } = useAuth();
  const [range, setRange] = React.useState<DateRange>({ from: isoDaysAgo(29), to: todayIso() });
  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', range],
    queryFn: () => dashboardService.summary({ dateFrom: range.from, dateTo: range.to }).then((r) => r.data),
    enabled: can('dashboard.view'),
    placeholderData: keepPreviousData,
  });

  if (!can('dashboard.view')) {
    return (
      <>
        <PageHeader title={`Hello, ${user.name.split(' ')[0]}`} />
        <NoDashboardAccess />
      </>
    );
  }

  const p = data?.period;
  const isdOsdTotal = (data?.isdOsd ?? []).reduce((s, d) => s + d.orders, 0);
  const issueTotal = (data?.issuesByStatus ?? []).reduce((s, d) => s + d.count, 0);

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={data ? `${formatDate(data.range.from)} – ${formatDate(data.range.to)} · compared with the previous period of equal length` : 'Business overview'}
        actions={
          <>
            <DateRangeFilter value={range} onChange={(r) => setRange(r.from || r.to ? r : { from: isoDaysAgo(29), to: todayIso() })} label="Last 30 days" />
            {can('main.create') && (
              <Button asChild size="sm">
                <Link href="/main-data">
                  <ReceiptText /> Main Data
                </Link>
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <StatCard label="Orders" icon={ShoppingBag} loading={isLoading} value={formatNumber(p?.orders)} change={p?.change.orders} hint={p ? `${formatNumber(p.quantity)} items` : undefined} />
        <StatCard label="Order value" icon={Banknote} loading={isLoading} value={formatCurrency(p?.revenue)} change={p?.change.revenue} />
        <StatCard label="COD to collect" icon={Wallet} loading={isLoading} value={formatCurrency(p?.cod)} hint={p ? `Advance ${formatCurrency(p.advance)}` : undefined} />
        <StatCard label="Average order" icon={ReceiptText} loading={isLoading} value={formatCurrency(p?.averageOrderValue)} hint={p ? `Discount ${formatCurrency(p.discount)}` : undefined} />
        <StatCard label="New customers" icon={UserPlus} loading={isLoading} value={formatNumber(p?.newCustomers)} change={p?.change.newCustomers} />
        <StatCard
          label="Open issues"
          icon={LifeBuoy}
          loading={isLoading}
          value={formatNumber(data?.totals.openIssues)}
          hint={p ? `${formatNumber(p.issues)} logged in period` : undefined}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Sales trend</CardTitle>
            <CardDescription>By {data?.range.bucket ?? 'day'}</CardDescription>
          </CardHeader>
          <CardContent>{data ? <TrendChart data={data.trend} bucket={data.range.bucket} /> : <Skeleton className="h-72 w-full" />}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Issues by status</CardTitle>
            <CardDescription>Logged in this period · {formatNumber(issueTotal)} total</CardDescription>
            {can('issues.view') && (
              <CardAction>
                <Button variant="ghost" size="xs" asChild>
                  <Link href="/issues">
                    View <ArrowRight className="size-3" />
                  </Link>
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent>
            {data ? (
              <BarList
                items={data.issuesByStatus.map((s) => ({ name: ISSUE_STATUS[s.status].label, value: s.count }))}
                format={formatNumber}
                emptyText="No issues logged in this period"
              />
            ) : (
              <Skeleton className="h-40 w-full" />
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Top districts</CardTitle>
            <CardDescription>By order value</CardDescription>
          </CardHeader>
          <CardContent>
            {data ? (
              <BarList items={data.topDistricts.map((d) => ({ name: d.name, value: d.revenue, detail: `${formatNumber(d.orders)} orders` }))} format={formatCurrency} />
            ) : (
              <Skeleton className="h-48 w-full" />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Divisions</CardTitle>
            <CardDescription>By order value</CardDescription>
          </CardHeader>
          <CardContent>
            {data ? (
              <BarList items={data.divisions.map((d) => ({ name: d.name, value: d.revenue, detail: `${formatNumber(d.orders)} orders` }))} format={formatCurrency} />
            ) : (
              <Skeleton className="h-48 w-full" />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Inside vs outside Dhaka</CardTitle>
            <CardDescription>Share of orders (ISD / OSD)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!data ? (
              <Skeleton className="h-24 w-full" />
            ) : isdOsdTotal === 0 ? (
              <p className="text-muted-foreground py-6 text-center text-sm">No orders in this period</p>
            ) : (
              <>
                <div className="bg-card flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label="ISD and OSD share of orders">
                  {data.isdOsd.map((d, i) => (
                    <div
                      key={d.name}
                      className="h-full first:rounded-l-full last:rounded-r-full"
                      style={{ width: `${(d.orders / isdOsdTotal) * 100}%`, background: d.name === 'Unspecified' ? 'var(--muted-foreground)' : `var(--chart-${i + 1})` }}
                    />
                  ))}
                </div>
                <ul className="space-y-2 text-sm">
                  {data.isdOsd.map((d, i) => (
                    <li key={d.name} className="flex items-center gap-2">
                      <span className="size-2.5 rounded-sm" style={{ background: d.name === 'Unspecified' ? 'var(--muted-foreground)' : `var(--chart-${i + 1})` }} />
                      <span className="font-medium">{d.name === 'ISD' ? 'ISD · inside Dhaka' : d.name === 'OSD' ? 'OSD · outside Dhaka' : 'Not set'}</span>
                      <span className="text-muted-foreground ml-auto tabular">
                        {formatNumber(d.orders)} orders · {Math.round((d.orders / isdOsdTotal) * 100)}%
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {data && (
              <div className="text-muted-foreground grid grid-cols-3 gap-2 border-t pt-3 text-xs">
                <span>
                  <Users className="mb-0.5 inline size-3.5" /> {formatNumber(data.totals.customers)} customers
                </span>
                <span>
                  <ShoppingBag className="mb-0.5 inline size-3.5" /> {formatNumber(data.totals.sales)} invoices
                </span>
                <span>
                  <LifeBuoy className="mb-0.5 inline size-3.5" /> {formatNumber(data.totals.issues)} issues
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recent sales</CardTitle>
            <CardDescription>Latest invoices recorded</CardDescription>
            {can('sales.view') && (
              <CardAction>
                <Button variant="ghost" size="xs" asChild>
                  <Link href="/sales">
                    All sales <ArrowRight className="size-3" />
                  </Link>
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent>
            {!data ? (
              <Skeleton className="h-48 w-full" />
            ) : data.recentSales.length === 0 ? (
              <div className="text-muted-foreground flex flex-col items-center gap-2 py-6 text-center text-sm">
                No sales yet.
                {can('main.import') && (
                  <Button variant="outline" size="sm" asChild>
                    <Link href="/imports">
                      <Upload /> Import your existing sheet
                    </Link>
                  </Button>
                )}
              </div>
            ) : (
              <ul className="divide-y">
                {data.recentSales.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <Link href={`/customers/${s.customerRef}`} className="block truncate font-medium hover:underline">
                        {s.customerName}
                      </Link>
                      <p className="text-muted-foreground truncate text-xs">
                        {s.invoice} · {s.customerId} · {formatDate(s.date)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-medium tabular">{formatCurrency(s.price)}</p>
                      <p className="text-muted-foreground text-xs tabular">COD {formatCurrency(s.cod)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Open issues</CardTitle>
            <CardDescription>Most recently logged, still open or in progress</CardDescription>
            {can('issues.view') && (
              <CardAction>
                <Button variant="ghost" size="xs" asChild>
                  <Link href="/issues">
                    All issues <ArrowRight className="size-3" />
                  </Link>
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent>
            {!data ? (
              <Skeleton className="h-48 w-full" />
            ) : data.recentIssues.length === 0 ? (
              <p className="text-muted-foreground py-6 text-center text-sm">No open issues</p>
            ) : (
              <ul className="divide-y">
                {data.recentIssues.map((i) => (
                  <li key={i.id} className="flex items-start gap-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium" title={i.issue}>
                        {i.issue || i.cr || 'Issue'}
                      </p>
                      <p className="text-muted-foreground truncate text-xs">
                        <Link href={`/customers/${i.customerRef}`} className="hover:underline">
                          {i.customerName}
                        </Link>
                        {i.invoice ? ` · ${i.invoice}` : ''} · {formatRelative(i.createdAt)}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <PriorityBadge priority={i.priority} />
                      <IssueStatusBadge status={i.status} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
