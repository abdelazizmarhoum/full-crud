import {
  BadRequestError,
  MethodNotAllowedError,
  NotFoundError,
  formatErrorResponse,
} from './errors.js';
import {
  ALL_OPERATIONS,
  type CompiledQuery,
  type CrudContext,
  type CrudOperation,
  type CrudResponse,
  type FilterCondition,
  type PaginationMeta,
  type PaginationOptions,
  type PartialCrudContext,
  type ResolvedResourceConfig,
  type ResourceConfig,
  type ResourceHooks,
  type SortField,
} from './types.js';

const DEFAULT_PAGINATION = {
  defaultLimit: 20,
  maxLimit: 100,
} as const;

const RESERVED_QUERY_KEYS = new Set(['page', 'limit', 'sort', 'fields', 'include', 'cursor', 'search']);

function parsePositiveInt(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return parsed;
}

function parseSortParam(sortParam: unknown, defaultSort: SortField[]): SortField[] {
  if (typeof sortParam !== 'string' || sortParam.trim() === '') {
    return [...defaultSort];
  }
  const fields = sortParam
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part): SortField => {
      if (part.startsWith('-')) {
        return { field: part.slice(1), dir: 'desc' };
      }
      if (part.startsWith('+')) {
        return { field: part.slice(1), dir: 'asc' };
      }
      return { field: part, dir: 'asc' };
    })
    .filter((s) => s.field.length > 0);

  return fields.length > 0 ? fields : [...defaultSort];
}

function parseCsvParam(param: unknown): string[] | undefined {
  if (typeof param !== 'string' || param.trim() === '') return undefined;
  const list = param
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : undefined;
}

function stripHiddenFields<T extends Record<string, unknown>>(
  record: T,
  hiddenFields: string[],
): T {
  if (hiddenFields.length === 0) return record;
  const result: Record<string, unknown> = { ...record };
  for (const field of hiddenFields) {
    delete result[field];
  }
  return result as T;
}

function buildBasicQuery(
  rawQuery: Record<string, unknown>,
  config: ResolvedResourceConfig<any, any, any>,
): CompiledQuery {
  const page = parsePositiveInt(rawQuery.page, 1);
  const requestedLimit = parsePositiveInt(rawQuery.limit, config.pagination.defaultLimit);
  const limit = Math.min(requestedLimit, config.pagination.maxLimit);
  const skip = (page - 1) * limit;

  const conditions: FilterCondition[] = [];
  for (const [key, value] of Object.entries(rawQuery)) {
    if (RESERVED_QUERY_KEYS.has(key)) continue;
    if (value === undefined) continue;
    // Basic eq filter in Phase 1; Phase 2 replaces this with the full Query AST & allowlist engine.
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      conditions.push({ field: key, op: 'eq', value });
    }
  }

  const sort = parseSortParam(rawQuery.sort, config.defaultSort);
  const select = parseCsvParam(rawQuery.fields);
  const include = parseCsvParam(rawQuery.include);

  return {
    filter: { conditions },
    sort,
    ...(select ? { select } : {}),
    ...(include ? { include } : {}),
    pagination: { page, limit, skip },
  };
}

export class Resource<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
  TUser = unknown,
> {
  public readonly config: ResolvedResourceConfig<T, ID, TUser>;

  constructor(config: ResourceConfig<T, ID, TUser>) {
    this.config = {
      name: config.name,
      adapter: config.adapter,
      idField: config.idField ?? 'id',
      operations: config.operations ? [...config.operations] : [...ALL_OPERATIONS],
      pagination: {
        defaultLimit: config.pagination?.defaultLimit ?? DEFAULT_PAGINATION.defaultLimit,
        maxLimit: config.pagination?.maxLimit ?? DEFAULT_PAGINATION.maxLimit,
      },
      defaultSort: config.defaultSort ? [...config.defaultSort] : [{ field: 'createdAt', dir: 'desc' }],
      hiddenFields: config.hiddenFields ? [...config.hiddenFields] : [],
      hooks: { ...config.hooks },
      isProduction: config.isProduction,
    };
  }

  // Fluent builder helpers
  public only(operations: CrudOperation[]): this {
    this.config.operations = [...operations];
    return this;
  }

  public pagination(opts: PaginationOptions): this {
    this.config.pagination = {
      defaultLimit: opts.defaultLimit ?? this.config.pagination.defaultLimit,
      maxLimit: opts.maxLimit ?? this.config.pagination.maxLimit,
    };
    return this;
  }

  public hiddenFields(fields: string[]): this {
    this.config.hiddenFields = [...fields];
    return this;
  }

  public hooks(hooks: Partial<ResourceHooks<T, ID, TUser>>): this {
    this.config.hooks = { ...this.config.hooks, ...hooks };
    return this;
  }

  public beforeCreate(fn: NonNullable<ResourceHooks<T, ID, TUser>['beforeCreate']>): this {
    this.config.hooks.beforeCreate = fn;
    return this;
  }

  public afterCreate(fn: NonNullable<ResourceHooks<T, ID, TUser>['afterCreate']>): this {
    this.config.hooks.afterCreate = fn;
    return this;
  }

  public beforeUpdate(fn: NonNullable<ResourceHooks<T, ID, TUser>['beforeUpdate']>): this {
    this.config.hooks.beforeUpdate = fn;
    return this;
  }

  public afterUpdate(fn: NonNullable<ResourceHooks<T, ID, TUser>['afterUpdate']>): this {
    this.config.hooks.afterUpdate = fn;
    return this;
  }

  public beforeDelete(fn: NonNullable<ResourceHooks<T, ID, TUser>['beforeDelete']>): this {
    this.config.hooks.beforeDelete = fn;
    return this;
  }

  public afterDelete(fn: NonNullable<ResourceHooks<T, ID, TUser>['afterDelete']>): this {
    this.config.hooks.afterDelete = fn;
    return this;
  }

  public isOperationEnabled(operation: CrudOperation): boolean {
    return this.config.operations.includes(operation);
  }

  // Unified entrypoint for HTTP adapters and programmatic callers
  public async execute(ctx: CrudContext<TUser>): Promise<CrudResponse> {
    try {
      if (!this.isOperationEnabled(ctx.operation)) {
        throw new MethodNotAllowedError(
          `Operation '${ctx.operation}' is not enabled on resource '${this.config.name}'`,
        );
      }

      switch (ctx.operation) {
        case 'list':
          return await this.handleList(ctx);
        case 'get':
          return await this.handleGet(ctx);
        case 'create':
          return await this.handleCreate(ctx);
        case 'update':
        case 'patch':
          return await this.handleUpdate(ctx);
        case 'delete':
          return await this.handleDelete(ctx);
      }
    } catch (err) {
      const mapped = this.config.adapter.mapError?.(err) ?? err;
      return formatErrorResponse(mapped, { isProduction: this.config.isProduction });
    }
  }

  // Convenience operation methods
  public list(ctx: PartialCrudContext<TUser> = {}): Promise<CrudResponse<T[]>> {
    return this.execute({ ...ctx, operation: 'list' }) as Promise<CrudResponse<T[]>>;
  }

  public get(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<T>> {
    return this.execute({ ...ctx, operation: 'get' }) as Promise<CrudResponse<T>>;
  }

  public create(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<T>> {
    return this.execute({ ...ctx, operation: 'create' }) as Promise<CrudResponse<T>>;
  }

  public update(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<T>> {
    return this.execute({ ...ctx, operation: 'update' }) as Promise<CrudResponse<T>>;
  }

  public patch(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<T>> {
    return this.execute({ ...ctx, operation: 'patch' }) as Promise<CrudResponse<T>>;
  }

  public delete(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<null>> {
    return this.execute({ ...ctx, operation: 'delete' }) as Promise<CrudResponse<null>>;
  }

  private extractId(ctx: CrudContext<TUser>): ID {
    const id = ctx.params?.id;
    if (id === undefined || id === '') {
      throw new BadRequestError('Missing resource ID parameter');
    }
    return id as unknown as ID;
  }

  private extractBody(ctx: CrudContext<TUser>): Partial<T> {
    if (!ctx.body || typeof ctx.body !== 'object' || Array.isArray(ctx.body)) {
      throw new BadRequestError('Request body must be a JSON object');
    }
    return { ...(ctx.body as Partial<T>) };
  }

  private async handleList(ctx: CrudContext<TUser>): Promise<CrudResponse<T[]>> {
    let query = buildBasicQuery(ctx.query ?? {}, this.config);

    if (this.config.hooks.beforeList) {
      const modified = await this.config.hooks.beforeList(query, ctx);
      if (modified !== undefined) {
        query = modified;
      }
    }

    const result = await this.config.adapter.findMany(query);
    const totalItems =
      result.total !== undefined
        ? result.total
        : await this.config.adapter.count(query.filter);

    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / query.pagination.limit);
    const pagination: PaginationMeta = {
      page: query.pagination.page,
      limit: query.pagination.limit,
      totalItems,
      totalPages,
      hasNext: query.pagination.page < totalPages,
      hasPrev: query.pagination.page > 1,
    };

    const items = result.items.map((item) => stripHiddenFields(item, this.config.hiddenFields));

    if (this.config.hooks.afterList) {
      await this.config.hooks.afterList({ items, pagination }, ctx);
    }

    return {
      status: 200,
      body: {
        success: true,
        count: items.length,
        pagination,
        data: items,
      },
    };
  }

  private async handleGet(ctx: CrudContext<TUser>): Promise<CrudResponse<T>> {
    let id = this.extractId(ctx);

    if (this.config.hooks.beforeGet) {
      const modified = await this.config.hooks.beforeGet(id, ctx);
      if (modified !== undefined) {
        id = modified;
      }
    }

    const select = parseCsvParam(ctx.query?.fields);
    const include = parseCsvParam(ctx.query?.include);
    const record = await this.config.adapter.findById(id, {
      ...(select ? { select } : {}),
      ...(include ? { include } : {}),
    });

    if (!record) {
      throw new NotFoundError();
    }

    const sanitized = stripHiddenFields(record, this.config.hiddenFields);

    if (this.config.hooks.afterGet) {
      await this.config.hooks.afterGet(sanitized, ctx);
    }

    return {
      status: 200,
      body: {
        success: true,
        data: sanitized,
      },
    };
  }

  private async handleCreate(ctx: CrudContext<TUser>): Promise<CrudResponse<T>> {
    let data = this.extractBody(ctx);

    if (this.config.hooks.beforeCreate) {
      const modified = await this.config.hooks.beforeCreate(data, ctx);
      if (modified !== undefined) {
        data = modified;
      }
    }

    const created = await this.config.adapter.create(data);
    const sanitized = stripHiddenFields(created, this.config.hiddenFields);

    if (this.config.hooks.afterCreate) {
      await this.config.hooks.afterCreate(sanitized, ctx);
    }

    return {
      status: 201,
      body: {
        success: true,
        message: 'Resource created successfully',
        data: sanitized,
      },
    };
  }

  private async handleUpdate(ctx: CrudContext<TUser>): Promise<CrudResponse<T>> {
    const id = this.extractId(ctx);
    let data = this.extractBody(ctx);

    if (this.config.hooks.beforeUpdate) {
      const modified = await this.config.hooks.beforeUpdate(id, data, ctx);
      if (modified !== undefined) {
        data = modified;
      }
    }

    const updated = await this.config.adapter.update(id, data);
    if (!updated) {
      throw new NotFoundError();
    }

    const sanitized = stripHiddenFields(updated, this.config.hiddenFields);

    if (this.config.hooks.afterUpdate) {
      await this.config.hooks.afterUpdate(sanitized, ctx);
    }

    return {
      status: 200,
      body: {
        success: true,
        message: 'Resource updated successfully',
        data: sanitized,
      },
    };
  }

  private async handleDelete(ctx: CrudContext<TUser>): Promise<CrudResponse<null>> {
    const id = this.extractId(ctx);

    if (this.config.hooks.beforeDelete) {
      await this.config.hooks.beforeDelete(id, ctx);
    }

    const deleted = await this.config.adapter.delete(id);
    if (!deleted) {
      throw new NotFoundError();
    }

    if (this.config.hooks.afterDelete) {
      await this.config.hooks.afterDelete(
        stripHiddenFields(deleted, this.config.hiddenFields),
        ctx,
      );
    }

    return {
      status: 200,
      body: {
        success: true,
        message: 'Resource deleted successfully',
        data: null,
      },
    };
  }
}

export function defineResource<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
  TUser = unknown,
>(config: ResourceConfig<T, ID, TUser>): Resource<T, ID, TUser> {
  return new Resource(config);
}
