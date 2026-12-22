import {
  BadRequestError,
  MethodNotAllowedError,
  NotFoundError,
  formatErrorResponse,
} from './errors.js';
import { compileQuery, parseIncludeParam, parseSelectParam } from './query-parser.js';
import {
  ALL_OPERATIONS,
  type CrudContext,
  type CrudOperation,
  type CrudResponse,
  type CursorPaginationMeta,
  type OffsetPaginationMeta,
  type PaginationMeta,
  type PaginationOptions,
  type PartialCrudContext,
  type QueryMode,
  type ResolvedResourceConfig,
  type ResourceConfig,
  type ResourceHooks,
} from './types.js';
import { validateWithSchema, type ResourceSchemas } from './validation.js';

const DEFAULT_PAGINATION = {
  mode: 'offset',
  defaultLimit: 20,
  maxLimit: 100,
} as const;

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
        mode: config.pagination?.mode ?? DEFAULT_PAGINATION.mode,
        defaultLimit: config.pagination?.defaultLimit ?? DEFAULT_PAGINATION.defaultLimit,
        maxLimit: config.pagination?.maxLimit ?? DEFAULT_PAGINATION.maxLimit,
      },
      defaultSort: config.defaultSort
        ? [...config.defaultSort]
        : [{ field: 'createdAt', dir: 'desc' }],
      filterableFields: config.filterableFields ? [...config.filterableFields] : undefined,
      sortableFields: config.sortableFields ? [...config.sortableFields] : undefined,
      selectableFields: config.selectableFields ? [...config.selectableFields] : undefined,
      searchableFields: config.searchableFields ? [...config.searchableFields] : undefined,
      includableRelations: config.includableRelations ? [...config.includableRelations] : undefined,
      hiddenFields: config.hiddenFields ? [...config.hiddenFields] : [],
      queryMode: config.queryMode ?? 'strict',
      schemas: { ...config.schemas },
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
      mode: opts.mode ?? this.config.pagination.mode,
      defaultLimit: opts.defaultLimit ?? this.config.pagination.defaultLimit,
      maxLimit: opts.maxLimit ?? this.config.pagination.maxLimit,
    };
    return this;
  }

  public filterableFields(fields: string[]): this {
    this.config.filterableFields = [...fields];
    return this;
  }

  public sortableFields(fields: string[]): this {
    this.config.sortableFields = [...fields];
    return this;
  }

  public selectableFields(fields: string[]): this {
    this.config.selectableFields = [...fields];
    return this;
  }

  public searchableFields(fields: string[]): this {
    this.config.searchableFields = [...fields];
    return this;
  }

  public includableRelations(relations: string[]): this {
    this.config.includableRelations = [...relations];
    return this;
  }

  public hiddenFields(fields: string[]): this {
    this.config.hiddenFields = [...fields];
    return this;
  }

  public queryMode(mode: QueryMode): this {
    this.config.queryMode = mode;
    return this;
  }

  public schemas(schemas: ResourceSchemas<T>): this {
    this.config.schemas = { ...this.config.schemas, ...schemas };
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
    let rawQuery = ctx.query ?? {};
    if (this.config.schemas.query) {
      rawQuery = await validateWithSchema(
        this.config.schemas.query,
        rawQuery,
        'Query validation failed',
      );
    }

    let query = compileQuery(rawQuery, this.config);

    if (this.config.hooks.beforeList) {
      const modified = await this.config.hooks.beforeList(query, ctx);
      if (modified !== undefined) {
        query = modified;
      }
    }

    const result = await this.config.adapter.findMany(query);
    const useCursorMeta =
      this.config.pagination.mode === 'cursor' || Boolean(query.pagination.cursor);

    let pagination: PaginationMeta;
    if (useCursorMeta) {
      const nextCursor = result.nextCursor ?? null;
      const cursorMeta: CursorPaginationMeta = {
        limit: query.pagination.limit,
        nextCursor,
        hasNext: nextCursor !== null,
      };
      pagination = cursorMeta;
    } else {
      const totalItems =
        result.total !== undefined
          ? result.total
          : await this.config.adapter.count(query.filter);

      const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / query.pagination.limit);
      const offsetMeta: OffsetPaginationMeta = {
        page: query.pagination.page,
        limit: query.pagination.limit,
        totalItems,
        totalPages,
        hasNext: query.pagination.page < totalPages,
        hasPrev: query.pagination.page > 1,
      };
      pagination = offsetMeta;
    }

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

    const select = parseSelectParam(ctx.query?.fields, this.config);
    const include = parseIncludeParam(ctx.query?.include, this.config);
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

    if (this.config.schemas.create) {
      data = await validateWithSchema(this.config.schemas.create, data, 'Validation Error');
    }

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

    const schema =
      ctx.operation === 'patch' ? this.config.schemas.patch : this.config.schemas.update;
    if (schema) {
      data = await validateWithSchema(schema, data, 'Validation Error');
    }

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
