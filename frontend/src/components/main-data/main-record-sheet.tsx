'use client';

import Link from 'next/link';
import { Pencil, UserRound } from 'lucide-react';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { DetailList } from '@/components/shared/form-field';
import { AgentBadge, IsdOsdBadge, IssueStatusBadge, RiskBadge } from '@/components/shared/badges';
import type { MainRecord } from '@/types/api';

export function MainRecordSheet({
  record,
  onOpenChange,
  onEdit,
  canEdit,
}: {
  record: MainRecord | null;
  onOpenChange: (open: boolean) => void;
  onEdit: (record: MainRecord) => void;
  canEdit: boolean;
}) {
  return (
    <Sheet open={Boolean(record)} onOpenChange={onOpenChange}>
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
                    { label: 'Customer ID', value: <span className="font-mono">{record.customerId}</span> },
                    { label: 'Name', value: record.name },
                    { label: 'Phone No', value: <span className="font-mono">{record.phone}</span> },
                    { label: 'Risk Check', value: <RiskBadge value={record.riskCheck} /> },
                    { label: 'LD', value: record.ld },
                    { label: 'ISD/OSD', value: <IsdOsdBadge value={record.isdOsd} /> },
                    { label: 'Address', value: record.address, wide: true },
                    { label: 'District', value: record.district },
                    { label: 'Division', value: record.division },
                  ]}
                />
              </section>
              <Separator />
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">Order</h3>
                <DetailList
                  items={[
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
                <h3 className="text-sm font-semibold">Issue</h3>
                {record.issue || record.cr ? (
                  <DetailList
                    items={[
                      { label: 'CR', value: record.cr },
                      { label: 'Status', value: <IssueStatusBadge status={record.issueStatus} /> },
                      { label: 'Issue', value: record.issue, wide: true },
                      ...(record.issueCount > 1
                        ? [{ label: 'Other issues', value: `${record.issueCount - 1} more on this invoice — see the customer's Issue History`, wide: true }]
                        : []),
                    ]}
                  />
                ) : (
                  <p className="text-muted-foreground text-sm">No issue recorded for this invoice.</p>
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
