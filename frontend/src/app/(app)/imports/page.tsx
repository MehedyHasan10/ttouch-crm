'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { CircleHelp, FileSpreadsheet, FileText, Upload } from 'lucide-react';
import { importService } from '@/services/modules';
import { errorMessage, type QueryParams } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { useTableState } from '@/hooks/use-table-state';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/data-table/data-table';
import { PageHeader } from '@/components/shared/page-header';
import { ImportWizard } from '@/components/shared/import-wizard';
import { ResetFiltersButton, SelectFilter } from '@/components/shared/filters';
import { NoAccess } from '@/components/admin/no-access';
import { HISTORY_STATUS_OPTIONS, IMPORT_MODULES } from '@/components/imports/import-meta';
import { importHistoryColumns } from '@/components/imports/import-history-columns';
import type { ExportFormat } from '@/services/modules';
import type { ImportBatch, ImportModuleKey } from '@/types/api';

const HOW_IT_WORKS: { title: string; text: string }[] = [
  { title: 'Skip vs Update', text: 'Skip mode only adds new records. Update mode also fills matching records with the non-blank values from your file — blank cells never erase data.' },
  { title: 'Re-uploading is safe', text: 'In Skip mode the same file can be uploaded again without creating duplicates; rows already imported are skipped.' },
  { title: 'Conflicts are never auto-merged', text: 'When a row points to two different customers (e.g. the Customer ID and phone disagree) it is set aside as a conflict for you to review.' },
  { title: 'Phones are normalized', text: '017…, +88017… and 88017… are treated as the same number when matching customers.' },
  { title: 'Flexible files', text: 'Title rows above the header are detected automatically and common column names are mapped for you.' },
  { title: 'Limits', text: '.xlsx or .csv, up to 25 MB and 30,000 rows per file. Large files are saved in the background — you can follow the progress here.' },
];

export default function ImportsPage() {
  const { can } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const modules = IMPORT_MODULES.filter((m) => can(m.permission));
  const allowed = can('imports.view') || modules.length > 0;
  const table = useTableState({ id: 'import-history', defaultPageSize: 10 });
  const [moduleFilter, setModuleFilter] = React.useState<string | undefined>();
  const [statusFilter, setStatusFilter] = React.useState<string | undefined>();
  const [wizardModule, setWizardModule] = React.useState<ImportModuleKey>('main');
  const [wizardOpen, setWizardOpen] = React.useState(false);

  const params: QueryParams = { module: moduleFilter, status: statusFilter };
  const listQuery = useQuery({
    queryKey: ['imports', table.query.page, table.query.pageSize, params],
    queryFn: () => importService.list({ ...params, page: table.query.page, pageSize: table.query.pageSize }),
    placeholderData: keepPreviousData,
    enabled: allowed,
    // Keep progress fresh while any listed import is still running.
    refetchInterval: (q) => (q.state.data?.data.some((b) => b.status === 'PROCESSING') ? 3000 : false),
  });

  const columns = React.useMemo(() => importHistoryColumns(), []);

  if (!allowed) return <NoAccess title="Bulk Upload" permission="imports.view" />;

  const downloadTemplate = (module: ImportModuleKey, format: ExportFormat) => importService.template(module, format).catch((e) => toast.error(errorMessage(e)));
  const anyFilter = Boolean(moduleFilter || statusFilter);

  return (
    <>
      <PageHeader
        title="Bulk Upload"
        description="Import Excel or CSV files into the CRM. Every upload is previewed before anything is saved, and its results are kept below."
      />

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="grid gap-4 sm:grid-cols-2 xl:col-span-2">
          {modules.length === 0 && (
            <Card className="sm:col-span-2">
              <CardContent className="text-muted-foreground text-sm">Your role can view import history but not upload files.</CardContent>
            </Card>
          )}
          {modules.map((m) => (
            <Card key={m.key} className="gap-4">
              <CardHeader>
                <CardTitle className="flex items-center gap-2.5">
                  <span className="bg-primary/10 text-primary flex size-8 items-center justify-center rounded-lg">
                    <m.icon className="size-4" />
                  </span>
                  {m.title}
                </CardTitle>
                <CardDescription>{m.description}</CardDescription>
              </CardHeader>
              <CardFooter className="mt-auto flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    setWizardModule(m.key);
                    setWizardOpen(true);
                  }}
                >
                  <Upload /> Upload file
                </Button>
                <Button variant="outline" size="sm" onClick={() => void downloadTemplate(m.key, 'xlsx')}>
                  <FileSpreadsheet /> Excel template
                </Button>
                <Button variant="outline" size="sm" onClick={() => void downloadTemplate(m.key, 'csv')}>
                  <FileText /> CSV template
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>

        <Card className="bg-muted/30 gap-3">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CircleHelp className="text-muted-foreground size-4" /> How it works
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2.5 text-sm">
              {HOW_IT_WORKS.map((item) => (
                <li key={item.title}>
                  <p className="font-medium">{item.title}</p>
                  <p className="text-muted-foreground text-xs leading-relaxed">{item.text}</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Import history</h2>
          <p className="text-muted-foreground text-sm">
            {can('imports.view') ? 'All uploads by every user.' : 'Your uploads.'} Open an import to see each row&apos;s result and download rows that need fixing.
          </p>
        </div>
      </div>

      <DataTable<ImportBatch>
        id="import-history"
        columns={columns}
        data={listQuery.data?.data}
        meta={listQuery.data?.meta}
        state={table}
        isLoading={listQuery.isLoading}
        isFetching={listQuery.isFetching}
        enableSelection={false}
        defaultPinned={['fileName']}
        onRowDoubleClick={(b) => router.push(`/imports/${b.id}`)}
        emptyMessage={anyFilter ? 'No imports match the current filters' : 'No imports yet. Upload a file above to get started.'}
        toolbar={
          <>
            <SelectFilter
              label="Module"
              value={moduleFilter}
              onChange={(v) => {
                setModuleFilter(v);
                table.setPage(1);
              }}
              options={IMPORT_MODULES.map((m) => ({ label: m.title, value: m.key }))}
            />
            <SelectFilter
              label="Status"
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v);
                table.setPage(1);
              }}
              options={HISTORY_STATUS_OPTIONS}
            />
            <ResetFiltersButton
              visible={anyFilter}
              onClick={() => {
                setModuleFilter(undefined);
                setStatusFilter(undefined);
                table.setPage(1);
              }}
            />
          </>
        }
      />

      <ImportWizard
        module={wizardModule}
        open={wizardOpen}
        onOpenChange={(o) => {
          setWizardOpen(o);
          // A committed import appears in the history straight away, even before it finishes.
          if (!o) void queryClient.invalidateQueries({ queryKey: ['imports'] });
        }}
        onCompleted={() => void queryClient.invalidateQueries({ queryKey: ['imports'] })}
      />
    </>
  );
}
