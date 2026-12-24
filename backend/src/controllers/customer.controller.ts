import type { Request, Response } from 'express';
import { idList, idParam } from '../validators/fields';
import { customerCreateSchema, customerUpdateSchema, mergePreviewSchema, mergeSchema } from '../validators/record.validator';
import { auditListQuery, customerListQuery, exportBody, issueListQuery, saleListQuery } from '../validators/list.validator';
import { whatsappSendSchema } from '../validators/whatsapp.validator';
import * as customers from '../services/customer.service';
import * as sales from '../services/sale.service';
import * as issues from '../services/issue.service';
import * as merge from '../services/merge.service';
import * as deliveryLens from '../services/delivery-lens.service';
import * as whatsapp from '../services/whatsapp.service';
import { listAuditLogs } from '../services/audit.service';
import { exportCustomerHistory, exportModule } from '../services/export.service';
import { badRequest } from '../utils/http-error';

const id = (req: Request) => idParam.parse(req.params).id;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const customerController = {
  list: async (req: Request, res: Response) => res.json(await customers.listCustomers(customerListQuery.parse(req.query))),
  search: async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '').slice(0, 100);
    res.json({ data: await customers.searchCustomers(q) });
  },
  lookup: async (req: Request, res: Response) => {
    const phone = typeof req.query.phone === 'string' ? req.query.phone : undefined;
    const customerId = typeof req.query.customerId === 'string' ? req.query.customerId : undefined;
    if (!phone && !customerId) throw badRequest('Provide a phone number or Customer ID');
    res.json({ data: await customers.lookupCustomer({ phone, customerId }) });
  },
  checkDuplicates: async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 500) : undefined);
    res.json({ data: await customers.checkPotentialDuplicates({ name: str(body.name), phone: str(body.phone), address: str(body.address), district: str(body.district) }) });
  },
  duplicates: async (_req: Request, res: Response) => res.json({ data: await customers.findDuplicateGroups() }),
  get: async (req: Request, res: Response) => res.json({ data: await customers.getCustomerProfile(id(req)) }),
  sales: async (req: Request, res: Response) => res.json(await sales.listSales({ ...saleListQuery.parse(req.query), customerRef: id(req) })),
  issues: async (req: Request, res: Response) =>
    res.json(await issues.listIssues({ ...issueListQuery.parse(req.query), customerRef: id(req) }, req.user!.id)),
  addresses: async (req: Request, res: Response) => res.json({ data: await customers.getCustomerAddresses(id(req)) }),
  activity: async (req: Request, res: Response) =>
    res.json(await listAuditLogs({ ...auditListQuery.parse(req.query), customerRef: id(req) })),
  create: async (req: Request, res: Response) => {
    const data = await customers.createCustomerManual(customerCreateSchema.parse(req.body), req.actor!);
    res.status(201).json({ data, message: `Customer ${data.customerId} created` });
  },
  update: async (req: Request, res: Response) => {
    const data = await customers.updateCustomer(id(req), customerUpdateSchema.parse(req.body), req.actor!);
    res.json({ data, message: `Customer ${data.customerId} updated` });
  },
  remove: async (req: Request, res: Response) => {
    await customers.deleteCustomers([id(req)], req.actor!);
    res.json({ message: 'Customer deleted' });
  },
  bulkDelete: async (req: Request, res: Response) => {
    const n = await customers.deleteCustomers(idList.parse(req.body).ids, req.actor!);
    res.json({ message: `${plural(n, 'customer')} deleted`, count: n });
  },
  export: async (req: Request, res: Response) => exportModule(res, 'customers', exportBody.parse(req.body), req.actor!, req.user!.id),
  exportHistory: async (req: Request, res: Response) => {
    const { buffer, fileName } = await exportCustomerHistory(id(req), req.actor!);
    res
      .setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
      .send(buffer);
  },
  mergePreview: async (req: Request, res: Response) => {
    const input = mergePreviewSchema.parse(req.body);
    res.json({ data: await merge.previewMerge(input.survivorId, input.mergeIds) });
  },
  merge: async (req: Request, res: Response) => {
    const result = await merge.executeMerge(mergeSchema.parse(req.body), req.actor!);
    res.json({
      data: result,
      message: `Customers merged into ${result.customer.customerId}: ${plural(result.movedSales, 'order')} and ${plural(result.movedIssues, 'issue')} moved`,
    });
  },
  merges: async (req: Request, res: Response) =>
    res.json({ data: await merge.listMerges(typeof req.query.customerRef === 'string' ? req.query.customerRef : undefined) }),
  mvp: async (req: Request, res: Response) => res.json(await customers.listMvpCustomers(customerListQuery.parse(req.query))),
  riskChecks: async (req: Request, res: Response) => {
    const checkId = typeof req.query.checkId === 'string' ? req.query.checkId.slice(0, 64) : undefined;
    res.json({ data: await deliveryLens.getCustomerRiskChecks(id(req), checkId) });
  },
  runRiskCheck: async (req: Request, res: Response) => {
    const data = await deliveryLens.runCustomerRiskCheck(id(req), req.actor!);
    res.json({ data, message: `Risk check complete: ${data.check.risk}` });
  },
  whatsapp: async (req: Request, res: Response) => res.json({ data: await whatsapp.getCustomerWhatsApp(id(req)) }),
  sendWhatsapp: async (req: Request, res: Response) => {
    const data = await whatsapp.sendWhatsAppMessage(id(req), whatsappSendSchema.parse(req.body), req.actor!);
    res.json({
      data,
      // In link mode the browser still has to open WhatsApp, so the wording stays honest.
      message: data.provider === 'link' ? 'Opening WhatsApp…' : `Message sent to +${data.to}`,
    });
  },
};
