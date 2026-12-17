import type { Request, Response } from 'express';
import { z } from 'zod';
import { dateRangeQuery } from '../validators/list.validator';
import { dashboardSummary } from '../services/dashboard.service';
import { getReport, REPORT_TYPES } from '../services/report.service';
import { writeAudit } from '../services/audit.service';
import { buildWorkbook, safeFileName, streamExport } from '../utils/spreadsheet';
import { prisma } from '../config/prisma';

export const dashboardController = {
  summary: async (req: Request, res: Response) => {
    const q = dateRangeQuery.parse(req.query);
    res.json({ data: await dashboardSummary(q.dateFrom, q.dateTo) });
  },
};

const reportQuery = dateRangeQuery.extend({
  groupBy: z.enum(['day', 'week', 'month']).optional(),
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
});
const reportType = z.enum(REPORT_TYPES);

export const reportController = {
  get: async (req: Request, res: Response) => {
    const q = reportQuery.parse(req.query);
    res.json({ data: await getReport(reportType.parse(req.params.type), q.dateFrom, q.dateTo, q.groupBy) });
  },
  export: async (req: Request, res: Response) => {
    const q = reportQuery.parse(req.query);
    const report = await getReport(reportType.parse(req.params.type), q.dateFrom, q.dateTo, q.groupBy);
    const rows = report.totals ? [...report.rows, { [report.columns[0].key]: 'Total', ...report.totals }] : report.rows;
    const fileName = safeFileName(`report-${report.type}-${report.range.from}-to-${report.range.to}`, q.format);
    await writeAudit(prisma, req.actor!, { action: 'EXPORT', entity: 'Report', summary: `Exported report "${report.title}" (${report.range.from} – ${report.range.to})` });
    if (q.format === 'csv') {
      await streamExport(res, { format: 'csv', fileName, sheetName: 'Report', columns: report.columns }, (async function* () {
        yield rows;
      })());
      return;
    }
    const buffer = await buildWorkbook([{ name: report.title.slice(0, 31), columns: report.columns, rows }]);
    res
      .setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
      .send(buffer);
  },
};
