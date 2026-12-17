'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'react-toastify';
import { KeyRound, Laptop, Loader2, LogOut, Monitor, Save, ShieldCheck, Smartphone, Terminal, UserRound } from 'lucide-react';
import { authService } from '@/services/modules';
import { ApiError, errorMessage } from '@/services/api-client';
import { ME_QUERY_KEY, useAuth } from '@/providers/auth-provider';
import { formatDateTime, formatNumber, formatRelative, initials } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { applyFieldErrors, DetailList, FormField } from '@/components/shared/form-field';
import { PasswordInput, PasswordStrength, passwordRule } from '@/components/admin/password-fields';
import type { SessionInfo } from '@/types/api';

const profileSchema = z.object({ name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100) });
type ProfileValues = z.infer<typeof profileSchema>;

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: passwordRule,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' })
  .refine((v) => !v.currentPassword || v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'Choose a password different from the current one' });
type PasswordValues = z.infer<typeof passwordSchema>;

/** A readable "Chrome on Windows" from a user-agent string. */
function describeDevice(ua: string): { label: string; kind: 'mobile' | 'desktop' | 'tool' } {
  if (!ua) return { label: 'Unknown device', kind: 'desktop' };
  if (/curl|wget|postman|insomnia|httpie|python|node-fetch|axios/i.test(ua)) return { label: ua.split(/[\s/]/)[0] || 'API client', kind: 'tool' };
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /SamsungBrowser/.test(ua)
        ? 'Samsung Internet'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Chrome\/|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /CrOS/.test(ua)
            ? 'ChromeOS'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'Unknown OS';
  return { label: `${browser} on ${os}`, kind: /Mobi|Android|iPhone|iPad/.test(ua) ? 'mobile' : 'desktop' };
}

function SessionRow({ session }: { session: SessionInfo }) {
  const device = describeDevice(session.userAgent);
  const Icon = device.kind === 'mobile' ? Smartphone : device.kind === 'tool' ? Terminal : session.current ? Laptop : Monitor;
  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', session.current ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
          {device.label}
          {session.current && <Badge variant="success">This device</Badge>}
          <Badge variant="muted" title={session.persistent ? 'Signed in with “Remember me”' : 'Ends when the browser session expires'}>
            {session.persistent ? 'Remembered' : 'Session only'}
          </Badge>
        </p>
        <p className="text-muted-foreground mt-0.5 text-xs">
          <span className="font-mono">{session.ip || 'Unknown IP'}</span> · Last active <span title={formatDateTime(session.lastUsedAt)}>{formatRelative(session.lastUsedAt)}</span> · Signed in{' '}
          {formatDateTime(session.createdAt)}
        </p>
        {session.userAgent && (
          <p className="text-muted-foreground/80 mt-0.5 truncate text-[11px]" title={session.userAgent}>
            {session.userAgent}
          </p>
        )}
      </div>
    </li>
  );
}

export default function ProfilePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [revokeOpen, setRevokeOpen] = React.useState(false);
  const securityRef = React.useRef<HTMLDivElement>(null);

  const sessionsQuery = useQuery({ queryKey: ['sessions'], queryFn: () => authService.sessions().then((r) => r.data) });
  const sessions = [...(sessionsQuery.data ?? [])].sort((a, b) => Number(b.current) - Number(a.current));
  const otherSessions = sessions.filter((s) => !s.current).length;

  // Header menu links to /profile#security; scroll there once the page has rendered.
  React.useEffect(() => {
    const scroll = () => {
      if (window.location.hash === '#security') securityRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    scroll();
    window.addEventListener('hashchange', scroll);
    return () => window.removeEventListener('hashchange', scroll);
  }, []);

  /* ── Profile ── */
  const profileForm = useForm<ProfileValues>({ resolver: zodResolver(profileSchema), defaultValues: { name: user.name } });
  const resetProfile = profileForm.reset;
  React.useEffect(() => {
    resetProfile({ name: user.name });
  }, [user.name, resetProfile]);

  const saveProfile = async (values: ProfileValues) => {
    try {
      const res = await authService.updateProfile({ name: values.name.trim() });
      await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      profileForm.reset({ name: res.data.name });
      toast.success(res.message ?? 'Profile updated');
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.length) applyFieldErrors(e.fieldErrors, profileForm.setError);
      toast.error(errorMessage(e));
    }
  };

  /* ── Password ── */
  const passwordForm = useForm<PasswordValues>({ resolver: zodResolver(passwordSchema), defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' } });
  const newPassword = useWatch({ control: passwordForm.control, name: 'newPassword' });
  const pwErrors = passwordForm.formState.errors;

  const changePassword = async (values: PasswordValues) => {
    try {
      const res = await authService.changePassword({ currentPassword: values.currentPassword, newPassword: values.newPassword });
      toast.success(res.message);
      passwordForm.reset();
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.length) applyFieldErrors(e.fieldErrors, passwordForm.setError);
      else if (e instanceof ApiError && e.status === 400) {
        if (/^current password/i.test(e.message)) passwordForm.setError('currentPassword', { type: 'server', message: e.message });
        else if (/^new password/i.test(e.message)) passwordForm.setError('newPassword', { type: 'server', message: e.message });
      }
      toast.error(errorMessage(e));
    }
  };

  const revokeOthers = async () => {
    try {
      const res = await authService.revokeOtherSessions();
      toast.success(res.message);
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    } catch (e) {
      toast.error(errorMessage(e));
      throw e;
    }
  };

  const wildcard = user.permissions.includes('*');

  return (
    <>
      <PageHeader title="My Profile" description="Your account details, password and signed-in devices." />

      <div className="grid items-start gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserRound className="text-muted-foreground size-4" /> Account
            </CardTitle>
            <CardDescription>Only your name can be changed here. Ask an administrator to change your email, username or role.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex items-center gap-3">
              <Avatar className="size-12">
                <AvatarFallback className="text-base">{initials(user.name)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate font-semibold">{user.name}</p>
                <p className="text-muted-foreground truncate text-sm">{user.email}</p>
              </div>
            </div>
            <form onSubmit={profileForm.handleSubmit(saveProfile)} noValidate className="flex items-end gap-2">
              <FormField label="Display name" htmlFor="profile-name" required error={profileForm.formState.errors.name?.message} className="flex-1">
                <Input id="profile-name" aria-invalid={!!profileForm.formState.errors.name} {...profileForm.register('name')} />
              </FormField>
              <Button type="submit" disabled={!profileForm.formState.isDirty || profileForm.formState.isSubmitting} className={profileForm.formState.errors.name ? 'mb-5' : undefined}>
                {profileForm.formState.isSubmitting ? <Loader2 className="animate-spin" /> : <Save />}
                Save
              </Button>
            </form>
            <DetailList
              items={[
                { label: 'Email', value: user.email },
                { label: 'Username', value: user.username ? <span className="font-mono">{user.username}</span> : '' },
                { label: 'Role', value: <Badge variant={wildcard ? 'info' : 'secondary'}>{user.roleName}</Badge> },
                {
                  label: 'Permissions',
                  value: (
                    <span className="flex items-center gap-1.5">
                      <ShieldCheck className="text-muted-foreground size-4" />
                      {wildcard ? 'All permissions' : `${formatNumber(user.permissions.length)} permission${user.permissions.length === 1 ? '' : 's'}`}
                    </span>
                  ),
                },
              ]}
            />
          </CardContent>
        </Card>

        <div ref={securityRef} id="security" className="flex scroll-mt-20 flex-col gap-4 lg:col-span-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="text-muted-foreground size-4" /> Change password
              </CardTitle>
              <CardDescription>After changing your password, every other device is signed out. This device stays signed in.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={passwordForm.handleSubmit(changePassword)} noValidate className="space-y-3">
                <FormField label="Current password" htmlFor="pw-current" required error={pwErrors.currentPassword?.message}>
                  <PasswordInput id="pw-current" autoComplete="current-password" aria-invalid={!!pwErrors.currentPassword} {...passwordForm.register('currentPassword')} />
                </FormField>
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="New password" htmlFor="pw-new" required error={pwErrors.newPassword?.message}>
                    <PasswordInput id="pw-new" autoComplete="new-password" aria-invalid={!!pwErrors.newPassword} {...passwordForm.register('newPassword')} />
                  </FormField>
                  <FormField label="Confirm new password" htmlFor="pw-confirm" required error={pwErrors.confirmPassword?.message}>
                    <PasswordInput id="pw-confirm" autoComplete="new-password" aria-invalid={!!pwErrors.confirmPassword} {...passwordForm.register('confirmPassword')} />
                  </FormField>
                </div>
                <PasswordStrength password={newPassword} />
                <div className="flex justify-end">
                  <Button type="submit" disabled={passwordForm.formState.isSubmitting}>
                    {passwordForm.formState.isSubmitting ? <Loader2 className="animate-spin" /> : <KeyRound />}
                    Change password
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Monitor className="text-muted-foreground size-4" /> Active sessions
              </CardTitle>
              <CardDescription>Devices currently signed in to your account. If you don&apos;t recognise one, sign out other sessions and change your password.</CardDescription>
              <CardAction>
                <Button variant="outline" size="sm" onClick={() => setRevokeOpen(true)} disabled={!otherSessions}>
                  <LogOut /> Sign out other sessions
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              {sessionsQuery.isLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 2 }).map((_, i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : sessions.length ? (
                <ul className="divide-y">
                  {sessions.map((s) => (
                    <SessionRow key={s.id} session={s} />
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground text-sm">No active sessions.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={revokeOpen}
        onOpenChange={setRevokeOpen}
        title="Sign out other sessions?"
        description={`${otherSessions} other session${otherSessions === 1 ? '' : 's'} will be signed out immediately. This device stays signed in.`}
        confirmLabel="Sign out others"
        onConfirm={revokeOthers}
      />
    </>
  );
}
