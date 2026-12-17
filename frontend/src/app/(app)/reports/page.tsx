'use client';

import * as React from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { reportService, type ExportFormat } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { formatCurrency, formatDate, formatNumber, isoDaysAgo, todayIso } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageHeader } from '@/components/shared/page-header';
import { StatCard } from '@/components/shared/stat-card';
import { DateRangeFilter, type DateRange } from '@/components/shared/filters';
import { NoAccess } from '@/components/admin/no-access';
import { REPORT_GROUPS, REPORTS, type Bucket } from '@/components/reports/report-meta';
import { ReportChart } from '@/components/reports/report-chart';
import { ReportTable } from '@/components/reports/report-table';
import type { Report, ReportType } from '@/types/api';

type GroupBy = 'auto' | Bucket;

const defaultRange = (): DateRange => ({ from: isoDaysAgo(29), to: todayIso() });

const num = (v: string | number | undefined) => Number(v ?? 0) || 0;

/** Headline figures for the report, taken from its totals. */
function headlineFigures(report: Report): { label: string; value: string; hint?: string }[] {
  const t = report.totals ?? {};
  switch (report.type) {
    case 'sales-by-period':
    case 'sales-by-district':
    case 'sales-by-division':
    case 'sales-by-zone': {
      const orders = num(t.orders);
      const revenue = num(t.revenue);
      return [
        { label: 'Orders', value: formatNumber(orders), hint: `${formatNumber(t.quantity)} items` },
        { label: 'Order value', value: formatCurrency(revenue) },
        { label: 'COD', value: formatCurrency(t.cod), hint: `Discount ${formatCurrency(t.discount)}` },
        { label: 'Average order value', value: formatCurrency(orders ? revenue / orders : 0) },
      ];
    }
    case 'top-customers': {
      const revenue = report.rows.reduce((s, r) => s + num(r.revenue), 0);
      const top = report.rows[0];
      return [
        { label: 'Customers ranked', value: formatNumber(report.rows.length), hint: report.rows.length >= 100 ? 'Top 100 shown' : undefined },
        { label: 'Their order value', value: formatCurrency(revenue) },
        { label: 'Top customer', value: top ? String(top.name || top.customerId) : '—', hint: top ? formatCurrency(top.revenue) : undefined },
      ];
    }
    case 'customer-growth': {
      const created = num(t.created);
      const last = report.rows[report.rows.length - 1];
      const total = num(last?.total);
      const before = total - created;
      return [
        { label: 'New customers', value: formatNumber(created) },
        { label: 'Total customers', value: formatNumber(total), hint: `at ${formatDate(report.range.to)}` },
        { label: 'Growth', value: before > 0 ? `${((created / before) * 100).toFixed(1)}%` : created ? 'New' : '0%', hint: 'vs. customers before the period' },
      ];
    }
    case 'issues-by-status': {
      const open = report.rows.filter((r) => r.label === 'OPEN' || r.label === 'IN_PROGRESS').reduce((s, r) => s + num(r.total), 0);
      return [
        { label: 'Issues logged', value: formatNumber(t.total) },
        { label: 'Still open', value: formatNumber(open), hint: 'Open or in progress' },
        { label: 'Urgent', value: formatNumber(t.URGENT) },
        { label: 'High priority', value: formatNumber(t.HIGH) },
      ];
    }
    case 'issues-by-period': {
      const total = num(t.total);
      return [
        { label: 'Issues logged', value: formatNumber(total) },
        { label: 'Open / in progress', value: formatNumber(t.open) },
        { label: 'Resolved / closed', value: formatNumber(t.resolved), hint: total ? `${Math.round((num(t.resolved) / total) * 100)}% of logged` : undefined },
      ];
    }
    default:
      return [];
  }
}

export default function ReportsPage() {
  const { can } = useAuth();
  const allowed = can('reports.view');
  const [type, setType] = React.useState<ReportType>('sales-by-period');
  const [range, setRange] = React.useState<DateRange>(defaultRange);
  const [groupBy, setGroupBy] = React.useState<GroupBy>('auto');
  const [exporting, setExporting] = React.useState<ExportFormat | null>(null);
  const meta = REPORTS.find((r) => r.type === type)!;

  const query = {
    dateFrom: range.from,
    dateTo: range.to,
    groupBy: meta.period && groupBy !== 'auto' ? groupBy : undefined,
  };

  const reportQuery = useQuery({
    queryKey: ['report', type, query],
    queryFn: () => reportService.get(type, query).then((r) => r.data),
    enabled: allowed,
    placeholderData: keepPreviousData,
  });

  if (!allowed) return <NoAccess title="Reports & Analytics" permission="reports.view" />;

  // Placeholder data from another report type must not be drawn with this type's chart.
  const report = reportQuery.data?.type === type ? reportQuery.data : undefined;
  const stale = reportQuery.isFetching && reportQuery.isPlaceholderData;
  const figures = report ? headlineFigures(report) : [];

  const runExport = async (format: ExportFormat) => {
    setExporting(format);
    const id = toast.loading('Preparing export…');
    try {
      await reportService.export(type, { ...query, format });
      toast.update(id, { render: 'Report downloaded', type: 'success', isLoading: false, autoClose: 3000 });
    } catch (e) {
      toast.update(id, { render: errorMessage(e), type: 'error', isLoading: false, autoClose: 5000 });
    } finally {
      setExporting(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Reports & Analytics"
        description="Sales, customer and issue reports for any date range. Every chart has the full figures in the table below it."
        actions={
          can('reports.export') && (
            <>
              <Button variant="outline" size="sm" onClick={() => void runExport('xlsx')} disabled={Boolean(exporting) || !report}>
                {exporting === 'xlsx' ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />}
                Excel
              </Button>
              <Button variant="outline" size="sm" onClick={() => void runExport('csv')} disabled={Boolean(exporting) || !report}>
                {exporting === 'csv' ? <Loader2 className="animate-spin" /> : <FileText />}
                CSV
              </Button>
            </>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Select value={type} onValueChange={(v) => setType(v as ReportType)}>
          <SelectTrigger size="sm" className="w-56" aria-label="Report">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REPORT_GROUPS.map((g) => (
              <SelectGroup key={g}>
                <SelectLabel>{g}</SelectLabel>
                {REPORTS.filter((r) => r.group === g).map((r) => (
                  <SelectItem key={r.type} value={r.type}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
        <DateRangeFilter value={range} onChange={(r) => setRange(r.from || r.to ? r : defaultRange())} label="Last 30 days" />
        {meta.period && (
          <Select value={groupBy} onValueChange={(v) => setGroupBy(v as GroupBy)}>
            <SelectTrigger size="sm" className="w-auto min-w-36 gap-1.5" aria-label="Group by">
              <span className="text-muted-foreground">Group by:</span>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Auto</SelectItem>
              <SelectItem value="day">Day</SelectItem>
              <SelectItem value="week">Week</SelectItem>
              <SelectItem value="month">Month</SelectItem>
            </SelectContent>
          </Select>
        )}
        {report && (
          <p className="text-muted-foreground ml-auto text-sm">
            {formatDate(report.range.from)} – {formatDate(report.range.to)}
            {meta.period && <> · by {report.range.bucket}</>}
          </p>
        )}
      </div>

      <div className={cn('flex flex-col gap-4 transition-opacity', stale && 'opacity-60')}>
        {figures.length > 0 ? (
          <div className={cn('grid grid-cols-2 gap-3', figures.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
            {figures.map((f) => (
              <StatCard key={f.label} label={f.label} value={<span className="block truncate">{f.value}</span>} hint={f.hint} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <StatCard key={i} label=" " value="" loading />
            ))}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>{report?.title ?? meta.label}</CardTitle>
            <CardDescription>{meta.description}</CardDescription>
          </CardHeader>
          <CardContent>{report ? <ReportChart key={type} report={report} /> : <Skeleton className="h-72 w-full" />}</CardContent>
        </Card>

        <Card className="gap-3">
          <CardHeader>
            <CardTitle className="text-base">Table</CardTitle>
            <CardDescription>
              {report ? `${formatNumber(report.rows.length)} row${report.rows.length === 1 ? '' : 's'}` : 'Loading…'}
              {report?.totals ? ' · totals in the last row' : ''}
            </CardDescription>
          </CardHeader>
          <CardContent>{report ? <ReportTable report={report} /> : <Skeleton className="h-48 w-full" />}</CardContent>
        </Card>
      </div>
    </>
  );
}
