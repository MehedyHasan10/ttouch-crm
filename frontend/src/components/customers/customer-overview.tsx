'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { customerService } from '@/services/modules';
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/format';
import { ISSUE_STATUS } from '@/lib/constants';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { DetailList } from '@/components/shared/form-field';
import { IsdOsdBadge, IssueStatusBadge, PriorityBadge } from '@/components/shared/badges';
import { RiskCheckValue } from '@/components/risk/risk-check';
import { customerKeys, formatLocalDate } from './customer-utils';
import type { CustomerProfile, IssueStatus } from '@/types/api';

const RECENT = { page: 1, pageSize: 5, sortBy: 'date', sortDir: 'desc' } as const;

export function CustomerOverview({ customer, onShowTab }: { customer: CustomerProfile; onShowTab: (tab: 'sales' | 'issues' | 'addresses') => void }) {
  const sales = useQuery({
    queryKey: [...customerKeys.sales(customer.id), 'recent'],
    queryFn: () => customerService.sales(customer.id, RECENT).then((r) => r.data),
  });
  const issues = useQuery({
    queryKey: [...customerKeys.issues(customer.id), 'recent'],
    queryFn: () => customerService.issues(customer.id, RECENT).then((r) => r.data),
  });

  const primary = customer.phones.find((p) => p.isPrimary)?.phone ?? customer.phone;
  const alternates = customer.phones.filter((p) => !p.isPrimary);
  const byStatus = Object.entries(customer.stats.issuesByStatus) as [IssueStatus, number][];

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>Customer details</CardTitle>
          <CardDescription>Current profile used on new orders</CardDescription>
        </CardHeader>
        <CardContent>
          <DetailList
            items={[
              { label: 'Customer ID', value: <span className="font-mono">{customer.customerId}</span> },
              { label: 'Name', value: customer.name },
              { label: 'Primary phone', value: <span className="font-mono">{primary}</span> },
              {
                label: 'Alternate phones',
                value: alternates.length ? (
                  <span className="flex flex-wrap gap-1">
                    {alternates.map((p) => (
                      <Badge key={p.id} variant="outline" className="font-mono">
                        {p.phone}
                      </Badge>
                    ))}
                  </span>
                ) : (
                  'None'
                ),
              },
              {
                label: 'Current address',
                wide: true,
                value: customer.address ? (
                  <span>
                    {customer.address}{' '}
                    <Button variant="link" size="xs" className="h-auto px-0" onClick={() => onShowTab('addresses')}>
                      History
                    </Button>
                  </span>
                ) : (
                  ''
                ),
              },
              { label: 'District', value: customer.district },
              { label: 'Division', value: customer.division },
              { label: 'ISD/OSD', value: <IsdOsdBadge value={customer.isdOsd} /> },
              { label: 'LD', value: customer.ld },
              { label: 'Risk Check', value: <RiskCheckValue customer={customer} /> },
              {
                label: 'Retired Customer IDs',
                value: customer.aliases.length ? (
                  <span className="flex flex-wrap gap-1">
                    {customer.aliases.map((a) => (
                      <Badge key={a} variant="muted" className="font-mono">
                        {a}
                      </Badge>
                    ))}
                  </span>
                ) : (
                  'None'
                ),
              },
              { label: 'Customer since', value: formatLocalDate(customer.createdAt) },
              { label: 'Last updated', value: formatDateTime(customer.updatedAt) },
            ]}
          />
        </CardContent>
      </Card>

      <div className="flex flex-col gap-4 xl:col-span-3">
        <Card>
          <CardHeader>
            <CardTitle>Recent orders</CardTitle>
            <CardDescription>{formatNumber(customer.stats.totalOrders)} in total</CardDescription>
            {customer.stats.totalOrders > 0 && (
              <CardAction>
                <Button variant="ghost" size="xs" onClick={() => onShowTab('sales')}>
                  Sales history <ArrowRight className="size-3" />
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent>
            {sales.isLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : !sales.data?.length ? (
              <p className="text-muted-foreground py-4 text-center text-sm">No orders yet.</p>
            ) : (
              <ul className="divide-y">
                {sales.data.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {s.invoice} <span className="text-muted-foreground font-mono text-xs font-normal">{s.salesId}</span>
                      </p>
                      <p className="text-muted-foreground truncate text-xs">
                        {formatDate(s.date)} · Qty {s.quantity}
                        {s.deliveryDistrict ? ` · ${s.deliveryDistrict}` : ''}
                      </p>
                    </div>
                    {s.issueCount > 0 && <Badge variant="warning">{s.issueCount} issue{s.issueCount > 1 ? 's' : ''}</Badge>}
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
            <CardTitle>Recent issues</CardTitle>
            <CardDescription>
              {customer.stats.totalIssues === 0
                ? 'No issues logged'
                : byStatus.map(([status, n]) => `${n} ${ISSUE_STATUS[status]?.label.toLowerCase() ?? status}`).join(' · ')}
            </CardDescription>
            {customer.stats.totalIssues > 0 && (
              <CardAction>
                <Button variant="ghost" size="xs" onClick={() => onShowTab('issues')}>
                  Issue history <ArrowRight className="size-3" />
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent>
            {issues.isLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : !issues.data?.length ? (
              <p className="text-muted-foreground py-4 text-center text-sm">No issues logged.</p>
            ) : (
              <ul className="divide-y">
                {issues.data.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium" title={i.issue}>
                        {i.issue || i.cr || 'Issue'}
                      </p>
                      <p className="text-muted-foreground truncate text-xs">
                        <span className="font-mono">{i.issueId}</span> · {formatDate(i.date)}
                        {i.invoice ? ` · ${i.invoice}` : ''}
                        {i.assignedTo ? ` · ${i.assignedTo.name}` : ''}
                      </p>
                    </div>
                    <PriorityBadge priority={i.priority} />
                    <IssueStatusBadge status={i.status} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
