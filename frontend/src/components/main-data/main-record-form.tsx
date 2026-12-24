'use client';

import * as React from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'react-toastify';
import { Calculator, Loader2, UserCheck } from 'lucide-react';
import { mainService, customerService } from '@/services/modules';
import { ApiError, errorMessage } from '@/services/api-client';
import { normalizePhone, PHONE_HINT } from '@/lib/phone';
import { calculateCod, isValidMoney } from '@/lib/money';
import { divisionForDistrict, suggestIsdOsd } from '@/lib/bd-geo';
import { formatCurrency, formatDate, todayIso } from '@/lib/format';
import { useFilterOptions } from '@/hooks/use-filter-options';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { applyFieldErrors, FormField, FormGrid, FormSection } from '@/components/shared/form-field';
import type { CustomerListItem, MainRecord } from '@/types/api';

const money = (label: string, required = false) =>
  z.string().refine((v) => isValidMoney(v, { required }), required ? `${label} is required (up to 2 decimals)` : `${label}: up to 2 decimals`);

const schema = z
  .object({
    date: z.string().min(1, 'Date is required'),
    invoice: z.string().trim().min(1, 'Invoice is required').max(64),
    phone: z.string().trim().refine((v) => normalizePhone(v) !== null, PHONE_HINT),
    name: z.string().trim().min(1, 'Name is required').max(150),
    address: z.string().max(500),
    quantity: z.string().refine((v) => /^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 100000, 'Whole number of at least 1'),
    price: money('Price', true),
    dc: money('DC'),
    advance: money('Advance'),
    discount: money('Discount'),
    ld: z.string().max(100),
    cr: z.string().max(100),
    issue: z.string().max(2000),
    riskCheck: z.string().max(100),
    isdOsd: z.enum(['', 'ISD', 'OSD']),
    district: z.string().max(100),
    division: z.string().max(100),
    note: z.string().max(2000),
    agent: z.string().max(100),
  })
  .superRefine((v, ctx) => {
    const cod = calculateCod(v.price, v.dc, v.advance, v.discount);
    if (cod !== null && Number(cod) < 0) ctx.addIssue({ code: 'custom', path: ['advance'], message: 'Advance + Discount cannot exceed Price + DC' });
  });

type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = {
  date: todayIso(),
  invoice: '',
  phone: '',
  name: '',
  address: '',
  quantity: '1',
  price: '',
  dc: '',
  advance: '',
  discount: '',
  ld: '',
  cr: '',
  issue: '',
  riskCheck: '',
  isdOsd: '',
  district: '',
  division: '',
  note: '',
  agent: '',
};

function fromRecord(r: MainRecord): FormValues {
  const m = (v: string) => (Number(v) === 0 ? '' : v);
  return {
    date: r.date,
    invoice: r.invoice,
    phone: r.phone,
    name: r.name,
    address: r.address,
    quantity: String(r.quantity),
    price: r.price,
    dc: m(r.dc),
    advance: m(r.advance),
    discount: m(r.discount),
    ld: r.ld,
    cr: r.cr,
    issue: r.issue,
    riskCheck: r.riskCheck,
    isdOsd: r.isdOsd ?? '',
    district: r.district,
    division: r.division,
    note: r.note,
    agent: r.agent,
  };
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  record?: MainRecord | null;
  onSaved: (record: MainRecord) => void;
}

/** Create or edit a Main Data record. COD is previewed live; the server recalculates it. */
export function MainRecordForm({ open, onOpenChange, record, onSaved }: Props) {
  const editing = Boolean(record);
  const options = useFilterOptions();
  const [matched, setMatched] = React.useState<CustomerListItem | null>(null);
  const [lookingUp, setLookingUp] = React.useState(false);
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const { register, handleSubmit, setValue, getValues, reset, setError, control, formState } = form;
  const { errors, isSubmitting, dirtyFields } = formState;

  React.useEffect(() => {
    if (open) {
      reset(record ? fromRecord(record) : { ...EMPTY, date: todayIso() });
      setMatched(null);
    }
  }, [open, record, reset]);

  const [price, dc, advance, discount, isdOsd] = useWatch({ control, name: ['price', 'dc', 'advance', 'discount', 'isdOsd'] });
  const cod = calculateCod(price, dc, advance, discount);

  // Creating a record: recognise returning customers by phone and pre-fill their details.
  const lookupPhone = async () => {
    if (editing) return;
    const phone = normalizePhone(getValues('phone'));
    if (!phone) {
      setMatched(null);
      return;
    }
    if (matched?.phone === phone) return;
    setLookingUp(true);
    try {
      const res = await customerService.lookup({ phone });
      setMatched(res.data);
      if (res.data) {
        const c = res.data;
        const fill = (key: keyof FormValues, value: string | null) => {
          if (value && !getValues(key)) setValue(key, value, { shouldDirty: true });
        };
        fill('name', c.name);
        fill('address', c.address);
        fill('ld', c.ld);
        fill('riskCheck', c.riskCheck);
        fill('isdOsd', c.isdOsd);
        fill('district', c.district);
        fill('division', c.division);
      }
    } catch {
      setMatched(null);
    } finally {
      setLookingUp(false);
    }
  };

  const onDistrictBlur = () => {
    const district = getValues('district');
    const division = divisionForDistrict(district);
    if (division && !getValues('division')) setValue('division', division, { shouldDirty: true });
    const zone = suggestIsdOsd(district);
    if (zone && !getValues('isdOsd')) setValue('isdOsd', zone, { shouldDirty: true });
  };

  const onSubmit = async (values: FormValues) => {
    try {
      let saved: MainRecord;
      let message: string | undefined;
      let warnings: string[] = [];
      if (record) {
        // Send only changed fields so concurrent edits to other fields are not overwritten.
        const changed = Object.fromEntries(Object.keys(dirtyFields).map((k) => [k, values[k as keyof FormValues]]));
        if (!Object.keys(changed).length) {
          onOpenChange(false);
          return;
        }
        const res = await mainService.update(record.id, changed);
        saved = res.data;
        message = res.message;
        warnings = res.warnings ?? [];
      } else {
        const res = await mainService.create({ ...values, ...(matched ? { customerId: matched.customerId } : {}) });
        saved = res.data;
        message = res.message;
        warnings = res.warnings ?? [];
      }
      toast.success(message ?? 'Saved');
      warnings.forEach((w) => toast.warning(w));
      onSaved(saved);
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.length) applyFieldErrors(e.fieldErrors, setError);
      toast.error(errorMessage(e));
    }
  };

  const field = (name: keyof FormValues) => ({ id: `main-${name}`, 'aria-invalid': !!errors[name], ...register(name) });

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && onOpenChange(o)}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit record · ${record!.invoice}` : 'Add record'}</DialogTitle>
          <DialogDescription>
            {editing
              ? `Customer ${record!.customerId}. Changes to name, phone, LD and Risk Check update the customer profile for all of their orders.`
              : 'Creates or links the customer, records the invoice as a sale and logs the issue if one is entered.'}
          </DialogDescription>
        </DialogHeader>

        <form id="main-record-form" onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
          <FormSection title="Customer">
            <FormGrid>
              <FormField label="Phone No" htmlFor="main-phone" required error={errors.phone?.message} hint={!errors.phone && PHONE_HINT}>
                <div className="relative">
                  <Input {...field('phone')} inputMode="tel" placeholder="01XXXXXXXXX" onBlur={(e) => { void register('phone').onBlur(e); void lookupPhone(); }} />
                  {lookingUp && <Loader2 className="text-muted-foreground absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin" />}
                </div>
              </FormField>
              <FormField label="Name" htmlFor="main-name" required error={errors.name?.message}>
                <Input {...field('name')} />
              </FormField>
              {matched && (
                <div className="bg-success/10 text-foreground flex items-start gap-2 rounded-md px-3 py-2 text-sm sm:col-span-2">
                  <UserCheck className="text-success mt-0.5 size-4 shrink-0" />
                  <span>
                    Returning customer <span className="font-mono font-medium">{matched.customerId}</span> — {matched.totalOrders} previous order(s)
                    {matched.lastOrderDate ? `, last on ${formatDate(matched.lastOrderDate)}` : ''}. This order will be added to their profile.
                  </span>
                </div>
              )}
              <FormField label="Address" htmlFor="main-address" error={errors.address?.message} className="sm:col-span-2" hint="Delivery address for this order">
                <Textarea {...field('address')} rows={2} />
              </FormField>
              <FormField label="District" htmlFor="main-district" error={errors.district?.message}>
                <Input {...field('district')} list="district-options" onBlur={(e) => { void register('district').onBlur(e); onDistrictBlur(); }} />
              </FormField>
              <FormField label="Division" htmlFor="main-division" error={errors.division?.message}>
                <Input {...field('division')} list="division-options" />
              </FormField>
              <FormField label="ISD/OSD" error={errors.isdOsd?.message}>
                <Select value={isdOsd || 'none'} onValueChange={(v) => setValue('isdOsd', v === 'none' ? '' : (v as 'ISD' | 'OSD'), { shouldDirty: true })}>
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
                <FormField label="LD" htmlFor="main-ld" error={errors.ld?.message}>
                  <Input {...field('ld')} />
                </FormField>
                <FormField label="Risk Check" htmlFor="main-riskCheck" error={errors.riskCheck?.message}>
                  <Input {...field('riskCheck')} list="risk-options" />
                </FormField>
              </div>
            </FormGrid>
          </FormSection>

          <FormSection title="Order">
            <FormGrid className="sm:grid-cols-4">
              <FormField label="Date" htmlFor="main-date" required error={errors.date?.message}>
                <Input type="date" {...field('date')} />
              </FormField>
              <FormField label="Invoice" htmlFor="main-invoice" required error={errors.invoice?.message}>
                <Input {...field('invoice')} />
              </FormField>
              <FormField label="Quantity" htmlFor="main-quantity" required error={errors.quantity?.message}>
                <Input {...field('quantity')} inputMode="numeric" />
              </FormField>
              <FormField label="Price" htmlFor="main-price" required error={errors.price?.message}>
                <Input {...field('price')} inputMode="decimal" placeholder="0.00" className="text-right tabular" />
              </FormField>
              <FormField label="DC (Delivery Charge)" htmlFor="main-dc" error={errors.dc?.message}>
                <Input {...field('dc')} inputMode="decimal" placeholder="0.00" className="text-right tabular" />
              </FormField>
              <FormField label="Advance" htmlFor="main-advance" error={errors.advance?.message}>
                <Input {...field('advance')} inputMode="decimal" placeholder="0.00" className="text-right tabular" />
              </FormField>
              <FormField label="Discount" htmlFor="main-discount" error={errors.discount?.message}>
                <Input {...field('discount')} inputMode="decimal" placeholder="0.00" className="text-right tabular" />
              </FormField>
              <FormField label="COD" hint="Price + DC − Advance − Discount">
                <div className="bg-muted/60 flex h-9 items-center justify-end gap-2 rounded-md border px-3 text-sm font-semibold tabular">
                  <Calculator className="text-muted-foreground size-4" />
                  {cod === null ? '—' : <span className={Number(cod) < 0 ? 'text-destructive' : ''}>{formatCurrency(cod)}</span>}
                </div>
              </FormField>
              <FormField label="Agent" htmlFor="main-agent" error={errors.agent?.message} hint="Who handled the order">
                <Input {...field('agent')} list="agent-options" placeholder="e.g. RX" />
              </FormField>
              <FormField label="Note" htmlFor="main-note" error={errors.note?.message} className="sm:col-span-3">
                <Textarea {...field('note')} rows={2} />
              </FormField>
            </FormGrid>
          </FormSection>

          <FormSection title="Issue" description={editing ? 'Edits the first issue logged on this invoice. Manage all issues in Issue Management.' : 'Optional. Leave blank if the customer has no issue.'}>
            <FormGrid className="sm:grid-cols-4">
              <FormField label="CR" htmlFor="main-cr" error={errors.cr?.message}>
                <Input {...field('cr')} />
              </FormField>
              <FormField label="Issue" htmlFor="main-issue" error={errors.issue?.message} className="sm:col-span-3">
                <Textarea {...field('issue')} rows={2} />
              </FormField>
            </FormGrid>
          </FormSection>

          <datalist id="district-options">{options.districtNames.map((d) => <option key={d} value={d} />)}</datalist>
          <datalist id="division-options">{options.divisionNames.map((d) => <option key={d} value={d} />)}</datalist>
          <datalist id="agent-options">{options.agentNames.map((d) => <option key={d} value={d} />)}</datalist>
          <datalist id="risk-options">{options.riskCheckNames.map((d) => <option key={d} value={d} />)}</datalist>
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="main-record-form" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" />}
            {editing ? 'Save changes' : 'Create record'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
