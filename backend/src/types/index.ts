export interface AuthUser {
  id: string;
  name: string;
  email: string;
  username: string | null;
  roleId: string;
  roleName: string;
  permissions: string[];
  sessionId: string;
}

/** Who performed an action, recorded on audit log entries. */
export interface ActorContext {
  userId: string | null;
  ip: string;
  userAgent: string;
  permissions: string[];
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export type ImportModuleKey = 'main' | 'customers' | 'sales' | 'issues';
