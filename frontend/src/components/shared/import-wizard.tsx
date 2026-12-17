'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { ArrowLeft, ArrowRight, CheckCircle2, Download, FileSpreadsheet, FileText, Loader2, UploadCloud } from 'lucide-react';
import { cn } from '@/lib/utils';
import { importService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { formatNumber } from '@/lib/format';
import { IMPORT_ROW_STATUS } from '@/lib/constants';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ImportRowStatusBadge, ImportStatusBadge } from './badges';
import type { ImportBatch, ImportMode, ImportModuleKey, ImportPreview, ImportRowStatus, ImportUpload } from '@/types/api';

type Step = 'upload' | 'mapping' | 'preview' | 'processing';
const STATUSES: ImportRowStatus[] = ['CREATED', 'UPDATED', 'SKIPPED', 'CONFLICT', 'ERROR'];
const NOT_MAPPED = '__none';
const MAX_MB = 25;
const MAX_ROWS = '30,000';

const MODULE_TITLES: Record<ImportModuleKey, string> = { main: 'Main Data', customers: 'Customers', sales: 'Sales', issues: 'Issues' };

const MODULE_NOTES: Record<ImportModuleKey, string> = {
  main: 'Each row creates or links the customer, stores the invoice as a sale and logs the issue (when Issue or CR is filled).',
  customers: 'Creates customer profiles. Existing customers (same phone or Customer ID) are skipped or updated.',
  sales: 'Each row is one invoice linked to an existing customer by Customer ID or phone.',
  issues: 'Each row is an issue linked to an existing invoice or customer.',
};

function StepIndicator({ step }: { step: Step }) {
  const steps: { key: Step; label: string }[] = [
    { key: 'upload', label: 'Upload' },
    { key: 'mapping', label: 'Map columns' },
    { key: 'preview', label: 'Preview' },
    { key: 'processing', label: 'Import' },
  ];
  const index = steps.findIndex((s) => s.key === step);
  return (
    <ol className="flex items-center gap-2 text-xs">
      {steps.map((s, i) => (
        <li key={s.key} className="flex items-center gap-2">
          <span
            className={cn(
              'flex size-5 items-center justify-center rounded-full border text-[11px] font-semibold',
              i < index && 'bg-primary border-primary text-primary-foreground',
              i === index && 'border-primary text-primary',
              i > index && 'text-muted-foreground',
            )}
          >
            {i + 1}
          </span>
          <span className={cn(i === index ? 'font-medium' : 'text-muted-foreground', 'hidden sm:inline')}>{s.label}</span>
          {i < steps.length - 1 && <span className="bg-border h-px w-6" />}
        </li>
      ))}
    </ol>
  );
}

export function ImportWizard({
  module,
  open,
  onOpenChange,
  onCompleted,
}: {
  module: ImportModuleKey;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted?: () => void;
}) {
  const queryClient = useQueryClient();
  const [step, setStep] = React.useState<Step>('upload');
  const [busy, setBusy] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const [upload, setUpload] = React.useState<ImportUpload | null>(null);
  const [mapping, setMapping] = React.useState<Record<string, number>>({});
  const [mode, setMode] = React.useState<ImportMode>('SKIP');
  const [preview, setPreview] = React.useState<ImportPreview | null>(null);
  const [filter, setFilter] = React.useState<ImportRowStatus | 'ALL'>('ALL');
  const [batchId, setBatchId] = React.useState<string | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);

  const fieldsQuery = useQuery({ queryKey: ['import-fields', module], queryFn: () => importService.fields(module).then((r) => r.data), enabled: open, staleTime: Infinity });
  const fields = fieldsQuery.data;

  const batchQuery = useQuery({
    queryKey: ['import-batch', batchId],
    queryFn: () => importService.get(batchId!).then((r) => r.data),
    enabled: Boolean(batchId),
    refetchInterval: (q) => (q.state.data?.status === 'PROCESSING' || !q.state.data ? 800 : false),
  });
  const batch: ImportBatch | undefined = batchQuery.data;
  const finished = batch && batch.status !== 'PROCESSING';

  React.useEffect(() => {
    if (finished) {
      onCompleted?.();
      void queryClient.invalidateQueries();
      const c = batch.counts;
      const msg = `Import finished: ${c.CREATED} created, ${c.UPDATED} updated, ${c.SKIPPED} skipped${c.CONFLICT + c.ERROR ? `, ${c.CONFLICT + c.ERROR} need attention` : ''}`;
      if (batch.status === 'FAILED') toast.error(batch.failureReason || 'Import failed');
      else if (c.CONFLICT + c.ERROR) toast.warning(msg);
      else toast.success(msg);
    }
  }, [finished]);

  const reset = () => {
    setStep('upload');
    setUpload(null);
    setMapping({});
    setMode('SKIP');
    setPreview(null);
    setFilter('ALL');
    setBatchId(null);
  };

  const close = (next: boolean) => {
    if (next) return onOpenChange(true);
    if (busy) return;
    // Discard an upload that was never imported.
    if (upload && !batchId) void importService.cancel(upload.batchId).catch(() => undefined);
    onOpenChange(false);
    setTimeout(reset, 200);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.(xlsx|csv)$/i.test(file.name)) return toast.error('Choose an Excel (.xlsx) or CSV (.csv) file');
    if (file.size > MAX_MB * 1024 * 1024) return toast.error(`The file is larger than ${MAX_MB} MB. Split it into smaller files.`);
    setBusy(true);
    try {
      const res = await importService.upload(module, file);
      setUpload(res.data);
      setMapping(res.data.mapping);
      setStep('mapping');
      toast.info(res.message);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const missingRequired = React.useMemo(() => {
    if (!fields) return [];
    const label = (k: string) => fields.fields.find((f) => f.key === k)?.label ?? k;
    return fields.requiredMappings
      .filter((req) => !(Array.isArray(req) ? req : [req]).some((k) => mapping[k] !== undefined))
      .map((req) => (Array.isArray(req) ? req.map(label).join(' or ') : label(req)));
  }, [fields, mapping]);

  const runPreview = async () => {
    if (!upload) return;
    setBusy(true);
    try {
      const res = await importService.preview(upload.batchId, mapping, mode);
      setPreview(res.data);
      setFilter('ALL');
      setStep('preview');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    if (!upload) return;
    setBusy(true);
    try {
      await importService.commit(upload.batchId, mapping, mode);
      setBatchId(upload.batchId);
      setStep('processing');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const setColumn = (key: string, value: string) => {
    setMapping((m) => {
      const next = { ...m };
      if (value === NOT_MAPPED) delete next[key];
      else {
        const col = Number(value);
        // A source column can feed only one field.
        for (const [k, v] of Object.entries(next)) if (v === col) delete next[k];
        next[key] = col;
      }
      return next;
    });
  };

  const requiredKeys = new Set((fields?.requiredMappings ?? []).flatMap((r) => (Array.isArray(r) ? r : [r])));
  const previewRows = preview ? (filter === 'ALL' ? preview.rows : preview.rows.filter((r) => r.status === filter)) : [];
  const importable = preview ? preview.counts.CREATED + preview.counts.UPDATED : 0;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 sm:max-w-4xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Bulk upload · {MODULE_TITLES[module]}</DialogTitle>
          <DialogDescription>{MODULE_NOTES[module]}</DialogDescription>
          <div className="pt-2">
            <StepIndicator step={step} />
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {step === 'upload' && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void handleFile(e.dataTransfer.files[0]);
                }}
                onClick={() => !busy && fileInput.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && fileInput.current?.click()}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors',
                  dragging ? 'border-primary bg-primary/5' : 'hover:border-primary/50 hover:bg-muted/40',
                )}
              >
                {busy ? <Loader2 className="text-primary size-10 animate-spin" /> : <UploadCloud className="text-primary size-10" />}
                <div>
                  <p className="font-medium">{busy ? 'Reading file…' : 'Drop your Excel or CSV file here, or click to browse'}</p>
                  <p className="text-muted-foreground mt-1 text-sm">.xlsx or .csv · up to {MAX_MB} MB and {MAX_ROWS} rows · first sheet is used · title rows above the header are detected automatically</p>
                </div>
                <input ref={fileInput} type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => void handleFile(e.target.files?.[0])} />
              </div>
              <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                <div className="text-sm">
                  <p className="font-medium">Need the right format?</p>
                  <p className="text-muted-foreground text-xs">The Excel template includes an instructions sheet and dropdowns for fixed values.</p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => importService.template(module, 'xlsx').catch((e) => toast.error(errorMessage(e)))}>
                    <FileSpreadsheet /> Excel template
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => importService.template(module, 'csv').catch((e) => toast.error(errorMessage(e)))}>
                    <FileText /> CSV template
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 'mapping' && upload && (
            <div className="space-y-4">
              <div className="bg-muted/40 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border px-3 py-2 text-sm">
                <span>
                  <span className="text-muted-foreground">File:</span> <span className="font-medium">{upload.fileName}</span>
                </span>
                <span>
                  <span className="text-muted-foreground">Header row:</span> {upload.headerRow}
                </span>
                <span>
                  <span className="text-muted-foreground">Data rows:</span> {formatNumber(upload.totalRows)}
                </span>
              </div>
              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-muted-foreground text-xs">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">CRM field</th>
                      <th className="px-3 py-2 text-left font-medium">Column in your file</th>
                      <th className="hidden px-3 py-2 text-left font-medium md:table-cell">Sample values</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(fields?.fields ?? []).map((f) => {
                      const col = mapping[f.key];
                      const samples = col === undefined ? [] : upload.sampleRows.map((r) => r[col]).filter(Boolean).slice(0, 3);
                      return (
                        <tr key={f.key} className="border-t">
                          <td className="px-3 py-2 align-top">
                            <p className="font-medium">
                              {f.label}
                              {requiredKeys.has(f.key) && <span className="text-destructive ml-0.5">*</span>}
                            </p>
                            <p className="text-muted-foreground text-xs">{f.hint}</p>
                          </td>
                          <td className="w-60 px-3 py-2 align-top">
                            <Select value={col === undefined ? NOT_MAPPED : String(col)} onValueChange={(v) => setColumn(f.key, v)}>
                              <SelectTrigger size="sm" className={cn(col === undefined && 'text-muted-foreground')}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={NOT_MAPPED}>— Not mapped —</SelectItem>
                                {upload.headers.map((h, i) => (
                                  <SelectItem key={i} value={String(i)}>
                                    {h || `Column ${i + 1}`}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="text-muted-foreground hidden max-w-64 truncate px-3 py-2 align-top text-xs md:table-cell">{samples.join(' · ') || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">When a record already exists</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      { value: 'SKIP', title: 'Skip existing (recommended)', text: 'Only new records are added. Re-uploading the same file never creates duplicates.' },
                      { value: 'UPDATE', title: 'Update existing', text: 'Matching records are updated with non-blank values from the file. Blank cells keep current values.' },
                    ] as const
                  ).map((o) => (
                    <label key={o.value} className={cn('flex cursor-pointer gap-3 rounded-lg border p-3', mode === o.value && 'border-primary bg-primary/5')}>
                      <input type="radio" name="mode" className="accent-primary mt-1" checked={mode === o.value} onChange={() => setMode(o.value)} />
                      <span>
                        <span className="block text-sm font-medium">{o.title}</span>
                        <span className="text-muted-foreground block text-xs">{o.text}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {missingRequired.length > 0 && <p className="text-destructive text-sm">Map a column for: {missingRequired.join(', ')}</p>}
            </div>
          )}

          {step === 'preview' && preview && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {STATUSES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setFilter(filter === s ? 'ALL' : s)}
                    className={cn('rounded-lg border p-3 text-left transition-colors', filter === s ? 'border-primary bg-primary/5' : 'hover:bg-muted/50')}
                  >
                    <p className="text-muted-foreground text-xs">{IMPORT_ROW_STATUS[s].previewLabel}</p>
                    <p className="text-xl font-semibold tabular">{formatNumber(preview.counts[s])}</p>
                  </button>
                ))}
              </div>
              {preview.counts.CONFLICT + preview.counts.ERROR > 0 && (
                <p className="bg-warning/15 rounded-md px-3 py-2 text-sm">
                  {formatNumber(preview.counts.CONFLICT + preview.counts.ERROR)} row(s) will not be imported. After the import you can download them with the reason, fix them and upload again.
                </p>
              )}
              <div className="max-h-80 overflow-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/80 text-muted-foreground sticky top-0 text-xs backdrop-blur">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Row</th>
                      <th className="px-3 py-2 text-left font-medium">Result</th>
                      <th className="px-3 py-2 text-left font-medium">Record</th>
                      <th className="px-3 py-2 text-left font-medium">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.slice(0, 1000).map((r) => (
                      <tr key={r.rowNumber} className="border-t align-top">
                        <td className="text-muted-foreground px-3 py-1.5 tabular">{r.rowNumber}</td>
                        <td className="px-3 py-1.5">
                          <ImportRowStatusBadge status={r.status} preview />
                        </td>
                        <td className="px-3 py-1.5 text-xs whitespace-nowrap">
                          {[r.invoice, r.customerId, r.phone, r.name].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="px-3 py-1.5 text-xs">{r.message}</td>
                      </tr>
                    ))}
                    {previewRows.length === 0 && (
                      <tr>
                        <td colSpan={4} className="text-muted-foreground px-3 py-6 text-center text-sm">
                          No rows in this category
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {previewRows.length > 1000 && <p className="text-muted-foreground text-xs">Showing the first 1,000 rows of {formatNumber(previewRows.length)}.</p>}
            </div>
          )}

          {step === 'processing' && (
            <div className="space-y-5 py-4">
              {!batch || batch.status === 'PROCESSING' ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <Loader2 className="text-primary size-5 animate-spin" />
                    <p className="font-medium">Importing… you can keep this window open to watch progress.</p>
                  </div>
                  <div className="bg-muted h-2 overflow-hidden rounded-full">
                    <div
                      className="bg-primary h-full rounded-full transition-all"
                      style={{ width: `${batch && batch.totalRows ? Math.round((batch.processedRows / batch.totalRows) * 100) : 2}%` }}
                    />
                  </div>
                  <p className="text-muted-foreground text-sm tabular">
                    {formatNumber(batch?.processedRows ?? 0)} of {formatNumber(batch?.totalRows ?? upload?.totalRows ?? 0)} rows processed
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className={cn('size-6', batch.status === 'COMPLETED' ? 'text-success' : 'text-warning')} />
                    <div>
                      <p className="font-medium">Import finished</p>
                      <ImportStatusBadge status={batch.status} />
                    </div>
                  </div>
                  {batch.failureReason && <p className="text-destructive text-sm">{batch.failureReason}</p>}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {STATUSES.map((s) => (
                      <div key={s} className="rounded-lg border p-3">
                        <p className="text-muted-foreground text-xs">{IMPORT_ROW_STATUS[s].label}</p>
                        <p className="text-xl font-semibold tabular">{formatNumber(batch.counts[s])}</p>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {batch.counts.CONFLICT + batch.counts.ERROR > 0 && (
                      <Button variant="outline" size="sm" onClick={() => importService.exportRows(batch.id, 'ERROR,CONFLICT').catch((e) => toast.error(errorMessage(e)))}>
                        <Download /> Download rows to fix
                      </Button>
                    )}
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/imports/${batch.id}`} onClick={() => close(false)}>
                        View import details
                      </Link>
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="border-t pt-4">
          {step === 'mapping' && (
            <>
              <Button variant="ghost" onClick={reset} disabled={busy}>
                <ArrowLeft /> Choose another file
              </Button>
              <Button onClick={runPreview} disabled={busy || missingRequired.length > 0}>
                {busy ? <Loader2 className="animate-spin" /> : <ArrowRight />}
                Preview import
              </Button>
            </>
          )}
          {step === 'preview' && (
            <>
              <Button variant="ghost" onClick={() => setStep('mapping')} disabled={busy}>
                <ArrowLeft /> Back to mapping
              </Button>
              <Button onClick={commit} disabled={busy || importable === 0}>
                {busy && <Loader2 className="animate-spin" />}
                {importable ? `Import ${formatNumber(importable)} row${importable === 1 ? '' : 's'}` : 'Nothing to import'}
              </Button>
            </>
          )}
          {step === 'processing' && finished && (
            <>
              <Button variant="ghost" onClick={reset}>
                Upload another file
              </Button>
              <Button onClick={() => close(false)}>Done</Button>
            </>
          )}
          {step === 'upload' && (
            <Button variant="ghost" onClick={() => close(false)} disabled={busy}>
              Cancel
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
