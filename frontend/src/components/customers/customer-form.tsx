'use client';

import * as React from 'react';
import Link from 'next/link';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { AlertTriangle, ArrowUpRight, Loader2, Plus, Trash2 } from 'lucide-react';
import { customerService } from '@/services/modules';
import { ApiError, errorMessage } from '@/services/api-client';
import { normalizePhone, PHONE_HINT } from '@/lib/phone';
import { divisionForDistrict, suggestIsdOsd } from '@/lib/bd-geo';
import { useFilterOptions } from '@/hooks/use-filter-options';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { applyFieldErrors, FormField, FormGrid, FormSection } from '@/components/shared/form-field';
import { customerProfileQuery } from './customer-utils';
import type { Customer, CustomerProfile, PotentialDuplicate } from '@/types/api';

const CUSTOMER_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/;
const SAME_PHONE = 'Same phone number';
const MAX_ALTERNATES = 10;

const schema = z
  .object({
    customerId: z
      .string()
      .trim()
      .refine((v) => !v || CUSTOMER_ID.test(v.replace(/\s+/g, '')), 'Letters, numbers, "-" or "_" only (2–40 characters)'),
    name: z.string().trim().min(1, 'Name is required').max(150, 'Name must be at most 150 characters'),
    phone: z.string().trim().refine((v) => normalizePhone(v) !== null, PHONE_HINT),
    address: z.string().max(500, 'Address must be at most 500 characters'),
    district: z.string().max(100),
    division: z.string().max(100),
    isdOsd: z.enum(['', 'ISD', 'OSD']),
    ld: z.string().max(100),
    riskCheck: z.string().max(100),
    alternatePhones: z.array(z.object({ value: z.string().trim() })).max(MAX_ALTERNATES, `Up to ${MAX_ALTERNATES} alternate numbers`),
  })
  .superRefine((v, ctx) => {
    const primary = normalizePhone(v.phone);
    const seen = new Set<string>();
    v.alternatePhones.forEach((p, i) => {
      if (!p.value) return;
      const phone = normalizePhone(p.value);
      const path = ['alternatePhones', i, 'value'];
      if (!phone) ctx.addIssue({ code: 'custom', path, message: PHONE_HINT });
      else if (phone === primary) ctx.addIssue({ code: 'custom', path, message: 'Same as the primary phone number' });
      else if (seen.has(phone)) ctx.addIssue({ code: 'custom', path, message: 'This number is listed twice' });
      if (phone) seen.add(phone);
    });
  });

type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = {
  customerId: '',
  name: '',
  phone: '',
  address: '',
  district: '',
  division: '',
  isdOsd: '',
  ld: '',
  riskCheck: '',
  alternatePhones: [],
};

const alternatesOf = (c: CustomerProfile) => c.phones.filter((p) => !p.isPrimary).map((p) => p.phone);

function fromProfile(c: CustomerProfile): FormValues {
  return {
    customerId: c.customerId,
    name: c.name,
    phone: c.phone,
    address: c.address,
    district: c.district,
    division: c.division,
    isdOsd: c.isdOsd ?? '',
    ld: c.ld,
    riskCheck: c.riskCheck,
    alternatePhones: alternatesOf(c).map((value) => ({ value })),
  };
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Customer to edit; omit (or null) to create a new one. The full profile is loaded for alternate phones. */
  customer?: Pick<Customer, 'id' | 'customerId'> | null;
  onSaved: (customer: Customer) => void;
}

/** Create or edit a customer profile. New customers are checked for likely duplicates before saving. */
export function CustomerForm({ open, onOpenChange, customer, onSaved }: Props) {
  const editing = Boolean(customer);
  const options = useFilterOptions();
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const { register, handleSubmit, setValue, getValues, reset, setError, control, formState } = form;
  const { errors, isSubmitting, dirtyFields } = formState;
  const alternates = useFieldArray({ control, name: 'alternatePhones' });
  const isdOsd = useWatch({ control, name: 'isdOsd' });

  const [loadedKey, setLoadedKey] = React.useState<string | null>(null);
  const [duplicates, setDuplicates] = React.useState<PotentialDuplicate[]>([]);
  const [checking, setChecking] = React.useState(false);
  const [conflictRef, setConflictRef] = React.useState<string | null>(null);
  const checkSeq = React.useRef(0);
  const checkTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const profileQuery = useQuery({ ...customerProfileQuery(customer?.id ?? ''), enabled: open && Boolean(customer) });
  const profile = profileQuery.data;

  // Fill the form once per opening: blank for a new customer, the freshly loaded profile when editing.
  React.useEffect(() => {
    if (!open) {
      setLoadedKey(null);
      return;
    }
    const key = customer ? customer.id : 'new';
    if (loadedKey === key) return;
    if (!customer) {
      reset(EMPTY);
      setDuplicates([]);
      setConflictRef(null);
      setLoadedKey(key);
    } else if (profile && profile.id === customer.id && !profileQuery.isFetching) {
      reset(fromProfile(profile));
      setConflictRef(null);
      setLoadedKey(key);
    }
  }, [open, customer, profile, profileQuery.isFetching, loadedKey, reset]);

  React.useEffect(
    () => () => {
      if (checkTimer.current) clearTimeout(checkTimer.current);
    },
    [],
  );

  const ready = loadedKey !== null && loadedKey === (customer ? customer.id : 'new');

  const runDuplicateCheck = React.useCallback(async (): Promise<PotentialDuplicate[]> => {
    const v = getValues();
    const phone = normalizePhone(v.phone) ?? undefined;
    const name = v.name.trim();
    const address = v.address.trim();
    if (!phone && name.length < 3 && address.length < 10) {
      checkSeq.current++;
      setDuplicates([]);
      setChecking(false);
      return [];
    }
    const seq = ++checkSeq.current;
    setChecking(true);
    try {
      const res = await customerService.checkDuplicates({
        name: name || undefined,
        phone,
        address: address || undefined,
        district: v.district.trim() || undefined,
      });
      if (seq === checkSeq.current) setDuplicates(res.data);
      return res.data;
    } catch {
      return [];
    } finally {
      if (seq === checkSeq.current) setChecking(false);
    }
  }, [getValues]);

  const scheduleDuplicateCheck = () => {
    if (editing) return;
    if (checkTimer.current) clearTimeout(checkTimer.current);
    checkTimer.current = setTimeout(() => void runDuplicateCheck(), 300);
  };

  const onDistrictBlur = () => {
    const district = getValues('district');
    const division = divisionForDistrict(district);
    if (division && !getValues('division')) setValue('division', division, { shouldDirty: true });
    const zone = suggestIsdOsd(district);
    if (zone && !getValues('isdOsd')) setValue('isdOsd', zone, { shouldDirty: true });
    scheduleDuplicateCheck();
  };

  const phoneMatch = editing ? undefined : duplicates.find((d) => d.matchReason === SAME_PHONE);

  const onSubmit = async (values: FormValues) => {
    setConflictRef(null);
    try {
      if (customer) {
        // Send only changed fields so concurrent edits to other fields are not overwritten.
        const changed: Record<string, unknown> = {};
        for (const key of Object.keys(dirtyFields) as (keyof FormValues)[]) {
          if (key === 'alternatePhones' || key === 'customerId') continue;
          changed[key] = values[key];
        }
        const before = profile ? [...alternatesOf(profile)].sort() : [];
        const after = [...new Set(values.alternatePhones.map((p) => normalizePhone(p.value)).filter((p): p is string => Boolean(p)))].sort();
        if (JSON.stringify(before) !== JSON.stringify(after)) changed.alternatePhones = after;
        if (!Object.keys(changed).length) {
          toast.info('No changes to save');
          onOpenChange(false);
          return;
        }
        const res = await customerService.update(customer.id, changed);
        toast.success(res.message ?? 'Customer updated');
        (res.warnings ?? []).forEach((w) => toast.warning(w));
        onSaved(res.data);
      } else {
        const found = await runDuplicateCheck();
        const samePhone = found.find((d) => d.matchReason === SAME_PHONE);
        if (samePhone) {
          setError('phone', { type: 'duplicate', message: `This number belongs to ${samePhone.name} (${samePhone.customerId})` });
          toast.warning(`${samePhone.phone} is already registered to ${samePhone.customerId}. Open that profile instead of creating a new customer.`);
          return;
        }
        const res = await customerService.create({
          ...(values.customerId ? { customerId: values.customerId.replace(/\s+/g, '').toUpperCase() } : {}),
          name: values.name,
          phone: values.phone,
          address: values.address,
          district: values.district,
          division: values.division,
          isdOsd: values.isdOsd,
          ld: values.ld,
          riskCheck: values.riskCheck,
        });
        toast.success(res.message ?? 'Customer created');
        (res.warnings ?? []).forEach((w) => toast.warning(w));
        onSaved(res.data);
      }
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.fieldErrors.length) {
          applyFieldErrors(
            e.fieldErrors.map((f) => (/^alternatePhones\.\d+$/.test(f.field) ? { ...f, field: `${f.field}.value` } : f)),
            setError,
          );
        }
        if (e.status === 409) {
          const ref = (e.details as { customerRef?: string } | undefined)?.customerRef;
          if (ref) {
            setConflictRef(ref);
            setError('phone', { type: 'server', message: e.message });
          } else if (/customer id/i.test(e.message) && !editing) {
            setError('customerId', { type: 'server', message: e.message });
          }
        }
      }
      toast.error(errorMessage(e));
    }
  };

  const field = (name: Exclude<keyof FormValues, 'alternatePhones'>) => ({ id: `customer-${name}`, 'aria-invalid': !!errors[name], ...register(name) });
  const withBlur = (name: 'phone' | 'name' | 'address', after: () => void) => ({
    ...field(name),
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      void register(name).onBlur(e);
      after();
    },
  });
  const close = () => onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && onOpenChange(o)}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit customer · ${customer!.customerId}` : 'Add customer'}</DialogTitle>
          <DialogDescription>
            {editing
              ? 'Changes apply to the customer profile and every order linked to it. Address changes are kept in the address history.'
              : 'Creates a customer profile. Orders and issues are added from Main Data, Sales or Issues.'}
          </DialogDescription>
        </DialogHeader>

        {!ready ? (
          <div className="space-y-3" aria-busy="true">
            {profileQuery.isError ? (
              <p className="text-destructive text-sm">Could not load this customer: {errorMessage(profileQuery.error)}</p>
            ) : (
              <>
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-9 w-2/3" />
              </>
            )}
          </div>
        ) : (
          <form id="customer-form" onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
            <FormGrid>
              {!editing && (
                <FormField label="Customer ID" htmlFor="customer-customerId" error={errors.customerId?.message} hint="Leave blank to auto-generate" className="sm:col-span-2">
                  <Input {...field('customerId')} placeholder="Auto-generated" className="font-mono uppercase placeholder:font-sans placeholder:normal-case sm:max-w-60" autoComplete="off" />
                </FormField>
              )}
              <FormField label="Name" htmlFor="customer-name" required error={errors.name?.message}>
                <Input {...withBlur('name', scheduleDuplicateCheck)} autoComplete="off" />
              </FormField>
              <FormField label="Phone No" htmlFor="customer-phone" required error={errors.phone?.message} hint={!errors.phone && PHONE_HINT}>
                <div className="relative">
                  <Input {...withBlur('phone', scheduleDuplicateCheck)} inputMode="tel" placeholder="01XXXXXXXXX" autoComplete="off" />
                  {checking && <Loader2 className="text-muted-foreground absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin" />}
                </div>
              </FormField>

              {conflictRef && (
                <div className="bg-destructive/10 text-foreground flex items-start gap-2 rounded-md px-3 py-2 text-sm sm:col-span-2">
                  <AlertTriangle className="text-destructive mt-0.5 size-4 shrink-0" />
                  <span>
                    This phone number already belongs to another customer.{' '}
                    <Link href={`/customers/${conflictRef}`} onClick={close} className="text-primary font-medium hover:underline">
                      Open their profile
                    </Link>
                  </span>
                </div>
              )}

              {!editing && duplicates.length > 0 && (
                <div
                  className={
                    phoneMatch
                      ? 'border-destructive/30 bg-destructive/8 space-y-2 rounded-md border px-3 py-2.5 text-sm sm:col-span-2'
                      : 'border-warning/40 bg-warning/10 space-y-2 rounded-md border px-3 py-2.5 text-sm sm:col-span-2'
                  }
                  role="status"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className={phoneMatch ? 'text-destructive mt-0.5 size-4 shrink-0' : 'mt-0.5 size-4 shrink-0 text-amber-600 dark:text-warning'} />
                    <div>
                      <p className="font-medium">{phoneMatch ? 'This phone number is already registered' : 'Possible duplicate customers'}</p>
                      <p className="text-muted-foreground text-xs">
                        {phoneMatch
                          ? `Phone numbers are unique. Open ${phoneMatch.name}'s profile (${phoneMatch.customerId}) instead of creating a new customer.`
                          : 'Check these profiles before creating a new one. You can still continue if this is a different person.'}
                      </p>
                    </div>
                  </div>
                  <ul className="divide-y rounded-md border bg-background/70">
                    {duplicates.map((d) => (
                      <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{d.name}</span>
                          <span className="text-muted-foreground block truncate text-xs">
                            <span className="font-mono">{d.customerId}</span> · <span className="font-mono">{d.phone}</span>
                            {d.address || d.district ? ` · ${d.address || d.district}` : ''}
                          </span>
                        </span>
                        <Badge variant={d.matchReason === SAME_PHONE ? 'destructive' : 'warning'}>{d.matchReason}</Badge>
                        <Button variant="ghost" size="xs" asChild>
                          <Link href={`/customers/${d.id}`} onClick={close}>
                            Open profile <ArrowUpRight className="size-3" />
                          </Link>
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <FormField label="Address" htmlFor="customer-address" error={errors.address?.message} className="sm:col-span-2" hint={editing ? 'The previous address stays in the address history' : undefined}>
                <Textarea {...withBlur('address', scheduleDuplicateCheck)} rows={2} />
              </FormField>
              <FormField label="District" htmlFor="customer-district" error={errors.district?.message}>
                <Input
                  {...field('district')}
                  list="customer-district-options"
                  autoComplete="off"
                  onBlur={(e) => {
                    void register('district').onBlur(e);
                    onDistrictBlur();
                  }}
                />
              </FormField>
              <FormField label="Division" htmlFor="customer-division" error={errors.division?.message}>
                <Input {...field('division')} list="customer-division-options" autoComplete="off" />
              </FormField>
              <FormField label="ISD/OSD" error={errors.isdOsd?.message}>
                <Select value={isdOsd || 'none'} onValueChange={(v) => setValue('isdOsd', v === 'none' ? '' : (v as 'ISD' | 'OSD'), { shouldDirty: true })}>
                  <SelectTrigger aria-label="ISD/OSD">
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
                <FormField label="LD" htmlFor="customer-ld" error={errors.ld?.message}>
                  <Input {...field('ld')} autoComplete="off" />
                </FormField>
                <FormField label="Risk Check" htmlFor="customer-riskCheck" error={errors.riskCheck?.message}>
                  <Input {...field('riskCheck')} list="customer-risk-options" autoComplete="off" />
                </FormField>
              </div>
            </FormGrid>

            {editing && (
              <FormSection
                title="Alternate phones"
                description="Other numbers this customer uses. Orders from any of them link to this profile. Saving replaces the whole list."
              >
                <div className="space-y-2">
                  {alternates.fields.length === 0 && <p className="text-muted-foreground text-sm">No alternate numbers.</p>}
                  {alternates.fields.map((item, index) => {
                    const error = errors.alternatePhones?.[index]?.value?.message;
                    return (
                      <div key={item.id} className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <Input
                            {...register(`alternatePhones.${index}.value` as const)}
                            id={`customer-alt-${index}`}
                            aria-label={`Alternate phone ${index + 1}`}
                            aria-invalid={!!error}
                            inputMode="tel"
                            placeholder="01XXXXXXXXX"
                            className="font-mono sm:max-w-72"
                            autoComplete="off"
                          />
                          <Button type="button" variant="ghost" size="icon-sm" onClick={() => alternates.remove(index)} aria-label={`Remove alternate phone ${index + 1}`}>
                            <Trash2 />
                          </Button>
                        </div>
                        {error && <p className="text-destructive text-xs">{error}</p>}
                      </div>
                    );
                  })}
                  {errors.alternatePhones?.message && <p className="text-destructive text-xs">{errors.alternatePhones.message}</p>}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => alternates.append({ value: '' })}
                    disabled={alternates.fields.length >= MAX_ALTERNATES}
                  >
                    <Plus /> Add number
                  </Button>
                </div>
              </FormSection>
            )}

            <datalist id="customer-district-options">
              {options.districtNames.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
            <datalist id="customer-division-options">
              {options.divisionNames.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
            <datalist id="customer-risk-options">
              {options.riskCheckNames.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </form>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="customer-form" disabled={!ready || isSubmitting || Boolean(phoneMatch)}>
            {isSubmitting && <Loader2 className="animate-spin" />}
            {editing ? 'Save changes' : 'Create customer'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
