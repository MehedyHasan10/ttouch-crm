'use client';

import type { ColumnDef } from '@tanstack/react-table';
import { Eye } from 'lucide-react';
import { formatDateTime, formatRelative } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { AuditLog } from '@/types/api';

type Tone = 'success' | 'info' | 'destructive' | 'warning' | 'muted' | 'secondary' | 'outline';

const ACTION_TONES: Record<string, Tone> = {
  CREATE: 'success',
  UPDATE: 'info',
  DELETE: 'destructive',
  MERGE: 'warning',
  RISK_CHECK: 'warning',
  TEST: 'muted',
  IMPORT: 'muted',
  EXPORT: 'muted',
  LOGIN: 'secondary',
  LOGOUT: 'secondary',
  LOCKED: 'destructive',
  PASSWORD_CHANGE: 'outline',
  PASSWORD_RESET: 'outline',
  SESSION_REVOKED: 'outline',
};

/** "PASSWORD_RESET" → "Password reset" */
export function actionLabel(action: string): string {
  const s = action.replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "ImportBatch" → "Import batch", "MainData" → "Main data" */
export function entityLabel(entity: string): string {
  const s = entity.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function ActionBadge({ action }: { action: string }) {
  return <Badge variant={ACTION_TONES[action] ?? 'outline'}>{actionLabel(action)}</Badge>;
}

/** The API always returns newest first and has no sort parameter, so no column is sortable. */
export function auditColumns({ onView }: { onView: (row: AuditLog) => void }): ColumnDef<AuditLog, unknown>[] {
  return [
    {
      id: 'createdAt',
      accessorKey: 'createdAt',
      header: 'When',
      size: 168,
      enableSorting: false,
      meta: { label: 'When' },
      cell: ({ row }) => (
        <span className="tabular" title={formatRelative(row.original.createdAt)}>
          {formatDateTime(row.original.createdAt)}
        </span>
      ),
    },
    {
      id: 'user',
      header: 'User',
      size: 170,
      enableSorting: false,
      meta: { label: 'User' },
      cell: ({ row }) =>
        row.original.user ? (
          <span title={row.original.user.email}>{row.original.user.name}</span>
        ) : (
          <span className="text-muted-foreground italic">System</span>
        ),
    },
    {
      id: 'action',
      accessorKey: 'action',
      header: 'Action',
      size: 130,
      enableSorting: false,
      meta: { label: 'Action' },
      cell: ({ row }) => <ActionBadge action={row.original.action} />,
    },
    {
      id: 'entity',
      accessorKey: 'entity',
      header: 'Entity',
      size: 120,
      enableSorting: false,
      meta: { label: 'Entity' },
      cell: ({ row }) => entityLabel(row.original.entity),
    },
    {
      id: 'summary',
      accessorKey: 'summary',
      header: 'Summary',
      size: 420,
      enableSorting: false,
      meta: { label: 'Summary' },
      cell: ({ row }) => <span title={row.original.summary}>{row.original.summary}</span>,
    },
    {
      id: 'ip',
      accessorKey: 'ip',
      header: 'IP',
      size: 120,
      enableSorting: false,
      meta: { label: 'IP address' },
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.ip || '—'}</span>,
    },
    {
      id: 'actions',
      size: 48,
      enableResizing: false,
      enableHiding: false,
      enableSorting: false,
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => (
        <Button variant="ghost" size="icon-xs" onClick={() => onView(row.original)} aria-label="View details">
          <Eye />
        </Button>
      ),
    },
  ];
}
