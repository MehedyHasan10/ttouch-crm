'use client';

import * as React from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { CircleCheck, CircleX, Loader2, TriangleAlert } from 'lucide-react';
import { issueService, saleService } from '@/services/modules';
import { ApiError, errorMessage } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { formatDate, todayIso } from '@/lib/format';
import { ISSUE_PRIORITY, ISSUE_STATUS } from '@/lib/constants';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { applyFieldErrors, FormField, FormGrid, FormSection } from '@/components/shared/form-field';
import { CustomerPicker, type PickedCustomer } from '@/components/shared/customer-picker';
import { IssueStatusBadge, PriorityBadge } from '@/components/shared/badges';
import { useAssignableUsers } from './use-assignable-users';
import type { Issue, IssuePriority, IssueStatus, Sale } from '@/types/api';

const STATUSES = Object.keys(ISSUE_STATUS) as IssueStatus[];
const PRIORITIES = Object.keys(ISSUE_PRIORITY) as IssuePriority[];
const LINK_REQUIRED = 'Enter an invoice or select a customer';

const schema = z
  .object({
    invoice: z.string().trim().max(64, 'Invoice must be at most 64 characters'),
    customerRef: z.string(),
    date: z.string().min(1, 'Date is required'),
    cr: z.string().max(100),
    issue: z.string().trim().min(1, 'Issue is required').max(2000),
    status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
    assignedToId: z.string(),
    resolution: z.string().max(2000),
    note: z.string().max(2000),
  })
  .superRefine((v, ctx) => {
    if (!v.invoice && !v.customerRef) {
      ctx.addIssue({ code: 'custom', path: ['invoice'], message: LINK_REQUIRED });
      ctx.addIssue({ code: 'custom', path: ['customerRef'], message: LINK_REQUIRED });
    }
  });

type FormValues = z.infer<typeof schema>;

const empty = (): FormValues => ({
  invoice: '',
  customerRef: '',
  date: todayIso(),
  cr: '',
  issue: '',
  status: 'OPEN',
  priority: 'MEDIUM',
  assignedToId: '',
  resolution: '',
  note: '',
});

function fromIssue(i: Issue): FormValues {
  return {
    invoice: i.invoice,
    customerRef: i.customerRef,
    date: i.date,
    cr: i.cr,
    issue: i.issue,
    status: i.status,
    priority: i.priority,
    assignedToId: i.assignedTo?.id ?? '',
    resolution: i.resolution,
    note: i.note,
  };
}

const ISSUE_FIELDS = ['invoice', 'customerRef', 'date', 'cr', 'issue', 'status', 'priority', 'assignedToId', 'resolution', 'note'] as const;

const toPicked = (s: Pick<Sale, 'customerRef' | 'customerId' | 'customerName' | 'customerPhone'>): PickedCustomer => ({
  id: s.customerRef,
  customerId: s.customerId,
  name: s.customerName,
  phone: s.customerPhone,
});

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  issue?: Issue | null;
  onSaved: (issue: Issue) => void;
}

/** Create or edit an issue linked to an invoice and/or a customer. */
export function IssueForm({ open, onOpenChange, issue, onSaved }: Props) {
  const editing = Boolean(issue);
  const { can } = useAuth();
  const canCheckInvoice = can('sales.view');
  const assignees = useAssignableUsers(open);
  const [picked, setPicked] = React.useState<PickedCustomer | null>(null);
  const [checkedInvoice, setCheckedInvoice] = React.useState('');
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: empty() });
  const { register, handleSubmit, setValue, getValues, reset, setError, clearErrors, control, formState } = form;
  const { errors, isSubmitting, dirtyFields, isSubmitted } = formState;

  React.useEffect(() => {
    if (!open) return;
    reset(issue ? fromIssue(issue) : empty());
    setPicked(issue ? toPicked(issue) : null);
    setCheckedInvoice(issue?.invoice ?? '');
  }, [open, issue, reset]);

  const [status, priority, assignedToId, customerRef, invoice, resolution] = useWatch({
    control,
    name: ['status', 'priority', 'assignedToId', 'customerRef', 'invoice', 'resolution'],
  });

  // Look the invoice up after the field loses focus so the user sees whose order it is.
  const invoiceQuery = useQuery({
    queryKey: ['invoice-lookup', checkedInvoice],
    queryFn: () => saleService.list({ search: checkedInvoice, pageSize: 20 }).then((r) => r.data.find((s) => s.invoice === checkedInvoice) ?? null),
    enabled: open && canCheckInvoice && Boolean(checkedInvoice),
    staleTime: 30_000,
    meta: { silent: true },
  });
  const invoiceTrimmed = (invoice ?? '').trim();
  const invoiceChecked = Boolean(checkedInvoice) && checkedInvoice === invoiceTrimmed && invoiceQuery.isSuccess;
  const invoiceSale = invoiceChecked ? (invoiceQuery.data ?? null) : null;
  const invoiceMissing = invoiceChecked && invoiceQuery.data === null;
  const mismatch = Boolean(invoiceSale && customerRef && invoiceSale.customerRef !== customerRef);

  const selectCustomer = (c: PickedCustomer | null) => {
    setPicked(c);
    setValue('customerRef', c?.id ?? '', { shouldDirty: true, shouldValidate: isSubmitted });
    if (c) clearErrors('invoice');
  };

  // Take the customer from the invoice when none is selected yet, or when an
  // edited issue is moved to another invoice and its customer was not changed by hand.
  React.useEffect(() => {
    if (!open || !invoiceSale) return;
    const current = getValues('customerRef');
    const followInvoice = issue ? invoiceSale.id !== issue.saleRef && current === issue.customerRef : false;
    if (!current || followInvoice) selectCustomer(toPicked(invoiceSale));
  }, [invoiceSale?.id, open]);

  const onInvoiceBlur = () => {
    const value = getValues('invoice').trim();
    setCheckedInvoice(value);
    if (value) clearErrors('customerRef');
  };

  const onSubmit = async (values: FormValues) => {
    try {
      let saved: Issue;
      let message: string | undefined;
      if (issue) {
        const changed: Record<string, string | null> = {};
        for (const key of ISSUE_FIELDS) {
          if (!dirtyFields[key]) continue;
          const value = values[key];
          if (key === 'customerRef') {
            // An empty customer means "follow the invoice"; the server derives it.
            if (value && value !== issue.customerRef) changed.customerRef = value;
          } else if (key === 'assignedToId') {
            changed.assignedToId = value || null;
          } else {
            changed[key] = value;
          }
        }
        if (!Object.keys(changed).length) {
          onOpenChange(false);
          return;
        }
        const res = await issueService.update(issue.id, changed);
        saved = res.data;
        message = res.message;
        if (changed.invoice === '' && saved.invoice) toast.warning(`The issue is still linked to invoice ${saved.invoice}; the server did not unlink it.`);
      } else {
        const res = await issueService.create({
          ...values,
          invoice: values.invoice || undefined,
          customerRef: values.customerRef || undefined,
          assignedToId: values.assignedToId || null,
        });
        saved = res.data;
        message = res.message;
      }
      toast.success(message ?? 'Saved');
      onSaved(saved);
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.fieldErrors.length) applyFieldErrors(e.fieldErrors, setError);
        if (e.code === 'SALE_NOT_FOUND') setError('invoice', { type: 'server', message: e.message });
        else if (e.code === 'CUSTOMER_NOT_FOUND') setError('customerRef', { type: 'server', message: e.message });
        else if (e.status === 409) setError('invoice', { type: 'server', message: e.message });
      }
      toast.error(errorMessage(e));
    }
  };

  const field = (name: 'invoice' | 'date' | 'cr' | 'issue' | 'resolution' | 'note') => ({
    id: `issue-${name}`,
    'aria-invalid': !!errors[name],
    ...register(name),
  });

  // Keep a deactivated assignee selectable so editing does not silently drop them.
  const assigneeOptions =
    issue?.assignedTo && !assignees.some((u) => u.id === issue.assignedTo!.id) ? [...assignees, issue.assignedTo] : assignees;

  const invoiceHint = !canCheckInvoice ? (
    'The invoice is verified when you save'
  ) : invoiceQuery.isFetching && checkedInvoice === invoiceTrimmed ? (
    <span className="flex items-center gap-1">
      <Loader2 className="size-3 animate-spin" /> Checking invoice…
    </span>
  ) : invoiceSale ? (
    <span className="text-success flex items-center gap-1">
      <CircleCheck className="size-3.5 shrink-0" /> {invoiceSale.customerName} ({invoiceSale.customerId}) · {formatDate(invoiceSale.date)}
    </span>
  ) : invoiceMissing ? (
    <span className="text-destructive flex items-center gap-1">
      <CircleX className="size-3.5 shrink-0" /> No invoice found with this number
    </span>
  ) : editing ? (
    'Clear to unlink the issue from its invoice'
  ) : (
    'Optional when a customer is selected'
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && onOpenChange(o)}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit issue · ${issue!.issueId}` : 'New issue'}</DialogTitle>
          <DialogDescription>
            {editing
              ? `${issue!.customerName} (${issue!.customerId})${issue!.invoice ? ` · invoice ${issue!.invoice}` : ''}`
              : 'Log a customer complaint or request against an invoice, a customer, or both.'}
          </DialogDescription>
        </DialogHeader>

        <form id="issue-form" onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
          <FormSection title="Link to" description="Enter an invoice, select a customer, or both. The customer is taken from the invoice when only the invoice is given.">
            <FormGrid>
              <FormField label="Invoice" htmlFor="issue-invoice" error={errors.invoice?.message} hint={invoiceHint}>
                <Input
                  {...field('invoice')}
                  placeholder="e.g. INV-1001"
                  onBlur={(e) => {
                    void register('invoice').onBlur(e);
                    onInvoiceBlur();
                  }}
                />
              </FormField>
              <FormField label="Customer" error={errors.customerRef?.message} hint={editing ? 'Changing the invoice moves the issue to that invoice’s customer' : undefined}>
                <CustomerPicker value={picked} onChange={selectCustomer} invalid={!!errors.customerRef} />
              </FormField>
              {mismatch && invoiceSale && (
                <div className="bg-warning/15 flex flex-wrap items-center gap-2 rounded-md px-3 py-2 text-sm sm:col-span-2">
                  <TriangleAlert className="size-4 shrink-0 text-amber-700 dark:text-amber-400" />
                  <span className="min-w-0 flex-1">
                    Invoice {invoiceSale.invoice} belongs to {invoiceSale.customerName} ({invoiceSale.customerId}), not {picked?.customerId}.
                  </span>
                  <Button type="button" size="xs" variant="outline" onClick={() => selectCustomer(toPicked(invoiceSale))}>
                    Use {invoiceSale.customerId}
                  </Button>
                </div>
              )}
            </FormGrid>
          </FormSection>

          <FormSection title="Issue">
            <FormGrid>
              <FormField label="Date" htmlFor="issue-date" required error={errors.date?.message}>
                <Input type="date" {...field('date')} />
              </FormField>
              <FormField label="CR" htmlFor="issue-cr" error={errors.cr?.message}>
                <Input {...field('cr')} />
              </FormField>
              <FormField label="Issue" htmlFor="issue-issue" required error={errors.issue?.message} className="sm:col-span-2">
                <Textarea {...field('issue')} rows={3} placeholder="What went wrong? e.g. wrong size delivered, wants exchange" />
              </FormField>
              <FormField label="Status" error={errors.status?.message}>
                <Select value={status} onValueChange={(v) => setValue('status', v as IssueStatus, { shouldDirty: true })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        <IssueStatusBadge status={s} />
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Priority" error={errors.priority?.message}>
                <Select value={priority} onValueChange={(v) => setValue('priority', v as IssuePriority, { shouldDirty: true })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        <PriorityBadge priority={p} />
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Assigned to" error={errors.assignedToId?.message} className="sm:col-span-2">
                <Select value={assignedToId || 'none'} onValueChange={(v) => setValue('assignedToId', v === 'none' ? '' : v, { shouldDirty: true })}>
                  <SelectTrigger aria-invalid={!!errors.assignedToId}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Unassigned</SelectItem>
                    {assigneeOptions.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            </FormGrid>
          </FormSection>

          <FormSection title="Follow-up">
            <FormGrid>
              <FormField
                label="Resolution"
                htmlFor="issue-resolution"
                error={errors.resolution?.message}
                className="sm:col-span-2"
                hint={(status === 'RESOLVED' || status === 'CLOSED') && !resolution?.trim() ? 'Describe how the issue was resolved' : undefined}
              >
                <Textarea {...field('resolution')} rows={2} />
              </FormField>
              <FormField label="Note" htmlFor="issue-note" error={errors.note?.message} className="sm:col-span-2">
                <Textarea {...field('note')} rows={2} />
              </FormField>
            </FormGrid>
          </FormSection>
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="issue-form" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" />}
            {editing ? 'Save changes' : 'Create issue'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
