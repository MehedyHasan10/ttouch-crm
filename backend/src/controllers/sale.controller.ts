import type { Request, Response } from 'express';
import { idList, idParam } from '../validators/fields';
import { saleCreateSchema, saleUpdateSchema } from '../validators/record.validator';
import { exportBody, saleListQuery } from '../validators/list.validator';
import * as sales from '../services/sale.service';
import { exportModule } from '../services/export.service';

const id = (req: Request) => idParam.parse(req.params).id;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const saleController = {
  list: async (req: Request, res: Response) => res.json(await sales.listSales(saleListQuery.parse(req.query))),
  summary: async (req: Request, res: Response) => res.json({ data: await sales.salesSummary(saleListQuery.parse(req.query)) }),
  get: async (req: Request, res: Response) => res.json({ data: await sales.getSale(id(req)) }),
  create: async (req: Request, res: Response) => {
    const result = await sales.createSale(saleCreateSchema.parse(req.body), req.actor!);
    res.status(201).json({ data: result.sale, warnings: result.warning ? [result.warning] : [], message: `Invoice ${result.sale.invoice} created` });
  },
  update: async (req: Request, res: Response) => {
    const result = await sales.updateSale(id(req), saleUpdateSchema.parse(req.body), req.actor!);
    res.json({ data: result.sale, warnings: result.warning ? [result.warning] : [], message: `Invoice ${result.sale.invoice} updated` });
  },
  remove: async (req: Request, res: Response) => {
    await sales.deleteSales([id(req)], req.actor!);
    res.json({ message: 'Sale deleted' });
  },
  bulkDelete: async (req: Request, res: Response) => {
    const n = await sales.deleteSales(idList.parse(req.body).ids, req.actor!);
    res.json({ message: `${plural(n, 'sale')} deleted`, count: n });
  },
  export: async (req: Request, res: Response) => exportModule(res, 'sales', exportBody.parse(req.body), req.actor!, req.user!.id),
};
