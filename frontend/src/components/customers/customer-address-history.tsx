'use client';

import { useQuery } from '@tanstack/react-query';
import { MapPin, Phone } from 'lucide-react';
import { cn } from '@/lib/utils';
import { customerService } from '@/services/modules';
import { formatDate, formatDateTime, pluralize } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { IsdOsdBadge } from '@/components/shared/badges';
import { customerKeys, formatLocalDate, sourceLabel } from './customer-utils';

/** Delivery addresses and phone numbers a customer has used (Address History tab). */
export function CustomerAddressHistory({ customerRef }: { customerRef: string }) {
  const { data, isLoading } = useQuery({
    queryKey: customerKeys.addresses(customerRef),
    queryFn: () => customerService.addresses(customerRef).then((r) => r.data),
  });

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>Addresses</CardTitle>
          <CardDescription>Every address recorded for this customer, newest first. Order counts match the delivery address on invoices.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="grid gap-3 md:grid-cols-2">
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : !data?.addresses.length ? (
            <p className="text-muted-foreground py-6 text-center text-sm">No addresses recorded.</p>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {data.addresses.map((a) => (
                <li key={a.id} className={cn('flex flex-col gap-2 rounded-lg border p-3 text-sm', a.isCurrent && 'border-primary/40 bg-primary/5')}>
                  <div className="flex items-start gap-2">
                    <MapPin className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                    <p className="min-w-0 flex-1 font-medium break-words">{a.address || <span className="text-muted-foreground font-normal">No street address</span>}</p>
                    {a.isCurrent && <Badge variant="info">Current</Badge>}
                  </div>
                  <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 pl-6 text-xs">
                    <span>{[a.district, a.division].filter(Boolean).join(', ') || 'District not set'}</span>
                    <IsdOsdBadge value={a.isdOsd} />
                  </div>
                  <dl className="grid grid-cols-3 gap-2 border-t pt-2 pl-6 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Orders</dt>
                      <dd className="font-medium tabular">{pluralize(a.orders, 'order')}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Last order</dt>
                      <dd className="font-medium tabular">{formatDate(a.lastOrderDate)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Source</dt>
                      <dd className="font-medium">{sourceLabel(a.source)}</dd>
                    </div>
                  </dl>
                  <p className="text-muted-foreground pl-6 text-[11px]">
                    First recorded {formatDateTime(a.createdAt)} · Last used {formatDateTime(a.lastUsedAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Phone numbers</CardTitle>
          <CardDescription>The primary number is shown on records; orders from any number link here.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : !data?.phones.length ? (
            <p className="text-muted-foreground py-6 text-center text-sm">No phone numbers recorded.</p>
          ) : (
            <ul className="divide-y">
              {data.phones.map((p) => (
                <li key={p.id} className="flex items-start gap-2 py-2.5 text-sm first:pt-0 last:pb-0">
                  <Phone className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-medium">{p.phone}</span>
                      {p.isPrimary ? <Badge variant="info">Primary</Badge> : <Badge variant="muted">Alternate</Badge>}
                    </div>
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      {sourceLabel(p.source)} · first used {formatLocalDate(p.createdAt)} · last used {formatLocalDate(p.lastUsedAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
