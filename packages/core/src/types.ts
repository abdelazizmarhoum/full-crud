import type { CrudError, CrudErrorBody } from './errors.js';
import type { ResourceSchemas } from './validation.js';

export type CrudOperation =
  | 'list'
  | 'get'
  | 'create'
  | 'update'
  | 'patch'
  | 'delete'
  | 'restore'
  | 'bulkCreate'
  | 'bulkDelete';

export const ALL_OPERATIONS: readonly CrudOperation[] = [
  'list',
  'get',
  'create',
  'update',
  'patch',
  'delete',
] as const;

export const EXTENDED_OPERATIONS: readonly CrudOperation[] = [
  ...ALL_OPERATIONS,
  'restore',
  'bulkCreate',
  'bulkDelete',
] as const;

export type QueryMode = 'strict' | 'strip';
export type PaginationMode = 'offset' | 'cursor' | 'both';

export type FilterOperator =
  | 'eq'
  | 'ne'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'in'
  | 'nin'
  | 'contains'
  | 'startsWith'
  | 'endsWith'
  | 'isNull';

export interface FilterCondition {
  field: string;
  op: FilterOperator;
  value: unknown;
}

export interface FilterAST {
  conditions: FilterCondition[];
  search?: {
    term: string;
    fields: string[];
  };
}

export interface SortField {
  field: string;
  dir: 'asc' | 'desc';
}

export interface CompiledQuery {
  filter: FilterAST;
  sort: SortField[];
  select?: string[];
  include?: string[];
  pagination: {
    page: number;
    limit: number;
    skip: number;
    cursor?: string;
  };
}

export interface ReadOptions {
  select?: string[];
  include?: string[];
}

export interface FindManyResult<T> {
  items: T[];
  total?: number;
  nextCursor?: string | null;
}

export interface CrudAdapter<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
> {
  readonly name: string;

  findMany(query: CompiledQuery): Promise<FindManyResult<T>>;
  findById(id: ID, options?: ReadOptions): Promise<T | null>;
  create(data: Partial<T>): Promise<T>;
  update(id: ID, data: Partial<T>): Promise<T | null>;
  delete(id: ID): Promise<T | null>;
  count(filter: FilterAST): Promise<number>;

  // Optional extended capabilities
  createMany?(data: Partial<T>[]): Promise<T[]>;
  deleteMany?(filter: FilterAST): Promise<number>;
  softDelete?(id: ID, field: string): Promise<T | null>;
  restore?(id: ID, field: string): Promise<T | null>;

  // Maps ORM/DB-specific errors into standardized CrudError instances
  mapError?(error: unknown): CrudError | null;
}

export interface PaginationOptions {
  mode?: PaginationMode;
  defaultLimit?: number;
  maxLimit?: number;
}

export interface ResolvedPaginationOptions {
  mode: PaginationMode;
  defaultLimit: number;
  maxLimit: number;
}

export interface SoftDeleteOptions {
  enabled: boolean;
  field?: string;
}

export interface ResolvedSoftDeleteOptions {
  enabled: boolean;
  field: string;
}

export interface BulkOptions {
  maxBulkSize?: number;
}

export interface ResolvedBulkOptions {
  maxBulkSize: number;
}

export interface OffsetPaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface CursorPaginationMeta {
  limit: number;
  nextCursor: string | null;
  hasNext: boolean;
}

export type PaginationMeta = OffsetPaginationMeta | CursorPaginationMeta;

export interface CrudContext<TUser = unknown> {
  operation: CrudOperation;
  params?: Record<string, string>;
  query?: Record<string, unknown>;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  user?: TUser;
  raw?: {
    req?: unknown;
    res?: unknown;
  };
}

export type PartialCrudContext<TUser = unknown> = Omit<CrudContext<TUser>, 'operation'>;

export interface CrudSuccessBody<T = unknown> {
  success: true;
  data: T;
  count?: number;
  pagination?: PaginationMeta;
  message?: string;
}

export interface CrudFailureBody {
  success: false;
  error: CrudErrorBody;
}

export interface CrudResponse<T = unknown> {
  status: number;
  body: CrudSuccessBody<T> | CrudFailureBody;
  headers?: Record<string, string>;
}

export type MaybePromise<T> = T | Promise<T>;

export interface ResourcePolicies<TUser = unknown> {
  /**
   * Return `false` or throw a CrudError (e.g. ForbiddenError / UnauthorizedError) to deny access.
   */
  authorize?: (
    operation: CrudOperation,
    ctx: CrudContext<TUser>,
  ) => MaybePromise<boolean | void>;
  /**
   * Row-level tenant/owner scope injected into all reads, updates, deletes, and creates.
   * Return a plain `{ field: value }` map (e.g. `{ orgId: ctx.user.orgId }`).
   */
  scope?: (
    operation: CrudOperation,
    ctx: CrudContext<TUser>,
  ) => MaybePromise<Record<string, unknown> | undefined | void>;
}

export interface ResourceHooks<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
  TUser = unknown,
> {
  beforeList?: (query: CompiledQuery, ctx: CrudContext<TUser>) => MaybePromise<CompiledQuery | void>;
  afterList?: (
    result: { items: T[]; pagination: PaginationMeta },
    ctx: CrudContext<TUser>,
  ) => MaybePromise<void>;
  beforeGet?: (id: ID, ctx: CrudContext<TUser>) => MaybePromise<ID | void>;
  afterGet?: (record: T, ctx: CrudContext<TUser>) => MaybePromise<void>;
  beforeCreate?: (data: Partial<T>, ctx: CrudContext<TUser>) => MaybePromise<Partial<T> | void>;
  afterCreate?: (record: T, ctx: CrudContext<TUser>) => MaybePromise<void>;
  beforeUpdate?: (
    id: ID,
    data: Partial<T>,
    ctx: CrudContext<TUser>,
  ) => MaybePromise<Partial<T> | void>;
  afterUpdate?: (record: T, ctx: CrudContext<TUser>) => MaybePromise<void>;
  beforePatch?: (
    id: ID,
    data: Partial<T>,
    ctx: CrudContext<TUser>,
  ) => MaybePromise<Partial<T> | void>;
  afterPatch?: (record: T, ctx: CrudContext<TUser>) => MaybePromise<void>;
  beforeDelete?: (id: ID, ctx: CrudContext<TUser>) => MaybePromise<void>;
  afterDelete?: (record: T, ctx: CrudContext<TUser>) => MaybePromise<void>;
}

export interface ResourceConfig<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
  TUser = unknown,
> {
  name: string;
  adapter: CrudAdapter<T, ID>;
  idField?: string;
  operations?: CrudOperation[];
  pagination?: PaginationOptions;
  softDelete?: SoftDeleteOptions;
  bulk?: BulkOptions;
  defaultSort?: SortField[];
  filterableFields?: string[];
  sortableFields?: string[];
  selectableFields?: string[];
  searchableFields?: string[];
  includableRelations?: string[];
  hiddenFields?: string[];
  queryMode?: QueryMode;
  schemas?: ResourceSchemas<T>;
  policies?: ResourcePolicies<TUser>;
  hooks?: ResourceHooks<T, ID, TUser>;
  isProduction?: boolean;
}

export interface ResolvedResourceConfig<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
  TUser = unknown,
> {
  name: string;
  adapter: CrudAdapter<T, ID>;
  idField: string;
  operations: CrudOperation[];
  pagination: ResolvedPaginationOptions;
  softDelete: ResolvedSoftDeleteOptions;
  bulk: ResolvedBulkOptions;
  defaultSort: SortField[];
  filterableFields?: string[];
  sortableFields?: string[];
  selectableFields?: string[];
  searchableFields?: string[];
  includableRelations?: string[];
  hiddenFields: string[];
  queryMode: QueryMode;
  schemas: ResourceSchemas<T>;
  policies: ResourcePolicies<TUser>;
  hooks: ResourceHooks<T, ID, TUser>;
  isProduction?: boolean;
}

export interface HttpAdapter<TResource, TOutput> {
  readonly name: string;
  mount(resource: TResource): TOutput;
}
