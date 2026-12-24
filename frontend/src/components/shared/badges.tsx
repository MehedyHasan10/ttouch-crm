import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { IMPORT_ROW_STATUS, IMPORT_STATUS, ISSUE_PRIORITY, ISSUE_STATUS } from '@/lib/constants';
import type { ImportRowStatus, ImportStatus, IsdOsd, IssuePriority, IssueStatus } from '@/types/api';

export function IssueStatusBadge({ status }: { status: IssueStatus | null | undefined }) {
  if (!status) return null;
  const s = ISSUE_STATUS[status];
  return <Badge variant={s.tone}>{s.label}</Badge>;
}

export function PriorityBadge({ priority }: { priority: IssuePriority }) {
  const p = ISSUE_PRIORITY[priority];
  return <Badge variant={p.tone}>{p.label}</Badge>;
}

export function IsdOsdBadge({ value }: { value: IsdOsd | null | undefined }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  return <Badge variant={value === 'ISD' ? 'info' : 'secondary'}>{value}</Badge>;
}

const RISKY = /risk|fraud|block|black|high|bad|return|fake/i;
const MODERATE = /medium|moderate|caution|warn/i;
const SAFE = /safe|low|ok|good|clear|verified|trusted/i;

/** Risk Check is free text (or a Delivery Lens level: HIGH / MEDIUM / LOW); common keywords get a colour hint. */
export function RiskBadge({ value, className, interactive = false }: { value: string; className?: string; interactive?: boolean }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  const tone = RISKY.test(value) ? 'destructive' : MODERATE.test(value) ? 'warning' : SAFE.test(value) ? 'success' : 'outline';
  return (
    <Badge variant={tone} className={cn(interactive && 'cursor-pointer underline-offset-2 hover:underline', className)}>
      {value}
    </Badge>
  );
}

/** Agent is free text; "Cancelled" (as used in the legacy sheet) is highlighted in red. */
export function AgentBadge({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  if (/cancel/i.test(value)) return <Badge variant="destructive">{value}</Badge>;
  return <span className="font-medium">{value}</span>;
}

export function ImportRowStatusBadge({ status, preview = false }: { status: ImportRowStatus; preview?: boolean }) {
  const s = IMPORT_ROW_STATUS[status];
  return <Badge variant={s.tone}>{preview ? s.previewLabel : s.label}</Badge>;
}

export function ImportStatusBadge({ status }: { status: ImportStatus }) {
  const s = IMPORT_STATUS[status];
  return <Badge variant={s.tone}>{s.label}</Badge>;
}
