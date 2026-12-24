import type { Response } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import type { ActorContext } from '../types';
import {
  customerListQuery,
  issueListQuery,
  mainListQuery,
  saleListQuery,
  type ExportBody,
} from '../validators/list.validator';
import { badRequest, notFound } from '../utils/http-error';
import { buildWorkbook, safeFileName, streamExport, type ExportColumn } from '../utils/spreadsheet';
import { customerDto, issueDto, mainInclude, mainRowDto, saleDto } from '../utils/serializers';
import { formatDate } from '../utils/date';
import { writeAudit } from './audit.service';
import { buildMainWhere, mainOrderBy } from './main.service';
import { buildSaleWhere, saleOrderBy } from './sale.service';
import { buildIssueWhere, issueOrderBy } from './issue.service';
import { buildCustomerWhere, customerOrderBy, customerTotals, getCustomerProfile } from './customer.service';

const BATCH = 2000;

export const MAIN_EXPORT_COLUMNS: ExportColumn[] = [
  { key: 'customerId', label: 'Customer ID' },
  { key: 'date', label: 'Date', type: 'date' },
  { key: 'invoice', label: 'Invoice' },
  { key: 'name', label: 'Name', width: 24 },
  { key: 'address', label: 'Address', width: 40 },
  { key: 'phone', label: 'Phone No', width: 15 },
  { key: 'quantity', label: 'Quantity', type: 'number' },
  { key: 'price', label: 'Price', type: 'money' },
  { key: 'dc', label: 'DC', type: 'money' },
  { key: 'advance', label: 'Advance', type: 'money' },
  { key: 'cod', label: 'COD', type: 'money' },
  { key: 'ld', label: 'LD' },
  { key: 'cr', label: 'CR' },
  { key: 'issue', label: 'Issue', width: 36 },
  { key: 'riskCheck', label: 'Risk Check' },
  { key: 'isdOsd', label: 'ISD/OSD' },
  { key: 'district', label: 'District' },
  { key: 'division', label: 'Division' },
  { key: 'note', label: 'Note', width: 30 },
  { key: 'discount', label: 'Discount', type: 'money' },
  { key: 'agent', label: 'Agent' },
  { key: 'salesId', label: 'Sales ID' },
  { key: 'issueCount', label: 'Issue Count', type: 'number' },
];

const CUSTOMER_EXPORT_COLUMNS: ExportColumn[] = [
  { key: 'customerId', label: 'Customer ID' },
  { key: 'name', label: 'Name', width: 24 },
  { key: 'address', label: 'Address', width: 40 },
  { key: 'phone', label: 'Phone No', width: 15 },
  { key: 'ld', label: 'LD' },
  { key: 'riskCheck', label: 'Risk Check' },
  { key: 'isdOsd', label: 'ISD/OSD' },
  { key: 'district', label: 'District' },
  { key: 'division', label: 'Division' },
  { key: 'totalOrders', label: 'Total Orders', type: 'number' },
  { key: 'totalQuantity', label: 'Total Quantity', type: 'number' },
  { key: 'totalOrderValue', label: 'Total Order Value', type: 'money' },
  { key: 'totalCod', label: 'Total COD', type: 'money' },
  { key: 'lastOrderDate', label: 'Last Order Date', type: 'date' },
  { key: 'lastAgent', label: 'Last Agent' },
  { key: 'totalIssues', label: 'Total Issues', type: 'number' },
  { key: 'openIssues', label: 'Open Issues', type: 'number' },
  { key: 'createdAt', label: 'Created At', type: 'date' },
  { key: 'updatedAt', label: 'Updated At', type: 'date' },
];

const SALE_EXPORT_COLUMNS: ExportColumn[] = [
  { key: 'salesId', label: 'Sales ID' },
  { key: 'customerId', label: 'Customer ID' },
  { key: 'customerName', label: 'Name', width: 24 },
  { key: 'customerPhone', label: 'Phone No', width: 15 },
  { key: 'date', label: 'Date', type: 'date' },
  { key: 'invoice', label: 'Invoice' },
  { key: 'quantity', label: 'Quantity', type: 'number' },
  { key: 'price', label: 'Price', type: 'money' },
  { key: 'dc', label: 'DC', type: 'money' },
  { key: 'advance', label: 'Advance', type: 'money' },
  { key: 'discount', label: 'Discount', type: 'money' },
  { key: 'cod', label: 'COD', type: 'money' },
  { key: 'note', label: 'Note', width: 30 },
  { key: 'agent', label: 'Agent' },
  { key: 'deliveryAddress', label: 'Address', width: 40 },
  { key: 'deliveryDistrict', label: 'District' },
  { key: 'deliveryDivision', label: 'Division' },
  { key: 'deliveryIsdOsd', label: 'ISD/OSD' },
];

const ISSUE_EXPORT_COLUMNS: ExportColumn[] = [
  { key: 'issueId', label: 'Issue ID' },
  { key: 'customerId', label: 'Customer ID' },
  { key: 'customerName', label: 'Name', width: 24 },
  { key: 'customerPhone', label: 'Phone No', width: 15 },
  { key: 'invoice', label: 'Invoice' },
  { key: 'agent', label: 'Agent' },
  { key: 'date', label: 'Date', type: 'date' },
  { key: 'cr', label: 'CR' },
  { key: 'issue', label: 'Issue', width: 40 },
  { key: 'status', label: 'Status' },
  { key: 'priority', label: 'Priority' },
  { key: 'resolution', label: 'Resolution', width: 36 },
  { key: 'note', label: 'Note', width: 30 },
  { key: 'assignedToName', label: 'Assigned To' },
  { key: 'resolvedAt', label: 'Resolved At', type: 'date' },
  { key: 'createdAt', label: 'Created At', type: 'date' },
];

type ModuleKey = 'main' | 'customers' | 'sales' | 'issues';

function chooseColumns(all: ExportColumn[], requested?: string[]): ExportColumn[] {
  if (!requested?.length) return all;
  const chosen = requested.map((k) => all.find((c) => c.key === k)).filter((c): c is ExportColumn => Boolean(c));
  return chosen.length ? chosen : all;
}

function scopeWhere<T>(body: ExportBody, filtered: () => T): T | { id: { in: string[] } } | Record<string, never> {
  if (body.scope === 'selected') {
    if (!body.ids?.length) throw badRequest('Select at least one record to export');
    return { id: { in: body.ids } };
  }
  if (body.scope === 'all') return {};
  return filtered();
}

async function* paged<T>(fetch: (skip: number, take: number) => Promise<T[]>): AsyncGenerator<T[]> {
  for (let skip = 0; ; skip += BATCH) {
    const rows = await fetch(skip, BATCH);
    if (rows.length) yield rows;
    if (rows.length < BATCH) return;
  }
}

export async function exportModule(res: Response, module: ModuleKey, body: ExportBody, actor: ActorContext, currentUserId: string) {
  const filters = body.filters ?? {};
  let total: number;
  let columns: ExportColumn[];
  let source: AsyncIterable<Record<string, unknown>[]>;
  let title: string;

  switch (module) {
    case 'main': {
      const q = mainListQuery.parse(filters);
      const where = scopeWhere(body, () => buildMainWhere(q)) as Prisma.SaleWhereInput;
      total = await prisma.sale.count({ where });
      columns = chooseColumns(MAIN_EXPORT_COLUMNS, body.columns);
      title = 'main-data';
      source = paged(async (skip, take) =>
        (await prisma.sale.findMany({ where, include: mainInclude, orderBy: mainOrderBy(q.sortBy, q.sortDir), skip, take })).map(mainRowDto),
      );
      break;
    }
    case 'customers': {
      const q = customerListQuery.parse(filters);
      const where = scopeWhere(body, () => buildCustomerWhere(q)) as Prisma.CustomerWhereInput;
      total = await prisma.customer.count({ where });
      columns = chooseColumns(CUSTOMER_EXPORT_COLUMNS, body.columns);
      title = 'customers';
      source = paged(async (skip, take) => {
        const rows = await prisma.customer.findMany({ where, orderBy: customerOrderBy(q.sortBy, q.sortDir), skip, take });
        const totals = await customerTotals(rows.map((r) => r.id));
        return rows.map((c) => ({ ...customerDto(c), ...totals.get(c.id)!, createdAt: formatDate(c.createdAt), updatedAt: formatDate(c.updatedAt) }));
      });
      break;
    }
    case 'sales': {
      const q = saleListQuery.parse(filters);
      const where = scopeWhere(body, () => buildSaleWhere(q)) as Prisma.SaleWhereInput;
      total = await prisma.sale.count({ where });
      columns = chooseColumns(SALE_EXPORT_COLUMNS, body.columns);
      title = 'sales';
      source = paged(async (skip, take) =>
        (await prisma.sale.findMany({ where, include: { customer: true }, orderBy: saleOrderBy(q.sortBy, q.sortDir), skip, take })).map((s) => ({
          ...saleDto(s),
          customerId: s.customer.customerId,
        })),
      );
      break;
    }
    case 'issues': {
      const q = issueListQuery.parse(filters);
      const where = scopeWhere(body, () => buildIssueWhere(q, currentUserId)) as Prisma.IssueWhereInput;
      total = await prisma.issue.count({ where });
      columns = chooseColumns(ISSUE_EXPORT_COLUMNS, body.columns);
      title = 'issues';
      source = paged(async (skip, take) =>
        (
          await prisma.issue.findMany({
            where,
            include: { customer: true, sale: true, assignedTo: { select: { id: true, name: true } } },
            orderBy: issueOrderBy(q.sortBy, q.sortDir),
            skip,
            take,
          })
        ).map((i) => {
          const dto = issueDto(i);
          return { ...dto, assignedToName: dto.assignedTo?.name ?? '', resolvedAt: dto.resolvedAt?.slice(0, 10) ?? '', createdAt: dto.createdAt.slice(0, 10) };
        }),
      );
      break;
    }
  }

  if (total > env.EXPORT_MAX_ROWS) {
    throw badRequest(`This export has ${total.toLocaleString()} rows; the limit is ${env.EXPORT_MAX_ROWS.toLocaleString()}. Narrow the filters.`);
  }
  await writeAudit(prisma, actor, {
    action: 'EXPORT',
    entity: module === 'main' ? 'MainData' : module[0].toUpperCase() + module.slice(1),
    summary: `Exported ${total.toLocaleString()} ${module} record(s) as ${body.format.toUpperCase()} (${body.scope})`,
  });
  await streamExport(res, { format: body.format, fileName: safeFileName(title, body.format), sheetName: title, columns }, source);
}

/** Multi-sheet workbook with one customer's complete history. */
export async function exportCustomerHistory(id: string, actor: ActorContext) {
  const profile = await getCustomerProfile(id).catch(() => null);
  if (!profile) throw notFound('Customer not found');
  const [sales, issues, addresses, activity] = await Promise.all([
    prisma.sale.findMany({ where: { customerId: id }, include: { customer: true }, orderBy: { date: 'desc' } }),
    prisma.issue.findMany({ where: { customerId: id }, include: { customer: true, sale: true, assignedTo: { select: { id: true, name: true } } }, orderBy: { date: 'desc' } }),
    prisma.customerAddress.findMany({ where: { customerId: id }, orderBy: { lastUsedAt: 'desc' } }),
    prisma.auditLog.findMany({ where: { customerId: id }, include: { user: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 5000 }),
  ]);
  const s = profile.stats;
  const profileRows = [
    ['Customer ID', profile.customerId],
    ['Name', profile.name],
    ['Phone No', profile.phone],
    ['Other phones', profile.phones.filter((p) => !p.isPrimary).map((p) => p.phone).join(', ')],
    ['Address', profile.address],
    ['District', profile.district],
    ['Division', profile.division],
    ['ISD/OSD', profile.isdOsd ?? ''],
    ['LD', profile.ld],
    ['Risk Check', profile.riskCheck],
    ['Total orders', s.totalOrders],
    ['Total quantity', s.totalQuantity],
    ['Total order value', s.totalOrderValue],
    ['Total discount', s.totalDiscount],
    ['Total delivery charges', s.totalDc],
    ['Total advance', s.totalAdvance],
    ['Total COD', s.totalCod],
    ['Total issues', s.totalIssues],
    ['First order date', s.firstOrderDate],
    ['Last order date', s.lastOrderDate],
    ['Customer since', profile.createdAt.slice(0, 10)],
  ].map(([field, value]) => ({ field, value }));

  const buffer = await buildWorkbook([
    { name: 'Profile', columns: [{ key: 'field', label: 'Field', width: 24 }, { key: 'value', label: 'Value', width: 60 }], rows: profileRows },
    { name: 'Sales', columns: SALE_EXPORT_COLUMNS, rows: sales.map(saleDto) },
    {
      name: 'Issues',
      columns: ISSUE_EXPORT_COLUMNS,
      rows: issues.map((i) => {
        const dto = issueDto(i);
        return { ...dto, assignedToName: dto.assignedTo?.name ?? '', resolvedAt: dto.resolvedAt?.slice(0, 10) ?? '', createdAt: dto.createdAt.slice(0, 10) };
      }),
    },
    {
      name: 'Addresses',
      columns: [
        { key: 'address', label: 'Address', width: 50 },
        { key: 'district', label: 'District' },
        { key: 'division', label: 'Division' },
        { key: 'isdOsd', label: 'ISD/OSD' },
        { key: 'current', label: 'Current' },
        { key: 'lastUsedAt', label: 'Last Used', type: 'date' },
      ],
      rows: addresses.map((a) => ({ ...a, current: a.isCurrent ? 'Yes' : '', lastUsedAt: formatDate(a.lastUsedAt) })),
    },
    {
      name: 'Activity',
      columns: [
        { key: 'createdAt', label: 'When', width: 22 },
        { key: 'user', label: 'User', width: 20 },
        { key: 'action', label: 'Action' },
        { key: 'summary', label: 'Summary', width: 80 },
      ],
      rows: activity.map((a) => ({ createdAt: a.createdAt.toISOString().replace('T', ' ').slice(0, 19), user: a.user?.name ?? 'System', action: a.action, summary: a.summary })),
    },
  ]);
  await writeAudit(prisma, actor, { action: 'EXPORT', entity: 'Customer', entityId: id, customerId: id, summary: `Exported history of ${profile.customerId}` });
  return { buffer, fileName: safeFileName(`customer-${profile.customerId}-history`, 'xlsx') };
}
