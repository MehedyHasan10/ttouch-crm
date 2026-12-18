'use client';

import * as React from 'react';
import { Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { ArrowLeft, Eye, EyeOff, Loader2, LockKeyhole, Store } from 'lucide-react';
import { authService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { ME_QUERY_KEY } from '@/providers/auth-provider';
import { APP_NAME } from '@/lib/constants';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { SiteFooter, SiteHeader } from '@/components/layout/site-chrome';

const schema = z.object({
  login: z.string().trim().min(1, 'Enter your email or username'),
  password: z.string().min(1, 'Enter your password'),
  remember: z.boolean(),
});
type FormValues = z.infer<typeof schema>;

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const [showPassword, setShowPassword] = React.useState(false);
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { login: '', password: '', remember: true } });

  const onSubmit = async (values: FormValues) => {
    try {
      const res = await authService.login(values);
      queryClient.setQueryData(ME_QUERY_KEY, res.data);
      toast.success(res.message ?? 'Signed in');
      const next = params.get('next');
      router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <form method="post" onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div className="space-y-2">
        <Label htmlFor="login">Email or username</Label>
        <Input id="login" autoComplete="username" autoFocus placeholder="you@company.com" aria-invalid={!!errors.login} {...register('login')} />
        {errors.login && <p className="text-destructive text-xs">{errors.login.message}</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <div className="relative">
          <Input
            id="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            className="pr-10"
            aria-invalid={!!errors.password}
            {...register('password')}
          />
          <button
            type="button"
            onClick={() => setShowPassword((s) => !s)}
            className="text-muted-foreground hover:text-foreground absolute inset-y-0 right-0 flex w-10 items-center justify-center"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        {errors.password && <p className="text-destructive text-xs">{errors.password.message}</p>}
      </div>
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={watch('remember')} onCheckedChange={(v) => setValue('remember', v === true)} />
          Keep me signed in
        </label>
      </div>
      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? <Loader2 className="animate-spin" /> : <LockKeyhole />}
        Sign in
      </Button>
      <p className="text-muted-foreground text-center text-xs">Forgot your password? Ask an administrator to reset it from User Management.</p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="bg-muted/40 flex min-h-dvh flex-col">
      <SiteHeader
        sectionBase="/"
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/">
              <ArrowLeft /> Home
            </Link>
          </Button>
        }
      />
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex flex-col items-center gap-3 text-center">
            <div className="bg-primary text-primary-foreground flex size-12 items-center justify-center rounded-xl shadow-sm">
              <Store className="size-6" />
            </div>
            <div>
              <h1 className="text-xl font-semibold">{APP_NAME}</h1>
              <p className="text-muted-foreground text-sm">Sign in to manage customers, sales and issues</p>
            </div>
          </div>
          <div className="bg-card rounded-xl border p-6 shadow-sm">
            <Suspense>
              <LoginForm />
            </Suspense>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
