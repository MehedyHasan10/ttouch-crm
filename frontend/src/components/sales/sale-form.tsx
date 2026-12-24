'use client';

import * as React from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { ArrowRightLeft, Calculator, Loader2, UserCheck, UserPlus, UserRound } from 'lucide-react';
import { saleService, customerService } from '@/services/modules';
import { ApiError, errorMessage } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { normalizePhone, PHONE_HINT } from '@/lib/phone';
import { calculateCod, isValidMoney } from '@/lib/money';
import { divisionForDistrict, suggestIsdOsd } from '@/lib/bd-geo';
import { formatCurrency, formatDate, pluralize, todayIso } from '@/lib/format';
import { useFilterOptions } from '@/hooks/use-filter-options';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { applyFieldErrors, FormField, FormGrid, FormSection } from '@/components/shared/form-field';
import { CustomerPicker, type PickedCustomer } from '@/components/shared/customer-picker';
import { IsdOsdBadge, RiskBadge } from '@/components/shared/badges';
import type { CustomerListItem, Sale } from '@/types/api';

const money = (label: string, required = false) =>
  z.string().refine((v) => isValidMoney(v, { required }), required ? `${label} is required (up to 2 decimals)` : `${label}: up to 2 decimals`);

const isdOsd = z.enum(['', 'ISD', 'OSD']);
const CUSTOMER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/;

const schema = z
  .object({
    customerMode: z.enum(['existing', 'new']),
    customerRef: z.string(),
    newCustomer: z.object({
      customerId: z.string().max(40),
      name: z.string().max(150),
      phone: z.string(),
      address: z.string().max(500),
      district: z.string().max(100),
      division: z.string().max(100),
      isdOsd,
      ld: z.string().max(100),
      riskCheck: z.string().max(100),
    }),
    date: z.string().min(1, 'Date is required'),
    invoice: z.string().trim().min(1, 'Invoice is required').max(64),
    quantity: z.string().refine((v) => /^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 100000, 'Whole number of at least 1'),
    price: money('Price', true),
    dc: money('DC'),
    advance: money('Advance'),
    discount: money('Discount'),
    note: z.string().max(2000),
    agent: z.string().max(100),
    deliveryAddress: z.string().max(500),
    deliveryDistrict: z.string().max(100),
    deliveryDivision: z.string().max(100),
    deliveryIsdOsd: isdOsd,
  })
  .superRefine((v, ctx) => {
    if (v.customerMode === 'existing' && !v.customerRef) ctx.addIssue({ code: 'custom', path: ['customerRef'], message: 'Select a customer' });
    if (v.customerMode === 'new') {
      if (!v.newCustomer.name.trim()) ctx.addIssue({ code: 'custom', path: ['newCustomer', 'name'], message: 'Customer name is required' });
      if (!normalizePhone(v.newCustomer.phone)) ctx.addIssue({ code: 'custom', path: ['newCustomer', 'phone'], message: PHONE_HINT });
      if (v.newCustomer.customerId.trim() && !CUSTOMER_ID_RE.test(v.newCustomer.customerId.trim())) {
        ctx.addIssue({ code: 'custom', path: ['newCustomer', 'customerId'], message: 'Letters, numbers, "-" or "_" (2–40 characters)' });
      }
    }
    const cod = calculateCod(v.price, v.dc, v.advance, v.discount);
    if (cod !== null && Number(cod) < 0) ctx.addIssue({ code: 'custom', path: ['advance'], message: 'Advance + Discount cannot exceed Price + DC' });
  });

type FormValues = z.infer<typeof schema>;
type NewCustomerValues = FormValues['newCustomer'];

const EMPTY_CUSTOMER: NewCustomerValues = { customerId: '', name: '', phone: '', address: '', district: '', division: '', isdOsd: '', ld: '', riskCheck: '' };

const empty = (): FormValues => ({
  customerMode: 'existing',
  customerRef: '',
  newCustomer: EMPTY_CUSTOMER,
  date: todayIso(),
  invoice: '',
  quantity: '1',
  price: '',
  dc: '',
  advance: '',
  discount: '',
  note: '',
  agent: '',
  deliveryAddress: '',
  deliveryDistrict: '',
  deliveryDivision: '',
  deliveryIsdOsd: '',
});

function fromSale(s: Sale): FormValues {
  const m = (v: string) => (Number(v) === 0 ? '' : v);
  return {
    customerMode: 'existing',
    customerRef: s.customerRef,
    newCustomer: EMPTY_CUSTOMER,
    date: s.date,
    invoice: s.invoice,
    quantity: String(s.quantity),
    price: s.price,
    dc: m(s.dc),
    advance: m(s.advance),
    discount: m(s.discount),
    note: s.note,
    agent: s.agent,
    deliveryAddress: s.deliveryAddress,
    deliveryDistrict: s.deliveryDistrict,
    deliveryDivision: s.deliveryDivision,
    deliveryIsdOsd: s.deliveryIsdOsd ?? '',
  };
}

/** Fields the update endpoint accepts; edits send only the dirty ones. */
const SALE_FIELDS = [
  'customerRef', 'date', 'invoice', 'quantity', 'price', 'dc', 'advance', 'discount', 'note', 'agent',
  'deliveryAddress', 'deliveryDistrict', 'deliveryDivision', 'deliveryIsdOsd',
] as const;
/** Optional amounts: a cleared value means zero (the API ignores blanks on update). */
const OPTIONAL_AMOUNTS = new Set<string>(['dc', 'advance', 'discount']);

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sale?: Sale | null;
  onSaved: (sale: Sale) => void;
}

/** Create or edit a sale (invoice). COD is previewed live; the server recalculates it. */
export function SaleForm({ open, onOpenChange, sale, onSaved }: Props) {
  const editing = Boolean(sale);
  const { can } = useAuth();
  const canCreateCustomer = can('customers.create');
  const canPickCustomer = can('customers.view', 'sales.create', 'issues.create', 'main.create');
  const options = useFilterOptions();
  const [picked, setPicked] = React.useState<PickedCustomer | null>(null);
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: empty() });
  const { register, handleSubmit, setValue, getValues, reset, setError, clearErrors, control, formState } = form;
  const { errors, isSubmitting, dirtyFields, isSubmitted } = formState;

  React.useEffect(() => {
    if (!open) return;
    reset(sale ? fromSale(sale) : empty());
    setPicked(sale ? { id: sale.customerRef, customerId: sale.customerId, name: sale.customerName, phone: sale.customerPhone } : null);
  }, [open, sale, reset]);

  const [mode, customerRef, price, dc, advance, discount, deliveryIsdOsd, nc] = useWatch({
    control,
    name: ['customerMode', 'customerRef', 'price', 'dc', 'advance', 'discount', 'deliveryIsdOsd', 'newCustomer'],
  });
  const cod = calculateCod(price, dc, advance, discount);

  // Details of the selected customer (address, location, order history).
  const infoQuery = useQuery({
    queryKey: ['customer-lookup', 'id', picked?.customerId],
    queryFn: () => customerService.lookup({ customerId: picked!.customerId }).then((r) => r.data),
    enabled: open && mode === 'existing' && Boolean(picked),
    staleTime: 30_000,
    meta: { silent: true },
  });
  const info = picked && infoQuery.data?.id === picked.id ? infoQuery.data : null;

  // New customer: recognise an existing customer by phone so duplicates are never created.
  const typedPhone = normalizePhone(nc?.phone);
  const phoneQuery = useQuery({
    queryKey: ['customer-lookup', 'phone', typedPhone],
    queryFn: () => customerService.lookup({ phone: typedPhone! }).then((r) => r.data),
    enabled: open && !editing && mode === 'new' && Boolean(typedPhone),
    staleTime: 10_000,
    meta: { silent: true },
  });
  const phoneMatch = !editing && mode === 'new' && typedPhone ? (phoneQuery.data ?? null) : null;

  const selectCustomer = (c: PickedCustomer | null) => {
    setPicked(c);
    setValue('customerRef', c?.id ?? '', { shouldDirty: true, shouldValidate: isSubmitted });
  };

  const switchMode = (next: FormValues['customerMode']) => {
    setValue('customerMode', next);
    clearErrors(['customerRef', 'newCustomer']);
  };

  const switchToExisting = (c: CustomerListItem) => {
    switchMode('existing');
    selectCustomer({ id: c.id, customerId: c.customerId, name: c.name, phone: c.phone });
    toast.info(`Using existing customer ${c.customerId} (${c.name})`);
  };

  const autoFillLocation = (prefix: 'delivery' | 'newCustomer') => {
    const keys =
      prefix === 'delivery'
        ? ({ district: 'deliveryDistrict', division: 'deliveryDivision', zone: 'deliveryIsdOsd' } as const)
        : ({ district: 'newCustomer.district', division: 'newCustomer.division', zone: 'newCustomer.isdOsd' } as const);
    const district = getValues(keys.district);
    const division = divisionForDistrict(district);
    if (division && !getValues(keys.division)) setValue(keys.division, division, { shouldDirty: true });
    const zone = suggestIsdOsd(district);
    if (zone && !getValues(keys.zone)) setValue(keys.zone, zone, { shouldDirty: true });
  };

  // What the server falls back to when delivery fields are left blank.
  const fallback =
    mode === 'new'
      ? { address: nc?.address ?? '', district: nc?.district ?? '', division: nc?.division ?? '', isdOsd: nc?.isdOsd || null }
      : info
        ? { address: info.address, district: info.district, division: info.division, isdOsd: info.isdOsd }
        : null;
  const movingCustomer = Boolean(sale && customerRef && customerRef !== sale.customerRef);

  const onSubmit = async (values: FormValues) => {
    try {
      let saved: Sale;
      let message: string | undefined;
      let warnings: string[] = [];
      if (sale) {
        const changed: Record<string, string> = {};
        for (const key of SALE_FIELDS) {
          if (!dirtyFields[key]) continue;
          let value = values[key];
          if (key === 'customerRef' && (!value || value === sale.customerRef)) continue;
          if (OPTIONAL_AMOUNTS.has(key) && !value.trim()) value = '0';
          changed[key] = value;
        }
        if (!Object.keys(changed).length) {
          onOpenChange(false);
          return;
        }
        const res = await saleService.update(sale.id, changed);
        saved = res.data;
        message = res.message;
        warnings = res.warnings ?? [];
      } else {
        if (values.customerMode === 'new' && phoneMatch) {
          setError('newCustomer.phone', { type: 'duplicate', message: `This phone belongs to ${phoneMatch.customerId} (${phoneMatch.name}). Use the existing customer.` });
          return;
        }
        const { customerMode, customerRef: ref, newCustomer, ...order } = values;
        const res = await saleService.create({
          ...order,
          ...(customerMode === 'existing' ? { customerRef: ref } : { newCustomer }),
        });
        saved = res.data;
        message = res.message;
        warnings = res.warnings ?? [];
      }
      toast.success(message ?? 'Saved');
      warnings.forEach((w) => toast.warning(w));
      onSaved(saved);
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.fieldErrors.length) applyFieldErrors(e.fieldErrors, setError);
        if (e.code === 'DUPLICATE_INVOICE') setError('invoice', { type: 'server', message: e.message });
        else if (e.code === 'CUSTOMER_NOT_FOUND' || e.message === 'Selected customer not found') setError('customerRef', { type: 'server', message: e.message });
        else if (e.status === 409 && values.customerMode === 'new' && /^Phone /.test(e.message)) setError('newCustomer.phone', { type: 'server', message: e.message });
        else if (e.status === 409 && values.customerMode === 'new' && /^Customer ID /.test(e.message)) setError('newCustomer.customerId', { type: 'server', message: e.message });
      }
      toast.error(errorMessage(e));
    }
  };

  const field = (name: Exclude<keyof FormValues, 'newCustomer' | 'customerMode' | 'customerRef'>) => ({
    id: `sale-${name}`,
    'aria-invalid': !!errors[name],
    ...register(name),
  });
  const ncField = (name: keyof NewCustomerValues) => ({
    id: `sale-nc-${name}`,
    'aria-invalid': !!errors.newCustomer?.[name],
    ...register(`newCustomer.${name}`),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && onOpenChange(o)}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit sale · ${sale!.invoice}` : 'New sale'}</DialogTitle>
          <DialogDescription>
            {editing
              ? `${sale!.salesId} · customer ${sale!.customerId}. COD is recalculated by the server when amounts change.`
              : 'Records an invoice for an existing customer or a new one. COD is calculated automatically.'}
          </DialogDescription>
        </DialogHeader>

        <form id="sale-form" onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
          <FormSection
            title="Customer"
            description={editing ? 'Select another customer to move this invoice to them.' : 'Search by phone, Customer ID or name.'}
          >
            {!editing && canCreateCustomer && (
              <Tabs value={mode} onValueChange={(v) => switchMode(v as FormValues['customerMode'])}>
                <TabsList>
                  <TabsTrigger value="existing">
                    <UserRound /> Existing customer
                  </TabsTrigger>
                  <TabsTrigger value="new">
                    <UserPlus /> New customer
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            )}

            {mode === 'existing' ? (
              <div className="space-y-3">
                <FormField label="Customer" required error={errors.customerRef?.message}>
                  <CustomerPicker
                    value={picked}
                    onChange={selectCustomer}
                    invalid={!!errors.customerRef}
                    disabled={editing && !canPickCustomer}
                  />
                </FormField>
                {picked && (
                  <div className="bg-muted/40 rounded-md border px-3 py-2.5 text-sm">
                    {info ? (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <UserCheck className="text-success size-4 shrink-0" />
                          <span className="font-medium">{info.name}</span>
                          <span className="text-muted-foreground font-mono text-xs">
                            {info.customerId} · {info.phone}
                          </span>
                          <IsdOsdBadge value={info.isdOsd} />
                          {info.riskCheck && <RiskBadge value={info.riskCheck} />}
                        </div>
                        <p className="text-muted-foreground text-xs">
                          {[info.address, info.district, info.division].filter(Boolean).join(', ') || 'No address on file'}
                        </p>
                        <p className="text-muted-foreground text-xs">
                          {pluralize(info.totalOrders, 'previous order')}
                          {info.lastOrderDate ? `, last on ${formatDate(info.lastOrderDate)}` : ''}
                          {info.openIssues ? ` · ${pluralize(info.openIssues, 'open issue')}` : ''}
                        </p>
                      </div>
                    ) : (
                      <span className="text-muted-foreground flex items-center gap-2 text-xs">
                        <Loader2 className="size-3.5 animate-spin" /> Loading customer details…
                      </span>
                    )}
                  </div>
                )}
                {movingCustomer && (
                  <div className="bg-warning/15 flex items-start gap-2 rounded-md px-3 py-2 text-sm">
                    <ArrowRightLeft className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
                    <span>
                      Invoice {sale!.invoice} will move from {sale!.customerId} to {picked?.customerId}.
                      {sale!.issueCount > 0 ? ` Its ${pluralize(sale!.issueCount, 'linked issue')} will move too.` : ''}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <FormGrid>
                <FormField
                  label="Phone No"
                  htmlFor="sale-nc-phone"
                  required
                  error={errors.newCustomer?.phone?.message}
                  hint={!errors.newCustomer?.phone && PHONE_HINT}
                >
                  <div className="relative">
                    <Input {...ncField('phone')} inputMode="tel" placeholder="01XXXXXXXXX" />
                    {phoneQuery.isFetching && <Loader2 className="text-muted-foreground absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin" />}
                  </div>
                </FormField>
                <FormField label="Name" htmlFor="sale-nc-name" required error={errors.newCustomer?.name?.message}>
                  <Input {...ncField('name')} />
                </FormField>
                {phoneMatch && (
                  <div className="bg-warning/15 flex flex-wrap items-center gap-2 rounded-md px-3 py-2 text-sm sm:col-span-2">
                    <UserCheck className="size-4 shrink-0 text-amber-700 dark:text-amber-400" />
                    <span className="min-w-0 flex-1">
                      This phone already belongs to <span className="font-mono font-medium">{phoneMatch.customerId}</span> ({phoneMatch.name}) —{' '}
                      {pluralize(phoneMatch.totalOrders, 'order')}.
                    </span>
                    <Button type="button" size="xs" onClick={() => switchToExisting(phoneMatch)}>
                      Use existing customer {phoneMatch.customerId}
                    </Button>
                  </div>
                )}
                <FormField label="Address" htmlFor="sale-nc-address" error={errors.newCustomer?.address?.message} className="sm:col-span-2">
                  <Textarea {...ncField('address')} rows={2} />
                </FormField>
                <FormField label="District" htmlFor="sale-nc-district" error={errors.newCustomer?.district?.message}>
                  <Input
                    {...ncField('district')}
                    list="sale-district-options"
                    onBlur={(e) => {
                      void register('newCustomer.district').onBlur(e);
                      autoFillLocation('newCustomer');
                    }}
                  />
                </FormField>
                <FormField label="Division" htmlFor="sale-nc-division" error={errors.newCustomer?.division?.message}>
                  <Input {...ncField('division')} list="sale-division-options" />
                </FormField>
                <FormField label="ISD/OSD" error={errors.newCustomer?.isdOsd?.message}>
                  <Select
                    value={nc?.isdOsd || 'none'}
                    onValueChange={(v) => setValue('newCustomer.isdOsd', v === 'none' ? '' : (v as 'ISD' | 'OSD'), { shouldDirty: true })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not set</SelectItem>
                      <SelectItem value="ISD">ISD — inside Dhaka</SelectItem>
                      <SelectItem value="OSD">OSD — outside Dhaka</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
                <div className="grid grid-cols-2 gap-4">
                  <FormField label="LD" htmlFor="sale-nc-ld" error={errors.newCustomer?.ld?.message}>
                    <Input {...ncField('ld')} />
                  </FormField>
                  <FormField label="Risk Check" htmlFor="sale-nc-riskCheck" error={errors.newCustomer?.riskCheck?.message}>
                    <Input {...ncField('riskCheck')} list="sale-risk-options" />
                  </FormField>
                </div>
                <FormField
                  label="Customer ID"
                  htmlFor="sale-nc-customerId"
                  error={errors.newCustomer?.customerId?.message}
                  hint="Optional — leave blank to auto-generate"
                >
                  <Input {...ncField('customerId')} className="font-mono uppercase" />
                </FormField>
              </FormGrid>
            )}
          </FormSection>

          <FormSection title="Order">
            <FormGrid className="sm:grid-cols-4">
              <FormField label="Date" htmlFor="sale-date" required error={errors.date?.message}>
                <Input type="date" {...field('date')} />
              </FormField>
              <FormField label="Invoice" htmlFor="sale-invoice" required error={errors.invoice?.message}>
                <Input {...field('invoice')} />
              </FormField>
              <FormField label="Quantity" htmlFor="sale-quantity" required error={errors.quantity?.message}>
                <Input {...field('quantity')} inputMode="numeric" />
              </FormField>
              <FormField label="Price" htmlFor="sale-price" required error={errors.price?.message}>
                <Input {...field('price')} inputMode="decimal" placeholder="0.00" className="text-right tabular" />
              </FormField>
              <FormField label="DC (Delivery Charge)" htmlFor="sale-dc" error={errors.dc?.message}>
                <Input {...field('dc')} inputMode="decimal" placeholder="0.00" className="text-right tabular" />
              </FormField>
              <FormField label="Advance" htmlFor="sale-advance" error={errors.advance?.message}>
                <Input {...field('advance')} inputMode="decimal" placeholder="0.00" className="text-right tabular" />
              </FormField>
              <FormField label="Discount" htmlFor="sale-discount" error={errors.discount?.message}>
                <Input {...field('discount')} inputMode="decimal" placeholder="0.00" className="text-right tabular" />
              </FormField>
              <FormField label="COD" hint="Price + DC − Advance − Discount">
                <div className="bg-muted/60 flex h-9 items-center justify-end gap-2 rounded-md border px-3 text-sm font-semibold tabular">
                  <Calculator className="text-muted-foreground size-4" />
                  {cod === null ? '—' : <span className={Number(cod) < 0 ? 'text-destructive' : ''}>{formatCurrency(cod)}</span>}
                </div>
              </FormField>
              <FormField label="Agent" htmlFor="sale-agent" error={errors.agent?.message} hint="Who handled the order">
                <Input {...field('agent')} list="sale-agent-options" placeholder="e.g. RX" />
                <datalist id="sale-agent-options">
                  {options.agentNames.map((a) => (
                    <option key={a} value={a} />
                  ))}
                </datalist>
              </FormField>
              <FormField label="Note" htmlFor="sale-note" error={errors.note?.message} className="sm:col-span-3">
                <Textarea {...field('note')} rows={2} />
              </FormField>
            </FormGrid>
          </FormSection>

          <FormSection
            title="Delivery"
            description={
              editing
                ? 'Where this invoice is delivered. Changing it on the customer’s latest order also updates their current address.'
                : 'Leave blank to deliver to the customer’s address on file.'
            }
          >
            <FormGrid className="sm:grid-cols-3">
              <FormField
                label="Delivery address"
                htmlFor="sale-deliveryAddress"
                error={errors.deliveryAddress?.message}
                className="sm:col-span-3"
                hint={editing ? 'Address this invoice is delivered to' : 'Defaults to the customer’s address if left blank'}
              >
                <Textarea {...field('deliveryAddress')} rows={2} placeholder={fallback?.address || undefined} />
              </FormField>
              <FormField label="District" htmlFor="sale-deliveryDistrict" error={errors.deliveryDistrict?.message}>
                <Input
                  {...field('deliveryDistrict')}
                  list="sale-district-options"
                  placeholder={fallback?.district || undefined}
                  onBlur={(e) => {
                    void register('deliveryDistrict').onBlur(e);
                    autoFillLocation('delivery');
                  }}
                />
              </FormField>
              <FormField label="Division" htmlFor="sale-deliveryDivision" error={errors.deliveryDivision?.message}>
                <Input {...field('deliveryDivision')} list="sale-division-options" placeholder={fallback?.division || undefined} />
              </FormField>
              <FormField label="ISD/OSD" error={errors.deliveryIsdOsd?.message}>
                <Select
                  value={deliveryIsdOsd || 'none'}
                  onValueChange={(v) => setValue('deliveryIsdOsd', v === 'none' ? '' : (v as 'ISD' | 'OSD'), { shouldDirty: true })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">
                      {editing ? 'Not set' : fallback?.isdOsd ? `Customer default (${fallback.isdOsd})` : 'Same as customer'}
                    </SelectItem>
                    <SelectItem value="ISD">ISD — inside Dhaka</SelectItem>
                    <SelectItem value="OSD">OSD — outside Dhaka</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            </FormGrid>
          </FormSection>

          <datalist id="sale-district-options">{options.districtNames.map((d) => <option key={d} value={d} />)}</datalist>
          <datalist id="sale-division-options">{options.divisionNames.map((d) => <option key={d} value={d} />)}</datalist>
          <datalist id="sale-risk-options">{options.riskCheckNames.map((d) => <option key={d} value={d} />)}</datalist>
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="sale-form" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" />}
            {editing ? 'Save changes' : 'Create sale'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
