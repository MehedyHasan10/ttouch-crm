'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { ArrowRight, GitMerge, Loader2, ShieldAlert, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { customerService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { pluralize } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField, FormSection } from '@/components/shared/form-field';
import { CustomerPicker, type PickedCustomer } from '@/components/shared/customer-picker';
import { IsdOsdBadge, RiskBadge } from '@/components/shared/badges';
import { customerKeys, fieldLabel } from './customer-utils';
import type { MergePreview } from '@/types/api';

const schema = z.object({
  reason: z.string().trim().min(3, 'Explain why these profiles are the same customer (at least 3 characters)').max(500, 'Reason must be at most 500 characters'),
  fields: z.record(z.string()),
});
type FormValues = z.infer<typeof schema>;

type Participant = MergePreview['survivor'];

function ParticipantCard({ customer, survivor }: { customer: Participant; survivor?: boolean }) {
  return (
    <div className={cn('space-y-2 rounded-lg border p-3 text-sm', survivor ? 'border-primary/40 bg-primary/5' : 'bg-muted/30')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">{customer.name}</p>
          <p className="text-muted-foreground font-mono text-xs">
            {customer.customerId} · {customer.phone}
          </p>
        </div>
        <Badge variant={survivor ? 'info' : 'muted'}>{survivor ? 'Keeps profile' : 'Merged & retired'}</Badge>
      </div>
      <p className="text-muted-foreground line-clamp-2 text-xs">
        {[customer.address, customer.district, customer.division].filter(Boolean).join(', ') || 'No address'}
      </p>
      {(customer.riskCheck || customer.isdOsd) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {customer.riskCheck && <RiskBadge value={customer.riskCheck} />}
          {customer.isdOsd && <IsdOsdBadge value={customer.isdOsd} />}
        </div>
      )}
      <dl className="grid grid-cols-4 gap-2 border-t pt-2 text-center">
        {(
          [
            ['Orders', customer.counts.sales],
            ['Issues', customer.counts.issues],
            ['Phones', customer.counts.phones],
            ['Addresses', customer.counts.addresses],
          ] as const
        ).map(([label, n]) => (
          <div key={label}>
            <dt className="text-muted-foreground text-[11px]">{label}</dt>
            <dd className="font-semibold tabular">{n}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

interface MergeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Internal id of the customer that keeps its profile. */
  survivorId: string;
  /** Internal ids of the customers merged into the survivor. */
  mergeIds?: string[];
  /** Shows a customer picker so more customers can be added to the merge. */
  allowPick?: boolean;
  /** Called after a successful merge (before navigating to the survivor). */
  onMerged?: (survivorId: string) => void;
}

/**
 * Merges one or more customers into a survivor: previews what moves, lets the user
 * pick which value to keep for conflicting fields, and requires a reason.
 */
export function MergeDialog({ open, onOpenChange, survivorId, mergeIds = [], allowPick = false, onMerged }: MergeDialogProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [ids, setIds] = React.useState<string[]>(mergeIds);
  const [picked, setPicked] = React.useState<PickedCustomer[]>([]);
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { reason: '', fields: {} } });
  const { register, handleSubmit, reset, getValues, setValue, watch, formState } = form;
  const { errors, isSubmitting } = formState;
  const chosen = watch('fields');

  // Start fresh every time the dialog opens.
  const mergeKey = mergeIds.join(',');
  React.useEffect(() => {
    if (open) {
      setIds(mergeKey ? mergeKey.split(',') : []);
      setPicked([]);
      reset({ reason: '', fields: {} });
    }
  }, [open, mergeKey, reset]);

  const previewQuery = useQuery({
    queryKey: ['merge-preview', survivorId, ids],
    queryFn: () => customerService.mergePreview({ survivorId, mergeIds: ids }).then((r) => r.data),
    enabled: open && Boolean(survivorId) && ids.length > 0,
    staleTime: 0,
    gcTime: 0,
    meta: { silent: true },
  });
  const preview = previewQuery.data;

  const conflicts = React.useMemo(
    () => (preview ? Object.entries(preview.fieldOptions).filter(([, values]) => values.length > 1) : []),
    [preview],
  );

  // Default every conflicting field to the server's suggestion (survivor's value, blanks filled).
  React.useEffect(() => {
    if (!preview) return;
    const defaults: Record<string, string> = {};
    for (const [field, values] of Object.entries(preview.fieldOptions)) {
      if (values.length > 1) defaults[field] = preview.result[field] ?? values[0];
    }
    reset({ reason: getValues('reason'), fields: defaults });
  }, [preview, reset, getValues]);

  const addCustomer = (c: PickedCustomer | null) => {
    if (!c) return;
    if (c.id === survivorId) {
      toast.warning('That is the customer being kept. Choose a different customer to merge into it.');
      return;
    }
    if (ids.includes(c.id)) return;
    setIds((prev) => [...prev, c.id]);
    setPicked((prev) => [...prev, c]);
  };

  const removeCustomer = (id: string) => {
    setIds((prev) => prev.filter((x) => x !== id));
    setPicked((prev) => prev.filter((x) => x.id !== id));
  };

  const onSubmit = async (values: FormValues) => {
    if (!preview || !ids.length) return;
    try {
      const fields = Object.fromEntries(conflicts.map(([field]) => [field, values.fields[field] ?? preview.result[field] ?? null]));
      const res = await customerService.merge({ survivorId, mergeIds: ids, reason: values.reason.trim(), fields: Object.keys(fields).length ? fields : undefined });
      toast.success(res.message ?? 'Customers merged');
      for (const id of ids) queryClient.removeQueries({ queryKey: customerKeys.profile(id) });
      // A merge moves orders, issues, phones and addresses: refresh everything that may show them.
      void queryClient.invalidateQueries();
      onMerged?.(survivorId);
      onOpenChange(false);
      router.push(`/customers/${survivorId}`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const survivorName = preview?.survivor.name;

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && onOpenChange(o)}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitMerge className="size-5" /> Merge customers
          </DialogTitle>
          <DialogDescription>
            {survivorName ? (
              <>
                Everything from the selected customers moves into <span className="text-foreground font-medium">{survivorName}</span>
                {preview && <span className="font-mono"> ({preview.survivor.customerId})</span>}. Their Customer IDs are retired but keep resolving to this profile.
              </>
            ) : (
              'Everything from the selected customers moves into the surviving profile.'
            )}
          </DialogDescription>
        </DialogHeader>

        <form id="merge-form" onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
          {allowPick && (
            <FormField label="Customer to merge into this one" hint="Search by phone, Customer ID, name or invoice. You can add more than one.">
              <CustomerPicker value={null} onChange={addCustomer} placeholder="Find the duplicate customer…" />
              {picked.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {picked.map((c) => (
                    <Badge key={c.id} variant="secondary" className="gap-1.5 pr-1">
                      {c.name} <span className="font-mono">{c.customerId}</span>
                      <button type="button" onClick={() => removeCustomer(c.id)} className="hover:text-foreground rounded-sm opacity-70 hover:opacity-100" aria-label={`Remove ${c.name}`}>
                        <X className="size-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </FormField>
          )}

          {ids.length === 0 ? (
            <p className="text-muted-foreground rounded-md border border-dashed px-4 py-8 text-center text-sm">
              {allowPick ? 'Choose the customer to merge into this profile.' : 'No customers selected to merge.'}
            </p>
          ) : previewQuery.isError ? (
            <p className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">{errorMessage(previewQuery.error)}</p>
          ) : !preview ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Skeleton className="h-40 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : (
            <>
              <div className="grid items-stretch gap-3 sm:grid-cols-[1fr_auto_1fr]">
                <ParticipantCard customer={preview.survivor} survivor />
                <div className="text-muted-foreground hidden items-center sm:flex" aria-hidden>
                  <ArrowRight className="size-5 rotate-180" />
                </div>
                <div className="space-y-3">
                  {preview.merged.map((m) => (
                    <ParticipantCard key={m.id} customer={m} />
                  ))}
                </div>
              </div>

              <FormSection title="What moves to the surviving profile">
                <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                  <li>
                    <span className="font-semibold tabular">{pluralize(preview.moving.sales, 'order')}</span>
                  </li>
                  <li>
                    <span className="font-semibold tabular">{pluralize(preview.moving.issues, 'issue')}</span>
                  </li>
                  <li>
                    <span className="font-semibold tabular">{pluralize(preview.moving.addresses, 'address', 'addresses')}</span>{' '}
                    <span className="text-muted-foreground">(duplicates are combined)</span>
                  </li>
                  <li className="flex flex-wrap items-center gap-1">
                    <span className="font-semibold">{pluralize(preview.moving.phones.length, 'phone number')}</span>
                    {preview.moving.phones.map((p) => (
                      <Badge key={p} variant="outline" className="font-mono">
                        {p}
                      </Badge>
                    ))}
                    <span className="text-muted-foreground text-xs">as alternates</span>
                  </li>
                  <li className="flex flex-wrap items-center gap-1 sm:col-span-2">
                    <span className="font-semibold">Retired Customer IDs</span>
                    {preview.moving.customerIdsRetired.map((id) => (
                      <Badge key={id} variant="muted" className="font-mono">
                        {id}
                      </Badge>
                    ))}
                    <span className="text-muted-foreground text-xs">— still found by search, lookups and imports</span>
                  </li>
                </ul>
              </FormSection>

              {conflicts.length > 0 && (
                <FormSection title="Choose the values to keep" description="These fields differ between the profiles. The suggestion keeps the surviving customer's value.">
                  <div className="grid gap-3 sm:grid-cols-2">
                    {conflicts.map(([field, values]) => (
                      <fieldset key={field} className="space-y-1.5 rounded-md border p-3">
                        <legend className="px-1 text-xs font-semibold">{fieldLabel(field)}</legend>
                        {values.map((value) => (
                          <label key={value} className="hover:bg-accent/60 flex cursor-pointer items-start gap-2 rounded-sm px-1 py-1 text-sm">
                            <input
                              type="radio"
                              name={`merge-field-${field}`}
                              value={value}
                              checked={chosen?.[field] === value}
                              onChange={() => setValue(`fields.${field}`, value, { shouldDirty: true })}
                              className="accent-primary mt-0.5 size-4 shrink-0"
                            />
                            <span className="min-w-0 break-words">{value}</span>
                            {value === preview.result[field] && (
                              <Badge variant="muted" className="ml-auto text-[10px]">
                                Suggested
                              </Badge>
                            )}
                          </label>
                        ))}
                      </fieldset>
                    ))}
                  </div>
                </FormSection>
              )}

              <FormField label="Reason for merging" htmlFor="merge-reason" required error={errors.reason?.message} hint="Saved with the merge in the audit trail.">
                <Textarea id="merge-reason" rows={2} placeholder="e.g. Same customer ordering from a second phone number" aria-invalid={!!errors.reason} {...register('reason')} />
              </FormField>

              <div className="border-destructive/30 bg-destructive/8 flex items-start gap-2 rounded-md border px-3 py-2 text-sm">
                <ShieldAlert className="text-destructive mt-0.5 size-4 shrink-0" />
                <p>
                  <span className="font-medium">Merging cannot be undone.</span>{' '}
                  <span className="text-muted-foreground">
                    The merged profiles are removed permanently. The merge is recorded in the activity log and merge history with a snapshot of each removed profile.
                  </span>
                </p>
              </div>
            </>
          )}
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="merge-form" variant="destructive" disabled={!preview || !ids.length || isSubmitting || previewQuery.isFetching}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <GitMerge />}
            {preview ? `Merge ${pluralize(preview.merged.length, 'customer')}` : 'Merge'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
