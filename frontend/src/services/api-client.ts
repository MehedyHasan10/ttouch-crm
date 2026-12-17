import type { FieldError } from '@/types/api';

export const API_BASE = '/api/v1';

/** Error thrown for non-2xx responses, carrying the server's message, code and field errors. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get fieldErrors(): FieldError[] {
    return Array.isArray(this.details) ? (this.details as FieldError[]).filter((d) => d && typeof d.field === 'string') : [];
  }
}

export type QueryValue = string | number | boolean | null | undefined | (string | number)[];
export type QueryParams = Record<string, QueryValue>;

/** Builds a query string, dropping empty values and joining arrays with commas. */
export function toQueryString(params?: QueryParams): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length) search.set(key, value.join(','));
    } else {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

let refreshing: Promise<boolean> | null = null;

/** Exchanges the refresh cookie for new tokens. Concurrent callers share one request. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'same-origin' })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      setTimeout(() => {
        refreshing = null;
      }, 0);
    });
  return refreshing;
}

export const SESSION_EXPIRED_EVENT = 'crm:session-expired';

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  query?: QueryParams;
  /** Internal: prevents infinite refresh loops. */
  retried?: boolean;
}

async function parseError(res: Response): Promise<ApiError> {
  let body: { message?: string; code?: string; details?: unknown } = {};
  try {
    body = await res.json();
  } catch {
    /* non-JSON error */
  }
  const fallback = res.status === 413 ? 'The file or request is too large' : res.status >= 500 ? 'The server is unavailable. Please try again.' : `Request failed (${res.status})`;
  return new ApiError(res.status, body.message || fallback, body.code, body.details);
}

async function rawRequest(path: string, options: RequestOptions = {}): Promise<Response> {
  const { body, query, retried, headers, ...init } = options;
  const h = new Headers(headers);
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    h.set('Content-Type', 'application/json');
    payload = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}${toQueryString(query)}`, { ...init, headers: h, body: payload, credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and that the API is running.', 'NETWORK_ERROR');
  }
  const isAuthCall = path.startsWith('/auth/login') || path.startsWith('/auth/refresh');
  if (res.status === 401 && !retried && !isAuthCall) {
    const ok = await refreshSession();
    // Even if this tab's refresh lost a race, another tab may have refreshed the shared cookie.
    const retry = await rawRequest(path, { ...options, retried: true });
    if (retry.status === 401 && !ok && typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    return retry;
  }
  return res;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await rawRequest(path, options);
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string, query?: QueryParams) => apiRequest<T>(path, { method: 'GET', query }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: 'DELETE' }),
};

function fileNameFrom(res: Response, fallback: string): string {
  const header = res.headers.get('content-disposition') ?? '';
  const match = header.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  return match ? decodeURIComponent(match[1]) : fallback;
}

/** Downloads a file from the API (GET or POST) and saves it in the browser. */
export async function downloadFile(path: string, opts: { method?: 'GET' | 'POST'; body?: unknown; query?: QueryParams; fallbackName?: string } = {}) {
  const res = await rawRequest(path, { method: opts.method ?? 'GET', body: opts.body, query: opts.query });
  if (!res.ok) throw await parseError(res);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileNameFrom(res, opts.fallbackName ?? 'download');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong';
}
