import ExcelJS from 'exceljs';
import { parse as parseCsv } from 'csv-parse/sync';
import type { Response } from 'express';
import { badRequest } from './http-error';
import { formatDate } from './date';

export interface ParsedSheet {
  /** 1-based spreadsheet row number of the header row. */
  headerRow: number;
  headers: string[];
  /** Data rows with their original 1-based spreadsheet row number. */
  rows: { n: number; cells: string[] }[];
}

function numberText(value: number): string {
  if (Number.isInteger(value)) return String(value);
  // Strip binary floating-point noise such as 0.30000000000000004.
  return String(Number(value.toPrecision(12)));
}

function valueText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return formatDate(value);
  if (typeof value === 'number') return numberText(value);
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) return value.richText.map((t) => t.text).join('');
    if ('result' in value) return valueText((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    if ('formula' in value || 'sharedFormula' in value) return '';
    if ('hyperlink' in value) {
      const text = (value as ExcelJS.CellHyperlinkValue).text as unknown;
      return typeof text === 'string' ? text : valueText(text as ExcelJS.CellValue);
    }
    if ('error' in value) return '';
  }
  return String(value);
}

/**
 * Finds the header row among the first rows: the one matching the most known
 * column names (legacy Google Sheets exports often have title rows above it).
 */
function detectHeaderRow(rows: string[][], isKnownHeader: (cell: string) => boolean): number {
  let best = 0;
  let bestScore = 0;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const score = rows[i].filter((c) => c && isKnownHeader(c)).length;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  return best;
}

function toParsed(matrix: string[][], isKnownHeader: (cell: string) => boolean, maxRows: number): ParsedSheet {
  const nonEmpty = matrix.map((r, i) => ({ n: i + 1, cells: r })).filter((r) => r.cells.some((c) => c.trim() !== ''));
  if (!nonEmpty.length) throw badRequest('The file is empty');
  const headerIdx = detectHeaderRow(
    nonEmpty.map((r) => r.cells),
    isKnownHeader,
  );
  const header = nonEmpty[headerIdx];
  const width = Math.max(...nonEmpty.map((r) => r.cells.length));
  const headers = Array.from({ length: width }, (_, i) => (header.cells[i] ?? '').trim());
  const rows = nonEmpty.slice(headerIdx + 1).map((r) => ({ n: r.n, cells: Array.from({ length: width }, (_, i) => r.cells[i] ?? '') }));
  if (!rows.length) throw badRequest('The file has a header row but no data rows');
  if (rows.length > maxRows) throw badRequest(`The file has ${rows.length.toLocaleString()} data rows. The limit is ${maxRows.toLocaleString()} per upload — split the file.`);
  return { headerRow: header.n, headers, rows };
}

export async function readSpreadsheet(
  buffer: Buffer,
  fileName: string,
  isKnownHeader: (cell: string) => boolean,
  maxRows: number,
): Promise<ParsedSheet> {
  const ext = fileName.toLowerCase().split('.').pop();
  if (ext === 'csv') {
    let records: string[][];
    try {
      records = parseCsv(buffer, {
        bom: true,
        delimiter: [',', ';', '\t'],
        relax_column_count: true,
        relax_quotes: true,
        skip_empty_lines: false,
        max_record_size: 1_000_000,
      }) as string[][];
    } catch (e) {
      throw badRequest(`Could not read the CSV file: ${(e as Error).message}`);
    }
    return toParsed(records, isKnownHeader, maxRows);
  }
  if (ext === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    } catch {
      throw badRequest('Could not read the Excel file. Save it as .xlsx (Excel Workbook) and try again.');
    }
    const sheet = workbook.worksheets.find((ws) => ws.actualRowCount > 0);
    if (!sheet) throw badRequest('The workbook has no data');
    if (sheet.actualRowCount > maxRows + 20) {
      throw badRequest(`The sheet has more than ${maxRows.toLocaleString()} rows. Split the file into smaller uploads.`);
    }
    const width = Math.min(sheet.columnCount, 100);
    const matrix: string[][] = [];
    for (let r = 1; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      matrix.push(Array.from({ length: width }, (_, c) => valueText(row.getCell(c + 1).value)));
    }
    return toParsed(matrix, isKnownHeader, maxRows);
  }
  throw badRequest('Unsupported file type. Upload an Excel (.xlsx) or CSV (.csv) file.');
}

/* ───────────────────────── Writing ───────────────────────── */

export type ColumnType = 'text' | 'number' | 'money' | 'date';

export interface ExportColumn {
  key: string;
  label: string;
  type?: ColumnType;
  width?: number;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function csvCell(value: unknown, type: ColumnType): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // Neutralize spreadsheet formula injection in text cells.
  if (type === 'text' && FORMULA_PREFIX.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function xlsxValue(value: unknown, type: ColumnType): ExcelJS.CellValue {
  if (value === null || value === undefined || value === '') return null;
  if (type === 'money' || type === 'number') {
    const n = Number(value);
    return Number.isFinite(n) ? n : String(value);
  }
  return String(value);
}

export function safeFileName(base: string, ext: string): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `${base.replace(/[^a-z0-9_-]+/gi, '-')}-${stamp}.${ext}`;
}

/** Streams rows to the response as CSV or XLSX without holding the whole file in memory. */
export async function streamExport(
  res: Response,
  opts: { format: 'xlsx' | 'csv'; fileName: string; sheetName: string; columns: ExportColumn[] },
  rows: AsyncIterable<Record<string, unknown>[]>,
): Promise<number> {
  const { format, columns } = opts;
  let count = 0;
  res.setHeader('Content-Disposition', `attachment; filename="${opts.fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.write('﻿' + columns.map((c) => csvCell(c.label, 'text')).join(',') + '\r\n');
    for await (const batch of rows) {
      const chunk = batch.map((r) => columns.map((c) => csvCell(r[c.key], c.type ?? 'text')).join(',')).join('\r\n');
      if (chunk) res.write(chunk + '\r\n');
      count += batch.length;
    }
    res.end();
    return count;
  }

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: true, useSharedStrings: false });
  const sheet = workbook.addWorksheet(opts.sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = columns.map((c) => ({
    header: c.label,
    key: c.key,
    width: c.width ?? Math.max(12, Math.min(40, c.label.length + 6)),
    style: c.type === 'money' ? { numFmt: '#,##0.00' } : c.type === 'text' ? { numFmt: '@' } : {},
  }));
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
  header.commit();
  for await (const batch of rows) {
    for (const r of batch) {
      sheet.addRow(Object.fromEntries(columns.map((c) => [c.key, xlsxValue(r[c.key], c.type ?? 'text')]))).commit();
    }
    count += batch.length;
  }
  sheet.commit();
  await workbook.commit();
  return count;
}

/** Builds an in-memory workbook with several sheets (used for single-customer history exports). */
export async function buildWorkbook(
  sheets: { name: string; columns: ExportColumn[]; rows: Record<string, unknown>[] }[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Centralized CRM';
  for (const s of sheets) {
    const sheet = workbook.addWorksheet(s.name, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = s.columns.map((c) => ({
      header: c.label,
      key: c.key,
      width: c.width ?? Math.max(12, Math.min(48, c.label.length + 8)),
      style: c.type === 'money' ? { numFmt: '#,##0.00' } : {},
    }));
    sheet.getRow(1).font = { bold: true };
    for (const r of s.rows) sheet.addRow(Object.fromEntries(s.columns.map((c) => [c.key, xlsxValue(r[c.key], c.type ?? 'text')])));
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
