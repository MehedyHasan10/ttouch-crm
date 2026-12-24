'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { Eye, MoreHorizontal, Pencil, Trash2, UserRound } from 'lucide-react';
import { formatDate, formatDateTime } from '@/lib/format';
import { ISSUE_PRIORITY, ISSUE_STATUS } from '@/lib/constants';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AgentBadge, IssueStatusBadge, PriorityBadge } from '@/components/shared/badges';
import type { Issue, IssuePriority, IssueStatus } from '@/types/api';

const required = (label: string) => (v: string) => (v.trim() ? null : `${label} is required`);
const muted = <span className="text-muted-foreground">—</span>;

export const STATUS_OPTIONS = (Object.keys(ISSUE_STATUS) as IssueStatus[]).map((s) => ({ label: ISSUE_STATUS[s].label, value: s }));
export const PRIORITY_OPTIONS = (Object.keys(ISSUE_PRIORITY) as IssuePriority[]).map((p) => ({ label: ISSUE_PRIORITY[p].label, value: p }));

export interface IssueColumnActions {
  onView: (row: Issue) => void;
  onEdit: (row: Issue) => void;
  onDelete: (row: Issue) => void;
  canEdit: boolean;
  canDelete: boolean;
  /** Users for the inline "Assigned to" editor; the column is read-only when empty. */
  assignees: { id: string; name: string }[];
}

/**
 * Issue list columns. Column ids equal API field names, except "assignedTo"
 * which the page sends as `assignedToId`.
 */
export function issueColumns(actions: IssueColumnActions): ColumnDef<Issue, unknown>[] {
  return [
    {
      id: 'issueId',
      accessorKey: 'issueId',
      header: 'Issue ID',
      size: 110,
      meta: { label: 'Issue ID' },
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.issueId}</span>,
    },
    {
      id: 'date',
      accessorKey: 'date',
      header: 'Date',
      size: 112,
      meta: { label: 'Date', editor: { type: 'date', validate: required('Date') } },
      cell: ({ row }) => <span className="tabular">{formatDate(row.original.date)}</span>,
    },
    {
      id: 'customerId',
      accessorKey: 'customerId',
      header: 'Customer ID',
      size: 120,
      meta: { label: 'Customer ID' },
      cell: ({ row }) => (
        <Link href={`/customers/${row.original.customerRef}`} className="text-primary font-mono text-xs font-medium hover:underline">
          {row.original.customerId}
        </Link>
      ),
    },
    {
      id: 'customerName',
      accessorKey: 'customerName',
      header: 'Name',
      size: 150,
      meta: { label: 'Name' },
      cell: ({ row }) => <span title={row.original.customerName}>{row.original.customerName}</span>,
    },
    {
      id: 'customerPhone',
      accessorKey: 'customerPhone',
      header: 'Phone No',
      size: 128,
      enableSorting: false,
      meta: { label: 'Phone No' },
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.customerPhone}</span>,
    },
    {
      id: 'invoice',
      accessorKey: 'invoice',
      header: 'Invoice',
      size: 120,
      meta: { label: 'Invoice' },
      cell: ({ row }) => (row.original.invoice ? <span className="font-medium">{row.original.invoice}</span> : muted),
    },
    {
      id: 'agent',
      accessorKey: 'agent',
      header: 'Agent',
      size: 100,
      enableSorting: false,
      meta: { label: 'Agent' },
      cell: ({ row }) => <AgentBadge value={row.original.agent} />,
    },
    {
      id: 'cr',
      accessorKey: 'cr',
      header: 'CR',
      size: 100,
      meta: { label: 'CR', editor: { type: 'text' } },
      cell: ({ row }) => row.original.cr || muted,
    },
    {
      id: 'issue',
      accessorKey: 'issue',
      header: 'Issue',
      size: 240,
      enableSorting: false,
      meta: { label: 'Issue', editor: { type: 'textarea', validate: required('Issue') } },
      cell: ({ row }) => (
        <span className="block truncate" title={row.original.issue}>
          {row.original.issue || muted}
        </span>
      ),
    },
    {
      id: 'status',
      accessorKey: 'status',
      header: 'Status',
      size: 120,
      meta: { label: 'Status', editor: { type: 'select', options: STATUS_OPTIONS } },
      cell: ({ row }) => <IssueStatusBadge status={row.original.status} />,
    },
    {
      id: 'priority',
      accessorKey: 'priority',
      header: 'Priority',
      size: 100,
      meta: { label: 'Priority', editor: { type: 'select', options: PRIORITY_OPTIONS } },
      cell: ({ row }) => <PriorityBadge priority={row.original.priority} />,
    },
    {
      id: 'assignedTo',
      accessorFn: (r) => r.assignedTo?.name ?? '',
      header: 'Assigned to',
      size: 150,
      enableSorting: false,
      meta: {
        label: 'Assigned to',
        editor: actions.assignees.length
          ? {
              type: 'select',
              getValue: (r) => r.assignedTo?.id ?? '',
              options: [{ label: 'Unassigned', value: '' }, ...actions.assignees.map((u) => ({ label: u.name, value: u.id }))],
            }
          : undefined,
      },
      cell: ({ row }) =>
        row.original.assignedTo ? (
          <span title={row.original.assignedTo.name}>{row.original.assignedTo.name}</span>
        ) : (
          <span className="text-muted-foreground">Unassigned</span>
        ),
    },
    {
      id: 'resolution',
      accessorKey: 'resolution',
      header: 'Resolution',
      size: 200,
      enableSorting: false,
      meta: { label: 'Resolution', editor: { type: 'textarea' } },
      cell: ({ row }) => (
        <span className="block truncate" title={row.original.resolution}>
          {row.original.resolution || muted}
        </span>
      ),
    },
    {
      id: 'note',
      accessorKey: 'note',
      header: 'Note',
      size: 180,
      enableSorting: false,
      meta: { label: 'Note', editor: { type: 'textarea' } },
      cell: ({ row }) => (
        <span className="block truncate" title={row.original.note}>
          {row.original.note || muted}
        </span>
      ),
    },
    {
      id: 'resolvedAt',
      accessorKey: 'resolvedAt',
      header: 'Resolved at',
      size: 150,
      enableSorting: false,
      meta: { label: 'Resolved at' },
      cell: ({ row }) => (row.original.resolvedAt ? <span className="tabular">{formatDateTime(row.original.resolvedAt)}</span> : muted),
    },
    {
      id: 'createdAt',
      accessorKey: 'createdAt',
      header: 'Created at',
      size: 150,
      meta: { label: 'Created at' },
      cell: ({ row }) => <span className="tabular">{formatDateTime(row.original.createdAt)}</span>,
    },
    {
      id: 'actions',
      size: 48,
      enableResizing: false,
      enableHiding: false,
      enableSorting: false,
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${row.original.issueId}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => actions.onView(row.original)}>
              <Eye /> View details
            </DropdownMenuItem>
            {actions.canEdit && (
              <DropdownMenuItem onClick={() => actions.onEdit(row.original)}>
                <Pencil /> Edit
              </DropdownMenuItem>
            )}
            <DropdownMenuItem asChild>
              <Link href={`/customers/${row.original.customerRef}`}>
                <UserRound /> Customer profile
              </Link>
            </DropdownMenuItem>
            {actions.canDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => actions.onDelete(row.original)}>
                  <Trash2 /> Delete
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];
}
