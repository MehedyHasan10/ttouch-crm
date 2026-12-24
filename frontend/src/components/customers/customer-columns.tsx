'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { MoreHorizontal, Pencil, Trash2, UserRound } from 'lucide-react';
import { formatDate, formatDateTime, formatMoney, formatNumber } from '@/lib/format';
import { normalizePhone, PHONE_HINT } from '@/lib/phone';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AgentBadge, IsdOsdBadge } from '@/components/shared/badges';
import { RiskCheckValue } from '@/components/risk/risk-check';
import { WhatsAppSend } from '@/components/whatsapp/whatsapp-send';
import type { CustomerListItem } from '@/types/api';

const required = (label: string) => (v: string) => (v.trim() ? null : `${label} is required`);
const dash = <span className="text-muted-foreground">—</span>;

export interface CustomerColumnActions {
  onEdit: (row: CustomerListItem) => void;
  onDelete: (row: CustomerListItem) => void;
  canEdit: boolean;
  canDelete: boolean;
  /** WhatsApp is on; adds the Send Message column. */
  showWhatsApp?: boolean;
}

/** Customer Management columns: profile fields (inline-editable) followed by order/issue totals. */
export function customerColumns(actions: CustomerColumnActions): ColumnDef<CustomerListItem, unknown>[] {
  return [
    {
      id: 'customerId',
      accessorKey: 'customerId',
      header: 'Customer ID',
      size: 120,
      meta: { label: 'Customer ID' },
      cell: ({ row }) => (
        <Link href={`/customers/${row.original.id}`} className="text-primary font-mono text-xs font-medium hover:underline">
          {row.original.customerId}
        </Link>
      ),
    },
    {
      id: 'name',
      accessorKey: 'name',
      header: 'Name',
      size: 170,
      meta: { label: 'Name', editor: { type: 'text', validate: required('Name') } },
      cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
    },
    {
      id: 'phone',
      accessorKey: 'phone',
      header: 'Phone No',
      size: 128,
      meta: { label: 'Phone No', editor: { type: 'phone', validate: (v) => (normalizePhone(v) ? null : PHONE_HINT) } },
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.phone}</span>,
    },
    {
      id: 'address',
      accessorKey: 'address',
      header: 'Address',
      size: 240,
      meta: { label: 'Address', editor: { type: 'textarea' } },
      cell: ({ row }) => <span title={row.original.address}>{row.original.address || dash}</span>,
    },
    { id: 'ld', accessorKey: 'ld', header: 'LD', size: 90, meta: { label: 'LD', editor: { type: 'text' } } },
    {
      id: 'riskCheck',
      accessorKey: 'riskCheck',
      header: 'Risk Check',
      size: 150,
      // Click the value for the full Delivery Lens result, ▶ to run a new check.
      meta: { label: 'Risk Check' },
      cell: ({ row }) => <RiskCheckValue customer={row.original} compact />,
    },
    {
      id: 'isdOsd',
      accessorKey: 'isdOsd',
      header: 'ISD/OSD',
      size: 90,
      meta: {
        label: 'ISD/OSD',
        align: 'center',
        editor: {
          type: 'select',
          getValue: (r) => r.isdOsd ?? '',
          options: [
            { label: '—', value: '' },
            { label: 'ISD', value: 'ISD' },
            { label: 'OSD', value: 'OSD' },
          ],
        },
      },
      cell: ({ row }) => <IsdOsdBadge value={row.original.isdOsd} />,
    },
    { id: 'district', accessorKey: 'district', header: 'District', size: 110, meta: { label: 'District', editor: { type: 'text' } } },
    { id: 'division', accessorKey: 'division', header: 'Division', size: 110, meta: { label: 'Division', editor: { type: 'text' } } },
    {
      id: 'totalOrders',
      accessorKey: 'totalOrders',
      header: 'Total orders',
      size: 110,
      meta: { label: 'Total orders', align: 'right' },
      cell: ({ row }) => formatNumber(row.original.totalOrders),
    },
    {
      id: 'totalOrderValue',
      accessorKey: 'totalOrderValue',
      header: 'Order value',
      size: 120,
      enableSorting: false,
      meta: { label: 'Order value', align: 'right' },
      cell: ({ row }) => formatMoney(row.original.totalOrderValue),
    },
    {
      id: 'lastOrderDate',
      accessorKey: 'lastOrderDate',
      header: 'Last order date',
      size: 124,
      enableSorting: false,
      meta: { label: 'Last order date' },
      cell: ({ row }) => (row.original.lastOrderDate ? <span className="tabular">{formatDate(row.original.lastOrderDate)}</span> : dash),
    },
    {
      id: 'lastAgent',
      accessorKey: 'lastAgent',
      header: 'Last agent',
      size: 104,
      enableSorting: false,
      meta: { label: 'Last agent' },
      cell: ({ row }) => <AgentBadge value={row.original.lastAgent} />,
    },
    {
      id: 'totalIssues',
      accessorKey: 'totalIssues',
      header: 'Issues',
      size: 100,
      meta: { label: 'Issues', align: 'right' },
      cell: ({ row }) => (
        <span className="inline-flex items-center justify-end gap-1.5">
          {row.original.openIssues > 0 && (
            <Badge variant="warning" className="px-1.5 text-[10px]" title={`${row.original.openIssues} open or in progress`}>
              {row.original.openIssues} open
            </Badge>
          )}
          {formatNumber(row.original.totalIssues)}
        </span>
      ),
    },
    {
      id: 'createdAt',
      accessorKey: 'createdAt',
      header: 'Created At',
      size: 150,
      meta: { label: 'Created At' },
      cell: ({ row }) => <span className="tabular text-xs">{formatDateTime(row.original.createdAt)}</span>,
    },
    {
      id: 'updatedAt',
      accessorKey: 'updatedAt',
      header: 'Updated At',
      size: 150,
      meta: { label: 'Updated At' },
      cell: ({ row }) => <span className="tabular text-xs">{formatDateTime(row.original.updatedAt)}</span>,
    },
    ...(actions.showWhatsApp
      ? [
          {
            id: 'whatsapp',
            header: 'Send Message',
            size: 110,
            enableSorting: false,
            enableResizing: false,
            meta: { label: 'Send Message', align: 'center' },
            cell: ({ row }) => <WhatsAppSend customer={row.original} />,
          } satisfies ColumnDef<CustomerListItem, unknown>,
        ]
      : []),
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
            <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${row.original.customerId}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link href={`/customers/${row.original.id}`}>
                <UserRound /> View profile
              </Link>
            </DropdownMenuItem>
            {actions.canEdit && (
              <DropdownMenuItem onClick={() => actions.onEdit(row.original)}>
                <Pencil /> Edit
              </DropdownMenuItem>
            )}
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
