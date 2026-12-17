'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { Eye, Lock, Pencil, Plus, ShieldCheck, Trash2, Users } from 'lucide-react';
import { roleService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { ME_QUERY_KEY, useAuth } from '@/providers/auth-provider';
import { formatNumber, pluralize } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { NoAccess } from '@/components/admin/no-access';
import { RoleFormDialog } from '@/components/admin/role-form-dialog';
import type { PermissionGroup, Role } from '@/types/api';

/** Modules where the role has at least one permission, e.g. "Customers 5/7". */
function moduleSummary(role: Role, groups: PermissionGroup[]) {
  const granted = new Set(role.permissions);
  return groups
    .map((g) => ({ module: g.module, on: g.permissions.filter((p) => granted.has(p.key)).length, total: g.permissions.length }))
    .filter((m) => m.on > 0);
}

export default function RolesPage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const allowed = can('roles.manage');
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Role | null>(null);
  const [deleting, setDeleting] = React.useState<Role | null>(null);

  const rolesQuery = useQuery({ queryKey: ['roles'], queryFn: () => roleService.list().then((r) => r.data), enabled: allowed });
  const catalogQuery = useQuery({ queryKey: ['permission-catalog'], queryFn: () => roleService.permissions().then((r) => r.data), enabled: allowed, staleTime: Infinity });

  if (!allowed) return <NoAccess title="Roles & Permissions" permission="roles.manage" />;

  const roles = rolesQuery.data ?? [];
  const groups = catalogQuery.data ?? [];
  const totalPermissions = groups.reduce((s, g) => s + g.permissions.length, 0);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['roles'] });
    // The current user's own role may have changed.
    void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
  };

  const open = (role: Role | null) => {
    setEditing(role);
    setFormOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      const res = await roleService.remove(deleting.id);
      toast.success(res.message);
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
      throw e;
    }
  };

  return (
    <>
      <PageHeader
        title="Roles & Permissions"
        description="Roles bundle permissions. Every user has exactly one role; menus and actions follow its permissions."
        actions={
          <Button onClick={() => open(null)} disabled={!groups.length}>
            <Plus /> Create role
          </Button>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rolesQuery.isLoading
          ? Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-52 rounded-xl" />)
          : roles.map((role) => {
              const wildcard = role.permissions.includes('*');
              const modules = wildcard ? [] : moduleSummary(role, groups);
              return (
                <Card key={role.id} className="gap-4">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      {role.isSystem ? <Lock className="text-muted-foreground size-4" /> : <ShieldCheck className="text-primary size-4" />}
                      {role.name}
                    </CardTitle>
                    <CardDescription className="line-clamp-2">{role.description || 'No description'}</CardDescription>
                    {role.isSystem && (
                      <CardAction>
                        <Badge variant="info">System</Badge>
                      </CardAction>
                    )}
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col gap-3">
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                      <span className="flex items-center gap-1.5">
                        <Users className="text-muted-foreground size-4" />
                        {pluralize(role.userCount, 'user')}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <ShieldCheck className="text-muted-foreground size-4" />
                        {wildcard ? 'All permissions' : `${formatNumber(role.permissions.length)} of ${formatNumber(totalPermissions)} permissions`}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {wildcard ? (
                        <Badge variant="success">Unrestricted access</Badge>
                      ) : modules.length ? (
                        modules.map((m) => (
                          <Badge key={m.module} variant="secondary" className="font-normal">
                            {m.module}
                            <span className="text-muted-foreground tabular">
                              {m.on}/{m.total}
                            </span>
                          </Badge>
                        ))
                      ) : (
                        <span className="text-muted-foreground text-xs">No permissions — users with this role can only manage their profile.</span>
                      )}
                    </div>
                  </CardContent>
                  <CardFooter className="justify-end gap-2 border-t pt-4">
                    {role.isSystem ? (
                      <Button variant="outline" size="sm" onClick={() => open(role)}>
                        <Eye /> View
                      </Button>
                    ) : (
                      <>
                        <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setDeleting(role)}>
                          <Trash2 /> Delete
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => open(role)}>
                          <Pencil /> Edit
                        </Button>
                      </>
                    )}
                  </CardFooter>
                </Card>
              );
            })}
      </div>

      <RoleFormDialog open={formOpen} onOpenChange={setFormOpen} role={editing} groups={groups} onSaved={refresh} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        destructive
        title={`Delete role "${deleting?.name ?? ''}"?`}
        description={
          deleting && deleting.userCount > 0
            ? `This role is assigned to ${pluralize(deleting.userCount, 'user')}. Reassign them to another role first — the server will refuse to delete a role that is in use.`
            : 'The role will be permanently deleted. This cannot be undone.'
        }
        confirmLabel="Delete role"
        onConfirm={confirmDelete}
      />
    </>
  );
}
