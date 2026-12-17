'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, CheckCircle2, GitMerge, RefreshCw, ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { customerService } from '@/services/modules';
import { useAuth } from '@/providers/auth-provider';
import { formatDate, formatDateTime, formatMoney, formatNumber, pluralize } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { CustomerPicker, type PickedCustomer } from '@/components/shared/customer-picker';
import { MergeDialog } from '@/components/customers/merge-dialog';
import { customerKeys } from '@/components/customers/customer-utils';
import type { CustomerListItem, DuplicateGroup } from '@/types/api';

interface Selection {
  survivor: string;
  merge: string[];
}

const groupKey = (g: DuplicateGroup) => `${g.reason}:${g.customers.map((c) => c.id).join(',')}`;

/** Suggested survivor: the profile with the most orders, then the oldest. */
function defaultSelection(g: DuplicateGroup): Selection {
  const [first] = [...g.customers].sort((a, b) => b.totalOrders - a.totalOrders || a.createdAt.localeCompare(b.createdAt));
  return { survivor: first.id, merge: g.customers.filter((c) => c.id !== first.id).map((c) => c.id) };
}

function DuplicateGroupCard({ group, onMerge }: { group: DuplicateGroup; onMerge: (sel: Selection) => void }) {
  const [sel, setSel] = React.useState<Selection>(() => defaultSelection(group));
  const setSurvivor = (id: string) =>
    setSel((s) => ({
      survivor: id,
      // The previous survivor becomes a merge candidate; the new survivor cannot be merged.
      merge: [...new Set([...s.merge.filter((m) => m !== id), s.survivor])].filter((m) => m !== id),
    }));
  const toggleMerge = (id: string, on: boolean) => setSel((s) => ({ ...s, merge: on ? [...s.merge, id] : s.merge.filter((m) => m !== id) }));

  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <Badge variant="warning">{group.reason}</Badge>
          <span>{pluralize(group.customers.length, 'customer')}</span>
        </CardTitle>
        <CardDescription>Choose the profile to keep, tick the ones that are the same person, then review the merge.</CardDescription>
        <CardAction>
          <Button size="sm" onClick={() => onMerge(sel)} disabled={!sel.merge.length}>
            <GitMerge /> Merge {sel.merge.length ? pluralize(sel.merge.length, 'customer') : ''}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="px-0">
        <div className="scrollbar-thin overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="text-muted-foreground border-y text-left text-xs">
                <th className="w-16 px-3 py-2 font-medium">Keep</th>
                <th className="w-16 px-2 py-2 font-medium">Merge</th>
                <th className="px-2 py-2 font-medium">Customer</th>
                <th className="px-2 py-2 font-medium">Phone No</th>
                <th className="px-2 py-2 font-medium">Address</th>
                <th className="px-2 py-2 font-medium">District</th>
                <th className="px-2 py-2 text-right font-medium">Orders</th>
                <th className="px-2 py-2 text-right font-medium">Order value</th>
                <th className="px-3 py-2 font-medium">Last order</th>
              </tr>
            </thead>
            <tbody>
              {group.customers.map((c: CustomerListItem) => {
                const isSurvivor = sel.survivor === c.id;
                const merging = sel.merge.includes(c.id);
                return (
                  <tr key={c.id} className={cn('border-b last:border-b-0', isSurvivor && 'bg-primary/5', merging && 'bg-warning/5')}>
                    <td className="px-3 py-2">
                      <input
                        type="radio"
                        name={`survivor-${groupKey(group)}`}
                        checked={isSurvivor}
                        onChange={() => setSurvivor(c.id)}
                        className="accent-primary size-4"
                        aria-label={`Keep ${c.customerId}`}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <Checkbox
                        checked={merging}
                        disabled={isSurvivor}
                        onCheckedChange={(v) => toggleMerge(c.id, v === true)}
                        aria-label={`Merge ${c.customerId} into the kept profile`}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <Link href={`/customers/${c.id}`} className="font-medium hover:underline">
                        {c.name}
                      </Link>
                      <div className="text-muted-foreground flex items-center gap-1.5 font-mono text-xs">
                        {c.customerId}
                        {isSurvivor && (
                          <Badge variant="info" className="font-sans text-[10px]">
                            Keeps
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-2 font-mono text-xs">{c.phone}</td>
                    <td className="max-w-64 px-2 py-2">
                      <span className="line-clamp-2" title={c.address}>
                        {c.address || <span className="text-muted-foreground">—</span>}
                      </span>
                    </td>
                    <td className="px-2 py-2">{c.district || <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-2 py-2 text-right tabular">{formatNumber(c.totalOrders)}</td>
                    <td className="px-2 py-2 text-right tabular">{formatMoney(c.totalOrderValue)}</td>
                    <td className="px-3 py-2 tabular">{c.lastOrderDate ? formatDate(c.lastOrderDate) : <span className="text-muted-foreground">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function ManualMerge({ onStart }: { onStart: (survivorId: string) => void }) {
  const [survivor, setSurvivor] = React.useState<PickedCustomer | null>(null);
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-base">Merge any two customers</CardTitle>
        <CardDescription>Not listed above? Pick the profile to keep, then choose the duplicate to merge into it.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="w-full sm:max-w-md">
          <CustomerPicker value={survivor} onChange={setSurvivor} placeholder="Customer to keep — phone, Customer ID or name" />
        </div>
        <Button variant="outline" disabled={!survivor} onClick={() => survivor && onStart(survivor.id)}>
          Choose duplicate <ArrowRight />
        </Button>
      </CardContent>
    </Card>
  );
}

function MergeHistory() {
  const { data, isLoading } = useQuery({ queryKey: customerKeys.merges, queryFn: () => customerService.merges().then((r) => r.data) });
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-base">Merge history</CardTitle>
        <CardDescription>The latest 100 merges. Retired Customer IDs keep resolving to the surviving profile.</CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        {isLoading ? (
          <div className="px-5">
            <Skeleton className="h-24 w-full" />
          </div>
        ) : !data?.length ? (
          <p className="text-muted-foreground px-5 py-4 text-center text-sm">No customers have been merged yet.</p>
        ) : (
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="text-muted-foreground border-y text-left text-xs">
                  <th className="px-5 py-2 font-medium">Date</th>
                  <th className="px-2 py-2 font-medium">Merged</th>
                  <th className="px-2 py-2 text-right font-medium">Orders moved</th>
                  <th className="px-2 py-2 text-right font-medium">Issues moved</th>
                  <th className="px-2 py-2 font-medium">Reason</th>
                  <th className="px-5 py-2 font-medium">By</th>
                </tr>
              </thead>
              <tbody>
                {data.map((m) => (
                  <tr key={m.id} className="border-b last:border-b-0">
                    <td className="px-5 py-2 text-xs whitespace-nowrap tabular">{formatDateTime(m.createdAt)}</td>
                    <td className="px-2 py-2">
                      <span className="flex flex-wrap items-center gap-1.5">
                        {m.mergedCustomerIds.map((cid) => (
                          <Badge key={cid} variant="muted" className="font-mono">
                            {cid}
                          </Badge>
                        ))}
                        <ArrowRight className="text-muted-foreground size-3.5" />
                        <Link href={`/customers/${m.survivorRef}`} className="text-primary font-mono text-xs font-medium hover:underline">
                          {m.survivorCustomerId}
                        </Link>
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right tabular">{formatNumber(m.movedSales)}</td>
                    <td className="px-2 py-2 text-right tabular">{formatNumber(m.movedIssues)}</td>
                    <td className="max-w-72 px-2 py-2">
                      <span className="line-clamp-2" title={m.reason}>
                        {m.reason || <span className="text-muted-foreground">—</span>}
                      </span>
                    </td>
                    <td className="px-5 py-2 whitespace-nowrap">{m.user?.name ?? <span className="text-muted-foreground">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function DuplicateCustomersPage() {
  const { can } = useAuth();
  const allowed = can('customers.merge');
  // Kept after closing so the dialog does not go blank during its close animation.
  const [merge, setMerge] = React.useState<{ survivorId: string; mergeIds: string[]; allowPick: boolean } | null>(null);
  const [mergeOpen, setMergeOpen] = React.useState(false);
  const startMerge = (m: { survivorId: string; mergeIds: string[]; allowPick: boolean }) => {
    setMerge(m);
    setMergeOpen(true);
  };
  const query = useQuery({
    queryKey: customerKeys.duplicates,
    queryFn: () => customerService.duplicates().then((r) => r.data),
    enabled: allowed,
  });
  const groups = query.data ?? [];

  const back = (
    <Button variant="outline" asChild>
      <Link href="/customers">
        <ArrowLeft /> Customers
      </Link>
    </Button>
  );

  if (!allowed) {
    return (
      <>
        <PageHeader title="Duplicate customers" actions={back} />
        <Card className="mx-auto mt-6 w-full max-w-lg">
          <CardContent className="flex flex-col items-center gap-3 py-6 text-center">
            <span className="bg-muted text-muted-foreground flex size-12 items-center justify-center rounded-full">
              <ShieldAlert className="size-6" />
            </span>
            <h2 className="text-lg font-semibold">You don&apos;t have access to merging</h2>
            <p className="text-muted-foreground text-sm">Finding and merging duplicate customers requires the “Merge customers” permission. Ask an administrator if you need it.</p>
          </CardContent>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Duplicate customers"
        description="Phone numbers are unique, so possible duplicates are profiles with different numbers but the same address, or the same name in the same district."
        actions={
          <>
            {back}
            <Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}>
              <RefreshCw className={cn(query.isFetching && 'animate-spin')} /> Re-scan
            </Button>
          </>
        }
      />

      {query.isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : groups.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-8 text-center">
            <CheckCircle2 className="text-success size-10" />
            <p className="font-medium">No possible duplicates found</p>
            <p className="text-muted-foreground max-w-md text-sm">
              No two customers share an address or the same name in the same district. Use “Merge any two customers” below if you know two profiles belong to one person.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          <p className="text-muted-foreground text-sm">{pluralize(groups.length, 'group')} of possible duplicates</p>
          {groups.map((g) => (
            <DuplicateGroupCard key={groupKey(g)} group={g} onMerge={(sel) => startMerge({ survivorId: sel.survivor, mergeIds: sel.merge, allowPick: false })} />
          ))}
        </div>
      )}

      <ManualMerge onStart={(survivorId) => startMerge({ survivorId, mergeIds: [], allowPick: true })} />
      <MergeHistory />

      <MergeDialog
        open={mergeOpen}
        onOpenChange={setMergeOpen}
        survivorId={merge?.survivorId ?? ''}
        mergeIds={merge?.mergeIds}
        allowPick={merge?.allowPick}
      />
    </>
  );
}
