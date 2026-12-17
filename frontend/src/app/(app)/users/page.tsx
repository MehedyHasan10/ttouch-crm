'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { Inbox, KeyRound, Lock, LockOpen, MoreHorizontal, Pencil, Plus, UserCheck, UserX } from 'lucide-react';
import { roleService, userService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { ME_QUERY_KEY, useAuth } from '@/providers/auth-provider';
import { formatDate, formatDateTime, formatNumber, formatRelative, initials, pluralize } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { PageHeader } from '@/components/shared/page-header';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ResetFiltersButton, SearchInput, SelectFilter } from '@/components/shared/filters';
import { NoAccess } from '@/components/admin/no-access';
import { UserFormDialog } from '@/components/admin/user-form-dialog';
import { ResetPasswordDialog } from '@/components/admin/reset-password-dialog';
import type { UserRecord } from '@/types/api';

const STATUS_OPTIONS = [
  { label: 'Active', value: 'active' },
  { label: 'Inactive', value: 'inactive' },
  { label: 'Locked', value: 'locked' },
];

export default function UsersPage() {
  const { can, user: me } = useAuth();
  const queryClient = useQueryClient();
  const allowed = can('users.manage');
  const [search, setSearch] = React.useState('');
  const [roleFilter, setRoleFilter] = React.useState<string | undefined>();
  const [statusFilter, setStatusFilter] = React.useState<string | undefined>();
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<UserRecord | null>(null);
  const [resetting, setResetting] = React.useState<UserRecord | null>(null);
  const [deactivating, setDeactivating] = React.useState<UserRecord | null>(null);

  const usersQuery = useQuery({ queryKey: ['users'], queryFn: () => userService.list().then((r) => r.data), enabled: allowed });
  const rolesQuery = useQuery({ queryKey: ['roles'], queryFn: () => roleService.list().then((r) => r.data), enabled: allowed });

  if (!allowed) return <NoAccess title="User Management" permission="users.manage" />;

  const users = usersQuery.data ?? [];
  const roles = rolesQuery.data ?? [];
  const q = search.trim().toLowerCase();
  const shown = users.filter((u) => {
    if (q && ![u.name, u.email, u.username ?? '', u.role.name].some((v) => v.toLowerCase().includes(q))) return false;
    if (roleFilter && u.roleId !== roleFilter) return false;
    if (statusFilter === 'active' && !u.isActive) return false;
    if (statusFilter === 'inactive' && u.isActive) return false;
    if (statusFilter === 'locked' && !u.isLocked) return false;
    return true;
  });
  const activeCount = users.filter((u) => u.isActive).length;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    void queryClient.invalidateQueries({ queryKey: ['roles'] });
  };

  const setActive = async (u: UserRecord, isActive: boolean, successMessage?: string) => {
    try {
      const res = await userService.update(u.id, { isActive });
      toast.success(successMessage ?? res.message ?? 'Saved');
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
      throw e;
    }
  };

  const openEdit = (u: UserRecord) => {
    setEditing(u);
    setFormOpen(true);
  };

  return (
    <>
      <PageHeader
        title="User Management"
        description={usersQuery.data ? `${pluralize(users.length, 'user')} · ${formatNumber(activeCount)} active` : 'Create accounts, assign roles and control access.'}
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus /> Add user
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={search} onChange={setSearch} placeholder="Search name, email, username…" />
        <SelectFilter label="Role" value={roleFilter} onChange={setRoleFilter} options={roles.map((r) => ({ label: r.name, value: r.id }))} />
        <SelectFilter label="Status" value={statusFilter} onChange={setStatusFilter} options={STATUS_OPTIONS} />
        <ResetFiltersButton
          visible={Boolean(search || roleFilter || statusFilter)}
          onClick={() => {
            setSearch('');
            setRoleFilter(undefined);
            setStatusFilter(undefined);
          }}
        />
      </div>

      <div className="bg-card overflow-hidden rounded-lg border">
        <div className="scrollbar-thin overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-grid-header text-muted-foreground text-xs">
              <tr className="border-b">
                <th className="px-3 py-2.5 text-left font-semibold">User</th>
                <th className="px-3 py-2.5 text-left font-semibold">Username</th>
                <th className="px-3 py-2.5 text-left font-semibold">Role</th>
                <th className="px-3 py-2.5 text-left font-semibold">Status</th>
                <th className="px-3 py-2.5 text-left font-semibold">Last login</th>
                <th className="px-3 py-2.5 text-left font-semibold">Created</th>
                <th className="w-12 px-3 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {usersQuery.isLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i} className="border-b last:border-0">
                    {Array.from({ length: 7 }).map((__, j) => (
                      <td key={j} className="px-3 py-3">
                        <Skeleton className="h-4 w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : shown.length === 0 ? (
                <tr>
                  <td colSpan={7} className="h-40 text-center">
                    <div className="text-muted-foreground flex flex-col items-center gap-2 text-sm">
                      <Inbox className="size-8 opacity-40" />
                      {users.length ? 'No users match the current filters' : 'No users yet'}
                    </div>
                  </td>
                </tr>
              ) : (
                shown.map((u) => {
                  const isSelf = u.id === me.id;
                  return (
                    <tr key={u.id} className={cn('hover:bg-grid-row-hover border-b last:border-0', !u.isActive && 'text-muted-foreground')} onDoubleClick={() => openEdit(u)}>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2.5">
                          <Avatar className="size-8">
                            <AvatarFallback className={cn(!u.isActive && 'bg-muted text-muted-foreground')}>{initials(u.name)}</AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="text-foreground flex items-center gap-1.5 font-medium">
                              <span className="truncate">{u.name}</span>
                              {isSelf && (
                                <Badge variant="outline" className="px-1.5 text-[10px]">
                                  You
                                </Badge>
                              )}
                            </p>
                            <p className="text-muted-foreground truncate text-xs">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{u.username || <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-3 py-2">
                        <Badge variant={u.role.name === 'Super Admin' ? 'info' : 'secondary'}>{u.role.name}</Badge>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          <Badge variant={u.isActive ? 'success' : 'muted'}>{u.isActive ? 'Active' : 'Inactive'}</Badge>
                          {u.isLocked && (
                            <Badge variant="destructive" title="Too many failed sign-in attempts">
                              <Lock /> Locked
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap" title={u.lastLoginAt ? formatDateTime(u.lastLoginAt) : undefined}>
                        {u.lastLoginAt ? formatRelative(u.lastLoginAt) : <span className="text-muted-foreground">Never</span>}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{formatDate(u.createdAt)}</td>
                      <td className="px-3 py-2 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${u.name}`}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuItem onClick={() => openEdit(u)}>
                              <Pencil /> Edit
                            </DropdownMenuItem>
                            {isSelf ? (
                              <DropdownMenuItem asChild>
                                <Link href="/profile#security">
                                  <KeyRound /> Change my password
                                </Link>
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onClick={() => setResetting(u)}>
                                <KeyRound /> Reset password
                              </DropdownMenuItem>
                            )}
                            {u.isLocked && (
                              <DropdownMenuItem onClick={() => void setActive(u, true, `${u.name} unlocked`).catch(() => undefined)}>
                                <LockOpen /> Unlock account
                              </DropdownMenuItem>
                            )}
                            {!isSelf && (
                              <>
                                <DropdownMenuSeparator />
                                {u.isActive ? (
                                  <DropdownMenuItem variant="destructive" onClick={() => setDeactivating(u)}>
                                    <UserX /> Deactivate
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem onClick={() => void setActive(u, true, `${u.name} activated`).catch(() => undefined)}>
                                    <UserCheck /> Activate
                                  </DropdownMenuItem>
                                )}
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-muted-foreground text-xs">
        Accounts are locked automatically after repeated failed sign-ins. Unlocking (or activating) clears the lock; resetting the password also unlocks the account.
      </p>

      <UserFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        user={editing}
        roles={roles}
        onSaved={(saved) => {
          refresh();
          if (saved.id === me.id) void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
        }}
      />
      <ResetPasswordDialog user={resetting} onOpenChange={(o) => !o && setResetting(null)} onDone={refresh} />
      <ConfirmDialog
        open={Boolean(deactivating)}
        onOpenChange={(o) => !o && setDeactivating(null)}
        destructive
        title={`Deactivate ${deactivating?.name ?? 'user'}?`}
        description="They will be signed out of every device immediately and cannot sign in until the account is activated again. Their records and history are kept."
        confirmLabel="Deactivate"
        onConfirm={() => (deactivating ? setActive(deactivating, false, `${deactivating.name} deactivated`) : undefined)}
      />
    </>
  );
}
