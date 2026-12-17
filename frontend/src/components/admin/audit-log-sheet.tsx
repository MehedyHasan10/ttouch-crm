'use client';

import Link from 'next/link';
import { ArrowRight, UserRound } from 'lucide-react';
import { formatDateTime, formatRelative } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { DetailList } from '@/components/shared/form-field';
import { ActionBadge, entityLabel } from './audit-columns';
import type { AuditLog } from '@/types/api';

type FieldChange = { field: string; from: unknown; to: unknown };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Recognises {field: {from, to}} and {before: {...}, after: {...}}; anything else is shown as JSON. */
function fieldChanges(changes: Record<string, unknown>): FieldChange[] | null {
  const entries = Object.entries(changes);
  if (entries.length && entries.every(([, v]) => isObject(v) && 'from' in v && 'to' in v)) {
    return entries.map(([field, v]) => ({ field, from: (v as { from: unknown }).from, to: (v as { to: unknown }).to }));
  }
  if (isObject(changes.before) && isObject(changes.after) && entries.length === 2) {
    const before = changes.before;
    const after = changes.after;
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
      .map((field) => ({ field, from: before[field], to: after[field] }));
  }
  return null;
}

function fieldLabel(field: string): string {
  const s = field.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/Id\b/, 'ID');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function Value({ value }: { value: unknown }) {
  if (value === null || value === undefined || value === '') return <span className="text-muted-foreground italic">empty</span>;
  if (typeof value === 'boolean') return <>{value ? 'Yes' : 'No'}</>;
  if (Array.isArray(value)) return <>{value.length ? value.map(String).join(', ') : <span className="text-muted-foreground italic">none</span>}</>;
  if (isObject(value)) return <code className="text-xs">{JSON.stringify(value)}</code>;
  return <>{String(value)}</>;
}

function Changes({ changes }: { changes: Record<string, unknown> }) {
  const diff = fieldChanges(changes);
  if (diff && diff.length === 0) return <p className="text-muted-foreground text-sm">No field values changed.</p>;
  if (diff) {
    return (
      <div className="overflow-hidden rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-muted-foreground text-xs">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Field</th>
              <th className="px-3 py-2 text-left font-medium">Change</th>
            </tr>
          </thead>
          <tbody>
            {diff.map((c) => (
              <tr key={c.field} className="border-t align-top">
                <td className="text-muted-foreground w-32 px-3 py-2 text-xs font-medium">{fieldLabel(c.field)}</td>
                <td className="px-3 py-2 break-words">
                  <span className="text-destructive/90 line-through decoration-1">
                    <Value value={c.from} />
                  </span>
                  <ArrowRight className="text-muted-foreground mx-1.5 inline size-3.5" />
                  <span className="text-success font-medium">
                    <Value value={c.to} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return <pre className="bg-muted/50 scrollbar-thin max-h-80 overflow-auto rounded-lg border p-3 font-mono text-xs leading-relaxed">{JSON.stringify(changes, null, 2)}</pre>;
}

export function AuditLogSheet({ log, onOpenChange }: { log: AuditLog | null; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={Boolean(log)} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
        {log && (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2">
                <ActionBadge action={log.action} /> {entityLabel(log.entity)}
              </SheetTitle>
              <SheetDescription>{log.summary}</SheetDescription>
            </SheetHeader>
            <div className="space-y-5 p-5">
              <DetailList
                items={[
                  { label: 'When', value: `${formatDateTime(log.createdAt)} (${formatRelative(log.createdAt)})`, wide: true },
                  {
                    label: 'User',
                    value: log.user ? (
                      <>
                        {log.user.name} <span className="text-muted-foreground">· {log.user.email}</span>
                      </>
                    ) : (
                      'System'
                    ),
                    wide: true,
                  },
                  { label: 'Entity', value: entityLabel(log.entity) },
                  { label: 'Entity ID', value: log.entityId ? <span className="font-mono text-xs">{log.entityId}</span> : '' },
                  { label: 'IP address', value: log.ip ? <span className="font-mono text-xs">{log.ip}</span> : '' },
                  { label: 'Log ID', value: <span className="font-mono text-xs">{log.id}</span> },
                  { label: 'User agent', value: log.userAgent ? <span className="text-xs">{log.userAgent}</span> : '', wide: true },
                ]}
              />
              <Separator />
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">Changes</h3>
                {log.changes && Object.keys(log.changes).length ? (
                  <Changes changes={log.changes} />
                ) : (
                  <p className="text-muted-foreground text-sm">No field-level details were recorded for this activity.</p>
                )}
              </section>
            </div>
            {log.customerId && (
              <SheetFooter className="flex-row justify-end border-t">
                <Button variant="outline" asChild>
                  <Link href={`/customers/${log.customerId}`}>
                    <UserRound /> Customer profile
                  </Link>
                </Button>
              </SheetFooter>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
