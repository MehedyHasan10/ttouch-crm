'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { Eye, MoreHorizontal, Pencil, Trash2, UserRound } from 'lucide-react';
import { formatDate, formatMoney } from '@/lib/format';
import { normalizePhone, PHONE_HINT } from '@/lib/phone';
import { isValidMoney } from '@/lib/money';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Hint } from '@/components/ui/tooltip';
import { AgentBadge, IsdOsdBadge, RiskBadge } from '@/components/shared/badges';
import type { MainRecord } from '@/types/api';

const required = (label: string) => (v: string) => (v.trim() ? null : `${label} is required`);
const money = (label: string, req = false) => (v: string) => (isValidMoney(v, { required: req }) ? null : `${label}: enter an amount with up to 2 decimals`);

export interface MainColumnActions {
  onView: (row: MainRecord) => void;
  onEdit: (row: MainRecord) => void;
  onDelete: (row: MainRecord) => void;
  canEdit: boolean;
  canDelete: boolean;
}

/** The 18 visible Main Data fields in their default order, plus DC/Advance (hidden by default) and row actions. */
export function mainColumns(actions: MainColumnActions): ColumnDef<MainRecord, unknown>[] {
  return [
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
      id: 'date',
      accessorKey: 'date',
      header: 'Date',
      size: 112,
      meta: { label: 'Date', editor: { type: 'date', validate: required('Date') } },
      cell: ({ row }) => <span className="tabular">{formatDate(row.original.date)}</span>,
    },
    {
      id: 'invoice',
      accessorKey: 'invoice',
      header: 'Invoice',
      size: 120,
      meta: { label: 'Invoice', editor: { type: 'text', validate: required('Invoice') } },
      cell: ({ row }) => <span className="font-medium">{row.original.invoice}</span>,
    },
    {
      id: 'name',
      accessorKey: 'name',
      header: 'Name',
      size: 170,
      meta: { label: 'Name', editor: { type: 'text', validate: required('Name') } },
    },
    {
      id: 'address',
      accessorKey: 'address',
      header: 'Address',
      size: 240,
      meta: { label: 'Address', editor: { type: 'textarea' } },
      cell: ({ row }) => <span title={row.original.address}>{row.original.address || <span className="text-muted-foreground">—</span>}</span>,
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
      id: 'quantity',
      accessorKey: 'quantity',
      header: 'Quantity',
      size: 90,
      meta: {
        label: 'Quantity',
        align: 'right',
        editor: { type: 'number', validate: (v) => (/^\d+$/.test(v.trim()) && Number(v) >= 1 ? null : 'Quantity must be a whole number ≥ 1') },
      },
    },
    {
      id: 'price',
      accessorKey: 'price',
      header: 'Price',
      size: 110,
      meta: { label: 'Price', align: 'right', editor: { type: 'money', validate: money('Price', true) } },
      cell: ({ row }) => formatMoney(row.original.price),
    },
    {
      id: 'cod',
      accessorKey: 'cod',
      header: () => (
        <Hint label="Calculated automatically: Price + DC − Advance − Discount">
          <span>COD</span>
        </Hint>
      ),
      size: 110,
      meta: { label: 'COD', align: 'right' },
      cell: ({ row }) => <span className="font-semibold">{formatMoney(row.original.cod)}</span>,
    },
    { id: 'ld', accessorKey: 'ld', header: 'LD', size: 90, meta: { label: 'LD', editor: { type: 'text' } } },
    { id: 'cr', accessorKey: 'cr', header: 'CR', size: 100, enableSorting: false, meta: { label: 'CR', editor: { type: 'text' } } },
    {
      id: 'issue',
      accessorKey: 'issue',
      header: 'Issue',
      size: 200,
      enableSorting: false,
      meta: { label: 'Issue', editor: { type: 'textarea' } },
      cell: ({ row }) => (
        <span className="flex items-center gap-1.5" title={row.original.issue}>
          <span className="truncate">{row.original.issue || <span className="text-muted-foreground">—</span>}</span>
          {row.original.issueCount > 1 && (
            <Badge variant="secondary" className="shrink-0 px-1 text-[10px]" title={`${row.original.issueCount} issues on this invoice`}>
              +{row.original.issueCount - 1}
            </Badge>
          )}
        </span>
      ),
    },
    {
      id: 'riskCheck',
      accessorKey: 'riskCheck',
      header: 'Risk Check',
      size: 110,
      meta: { label: 'Risk Check', editor: { type: 'text' } },
      cell: ({ row }) => <RiskBadge value={row.original.riskCheck} />,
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
      id: 'note',
      accessorKey: 'note',
      header: 'Note',
      size: 180,
      meta: { label: 'Note', editor: { type: 'textarea' } },
      cell: ({ row }) => <span title={row.original.note}>{row.original.note || <span className="text-muted-foreground">—</span>}</span>,
    },
    {
      id: 'discount',
      accessorKey: 'discount',
      header: 'Discount',
      size: 100,
      meta: { label: 'Discount', align: 'right', editor: { type: 'money', validate: money('Discount') } },
      cell: ({ row }) => formatMoney(row.original.discount),
    },
    {
      id: 'agent',
      accessorKey: 'agent',
      header: 'Agent',
      size: 100,
      meta: { label: 'Agent', editor: { type: 'text', placeholder: 'e.g. RX' } },
      cell: ({ row }) => <AgentBadge value={row.original.agent} />,
    },
    // Calculation inputs: available but hidden from the default view.
    {
      id: 'dc',
      accessorKey: 'dc',
      header: 'DC',
      size: 90,
      meta: { label: 'DC (Delivery Charge)', align: 'right', editor: { type: 'money', validate: money('DC') } },
      cell: ({ row }) => formatMoney(row.original.dc),
    },
    {
      id: 'advance',
      accessorKey: 'advance',
      header: 'Advance',
      size: 100,
      meta: { label: 'Advance', align: 'right', editor: { type: 'money', validate: money('Advance') } },
      cell: ({ row }) => formatMoney(row.original.advance),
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
            <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${row.original.invoice}`}>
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
