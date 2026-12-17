import type { ImportRowStatus, ImportStatus, IssuePriority, IssueStatus } from '@/types/api';

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || 'Centralized CRM';

type BadgeTone = 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' | 'info' | 'muted';

export const ISSUE_STATUS: Record<IssueStatus, { label: string; tone: BadgeTone }> = {
  OPEN: { label: 'Open', tone: 'warning' },
  IN_PROGRESS: { label: 'In progress', tone: 'info' },
  RESOLVED: { label: 'Resolved', tone: 'success' },
  CLOSED: { label: 'Closed', tone: 'muted' },
};

export const ISSUE_PRIORITY: Record<IssuePriority, { label: string; tone: BadgeTone }> = {
  LOW: { label: 'Low', tone: 'muted' },
  MEDIUM: { label: 'Medium', tone: 'secondary' },
  HIGH: { label: 'High', tone: 'warning' },
  URGENT: { label: 'Urgent', tone: 'destructive' },
};

export const IMPORT_ROW_STATUS: Record<ImportRowStatus, { label: string; previewLabel: string; tone: BadgeTone }> = {
  CREATED: { label: 'Created', previewLabel: 'Will create', tone: 'success' },
  UPDATED: { label: 'Updated', previewLabel: 'Will update', tone: 'info' },
  SKIPPED: { label: 'Skipped', previewLabel: 'Will skip', tone: 'muted' },
  CONFLICT: { label: 'Conflict', previewLabel: 'Conflict', tone: 'warning' },
  ERROR: { label: 'Error', previewLabel: 'Error', tone: 'destructive' },
};

export const IMPORT_STATUS: Record<ImportStatus, { label: string; tone: BadgeTone }> = {
  DRAFT: { label: 'Draft', tone: 'muted' },
  PROCESSING: { label: 'Processing', tone: 'info' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  COMPLETED_WITH_ERRORS: { label: 'Completed with issues', tone: 'warning' },
  FAILED: { label: 'Failed', tone: 'destructive' },
};

export const PAGE_SIZES = [10, 25, 50, 100, 200, 500];
