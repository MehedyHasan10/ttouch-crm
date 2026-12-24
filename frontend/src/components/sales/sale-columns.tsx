'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { Eye, MoreHorizontal, Pencil, Trash2, UserRound } from 'lucide-react';
import { formatDate, formatMoney } from '@/lib/format';
import { calculateCod, isValidMoney } from '@/lib/money';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Hint } from '@/components/ui/tooltip';
import { AgentBadge, IsdOsdBadge } from '@/components/shared/badges';
import type { Sale } from '@/types/api';

type AmountField = 'price' | 'dc' | 'advance' | 'discount';

const required = (label: string) => (v: string) => (v.trim() ? null : `${label} is required`);

/** Validates an amount and rejects values that would make the row's COD negative. */
const amount =
  (field: AmountField, label: string, req = false) =>
  (v: string, row: Sale) => {
    if (!isValidMoney(v, { required: req })) return `${label}: enter an amount with up to 2 decimals`;
    const next = { price: row.price, dc: row.dc, advance: row.advance, discount: row.discount, [field]: v };
    const cod = calculateCod(next.price, next.dc, next.advance, next.discount);
    return cod !== null && Number(cod) < 0 ? 'COD cannot be negative: Advance + Discount exceed Price + DC' : null;
  };

const muted = <span className="text-muted-foreground">—</span>;

export interface SaleColumnActions {
  onView: (row: Sale) => void;
  onEdit: (row: Sale) => void;
  onDelete: (row: Sale) => void;
  canEdit: boolean;
  canDelete: boolean;
}

/** Sales list columns. Column ids equal API field names so inline edits send `{ [columnId]: value }`. */
export function saleColumns(actions: SaleColumnActions): ColumnDef<Sale, unknown>[] {
  return [
    {
      id: 'salesId',
      accessorKey: 'salesId',
      header: 'Sales ID',
      size: 110,
      meta: { label: 'Sales ID' },
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.salesId}</span>,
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
      size: 160,
      meta: { label: 'Name' },
      cell: ({ row }) => <span title={row.original.customerName}>{row.original.customerName}</span>,
    },
    {
      id: 'customerPhone',
      accessorKey: 'customerPhone',
      header: 'Phone No',
      size: 128,
      meta: { label: 'Phone No' },
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.customerPhone}</span>,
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
      id: 'quantity',
      accessorKey: 'quantity',
      header: 'Quantity',
      size: 90,
      meta: {
        label: 'Quantity',
        align: 'right',
        editor: { type: 'number', validate: (v) => (/^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 100000 ? null : 'Quantity must be a whole number ≥ 1') },
      },
    },
    {
      id: 'price',
      accessorKey: 'price',
      header: 'Price',
      size: 110,
      meta: { label: 'Price', align: 'right', editor: { type: 'money', validate: amount('price', 'Price', true) } },
      cell: ({ row }) => formatMoney(row.original.price),
    },
    {
      id: 'dc',
      accessorKey: 'dc',
      header: 'DC',
      size: 90,
      meta: { label: 'DC (Delivery Charge)', align: 'right', editor: { type: 'money', validate: amount('dc', 'DC') } },
      cell: ({ row }) => formatMoney(row.original.dc),
    },
    {
      id: 'advance',
      accessorKey: 'advance',
      header: 'Advance',
      size: 100,
      meta: { label: 'Advance', align: 'right', editor: { type: 'money', validate: amount('advance', 'Advance') } },
      cell: ({ row }) => formatMoney(row.original.advance),
    },
    {
      id: 'discount',
      accessorKey: 'discount',
      header: 'Discount',
      size: 100,
      meta: { label: 'Discount', align: 'right', editor: { type: 'money', validate: amount('discount', 'Discount') } },
      cell: ({ row }) => formatMoney(row.original.discount),
    },
    {
      id: 'cod',
      accessorKey: 'cod',
      header: () => (
        <Hint label="Price + DC − Advance − Discount">
          <span>COD</span>
        </Hint>
      ),
      size: 110,
      meta: { label: 'COD', align: 'right' },
      cell: ({ row }) => <span className="font-semibold">{formatMoney(row.original.cod)}</span>,
    },
    {
      id: 'note',
      accessorKey: 'note',
      header: 'Note',
      size: 180,
      meta: { label: 'Note', editor: { type: 'textarea' } },
      cell: ({ row }) => <span title={row.original.note}>{row.original.note || muted}</span>,
    },
    {
      id: 'agent',
      accessorKey: 'agent',
      header: 'Agent',
      size: 100,
      meta: { label: 'Agent', editor: { type: 'text', placeholder: 'e.g. RX' } },
      cell: ({ row }) => <AgentBadge value={row.original.agent} />,
    },
    {
      id: 'deliveryAddress',
      accessorKey: 'deliveryAddress',
      header: 'Address',
      size: 220,
      enableSorting: false,
      meta: { label: 'Address (delivery)', editor: { type: 'textarea' } },
      cell: ({ row }) => <span title={row.original.deliveryAddress}>{row.original.deliveryAddress || muted}</span>,
    },
    {
      id: 'deliveryDistrict',
      accessorKey: 'deliveryDistrict',
      header: 'District',
      size: 110,
      meta: { label: 'District', editor: { type: 'text' } },
      cell: ({ row }) => row.original.deliveryDistrict || muted,
    },
    {
      id: 'deliveryDivision',
      accessorKey: 'deliveryDivision',
      header: 'Division',
      size: 110,
      enableSorting: false,
      meta: { label: 'Division', editor: { type: 'text' } },
      cell: ({ row }) => row.original.deliveryDivision || muted,
    },
    {
      id: 'deliveryIsdOsd',
      accessorKey: 'deliveryIsdOsd',
      header: 'ISD/OSD',
      size: 90,
      enableSorting: false,
      meta: {
        label: 'ISD/OSD',
        align: 'center',
        editor: {
          type: 'select',
          getValue: (r) => r.deliveryIsdOsd ?? '',
          options: [
            { label: '—', value: '' },
            { label: 'ISD', value: 'ISD' },
            { label: 'OSD', value: 'OSD' },
          ],
        },
      },
      cell: ({ row }) => <IsdOsdBadge value={row.original.deliveryIsdOsd} />,
    },
    {
      id: 'issueCount',
      accessorKey: 'issueCount',
      header: 'Issues',
      size: 80,
      enableSorting: false,
      meta: { label: 'Issues', align: 'center' },
      cell: ({ row }) =>
        row.original.issueCount > 0 ? (
          <Badge variant="warning" title={`${row.original.issueCount} issue(s) on this invoice`}>
            {row.original.issueCount}
          </Badge>
        ) : (
          muted
        ),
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
