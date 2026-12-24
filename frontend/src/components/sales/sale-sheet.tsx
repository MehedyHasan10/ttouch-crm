'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Pencil, UserRound } from 'lucide-react';
import { saleService } from '@/services/modules';
import { useAuth } from '@/providers/auth-provider';
import { formatCurrency, formatDate, formatDateTime, pluralize } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { DetailList } from '@/components/shared/form-field';
import { AgentBadge, IsdOsdBadge, IssueStatusBadge, PriorityBadge } from '@/components/shared/badges';
import type { Sale } from '@/types/api';

/** Read-only view of a sale with its linked issues. */
export function SaleSheet({
  sale,
  onOpenChange,
  onEdit,
  canEdit,
}: {
  sale: Sale | null;
  onOpenChange: (open: boolean) => void;
  onEdit: (sale: Sale) => void;
  canEdit: boolean;
}) {
  const { can } = useAuth();
  const detailQuery = useQuery({
    queryKey: ['sale-detail', sale?.id],
    queryFn: () => saleService.get(sale!.id).then((r) => r.data),
    enabled: Boolean(sale),
  });
  const detail = sale && detailQuery.data?.id === sale.id ? detailQuery.data : null;
  // Prefer the freshly loaded record; fall back to the list row while it loads.
  const record: Sale | null = detail ?? sale;

  return (
    <Sheet open={Boolean(sale)} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
        {record && (
          <>
            <SheetHeader>
              <SheetTitle>Invoice {record.invoice}</SheetTitle>
              <SheetDescription>
                {record.salesId} · {formatDate(record.date)}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-5 p-5">
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">Customer</h3>
                <DetailList
                  items={[
                    {
                      label: 'Customer ID',
                      value: (
                        <Link href={`/customers/${record.customerRef}`} className="text-primary font-mono hover:underline">
                          {record.customerId}
                        </Link>
                      ),
                    },
                    { label: 'Name', value: record.customerName },
                    { label: 'Phone No', value: <span className="font-mono">{record.customerPhone}</span> },
                  ]}
                />
              </section>
              <Separator />
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">Order</h3>
                <DetailList
                  items={[
                    { label: 'Date', value: formatDate(record.date) },
                    { label: 'Invoice', value: record.invoice },
                    { label: 'Quantity', value: record.quantity },
                    { label: 'Price', value: formatCurrency(record.price) },
                    { label: 'DC (Delivery Charge)', value: formatCurrency(record.dc) },
                    { label: 'Advance', value: formatCurrency(record.advance) },
                    { label: 'Discount', value: formatCurrency(record.discount) },
                    { label: 'COD', value: <span className="font-semibold">{formatCurrency(record.cod)}</span> },
                    { label: 'Agent', value: <AgentBadge value={record.agent} /> },
                    { label: 'Note', value: record.note, wide: true },
                  ]}
                />
              </section>
              <Separator />
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">Delivery</h3>
                <DetailList
                  items={[
                    { label: 'Address', value: record.deliveryAddress, wide: true },
                    { label: 'District', value: record.deliveryDistrict },
                    { label: 'Division', value: record.deliveryDivision },
                    { label: 'ISD/OSD', value: <IsdOsdBadge value={record.deliveryIsdOsd} /> },
                  ]}
                />
              </section>
              <Separator />
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Issues{detail ? ` (${detail.issues.length})` : ''}</h3>
                  {can('issues.view') && record.issueCount > 0 && (
                    <Button variant="link" size="xs" className="h-auto px-0" asChild>
                      <Link href={`/issues?search=${encodeURIComponent(record.invoice)}`}>
                        Open in Issues <ExternalLink className="size-3" />
                      </Link>
                    </Button>
                  )}
                </div>
                {!detail ? (
                  detailQuery.isError ? (
                    <p className="text-muted-foreground text-sm">Could not load issues for this invoice.</p>
                  ) : (
                    <div className="space-y-2">
                      <Skeleton className="h-14 w-full" />
                    </div>
                  )
                ) : detail.issues.length === 0 ? (
                  <p className="text-muted-foreground text-sm">No issues logged for this invoice.</p>
                ) : (
                  <ul className="space-y-2">
                    {detail.issues.map((i) => (
                      <li key={i.id} className="rounded-md border px-3 py-2 text-sm">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <IssueStatusBadge status={i.status} />
                          <PriorityBadge priority={i.priority} />
                          <span className="text-muted-foreground ml-auto text-xs">
                            {formatDate(i.date)}
                            {i.cr ? ` · CR ${i.cr}` : ''}
                          </span>
                        </div>
                        <p className="mt-1.5 break-words whitespace-pre-line">{i.issue || <span className="text-muted-foreground">—</span>}</p>
                        {i.resolution && (
                          <p className="text-muted-foreground mt-1 text-xs break-words whitespace-pre-line">
                            <span className="text-foreground font-medium">Resolution:</span> {i.resolution}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {detail && detail.issues.length > 0 && (
                  <p className="text-muted-foreground text-xs">Deleting this invoice also deletes its {pluralize(detail.issues.length, 'issue')}.</p>
                )}
              </section>
              <Separator />
              <p className="text-muted-foreground text-xs">
                Created {formatDateTime(record.createdAt)} · Updated {formatDateTime(record.updatedAt)}
              </p>
            </div>
            <SheetFooter className="flex-row justify-end border-t">
              <Button variant="outline" asChild>
                <Link href={`/customers/${record.customerRef}`}>
                  <UserRound /> Customer profile
                </Link>
              </Button>
              {canEdit && (
                <Button onClick={() => onEdit(record)}>
                  <Pencil /> Edit
                </Button>
              )}
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
