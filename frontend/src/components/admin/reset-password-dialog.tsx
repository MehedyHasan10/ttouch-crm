'use client';

import * as React from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'react-toastify';
import { KeyRound, Loader2, TriangleAlert } from 'lucide-react';
import { userService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/shared/form-field';
import { PasswordInput, PasswordStrength, passwordRule } from './password-fields';
import type { UserRecord } from '@/types/api';

const schema = z
  .object({ password: passwordRule, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });

type FormValues = z.infer<typeof schema>;

/** Sets a new password for another user; the server signs them out everywhere and clears any lock. */
export function ResetPasswordDialog({ user, onOpenChange, onDone }: { user: UserRecord | null; onOpenChange: (open: boolean) => void; onDone?: () => void }) {
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { password: '', confirmPassword: '' } });
  const { register, handleSubmit, reset, control, formState } = form;
  const { errors, isSubmitting } = formState;
  const password = useWatch({ control, name: 'password' });

  React.useEffect(() => {
    if (user) reset({ password: '', confirmPassword: '' });
  }, [user, reset]);

  const onSubmit = async (values: FormValues) => {
    if (!user) return;
    try {
      const res = await userService.resetPassword(user.id, values.password);
      toast.success(res.message);
      onDone?.();
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <Dialog open={Boolean(user)} onOpenChange={(o) => !isSubmitting && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
          <DialogDescription>
            Set a new password for <span className="text-foreground font-medium">{user?.name}</span> ({user?.email}).
          </DialogDescription>
        </DialogHeader>
        <div className="bg-warning/15 flex items-start gap-2 rounded-md px-3 py-2 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-warning" />
          <span>The user will be signed out of every device and must sign in with the new password. Share it with them securely.</span>
        </div>
        <form id="reset-password-form" onSubmit={handleSubmit(onSubmit)} className="space-y-3" noValidate>
          <FormField label="New password" htmlFor="reset-password" required error={errors.password?.message}>
            <PasswordInput id="reset-password" autoComplete="new-password" aria-invalid={!!errors.password} {...register('password')} />
          </FormField>
          <FormField label="Confirm new password" htmlFor="reset-confirm" required error={errors.confirmPassword?.message}>
            <PasswordInput id="reset-confirm" autoComplete="new-password" aria-invalid={!!errors.confirmPassword} {...register('confirmPassword')} />
          </FormField>
          <PasswordStrength password={password} />
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="reset-password-form" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <KeyRound />}
            Reset password
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
