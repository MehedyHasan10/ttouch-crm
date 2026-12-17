import type { Request, Response } from 'express';
import { idList, idParam } from '../validators/fields';
import { mainRowSchema, mainUpdateSchema } from '../validators/record.validator';
import { exportBody, mainListQuery } from '../validators/list.validator';
import * as main from '../services/main.service';
import * as sales from '../services/sale.service';
import { exportModule } from '../services/export.service';

const id = (req: Request) => idParam.parse(req.params).id;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const mainController = {
  list: async (req: Request, res: Response) => res.json(await main.listMain(mainListQuery.parse(req.query))),
  get: async (req: Request, res: Response) => res.json({ data: await main.getMain(id(req)) }),
  create: async (req: Request, res: Response) => {
    const result = await main.createMain(mainRowSchema.parse(req.body), req.actor!);
    res.status(201).json({
      data: result.record,
      warnings: result.warnings,
      message: result.customerCreated ? `Record created with new customer ${result.record.customerId}` : `Record created for ${result.record.customerId}`,
    });
  },
  update: async (req: Request, res: Response) => {
    const result = await main.updateMain(id(req), mainUpdateSchema.parse(req.body), req.actor!);
    res.json({ data: result.record, warnings: result.warnings, message: 'Record updated' });
  },
  remove: async (req: Request, res: Response) => {
    await sales.deleteSales([id(req)], req.actor!, 'MainData');
    res.json({ message: 'Record deleted' });
  },
  bulkDelete: async (req: Request, res: Response) => {
    const n = await sales.deleteSales(idList.parse(req.body).ids, req.actor!, 'MainData');
    res.json({ message: `${plural(n, 'record')} deleted`, count: n });
  },
  export: async (req: Request, res: Response) => exportModule(res, 'main', exportBody.parse(req.body), req.actor!, req.user!.id),
};
