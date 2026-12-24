'use client';

import * as React from 'react';
import Link from 'next/link';
import { toast } from 'react-toastify';
import { Archive, CircleCheck, CirclePlay, ExternalLink, Loader2, Pencil, RotateCcw, UserRound, type LucideIcon } from 'lucide-react';
import { issueService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { formatDate, formatDateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { DetailList } from '@/components/shared/form-field';
import { AgentBadge, IssueStatusBadge, PriorityBadge } from '@/components/shared/badges';
import type { Issue, IssueStatus } from '@/types/api';

const QUICK_ACTIONS: { status: IssueStatus; label: string; icon: LucideIcon; showWhen: IssueStatus[] }[] = [
  { status: 'IN_PROGRESS', label: 'Mark in progress', icon: CirclePlay, showWhen: ['OPEN'] },
  { status: 'RESOLVED', label: 'Resolve', icon: CircleCheck, showWhen: ['OPEN', 'IN_PROGRESS'] },
  { status: 'CLOSED', label: 'Close', icon: Archive, showWhen: ['OPEN', 'IN_PROGRESS', 'RESOLVED'] },
  { status: 'OPEN', label: 'Reopen', icon: RotateCcw, showWhen: ['RESOLVED', 'CLOSED'] },
];

/** Read-only view of an issue with quick status changes. */
export function IssueSheet({
  issue,
  onOpenChange,
  onEdit,
  onChanged,
  canEdit,
}: {
  issue: Issue | null;
  onOpenChange: (open: boolean) => void;
  onEdit: (issue: Issue) => void;
  /** Called with the updated issue after a quick status change. */
  onChanged: (issue: Issue) => void;
  canEdit: boolean;
}) {
  const { can } = useAuth();
  const [busy, setBusy] = React.useState<IssueStatus | null>(null);

  const setStatus = async (status: IssueStatus) => {
    if (!issue) return;
    setBusy(status);
    try {
      const res = await issueService.update(issue.id, { status });
      toast.success(res.message ?? 'Status updated');
      onChanged(res.data);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const actions = issue ? QUICK_ACTIONS.filter((a) => a.showWhen.includes(issue.status)) : [];

  return (
    <Sheet open={Boolean(issue)} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
        {issue && (
          <>
            <SheetHeader>
              <SheetTitle className="flex flex-wrap items-center gap-2">
                Issue {issue.issueId}
                <IssueStatusBadge status={issue.status} />
                <PriorityBadge priority={issue.priority} />
              </SheetTitle>
              <SheetDescription>
                {formatDate(issue.date)} · {issue.customerName}
                {issue.invoice ? ` · invoice ${issue.invoice}` : ''}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-5 p-5">
              {canEdit && actions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {actions.map((a) => (
                    <Button key={a.status} variant="outline" size="sm" disabled={busy !== null} onClick={() => setStatus(a.status)}>
                      {busy === a.status ? <Loader2 className="animate-spin" /> : <a.icon />}
                      {a.label}
                    </Button>
                  ))}
                </div>
              )}
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">Issue</h3>
                <DetailList
                  items={[
                    { label: 'Status', value: <IssueStatusBadge status={issue.status} /> },
                    { label: 'Priority', value: <PriorityBadge priority={issue.priority} /> },
                    { label: 'Date', value: formatDate(issue.date) },
                    { label: 'CR', value: issue.cr },
                    { label: 'Issue', value: <span className="whitespace-pre-line">{issue.issue}</span>, wide: true },
                    { label: 'Assigned to', value: issue.assignedTo?.name ?? <span className="text-muted-foreground">Unassigned</span> },
                    { label: 'Resolved at', value: issue.resolvedAt ? formatDateTime(issue.resolvedAt) : '' },
                    { label: 'Resolution', value: issue.resolution ? <span className="whitespace-pre-line">{issue.resolution}</span> : '', wide: true },
                    { label: 'Note', value: issue.note ? <span className="whitespace-pre-line">{issue.note}</span> : '', wide: true },
                  ]}
                />
              </section>
              <Separator />
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">Customer & invoice</h3>
                <DetailList
                  items={[
                    {
                      label: 'Customer ID',
                      value: (
                        <Link href={`/customers/${issue.customerRef}`} className="text-primary font-mono hover:underline">
                          {issue.customerId}
                        </Link>
                      ),
                    },
                    { label: 'Name', value: issue.customerName },
                    { label: 'Phone No', value: <span className="font-mono">{issue.customerPhone}</span> },
                    { label: 'Agent (invoice)', value: <AgentBadge value={issue.agent} /> },
                    {
                      label: 'Invoice',
                      value: issue.invoice ? (
                        can('sales.view') ? (
                          <Link href={`/sales?search=${encodeURIComponent(issue.invoice)}`} className="text-primary inline-flex items-center gap-1 font-medium hover:underline">
                            {issue.invoice} <ExternalLink className="size-3" />
                          </Link>
                        ) : (
                          <span className="font-medium">{issue.invoice}</span>
                        )
                      ) : (
                        <span className="text-muted-foreground">Not linked to an invoice</span>
                      ),
                    },
                  ]}
                />
              </section>
              <Separator />
              <p className="text-muted-foreground text-xs">
                Created {formatDateTime(issue.createdAt)} · Updated {formatDateTime(issue.updatedAt)}
              </p>
            </div>
            <SheetFooter className="flex-row justify-end border-t">
              <Button variant="outline" asChild>
                <Link href={`/customers/${issue.customerRef}`}>
                  <UserRound /> Customer profile
                </Link>
              </Button>
              {canEdit && (
                <Button onClick={() => onEdit(issue)}>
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
