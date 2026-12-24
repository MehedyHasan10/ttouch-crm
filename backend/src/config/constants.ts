export const COOKIE_NAMES = {
  access: 'crm_at',
  refresh: 'crm_rt',
} as const;

export const SETTING_KEYS = {
  organizationName: 'organization.name',
  customerIdPrefix: 'customerId.prefix',
  customerIdStart: 'customerId.start',
} as const;

/** Delivery Lens connection. The token is stored encrypted (see utils/secret-box). */
export const DELIVERY_LENS_KEYS = {
  url: 'deliveryLens.url',
  token: 'deliveryLens.token',
} as const;

export const DELIVERY_LENS_DEFAULTS = {
  url: 'https://deliverylensbd.com/api/search/api',
};

/**
 * WhatsApp messaging. Two providers share these settings:
 *  - "link"  — the browser opens wa.me with the message pre-filled; nothing is sent by the server.
 *  - "cloud" — the server posts to the WhatsApp Cloud API; the access token is stored encrypted.
 * Templates live in one JSON setting (see WHATSAPP_DEFAULTS.templates for the shape).
 */
export const WHATSAPP_KEYS = {
  enabled: 'whatsapp.enabled',
  provider: 'whatsapp.provider',
  countryCode: 'whatsapp.countryCode',
  templates: 'whatsapp.templates',
  phoneNumberId: 'whatsapp.phoneNumberId',
  accessToken: 'whatsapp.accessToken',
  apiVersion: 'whatsapp.apiVersion',
} as const;

/** Placeholders a template body may use, with the label shown in Settings. */
export const WHATSAPP_VARIABLES = [
  { key: 'name', label: 'Customer name' },
  { key: 'customerId', label: 'Customer ID' },
  { key: 'phone', label: 'Phone number' },
  { key: 'address', label: 'Address' },
  { key: 'district', label: 'District' },
  { key: 'totalOrders', label: 'Total orders' },
  { key: 'totalPaid', label: 'Total paid' },
  { key: 'lastOrderDate', label: 'Last order date' },
  { key: 'organization', label: 'Organization name' },
] as const;

export const WHATSAPP_DEFAULTS = {
  enabled: false,
  provider: 'link' as 'link' | 'cloud',
  countryCode: '880',
  apiVersion: 'v21.0',
  templates: [
    {
      id: 'order-follow-up',
      name: 'Order follow-up',
      body: 'Assalamu Alaikum {{name}},\n\nThank you for shopping with {{organization}}. We would love to know how you liked your recent order.\n\nIf anything was not right, just reply to this message and we will sort it out.',
      metaName: '',
      isDefault: true,
    },
    {
      id: 'payment-reminder',
      name: 'Payment reminder',
      body: 'Assalamu Alaikum {{name}},\n\nThis is a gentle reminder from {{organization}} about the pending amount on your order ({{customerId}}).\n\nPlease let us know if you need any help completing the payment.',
      metaName: '',
      isDefault: false,
    },
    {
      id: 'delivery-confirmation',
      name: 'Delivery confirmation',
      body: 'Assalamu Alaikum {{name}},\n\nYour order from {{organization}} is on the way to:\n{{address}}\n\nPlease keep your phone ({{phone}}) available so our delivery partner can reach you.',
      metaName: '',
      isDefault: false,
    },
    {
      id: 'win-back-offer',
      name: 'Win-back offer',
      body: 'Assalamu Alaikum {{name}},\n\nYou are one of our most valued customers at {{organization}}, and we have not seen you since {{lastOrderDate}}.\n\nHere is a special discount on your next order. Reply to this message to claim it.',
      metaName: '',
      isDefault: false,
    },
  ],
};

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
