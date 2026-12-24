import type { Customer, Issue, Prisma, Sale, User } from '@prisma/client';
import { formatDate } from './date';
import { moneyString } from './money';

/** Monetary values are returned as fixed 2-decimal strings to avoid float rounding in clients. */

export const formatSalesNo = (n: number) => `SL-${String(n).padStart(6, '0')}`;
export const formatIssueNo = (n: number) => `ISU-${String(n).padStart(6, '0')}`;

export function customerDto(c: Customer) {
  return {
    id: c.id,
    customerId: c.customerId,
    name: c.name,
    phone: c.phone,
    address: c.address,
    ld: c.ld,
    riskCheck: c.riskCheck,
    riskCheckedAt: c.riskCheckedAt?.toISOString() ?? null,
    riskSuccessRate: c.riskSuccessRate,
    riskFraudCount: c.riskFraudCount,
    isdOsd: c.isdOsd,
    district: c.district,
    division: c.division,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}
export type CustomerDto = ReturnType<typeof customerDto>;

type SaleWithCustomer = Sale & { customer: Customer };

export function saleDto(s: SaleWithCustomer & { _count?: { issues: number } }) {
  return {
    id: s.id,
    salesId: formatSalesNo(s.salesNo),
    customerRef: s.customerId,
    customerId: s.customer.customerId,
    customerName: s.customer.name,
    customerPhone: s.customer.phone,
    date: formatDate(s.date),
    invoice: s.invoice,
    quantity: s.quantity,
    price: moneyString(s.price),
    dc: moneyString(s.dc),
    advance: moneyString(s.advance),
    discount: moneyString(s.discount),
    cod: moneyString(s.cod),
    note: s.note,
    agent: s.agent,
    deliveryAddress: s.deliveryAddress,
    deliveryDistrict: s.deliveryDistrict,
    deliveryDivision: s.deliveryDivision,
    deliveryIsdOsd: s.deliveryIsdOsd,
    issueCount: s._count?.issues ?? 0,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}
export type SaleDto = ReturnType<typeof saleDto>;

type IssueWithRelations = Issue & {
  customer: Customer;
  sale: Sale | null;
  assignedTo?: Pick<User, 'id' | 'name'> | null;
};

export function issueDto(i: IssueWithRelations) {
  return {
    id: i.id,
    issueId: formatIssueNo(i.issueNo),
    customerRef: i.customerId,
    customerId: i.customer.customerId,
    customerName: i.customer.name,
    customerPhone: i.customer.phone,
    saleRef: i.saleId,
    invoice: i.sale?.invoice ?? '',
    /** Agent of the linked invoice. */
    agent: i.sale?.agent ?? '',
    date: formatDate(i.date),
    cr: i.cr,
    issue: i.issue,
    status: i.status,
    priority: i.priority,
    resolution: i.resolution,
    note: i.note,
    assignedTo: i.assignedTo ? { id: i.assignedTo.id, name: i.assignedTo.name } : null,
    resolvedAt: i.resolvedAt?.toISOString() ?? null,
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  };
}
export type IssueDto = ReturnType<typeof issueDto>;

export const mainInclude = {
  customer: true,
  issues: { orderBy: [{ createdAt: 'asc' }, { issueNo: 'asc' }], take: 1 },
  _count: { select: { issues: true } },
} satisfies Prisma.SaleInclude;

export type MainSale = Prisma.SaleGetPayload<{ include: typeof mainInclude }>;

/**
 * One Main Data row = one invoice joined with its customer and its primary
 * (first recorded) issue. Address, district, division and ISD/OSD come from
 * the order's delivery snapshot so historical rows keep their original values.
 */
export function mainRowDto(s: MainSale) {
  const issue = s.issues[0] ?? null;
  return {
    id: s.id,
    salesId: formatSalesNo(s.salesNo),
    customerRef: s.customerId,
    customerId: s.customer.customerId,
    date: formatDate(s.date),
    invoice: s.invoice,
    name: s.customer.name,
    address: s.deliveryAddress,
    phone: s.customer.phone,
    quantity: s.quantity,
    price: moneyString(s.price),
    dc: moneyString(s.dc),
    advance: moneyString(s.advance),
    cod: moneyString(s.cod),
    ld: s.customer.ld,
    cr: issue?.cr ?? '',
    issue: issue?.issue ?? '',
    issueRef: issue?.id ?? null,
    issueStatus: issue?.status ?? null,
    issueCount: s._count.issues,
    riskCheck: s.customer.riskCheck,
    isdOsd: s.deliveryIsdOsd,
    district: s.deliveryDistrict,
    division: s.deliveryDivision,
    note: s.note,
    discount: moneyString(s.discount),
    agent: s.agent,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}
export type MainRowDto = ReturnType<typeof mainRowDto>;
