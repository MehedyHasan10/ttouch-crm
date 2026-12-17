'use client';

import * as React from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'react-toastify';
import { Loader2, ShieldCheck } from 'lucide-react';
import { roleService } from '@/services/modules';
import { ApiError, errorMessage } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { applyFieldErrors, FormField, FormGrid } from '@/components/shared/form-field';
import type { PermissionGroup, Role } from '@/types/api';

const schema = z.object({
  name: z.string().trim().min(2, 'Role name must be at least 2 characters').max(60),
  description: z.string().trim().max(300, 'Description: up to 300 characters'),
  permissions: z.array(z.string()),
});

type FormValues = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role?: Role | null;
  groups: PermissionGroup[];
  onSaved: (role: Role) => void;
}

/** Create or edit a role. The protected Super Admin role opens read-only. */
export function RoleFormDialog({ open, onOpenChange, role, groups, onSaved }: Props) {
  const { can, user } = useAuth();
  const readOnly = Boolean(role?.isSystem);
  const isWildcard = Boolean(role?.permissions.includes('*'));
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { name: '', description: '', permissions: [] } });
  const { register, handleSubmit, reset, setValue, setError, control, formState } = form;
  const { errors, isSubmitting } = formState;
  const selected = useWatch({ control, name: 'permissions' });
  const selectedSet = React.useMemo(() => new Set(selected), [selected]);

  React.useEffect(() => {
    if (open) reset(role ? { name: role.name, description: role.description, permissions: role.permissions.filter((p) => p !== '*') } : { name: '', description: '', permissions: [] });
  }, [open, role, reset]);

  const allKeys = React.useMemo(() => groups.flatMap((g) => g.permissions.map((p) => p.key)), [groups]);
  // You can only grant permissions you hold yourself (Super Admin holds all).
  const grantable = (key: string) => !readOnly && (user.permissions.includes('*') || can(key));
  const isChecked = (key: string) => isWildcard || selectedSet.has(key);

  const setPermissions = (next: Set<string>) =>
    setValue(
      'permissions',
      allKeys.filter((k) => next.has(k)),
      { shouldDirty: true },
    );

  const toggle = (key: string, on: boolean) => {
    const next = new Set(selectedSet);
    if (on) next.add(key);
    else next.delete(key);
    setPermissions(next);
  };

  const toggleMany = (keys: string[], on: boolean) => {
    const next = new Set(selectedSet);
    for (const k of keys) {
      if (!grantable(k)) continue;
      if (on) next.add(k);
      else next.delete(k);
    }
    setPermissions(next);
  };

  const onSubmit = async (values: FormValues) => {
    try {
      const body = { name: values.name.trim(), description: values.description.trim(), permissions: values.permissions };
      const res = role ? await roleService.update(role.id, body) : await roleService.create(body);
      toast.success(res.message ?? 'Saved');
      onSaved(res.data);
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.length) applyFieldErrors(e.fieldErrors, setError);
      toast.error(errorMessage(e));
    }
  };

  const count = isWildcard ? allKeys.length : selectedSet.size;

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && onOpenChange(o)}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{readOnly ? role!.name : role ? `Edit role · ${role.name}` : 'Create role'}</DialogTitle>
          <DialogDescription>
            {readOnly
              ? 'This system role is protected. It always has every permission, including any added in future, and cannot be edited or deleted.'
              : 'Choose what users with this role can see and do. Changes apply to everyone with the role on their next request.'}
          </DialogDescription>
        </DialogHeader>

        <form id="role-form" onSubmit={handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col gap-4" noValidate>
          <FormGrid>
            <FormField label="Role name" htmlFor="role-name" required={!readOnly} error={errors.name?.message}>
              <Input id="role-name" aria-invalid={!!errors.name} disabled={readOnly} {...register('name')} />
            </FormField>
            <FormField label="Description" htmlFor="role-description" error={errors.description?.message}>
              <Textarea id="role-description" rows={1} className="min-h-9" disabled={readOnly} {...register('description')} />
            </FormField>
          </FormGrid>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              <span className="font-medium">Permissions</span>{' '}
              <span className="text-muted-foreground">
                {isWildcard ? 'All permissions' : `${count} of ${allKeys.length} selected`}
              </span>
            </p>
            {!readOnly && (
              <div className="flex gap-1.5">
                <Button type="button" variant="outline" size="xs" onClick={() => toggleMany(allKeys, true)}>
                  Select all
                </Button>
                <Button type="button" variant="outline" size="xs" onClick={() => toggleMany(allKeys, false)} disabled={!selectedSet.size}>
                  Clear all
                </Button>
              </div>
            )}
          </div>

          {isWildcard && (
            <div className="bg-primary/8 flex items-center gap-2 rounded-md px-3 py-2 text-sm">
              <ShieldCheck className="text-primary size-4 shrink-0" /> Unrestricted access to every module and setting.
            </div>
          )}

          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-grid-header text-muted-foreground sticky top-0 z-10 text-xs">
                <tr className="border-b">
                  <th className="w-44 px-3 py-2 text-left font-semibold">Module</th>
                  <th className="px-3 py-2 text-left font-semibold">Permissions</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const keys = g.permissions.map((p) => p.key);
                  const on = keys.filter(isChecked).length;
                  const groupState = on === keys.length ? true : on > 0 ? 'indeterminate' : false;
                  const anyGrantable = keys.some(grantable);
                  return (
                    <tr key={g.module} className="border-b align-top last:border-0">
                      <td className="px-3 py-2.5">
                        <label className={cn('flex items-center gap-2 font-medium', anyGrantable && 'cursor-pointer')}>
                          <Checkbox
                            checked={groupState}
                            disabled={!anyGrantable}
                            onCheckedChange={() => toggleMany(keys, groupState !== true)}
                            aria-label={`Select all ${g.module} permissions`}
                          />
                          {g.module}
                        </label>
                        <p className="text-muted-foreground mt-0.5 pl-6 text-xs">
                          {on}/{keys.length}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-x-5 gap-y-2">
                          {g.permissions.map((p) => {
                            const allowed = grantable(p.key);
                            return (
                              <label
                                key={p.key}
                                className={cn('flex items-center gap-2', allowed ? 'cursor-pointer' : 'text-muted-foreground')}
                                title={!readOnly && !allowed ? 'You can only grant permissions you hold yourself' : p.key}
                              >
                                <Checkbox checked={isChecked(p.key)} disabled={!allowed} onCheckedChange={(v) => toggle(p.key, v === true)} />
                                {p.label}
                              </label>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </form>

        <DialogFooter>
          {readOnly ? (
            <Button onClick={() => onOpenChange(false)}>Close</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" form="role-form" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="animate-spin" />}
                {role ? 'Save changes' : 'Create role'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
