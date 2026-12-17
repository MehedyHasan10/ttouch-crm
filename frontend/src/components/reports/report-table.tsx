'use client';

import { Inbox } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDate, formatMoney, formatNumber } from '@/lib/format';
import { rowLabel } from './report-meta';
import type { Report, ReportColumn } from '@/types/api';

const isNumeric = (c: ReportColumn) => c.type === 'money' || c.type === 'number';

function formatCell(report: Report, column: ReportColumn, value: string | number | undefined): string {
  if (value === undefined || value === null || value === '') return '—';
  if (column.key === 'label') return rowLabel(report.type, value, report.range.bucket);
  if (column.type === 'money') return formatMoney(value);
  if (column.type === 'number') return formatNumber(value);
  if (column.type === 'date') return formatDate(String(value));
  return String(value);
}

/** Renders the report's columns with formatting by type, plus a totals row when the report has one. */
export function ReportTable({ report }: { report: Report }) {
  const { columns, rows, totals } = report;
  return (
    <div className="scrollbar-thin max-h-[32rem] overflow-auto rounded-lg border">
      <table className="w-full min-w-max text-sm">
        <thead className="bg-grid-header text-muted-foreground sticky top-0 z-10 text-xs">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={cn('border-b px-3 py-2 font-semibold whitespace-nowrap', isNumeric(c) ? 'text-right' : 'text-left')}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="h-32 text-center">
                <div className="text-muted-foreground flex flex-col items-center gap-2 text-sm">
                  <Inbox className="size-8 opacity-40" />
                  No data for this period
                </div>
              </td>
            </tr>
          ) : (
            rows.map((row, i) => (
              <tr key={i} className="hover:bg-grid-row-hover border-b last:border-0">
                {columns.map((c, j) => (
                  <td
                    key={c.key}
                    className={cn(
                      'px-3 py-1.5 whitespace-nowrap',
                      isNumeric(c) && 'text-right tabular',
                      j === 0 && 'font-medium',
                      c.key === 'customerId' && 'font-mono text-xs',
                      isNumeric(c) && Number(row[c.key]) === 0 && 'text-muted-foreground',
                    )}
                  >
                    {formatCell(report, c, row[c.key])}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
        {totals && rows.length > 0 && (
          <tfoot className="bg-muted sticky bottom-0 font-semibold">
            <tr className="border-t-2">
              {columns.map((c, j) => (
                <td key={c.key} className={cn('border-t px-3 py-2 whitespace-nowrap', isNumeric(c) && 'text-right tabular')}>
                  {j === 0 ? 'Total' : totals[c.key] !== undefined ? formatCell(report, c, totals[c.key]) : ''}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
