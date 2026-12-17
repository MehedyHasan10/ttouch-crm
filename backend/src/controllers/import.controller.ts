import type { Request, Response } from 'express';
import { z } from 'zod';
import { isImportModule } from '../config/import-fields';
import * as imports from '../services/import.service';
import { paginationQuery } from '../validators/list.validator';
import { notFound } from '../utils/http-error';
import { safeFileName, streamExport } from '../utils/spreadsheet';
import type { ImportModuleKey } from '../types';

const ROW_STATUSES = ['CREATED', 'UPDATED', 'SKIPPED', 'CONFLICT', 'ERROR'] as const;

const mappingSchema = z.record(z.string(), z.number().int().min(0).max(200));
const previewBody = z.object({ mapping: mappingSchema, mode: z.enum(['SKIP', 'UPDATE']).default('SKIP') });
const commitBody = z.object({ mapping: mappingSchema.optional(), mode: z.enum(['SKIP', 'UPDATE']).default('SKIP') });
const statusList = z
  .string()
  .optional()
  .transform((v) => (v ?? '').split(',').map((s) => s.trim().toUpperCase()).filter((s): s is (typeof ROW_STATUSES)[number] => (ROW_STATUSES as readonly string[]).includes(s)));

function moduleParam(req: Request): ImportModuleKey {
  const m = String(req.params.module);
  if (!isImportModule(m)) throw notFound(`Unknown import module "${m}"`);
  return m;
}

export const importController = {
  fields: async (req: Request, res: Response) => res.json({ data: imports.moduleFields(moduleParam(req)) }),

  template: async (req: Request, res: Response) => {
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const file = await imports.buildTemplate(moduleParam(req), format);
    res.setHeader('Content-Type', file.contentType).setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`).send(file.buffer);
  },

  upload: async (req: Request, res: Response) => {
    const data = await imports.uploadImport(moduleParam(req), req.file, req.actor!);
    res.status(201).json({ data, message: `${data.totalRows.toLocaleString()} rows read from ${data.fileName}` });
  },

  preview: async (req: Request, res: Response) => {
    const body = previewBody.parse(req.body);
    res.json({ data: await imports.previewImport(String(req.params.id), body.mapping, body.mode, req.actor!) });
  },

  commit: async (req: Request, res: Response) => {
    const body = commitBody.parse(req.body);
    const data = await imports.commitImport(String(req.params.id), body.mapping, body.mode, req.actor!);
    res.status(202).json({ data, message: 'Import started' });
  },

  get: async (req: Request, res: Response) => res.json({ data: await imports.getImportBatch(String(req.params.id), req.actor!) }),

  list: async (req: Request, res: Response) => {
    const q = paginationQuery
      .extend({ module: z.string().max(20).optional(), status: z.enum(['PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED']).optional() })
      .parse(req.query);
    res.json(await imports.listImportBatches(q, req.actor!));
  },

  rows: async (req: Request, res: Response) => {
    const q = paginationQuery.extend({ status: statusList }).parse(req.query);
    res.json(await imports.listImportRows(String(req.params.id), q, req.actor!));
  },

  exportRows: async (req: Request, res: Response) => {
    const statuses = statusList.parse(req.query.status);
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const { batch, columns, data } = await imports.importRowsForExport(String(req.params.id), statuses, req.actor!);
    const base = `import-${batch.fileName.replace(/\.[^.]+$/, '')}-${statuses.length ? statuses.join('-').toLowerCase() : 'all'}`;
    await streamExport(res, { format, fileName: safeFileName(base, format), sheetName: 'Rows', columns }, (async function* () {
      yield data;
    })());
  },

  cancel: async (req: Request, res: Response) => {
    await imports.cancelDraft(String(req.params.id), req.actor!);
    res.json({ message: 'Upload discarded' });
  },
};
