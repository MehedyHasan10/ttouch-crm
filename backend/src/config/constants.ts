export const COOKIE_NAMES = {
  access: 'crm_at',
  refresh: 'crm_rt',
} as const;

export const SETTING_KEYS = {
  organizationName: 'organization.name',
  customerIdPrefix: 'customerId.prefix',
  customerIdStart: 'customerId.start',
} as const;

export const DEFAULT_SETTINGS = {
  organizationName: 'Centralized CRM',
  customerIdPrefix: 'CID',
  customerIdStart: 100001,
};

export const PAGE_SIZE_MAX = 500;
export const PAGE_SIZE_DEFAULT = 25;

export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_LOCK_MINUTES = 15;

/** Issue statuses that count as "open" for dashboards and customer summaries. */
export const OPEN_ISSUE_STATUSES = ['OPEN', 'IN_PROGRESS'] as const;
