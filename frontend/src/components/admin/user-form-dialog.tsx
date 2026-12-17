'use client';

import * as React from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'react-toastify';
import { Loader2 } from 'lucide-react';
import { userService } from '@/services/modules';
import { ApiError, errorMessage } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Hint } from '@/components/ui/tooltip';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { applyFieldErrors, FormField, FormGrid } from '@/components/shared/form-field';
import { PASSWORD_HINT, PasswordInput, PasswordStrength, passwordRule } from './password-fields';
import type { Role, UserRecord } from '@/types/api';

const USERNAME = /^[a-z0-9._-]{3,40}$/;

function makeSchema(editing: boolean) {
  return z
    .object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
      email: z.string().trim().min(1, 'Email is required').email('Enter a valid email address').max(254),
      username: z
        .string()
        .trim()
        .refine((v) => v === '' || USERNAME.test(v.toLowerCase()), 'Username: 3–40 letters, numbers, ".", "_" or "-"'),
      roleId: z.string().min(1, 'Select a role'),
      isActive: z.boolean(),
      password: z.string(),
      confirmPassword: z.string(),
    })
    .superRefine((v, ctx) => {
      if (editing) return;
      const result = passwordRule.safeParse(v.password);
      if (!result.success) ctx.addIssue({ code: 'custom', path: ['password'], message: result.error.issues[0].message });
      else if (v.password !== v.confirmPassword) ctx.addIssue({ code: 'custom', path: ['confirmPassword'], message: 'Passwords do not match' });
    });
}

type FormValues = z.infer<ReturnType<typeof makeSchema>>;

const EMPTY: FormValues = { name: '', email: '', username: '', roleId: '', isActive: true, password: '', confirmPassword: '' };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user?: UserRecord | null;
  roles: Role[];
  onSaved: (user: UserRecord) => void;
}

/** Add a user, or edit an existing one. You cannot change your own role or deactivate yourself. */
export function UserFormDialog({ open, onOpenChange, user, roles, onSaved }: Props) {
  const { user: me, can } = useAuth();
  const editing = Boolean(user);
  const isSelf = editing && user!.id === me.id;
  const schema = React.useMemo(() => makeSchema(editing), [editing]);
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const { register, handleSubmit, reset, setValue, setError, control, formState } = form;
  const { errors, isSubmitting } = formState;

  React.useEffect(() => {
    if (!open) return;
    reset(
      user
        ? { name: user.name, email: user.email, username: user.username ?? '', roleId: user.roleId, isActive: user.isActive, password: '', confirmPassword: '' }
        : EMPTY,
    );
  }, [open, user, reset]);

  const [roleId, isActive, password] = useWatch({ control, name: ['roleId', 'isActive', 'password'] });

  // Mirrors the server rule: you can only assign roles whose permissions you hold yourself.
  const canAssign = (role: Role) => me.permissions.includes('*') || (!role.permissions.includes('*') && role.permissions.every((p) => can(p)));

  const onSubmit = async (values: FormValues) => {
    const base = {
      name: values.name.trim(),
      email: values.email.trim().toLowerCase(),
      username: values.username.trim().toLowerCase(),
      roleId: values.roleId,
      isActive: values.isActive,
    };
    try {
      const res = user
        ? await userService.update(user.id, isSelf ? { name: base.name, email: base.email, username: base.username } : base)
        : await userService.create({ ...base, password: values.password });
      toast.success(res.message ?? 'Saved');
      onSaved(res.data);
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.length) applyFieldErrors(e.fieldErrors, setError);
      toast.error(errorMessage(e));
    }
  };

  const field = (name: keyof FormValues) => ({ id: `user-${name}`, 'aria-invalid': !!errors[name], ...register(name) });

  const roleSelect = (
    <Select value={roleId} onValueChange={(v) => setValue('roleId', v, { shouldDirty: true, shouldValidate: true })} disabled={isSelf}>
      <SelectTrigger id="user-roleId" aria-invalid={!!errors.roleId}>
        <SelectValue placeholder="Select a role" />
      </SelectTrigger>
      <SelectContent>
        {roles.map((r) => {
          const allowed = canAssign(r) || r.id === user?.roleId;
          return (
            <SelectItem key={r.id} value={r.id} disabled={!allowed}>
              {r.name}
              {!allowed && <span className="text-muted-foreground text-xs"> · exceeds your permissions</span>}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );

  const activeSwitch = (
    <label className="flex h-9 items-center gap-3 rounded-md border px-3 text-sm">
      <Switch checked={isActive} onCheckedChange={(v) => setValue('isActive', v, { shouldDirty: true })} disabled={isSelf} aria-label="Active" />
      <span>{isActive ? 'Active — can sign in' : 'Inactive — cannot sign in'}</span>
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && onOpenChange(o)}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit user · ${user!.name}` : 'Add user'}</DialogTitle>
          <DialogDescription>
            {editing
              ? 'Changing the role or deactivating the account signs the user out of every device.'
              : 'The user signs in with their email (or username) and the password you set here.'}
          </DialogDescription>
        </DialogHeader>

        <form id="user-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <FormGrid>
            <FormField label="Full name" htmlFor="user-name" required error={errors.name?.message}>
              <Input {...field('name')} autoComplete="off" />
            </FormField>
            <FormField label="Email" htmlFor="user-email" required error={errors.email?.message}>
              <Input {...field('email')} type="email" autoComplete="off" />
            </FormField>
            <FormField label="Username" htmlFor="user-username" error={errors.username?.message} hint="Optional. Can be used instead of the email to sign in.">
              <Input {...field('username')} autoComplete="off" placeholder="e.g. rahim.k" />
            </FormField>
            <FormField label="Role" htmlFor="user-roleId" required error={errors.roleId?.message} hint={isSelf ? 'You cannot change your own role' : undefined}>
              {isSelf ? (
                <Hint label="You cannot change your own role">
                  <div>{roleSelect}</div>
                </Hint>
              ) : (
                roleSelect
              )}
            </FormField>
            <FormField label="Status" hint={isSelf ? 'You cannot deactivate your own account' : undefined}>
              {isSelf ? (
                <Hint label="You cannot deactivate your own account">
                  <div>{activeSwitch}</div>
                </Hint>
              ) : (
                activeSwitch
              )}
            </FormField>
          </FormGrid>

          {!editing && (
            <FormGrid>
              <FormField label="Password" htmlFor="user-password" required error={errors.password?.message}>
                <PasswordInput {...field('password')} autoComplete="new-password" />
              </FormField>
              <FormField label="Confirm password" htmlFor="user-confirmPassword" required error={errors.confirmPassword?.message}>
                <PasswordInput {...field('confirmPassword')} autoComplete="new-password" />
              </FormField>
              <div className="sm:col-span-2">
                <PasswordStrength password={password} />
                <p className="sr-only">{PASSWORD_HINT}</p>
              </div>
            </FormGrid>
          )}
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" />}
            {editing ? 'Save changes' : 'Create user'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
